import { Decimal } from '../legacy/common'
import type { Reply } from './explain'

export const DEFAULT_MODEL = 'gpt-6-luna'
export const COMPARISON_MODEL = 'gpt-5.6-luna'
export const PRICES_USD_PER_MILLION: Record<string, [string, string]> = {
  'gpt-6-luna': ['0.10', '0.50'],
  'gpt-5.6-luna': ['0.20', '1.20'],
}
export const PRICES_CHECKED = '7 Dec 2026 on developers.openai.com/api/docs/pricing (input, output per million tokens)'
export const DEADLINE_SECONDS = 30
export const EFFORT = 'low'
const MAX_OUTPUT_TOKENS = 12000
const API = 'https://api.openai.com/v1'

export function costUsd(model: string, inputTokens: number, outputTokens: number): string | null {
  for (const [name, [input, output]] of Object.entries(PRICES_USD_PER_MILLION)) {
    if (model === name || model.startsWith(`${name}-`)) {
      return new Decimal(inputTokens).times(input).plus(new Decimal(outputTokens).times(output)).dividedBy(1_000_000).toFixed(6)
    }
  }
  return null
}

function errorText(status: number): string {
  if (status === 401) return 'the API key was not accepted'
  if (status === 403) return 'this API key may not use this model'
  if (status === 404) return 'this model is not available to this API key'
  if (status === 429) return 'rate limit or quota reached at the AI service'
  if (status >= 500) return `the AI service had an error (${status})`
  return `the AI service refused the request (${status})`
}

interface ResponsesBody {
  model?: string
  status?: string
  error?: { code?: string } | null
  incomplete_details?: { reason?: string } | null
  usage?: { input_tokens?: number, output_tokens?: number }
  output?: { type: string, content?: { type: string, text?: string }[] }[]
}

function outputText(body: ResponsesBody): { text: string | null, refused: boolean } {
  let text = ''
  let refused = false
  for (const item of body.output ?? []) {
    if (item.type !== 'message') continue
    for (const part of item.content ?? []) {
      if (part.type === 'refusal') refused = true
      if (part.type === 'output_text' && part.text) text += part.text
    }
  }
  return { text: text || null, refused }
}

export function openAiAsker(apiKey: string, deadlineSeconds = DEADLINE_SECONDS) {
  return async (model: string, instructions: string, input: string, schema: object): Promise<Reply> => {
    const started = performance.now()
    const elapsed = () => (performance.now() - started) / 1000
    let lastError = 'no answer'
    for (let attempt = 1; attempt <= 2; attempt++) {
      const remaining = deadlineSeconds - elapsed()
      if (remaining < 5) break
      try {
        const response = await fetch(`${API}/responses`, {
          method: 'POST',
          headers: { 'authorization': `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model,
            instructions,
            input,
            text: { format: { type: 'json_schema', name: 'price_change_answer', strict: true, schema } },
            reasoning: { effort: EFFORT },
            max_output_tokens: MAX_OUTPUT_TOKENS,
            store: false,
          }),
          signal: AbortSignal.timeout(Math.floor(remaining * 1000)),
        })
        if (!response.ok) {
          lastError = errorText(response.status)
          if (response.status === 429 || response.status >= 500) continue
          return { text: null, model, inputTokens: 0, outputTokens: 0, seconds: elapsed(), error: lastError }
        }
        const body = await response.json() as ResponsesBody
        const usage = { inputTokens: body.usage?.input_tokens ?? 0, outputTokens: body.usage?.output_tokens ?? 0 }
        const { text, refused } = outputText(body)
        let error: string | undefined
        if (refused) error = 'the model declined to answer'
        else if (body.status === 'incomplete') error = `the answer was cut off (${body.incomplete_details?.reason ?? 'unknown'})`
        else if (body.error) error = `the AI service reported an error (${body.error.code ?? 'unknown'})`
        else if (!text) error = 'the answer was empty'
        return { text: error ? null : text, model: body.model ?? model, ...usage, seconds: elapsed(), error }
      }
      catch (error) {
        const name = (error as Error).name
        lastError = name === 'TimeoutError' || name === 'AbortError' ? `no answer within ${deadlineSeconds} seconds` : 'could not reach the AI service'
        if (name === 'TimeoutError' || name === 'AbortError') break
      }
    }
    return { text: null, model, inputTokens: 0, outputTokens: 0, seconds: elapsed(), error: lastError }
  }
}

export async function checkKey(apiKey: string, model: string): Promise<string | null> {
  if (!apiKey.trim()) return 'paste your API key first'
  try {
    const response = await fetch(`${API}/models/${encodeURIComponent(model)}`, {
      headers: { authorization: `Bearer ${apiKey.trim()}` },
      signal: AbortSignal.timeout(20000),
    })
    return response.ok ? null : errorText(response.status)
  }
  catch {
    return 'could not reach the AI service'
  }
}
