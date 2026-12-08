import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Decimal } from '../legacy/common'
import type { SessionUser } from './auth'
import type { ProductComparison } from './compare'
import type { Db } from './db'
import { explain, factsHash, fallback, type Ask, type Explanation } from './explain'
import { costUsd, openAiAsker } from './llm'
import { log } from './log'
import { dataDir, getSetting } from './settings'
import { todayInMalaysia } from './submissions'

export interface SavedAnswer {
  id: number
  createdAt: string
  model: string | null
  aiUsed: boolean
  explanation: Explanation
}

export function savedAnswer(db: Db, c: ProductComparison): SavedAnswer | null {
  const row = db.prepare('select * from ai_answers where product = ? and facts_hash = ? order by id desc limit 1')
    .get(c.product, factsHash(c)) as Record<string, string | number> | undefined
  if (!row) return null
  return { id: Number(row.id), createdAt: String(row.created_at), model: row.model ? String(row.model) : null, aiUsed: Number(row.ai_used) === 1, explanation: JSON.parse(String(row.answer)) }
}

export function spentTodayUsd(db: Db, now = new Date()): Decimal {
  const startOfDay = new Date(`${todayInMalaysia(now)}T00:00:00+08:00`).toISOString()
  const rows = db.prepare('select cost_usd from ai_calls where at >= ? and cost_usd is not null').all(startOfDay) as { cost_usd: string }[]
  return rows.reduce((sum, r) => sum.plus(r.cost_usd), new Decimal(0))
}

export function callsLastHour(db: Db, userId: number, now = new Date()): number {
  const since = new Date(now.getTime() - 3600 * 1000).toISOString()
  return db.prepare('select count(*) from ai_calls where user_id = ? and at >= ? and model is not null').pluck().get(userId, since) as number
}

export function aiBlockedReason(db: Db, user: SessionUser, now = new Date()): string | null {
  if (!getSetting('openaiApiKey')) return 'no AI key is set'
  const perHour = Number(getSetting('aiCallsPerUserPerHour') || '20')
  if (callsLastHour(db, user.id, now) >= perHour) return `you asked the AI ${perHour} times in the last hour, the limit for one user`
  const cap = new Decimal(getSetting('aiDailyCapUsd') || '1.00')
  if (spentTodayUsd(db, now).greaterThanOrEqualTo(cap)) return `today's AI budget of ${cap} USD is used up`
  return null
}

export async function answerProduct(db: Db, user: SessionUser, c: ProductComparison, prompt: string, askOverride?: Ask, requestId?: string): Promise<SavedAnswer> {
  const blocked = askOverride ? null : aiBlockedReason(db, user)
  const model = getSetting('openaiModel') || 'gpt-6-luna'
  const ask = askOverride ?? (blocked ? null : openAiAsker(getSetting('openaiApiKey')))
  const result = blocked ? fallback(c, blocked) : await explain(c, model, prompt, ask)
  const reply = result.reply
  const cost = reply ? costUsd(reply.model, reply.inputTokens, reply.outputTokens) : null
  const now = new Date().toISOString()

  db.prepare(`insert into ai_calls (at, user_id, product, model, prompt_version, ai_used, fallback_reason, input_tokens, output_tokens, cost_usd, seconds, checker_problems)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    now, user.id, c.product, reply?.model ?? null, result.promptVersion, result.aiUsed ? 1 : 0, result.fallbackReason,
    reply?.inputTokens ?? 0, reply?.outputTokens ?? 0, cost, reply?.seconds ?? 0, JSON.stringify(result.problems))

  const stored = { ...result, input: null, rawAnswer: null, reply: null }
  const id = Number(db.prepare(`insert into ai_answers (product, facts_hash, created_at, created_by, model, ai_used, answer) values (?, ?, ?, ?, ?, ?, ?)`)
    .run(c.product, result.factsHash, now, user.id, reply?.model ?? null, result.aiUsed ? 1 : 0, JSON.stringify(stored)).lastInsertRowid)

  try {
    const folder = join(dataDir(), 'logs')
    mkdirSync(folder, { recursive: true })
    appendFileSync(join(folder, 'ai-runs.jsonl'), JSON.stringify({
      time: now, product: c.product, prompt_version: result.promptVersion, model_asked: model, model_answered: reply?.model ?? null,
      ai_used: result.aiUsed, fallback_reason: result.fallbackReason, input_tokens: reply?.inputTokens ?? 0, output_tokens: reply?.outputTokens ?? 0,
      cost_usd: cost, seconds: reply ? Math.round(reply.seconds * 100) / 100 : 0, checker_problems: result.problems,
      remark_flags: result.answer.remark_flags.map(f => `${f.evidence_id} ${f.problem}`), input: result.input, output: result.rawAnswer,
    }) + '\n')
  }
  catch (error) {
    log('warn', 'could not write the AI run log', { requestId, error: (error as Error).message })
  }
  log('info', 'ai answer', { requestId, product: c.product, model: reply?.model ?? null, aiUsed: result.aiUsed, fallback: result.fallbackReason, seconds: reply?.seconds ?? 0, costUsd: cost })
  return { id, createdAt: now, model: reply?.model ?? null, aiUsed: result.aiUsed, explanation: stored }
}
