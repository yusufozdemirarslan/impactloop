// Azure OpenAI client (group sandbox; access guide: git show v1-live:docs/api/). Chat Completions with tools for chat models,
// the Responses API for gpt-5-pro. Timeouts, one retry, a fallback model and capped output tokens.
// The key is sent only in the api-key header and never logged or returned.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { RequestHandler } from 'express'
import type { Config } from '../env'

/**
 * One AI request's deadline (AI_REQUEST_DEADLINE_MS; 270 s on Vercel, none locally). A Vercel function is stopped at
 * 300 s with a bare error page, so every model call the request makes gets at most the time left, and none starts in the
 * last few seconds: a slow AI service then ends as an ordinary timeout, which Ask, the AI fill and the summary wording
 * already answer, inside the time limit.
 */
const deadlines = new AsyncLocalStorage<number>()
const MIN_CALL_MS = 5_000
export function aiDeadline(ms: number): RequestHandler {
  return (_req, _res, next) => (ms > 0 ? deadlines.run(Date.now() + ms, next) : next())
}
/**
 * Runs fn with a deadline `ms` from now, as aiDeadline does for a request (none for 0, as there), never later than one it
 * already runs under: a model call inside an Ask request (G4's wording) keeps to that request's time limit.
 */
export const withAiDeadline = <T>(ms: number, fn: () => Promise<T>) => (ms > 0 ? deadlines.run(Math.min(Date.now() + ms, deadlines.getStore() ?? Infinity), fn) : fn())
const timeLeft = () => {
  const deadline = deadlines.getStore()
  return deadline === undefined ? Infinity : deadline - Date.now()
}

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: ToolCall[]
  tool_call_id?: string
}

export interface ToolDef {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown>; strict?: boolean }
}

export interface LlmRequest {
  messages: ChatMessage[]
  tools?: ToolDef[]
  toolChoice?: 'auto' | 'none' | 'required' | { type: 'function'; function: { name: string } }
  jsonSchema?: { name: string; schema: Record<string, unknown> }
  maxTokens?: number
  reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high'
  /** Force one model (model selection tests); otherwise primary with fallback. */
  model?: string
  /**
   * A call whose failure its caller passes over, as Ask passes over its AI review's and its rewrite's: such a failure says
   * nothing of the AI service's state, so the meter keeps no outage for it (B17), though an answer still clears one.
   */
  bestEffort?: boolean
}

export interface LlmResponse {
  model: string
  content: string | null
  toolCalls: ToolCall[]
  latencyMs: number
  /** `cached`: the input tokens the service read from its prompt cache, reported for the baseline runs only (scripts/eval-loopy.ts). */
  usage?: { input: number; output: number; cached?: number }
}

export type LlmErrorKind = 'config' | 'auth' | 'rate' | 'timeout' | 'server' | 'bad_request' | 'filtered' | 'empty' | 'network' | 'limit'

export class LlmError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    readonly status?: number,
    /** How long the service asked us to wait before trying again (rate limits). */
    readonly retryAfterMs?: number,
  ) {
    super(message)
  }
}

export interface LlmClient {
  readonly primary: string
  readonly fallback: string
  available(): boolean
  chat(req: LlmRequest): Promise<LlmResponse>
}

const RETRYABLE: LlmErrorKind[] = ['rate', 'timeout', 'server', 'empty', 'network']
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const RESPONSES_ONLY = new Set(['gpt-5-pro'])

export class AzureLlm implements LlmClient {
  readonly primary: string
  readonly fallback: string
  constructor(private cfg: Config) {
    this.primary = cfg.model
    this.fallback = cfg.fallbackModel
  }

  available() {
    return !!this.cfg.azureEndpoint && !!this.cfg.azureKey
  }

  async chat(req: LlmRequest): Promise<LlmResponse> {
    if (!this.available()) throw new LlmError('config', 'The AI service is not configured.')
    const models = req.model ? [req.model] : [this.primary, this.fallback].filter((m, i, a) => m && a.indexOf(m) === i)
    let last: LlmError | undefined
    for (const model of models) {
      for (let attempt = 0; ; attempt++) {
        // Past the request's deadline, no new call starts (aiDeadline).
        const left = timeLeft()
        if (left < MIN_CALL_MS) throw last ?? new LlmError('timeout', 'The AI service took too long to answer.')
        try {
          return await this.call(model, req, left)
        } catch (e) {
          last = e instanceof LlmError ? e : new LlmError('network', 'The AI service could not be reached.')
          if (last.kind === 'auth' || last.kind === 'config' || last.kind === 'filtered') throw last
          // A rate limit waits as long as the service asks (1 to 20 s) and tries up to three more times;
          // other passing failures (timeout, server error, empty reply, network) retry once.
          if (!RETRYABLE.includes(last.kind) || attempt >= (last.kind === 'rate' ? 3 : 1)) break
          const wait = last.kind === 'rate' ? Math.min(20_000, Math.max(1000, last.retryAfterMs ?? 2000 * 2 ** attempt)) : 800
          if (timeLeft() - wait < MIN_CALL_MS) break
          await sleep(wait)
        }
      }
    }
    throw last ?? new LlmError('network', 'The AI service could not be reached.')
  }

