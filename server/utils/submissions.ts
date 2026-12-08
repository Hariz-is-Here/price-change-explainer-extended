import { Decimal } from '../legacy/common'
import { supplierCosts } from '../legacy/costing'
import type { SubmissionInput } from '../../shared/validation'
import { audit } from './audit'
import type { SessionUser } from './auth'
import { loadPriceBook } from './compare'
import type { Db } from './db'
import { getSetting } from './settings'

export const TIME_ZONE = 'Asia/Kuala_Lumpur'

const VAGUE_REASONS = [
  'price up', 'price increase', 'increase', 'revised', 'revision', 'as discussed', 'see email', 'see attached',
  'annual increase', 'annual increment', 'annual review', 'cost up', 'adjustment', 'price adjustment', 'new price', 'na', 'n/a', '-',
]
const INSTRUCTION_WORDS = /\b(ignore|disregard|instruction|system prompt|you must|you are now|assistant|override|pretend)\b/i

export class SubmissionError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message)
  }
}

export function todayInMalaysia(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function suppliedItems(db: Db, vendorId: string): { material: string, description: string }[] {
  return db.prepare(`select distinct m.material, m.description from materials m
    where m.material in (select material from price_conditions where vendor_id = ? and valid_to >= ?)
       or m.material in (select material from price_history where vendor_id = ?)
    order by m.material`).all(vendorId, todayInMalaysia(), vendorId) as { material: string, description: string }[]
}

export interface CurrentPrice {
  price: string
  currency: string
  per: string
  source: string
}

export function currentPrice(db: Db, vendorId: string, material: string, day: string): CurrentPrice | null {
  const approved = db.prepare(`select price, currency, per, id from submissions
    where vendor_id = ? and material = ? and status = 'approved' and effective_date <= ?
    order by effective_date desc, id desc limit 1`).get(vendorId, material, day) as Record<string, string | number> | undefined
  const book = loadPriceBook(db, true)
  const cost = supplierCosts(material, day, book, []).find(c => c.vendor === vendorId)
  if (cost) return { price: cost.price.toString(), currency: cost.currency, per: cost.per.toString(), source: cost.basis === 'submission' ? `submission ${cost.ref}` : cost.basis }
  if (approved) return { price: String(approved.price), currency: String(approved.currency), per: String(approved.per), source: `submission ${approved.id}` }
  const history = db.prepare(`select price, currency, per from price_history where vendor_id = ? and material = ? and price <> '' and pending = 0 and effective_date <= ?
    order by effective_date desc limit 1`).get(vendorId, material, day) as Record<string, string> | undefined
  if (history) return { price: history.price!, currency: history.currency!, per: history.per || '1', source: 'price list' }
  return null
}

export function reasonFlags(reason: string): string[] {
  const flags: string[] = []
  const plain = reason.trim().toLowerCase().replace(/[.!?]+$/, '')
  if (plain.length < 15 || VAGUE_REASONS.includes(plain)) flags.push('vague reason')
  if (INSTRUCTION_WORDS.test(reason)) flags.push('reason reads like an instruction')
  return flags
}

export function createSubmission(db: Db, user: SessionUser, input: SubmissionInput, requestId?: string, now = new Date()): number {
  if (user.role !== 'supplier' || !user.vendorId) throw new SubmissionError('Only a supplier account can submit prices', 403)
  const items = suppliedItems(db, user.vendorId)
  if (!items.some(i => i.material === input.material)) throw new SubmissionError('You can only submit prices for the items you supply', 403)
  const today = todayInMalaysia(now)
  if (input.effectiveDate < today) throw new SubmissionError('The effective date cannot be in the past')
  const latest = `${Number(today.slice(0, 4)) + 2}${today.slice(4)}`
  if (input.effectiveDate > latest) throw new SubmissionError('The effective date must be within the next two years')

  const vendor = db.prepare('select in_sap from vendors where vendor_id = ?').get(user.vendorId) as { in_sap: number } | undefined
  const previous = currentPrice(db, user.vendorId, input.material, input.effectiveDate)
  const flags = reasonFlags(input.reason)
  let changePct: string | null = null
  if (!vendor || vendor.in_sap !== 1) flags.push('supplier not in SAP')
  if (!previous) {
    flags.push('no earlier price')
  }
  else if (previous.currency !== input.currency) {
    flags.push(`currency changed from ${previous.currency}`)
  }
  else {
    const oldUnit = new Decimal(previous.price).dividedBy(previous.per)
    const newUnit = new Decimal(input.price).dividedBy(input.per)
    const pct = newUnit.minus(oldUnit).dividedBy(oldUnit).times(100)
    changePct = pct.toFixed(2)
    const limit = new Decimal(getSetting('priceChangeFlagPct') || '30')
    if (pct.abs().greaterThan(limit)) flags.push(`change above ${limit}%`)
  }

  let id: number
  try {
    id = Number(db.prepare(`insert into submissions (vendor_id, material, price, currency, per, effective_date, reason, status,
      previous_price, previous_currency, previous_per, change_pct, flags, submitted_by, submitted_at)
      values (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)`).run(
      user.vendorId, input.material, new Decimal(input.price).toString(), input.currency, input.per, input.effectiveDate, input.reason,
      previous?.price ?? null, previous?.currency ?? null, previous?.per ?? null, changePct, JSON.stringify(flags), user.id, now.toISOString(),
    ).lastInsertRowid)
  }
  catch (error) {
    if (String((error as Error).message).includes('UNIQUE')) {
      throw new SubmissionError('You already have a pending or approved price for this item from this date. Wait for the decision, or choose another date.', 409)
    }
    throw error
  }
  audit(db, {
    userId: user.id, userEmail: user.email, action: 'submission.create', entity: 'submission', entityId: id,
    oldValue: previous, newValue: { material: input.material, price: input.price, currency: input.currency, per: input.per, effectiveDate: input.effectiveDate, flags },
    reason: input.reason, requestId,
  })
  db.prepare(`insert into outbox (at, to_role, subject, body) values (?, 'item_manager', ?, ?)`).run(
    now.toISOString(), `New price from supplier ${user.vendorId} for item ${input.material}`,
    `Submission ${id} waits for your decision${flags.length ? ` (flags: ${flags.join(', ')})` : ''}.`)
  return id
}

export function decideSubmission(db: Db, user: SessionUser, id: number, decision: 'approve' | 'reject', note: string, requestId?: string, now = new Date()): void {
  if (user.role !== 'item_manager') throw new SubmissionError('Only an item manager can approve or reject', 403)
  const row = db.prepare('select * from submissions where id = ?').get(id) as Record<string, string | number | null> | undefined
  if (!row) throw new SubmissionError('Submission not found', 404)
  if (row.status !== 'pending') throw new SubmissionError(`This submission is already ${row.status}`, 409)
  const status = decision === 'approve' ? 'approved' : 'rejected'
  const changed = db.prepare(`update submissions set status = ?, decided_by = ?, decided_at = ?, decision_note = ? where id = ? and status = 'pending'`)
    .run(status, user.id, now.toISOString(), note || null, id)
  if (changed.changes !== 1) throw new SubmissionError('This submission was decided by someone else just now', 409)
  audit(db, {
    userId: user.id, userEmail: user.email, action: `submission.${decision}`, entity: 'submission', entityId: id,
    oldValue: { status: 'pending' }, newValue: { status }, reason: note || null, requestId,
  })
  if (status === 'approved') {
    audit(db, {
      userId: user.id, userEmail: user.email, action: 'price.change', entity: 'price', entityId: `${row.vendor_id}/${row.material}`,
      oldValue: row.previous_price ? { price: row.previous_price, currency: row.previous_currency, per: row.previous_per } : null,
      newValue: { price: row.price, currency: row.currency, per: row.per, effectiveDate: row.effective_date, submission: id },
      reason: String(row.reason), requestId,
    })
  }
  db.prepare('insert into outbox (at, to_user_id, subject, body) values (?, ?, ?, ?)').run(
    now.toISOString(), row.submitted_by, `Your price for item ${row.material} was ${status}`,
    status === 'approved' ? `It takes effect on ${row.effective_date}.` : `Reason: ${note}`)
}
