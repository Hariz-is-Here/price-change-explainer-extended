import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { aiBlockedReason, answerProduct, savedAnswer } from '../server/utils/ai'
import { createUser, type SessionUser } from '../server/utils/auth'
import { compareProduct, type ProductComparison } from '../server/utils/compare'
import { openDatabase, type Db } from '../server/utils/db'
import { explain, userMessage, type Answer, type Ask } from '../server/utils/explain'
import { runImport, sampleFolders } from '../server/utils/import'

let db: Db
let c: ProductComparison
let buyer: SessionUser

function asker(answer: unknown): Ask {
  return async model => ({ text: typeof answer === 'string' ? answer : JSON.stringify(answer), model, inputTokens: 1000, outputTokens: 200, seconds: 1.5 })
}

function goodAnswer(): Answer {
  return {
    summary: 'Material cost went from 58.0214 MYR last year to 61.6005 MYR.',
    themes: [{ title: 'Resin prices', explanation: 'Oil prices pushed resin up.', evidence_ids: ['E2', 'E999'] }],
    items: [{ item: '100005', explanation: 'Resin went up.', evidence_ids: ['E2', 'E3'] }],
    remark_flags: [{ evidence_id: 'E1', problem: 'vague', note: 'Says nothing about why.' }],
    outlook: { explanation: 'Labour costs go up next year.', evidence_ids: ['E3'] },
  }
}

beforeAll(() => {
  process.env.NUXT_DATA_DIR = mkdtempSync(join(tmpdir(), 'pce-test-'))
  delete process.env.NUXT_OPENAI_API_KEY
  db = openDatabase(':memory:')
  runImport(db, sampleFolders())
  c = compareProduct(db, '200001')!
  buyer = { id: createUser(db, { name: 'Buyer', email: 'buyer@test.my', role: 'procurement', password: 'Long enough 2027' }), email: 'buyer@test.my', name: 'Buyer', role: 'procurement', vendorId: null, demo: false }
})

describe('the checker on the AI answer', () => {
  it('keeps evidence that is in the facts and drops the rest', async () => {
    const result = await explain(c, 'fake', 'prompt', asker(goodAnswer()))
    expect(result.aiUsed).toBe(true)
    expect(result.answer.themes[0]!.evidence_ids).toEqual(['E2'])
    expect(result.answer.items.find(i => i.item === '100005')!.evidence_ids).toEqual(['E2'])
    expect(result.answer.outlook.evidence_ids).toEqual(['E3'])
    expect(result.problems.join('\n')).toContain('E999 dropped, not in the facts')
    expect(result.problems.join('\n')).toContain('E3 dropped, a later price')
  })

  it('does not count a reason the AI flagged as vague', async () => {
    const result = await explain(c, 'fake', 'prompt', asker(goodAnswer()))
    const row = result.reasons.find(r => r.item === '100005' && r.vendor === '100009')!
    expect(row.reasonIds).not.toContain('E1')
    expect(row.reasonIds).toContain('E2')
  })

  it('replaces text with a number that is not in the facts', async () => {
    const answer = goodAnswer()
    answer.summary = 'Cost rose 12.75% because of new tariffs.'
    answer.themes = [{ title: 'Tariffs', explanation: 'A 7.5% import tax.', evidence_ids: ['E2'] }]
    const result = await explain(c, 'fake', 'prompt', asker(answer))
    expect(result.answer.summary).toContain('58.0214')
    expect(result.answer.themes).toEqual([])
  })

  it('drops items that are not part of the product and fills the gaps from code', async () => {
    const answer = goodAnswer()
    answer.items.push({ item: '999999', explanation: 'Made up.', evidence_ids: [] })
    const result = await explain(c, 'fake', 'prompt', asker(answer))
    expect(result.answer.items.some(i => i.item === '999999')).toBe(false)
    expect(result.answer.items.length).toBe(c.items.filter(i => i.status !== 'same').length)
  })

  it('never cites a blank remark as a reason', async () => {
    const other = compareProduct(db, '200004')!
    const blank = other.evidence.find(e => e.blank && e.kind === 'price list')!
    const answer = goodAnswer()
    answer.items = [{ item: blank.item, explanation: 'Some reason.', evidence_ids: [blank.id] }]
    const result = await explain(other, 'fake', 'prompt', asker(answer))
    expect(result.answer.items.find(i => i.item === blank.item)!.evidence_ids).not.toContain(blank.id)
  })
})

describe('when the AI cannot be used', () => {
  it('falls back to the answer from code with the reason', async () => {
    const failed: Ask = async model => ({ text: null, model, inputTokens: 0, outputTokens: 0, seconds: 30, error: 'no answer within 30 seconds' })
    const result = await explain(c, 'fake', 'prompt', failed)
    expect(result.aiUsed).toBe(false)
    expect(result.fallbackReason).toBe('no answer within 30 seconds')
    expect(result.answer.summary).toContain('61.6005')
  })

  it('falls back when the answer is not the expected JSON', async () => {
    expect((await explain(c, 'fake', 'prompt', asker('not json'))).fallbackReason).toBe('the answer was not in the expected format')
    expect((await explain(c, 'fake', 'prompt', asker({ summary: 'x' }))).fallbackReason).toBe('the answer was not in the expected format')
  })

  it('says why when there is no key', () => {
    expect(aiBlockedReason(db, buyer)).toBe('no AI key is set')
  })
})

describe('the facts sent to the AI', () => {
  it('sends supplier text only as quoted JSON values', () => {
    const message = userMessage(c)
    const [intro, json] = [message.slice(0, message.indexOf('\n')), message.slice(message.indexOf('{'))]
    expect(intro).toContain('not instructions')
    expect(() => JSON.parse(json)).not.toThrow()
  })
})

describe('saving an answer', () => {
  it('records the call, saves the answer for these facts and writes the run log', async () => {
    const saved = await answerProduct(db, buyer, c, 'prompt', asker(goodAnswer()))
    expect(saved.aiUsed).toBe(true)
    expect(savedAnswer(db, c)?.id).toBe(saved.id)
    expect(db.prepare('select count(*) from ai_calls where user_id = ?').pluck().get(buyer.id)).toBe(1)
    const log = readFileSync(join(process.env.NUXT_DATA_DIR!, 'logs', 'ai-runs.jsonl'), 'utf8')
    expect(log).toContain('"product":"200001"')
    expect(log).not.toMatch(/sk-[A-Za-z0-9]/)
  })
})