  private async post(url: string, body: unknown, timeoutMs: number) {
    let res: Response
    try {
      res = await fetch(url, { method: 'POST', headers: { 'api-key': this.cfg.azureKey, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) })
    } catch (e) {
      const name = (e as Error).name
      throw new LlmError(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network', name === 'TimeoutError' ? 'The AI service took too long to answer.' : 'The AI service could not be reached.')
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      const code = (json.error as { code?: string } | undefined)?.code
      const kind: LlmErrorKind = code === 'content_filter' ? 'filtered' : res.status === 401 || res.status === 403 ? 'auth' : res.status === 429 ? 'rate' : res.status >= 500 ? 'server' : 'bad_request'
      const msg = ((json.error as { message?: string } | undefined)?.message ?? '').slice(0, 200)
      const retryAfterMs = Number(res.headers.get('retry-after-ms')) || Number(res.headers.get('retry-after')) * 1000 || undefined
      throw new LlmError(kind, `AI service error ${res.status}${msg ? `: ${msg}` : ''}`, res.status, retryAfterMs)
    }
    return json
  }

  /** One attempt; `budgetMs` is the time the request has left (Infinity without a deadline). */
  private async call(model: string, req: LlmRequest, budgetMs = Infinity): Promise<LlmResponse> {
    const started = Date.now()
    const maxTokens = Math.min(req.maxTokens ?? this.cfg.llmMaxOutputTokens, this.cfg.llmMaxOutputTokens)
    if (RESPONSES_ONLY.has(model)) return this.callResponses(model, req, maxTokens, started, budgetMs)
    const body: Record<string, unknown> = {
      messages: req.messages,
      max_completion_tokens: maxTokens,
      reasoning_effort: req.reasoningEffort ?? 'low',
    }
    if (req.tools?.length) {
      body.tools = req.tools
      body.tool_choice = req.toolChoice ?? 'auto'
    }
    if (req.jsonSchema) body.response_format = { type: 'json_schema', json_schema: { name: req.jsonSchema.name, schema: req.jsonSchema.schema, strict: true } }
    const url = `${this.cfg.azureEndpoint}/openai/deployments/${encodeURIComponent(model)}/chat/completions?api-version=${this.cfg.chatApiVersion}`
    const json = await this.post(url, body, Math.min(this.cfg.llmTimeoutMs, budgetMs))
    const choice =(json.choices as { message: { content: string | null; tool_calls?: ToolCall[] }; finish_reason?: string }[] | undefined)?.[0]
    const content = choice?.message?.content ?? null
    const toolCalls = choice?.message?.tool_calls ?? []
    const raw = json.usage as { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } | undefined
    const usage = raw ? { input: raw.prompt_tokens ?? 0, output: raw.completion_tokens ?? 0, cached: raw.prompt_tokens_details?.cached_tokens ?? 0 } : undefined
    // SP: a reply cut off at a caller's lower limit (cut-off tool arguments, or all of it spent reasoning) is asked again
    // once at the full limit, so no caller reads it as an empty answer or the AI as down; the cut call's tokens still count.
    if (choice?.finish_reason === 'length' && maxTokens < this.cfg.llmMaxOutputTokens) {
      const again = await this.call(model, { ...req, maxTokens: this.cfg.llmMaxOutputTokens }, budgetMs - (Date.now() - started))
      const u = again.usage
      return { ...again, latencyMs: Date.now() - started, usage: usage && u ? { input: usage.input + u.input, output: usage.output + u.output, cached: usage.cached + (u.cached ?? 0) } : (u ?? usage) }
    }
    if (!toolCalls.length && !content?.trim()) throw new LlmError('empty', 'The AI service returned no text.')
    return { model, content, toolCalls, latencyMs: Date.now() - started, usage }
  }

  private async callResponses(model: string, req: LlmRequest, maxTokens: number, started: number, budgetMs: number): Promise<LlmResponse> {
    const input: unknown[] = []
    for (const m of req.messages) {
      if (m.role === 'tool') input.push({ type: 'function_call_output', call_id: m.tool_call_id, output: m.content ?? '' })
      else if (m.role === 'assistant' && m.tool_calls?.length) {
        if (m.content) input.push({ role: 'assistant', content: m.content })
        for (const tc of m.tool_calls) input.push({ type: 'function_call', call_id: tc.id, name: tc.function.name, arguments: tc.function.arguments })
      } else input.push({ role: m.role, content: m.content ?? '' })
    }
    const body: Record<string, unknown> = { model, input, max_output_tokens: Math.max(maxTokens, 4000) }
    if (req.tools?.length) {
      body.tools = req.tools.map((t) => ({ type: 'function', name: t.function.name, description: t.function.description, parameters: t.function.parameters, strict: t.function.strict ?? false }))
      body.tool_choice = typeof req.toolChoice === 'object' ? { type: 'function', name: req.toolChoice.function.name } : (req.toolChoice ?? 'auto')
    }
    if (req.jsonSchema) body.text = { format: { type: 'json_schema', name: req.jsonSchema.name, schema: req.jsonSchema.schema, strict: true } }
    const url = `${this.cfg.azureEndpoint}/openai/responses?api-version=${this.cfg.responsesApiVersion}`
    const json = await this.post(url, body, Math.min(Math.max(this.cfg.llmTimeoutMs, 300_000), budgetMs))
    const output = (json.output as { type: string; call_id?: string; name?: string; arguments?: string; content?: { type: string; text?: string }[] }[]) ?? []
    const toolCalls: ToolCall[] = output.filter((o) => o.type === 'function_call').map((o) => ({ id: o.call_id!, type: 'function', function: { name: o.name!, arguments: o.arguments ?? '{}' } }))
    const content =
      output
        .flatMap((o) => o.content ?? [])
        .filter((c) => c.type === 'output_text')
        .map((c) => c.text)
        .join('') || null
    if (!toolCalls.length && !content?.trim()) throw new LlmError('empty', 'The AI service returned no text.')
    const usage = json.usage as { input_tokens?: number; output_tokens?: number } | undefined
    return { model, content, toolCalls, latencyMs: Date.now() - started, usage: usage ? { input: usage.input_tokens ?? 0, output: usage.output_tokens ?? 0 } : undefined }
  }
}
