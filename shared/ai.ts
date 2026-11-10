// Why the AI is paused, in one place (B17, D85): Ask's and the AI fill's 503 responses (server/agent/agent.ts,
// server/routes/ask.ts) and the pause Ask and the Log form show as they open, from GET /api/ai/status, give each cause in
// the same words.

/**
 * The causes the server knows of without calling the model (server/agent/metered.ts): the AI service is not configured,
 * this month's spending limit is reached, or the last call found the service rejecting our credentials or unavailable;
 * and, from the day's stored count, this session's AI requests for the day are used up (N2, Q11b, server/ratelimit.ts); its
 * words also fit an account's day ceiling, which a refused request reports with the same code.
 */
export const AI_PAUSE_REASONS = ['config', 'limit', 'auth', 'down', 'day'] as const
export type AiPauseReason = (typeof AI_PAUSE_REASONS)[number]

/** Ask's progress lines while an answer is being prepared: phases only, never the model's own words (S3, FR-21). */
export const ASK_STEPS = { read: 'Reading your question', lookup: 'Looking up the results', check: 'Checking the answer' } as const

/** Ask's words for each cause. */
export const ASK_PAUSED: Record<AiPauseReason, string> = {
  config: 'Ask is paused because the AI service is not configured. Every other screen still shows rule-based results.',
  limit: "Ask is paused: this month's AI spending limit is reached. Every other screen still shows rule-based results.",
  auth: 'Ask is paused: the AI service rejected our credentials. Every other screen still shows rule-based results.',
  down: 'Ask is paused: the AI service is unavailable right now. Try again in a minute; every other screen still shows rule-based results.',
  day: "Ask is paused: today's AI requests are used up. Every other screen still shows rule-based results.",
}

/** Why the AI fill is paused, in Ask's words for the same cause, with what to do instead (D85). */
export const FILL_PAUSED: Record<AiPauseReason, string> = {
  config: 'The AI fill is paused because the AI service is not configured. Fill in the form instead.',
  limit: "The AI fill is paused: this month's AI spending limit is reached. Fill in the form instead.",
  auth: 'The AI fill is paused: the AI service rejected our credentials. Fill in the form instead.',
  down: 'The AI fill is paused: the AI service is unavailable right now. Try again in a minute, or fill in the form instead.',
  day: "The AI fill is paused: today's AI requests are used up. Fill in the form instead.",
}
