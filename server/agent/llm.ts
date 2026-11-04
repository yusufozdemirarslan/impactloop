// Azure OpenAI client (group sandbox; see docs/api). Chat Completions with tools for chat models,
// the Responses API for gpt-5-pro. Timeouts, one retry, a fallback model and capped output tokens.
// The key is sent only in the api-key header and never logged or returned.
import type { Config } from '../env'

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
  toolChoice?: 'auto' | 'none' | 'required'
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
  usage?: { input: number; output: number }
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
        try {
          return await this.call(model, req)
        } catch (e) {
          last = e instanceof LlmError ? e : new LlmError('network', 'The AI service could not be reached.')
          if (last.kind === 'auth' || last.kind === 'config' || last.kind === 'filtered') throw last
          // A rate limit waits as long as the service asks (1 to 20 s) and tries up to three more times;
          // other passing failures (timeout, server error, empty reply, network) retry once.
          if (!RETRYABLE.includes(last.kind) || attempt >= (last.kind === 'rate' ? 3 : 1)) break
          await sleep(last.kind === 'rate' ? Math.min(20_000, Math.max(1000, last.retryAfterMs ?? 2000 * 2 ** attempt)) : 800)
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

  private async call(model: string, req: LlmRequest): Promise<LlmResponse> {
    const started = Date.now()
    const maxTokens = Math.min(req.maxTokens ?? this.cfg.llmMaxOutputTokens, this.cfg.llmMaxOutputTokens)
    if (RESPONSES_ONLY.has(model)) return this.callResponses(model, req, maxTokens, started)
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
    const json = await this.post(url, body, this.cfg.llmTimeoutMs)
    const choice = (json.choices as { message: { content: string | null; tool_calls?: ToolCall[] } }[] | undefined)?.[0]
    const content = choice?.message?.content ?? null
    const toolCalls = choice?.message?.tool_calls ?? []
    if (!toolCalls.length && !content?.trim()) throw new LlmError('empty', 'The AI service returned no text.')
    const usage = json.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined
    return { model, content, toolCalls, latencyMs: Date.now() - started, usage: usage ? { input: usage.prompt_tokens ?? 0, output: usage.completion_tokens ?? 0 } : undefined }
  }

  private async callResponses(model: string, req: LlmRequest, maxTokens: number, started: number): Promise<LlmResponse> {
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
      body.tool_choice = req.toolChoice ?? 'auto'
    }
    if (req.jsonSchema) body.text = { format: { type: 'json_schema', name: req.jsonSchema.name, schema: req.jsonSchema.schema, strict: true } }
    const url = `${this.cfg.azureEndpoint}/openai/responses?api-version=${this.cfg.responsesApiVersion}`
    const json = await this.post(url, body, Math.max(this.cfg.llmTimeoutMs, 300_000))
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
