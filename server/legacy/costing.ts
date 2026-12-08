import { Decimal } from './common'
import { validOn } from './sap-reports'

export const HOME_CURRENCY = 'MYR'
export const SAP_ROUNDING = new Decimal('0.005')
export const UNIT_TOLERANCE = new Decimal('0.000006')

export interface Rate {
  currency: string
  validFrom: string
  rate: Decimal
}

export interface Condition {
  vendor: string
  material: string
  price: Decimal
  currency: string
  per: Decimal
  validFrom: string
  validTo: string
}

export interface HistoryPrice {
  id: number
  material: string
  vendor: string
  effective: string
  price: Decimal
  currency: string
  per: Decimal | null
  pending: boolean
}

export interface ApprovedPrice {
  id: number
  material: string
  vendor: string
  effective: string
  price: Decimal
  currency: string
  per: Decimal
}

export type Basis = 'submission' | 'price list' | 'SAP'

export interface SupplierCost {
  vendor: string
  price: Decimal
  currency: string
  per: Decimal
  rate: Decimal
  rateDate: string | null
  myrPerUnit: Decimal
  basis: Basis
  ref: number | null
  validFrom: string
}

export interface CostingProblem {
  material: string
  vendor?: string
  message: string
}

export interface PriceBook {
  conditions: Condition[]
  history: HistoryPrice[]
  approved: ApprovedPrice[]
  rates: Rate[]
}

export function rateRow(rates: Rate[], currency: string, day: string): Rate | null {
  let best: Rate | null = null
  for (const r of rates) {
    if (r.currency === currency && r.validFrom <= day && (!best || r.validFrom > best.validFrom)) best = r
  }
  return best
}

export function rateOn(rates: Rate[], currency: string, day: string): Decimal | null {
  if (currency === HOME_CURRENCY) return new Decimal(1)
  return rateRow(rates, currency, day)?.rate ?? null
}

function latest<T extends { effective: string }>(rows: T[], day: string): T | null {
  let best: T | null = null
  for (const row of rows) {
    if (row.effective <= day && (!best || row.effective > best.effective)) best = row
  }
  return best
}

export function agreesWithSap(entry: HistoryPrice, condition: Condition): boolean {
  if (entry.currency && entry.currency !== condition.currency) return false
  const per = entry.per ?? condition.per
  return entry.price.dividedBy(per).minus(condition.price.dividedBy(condition.per)).abs()
    .lessThanOrEqualTo(SAP_ROUNDING.dividedBy(condition.per))
}

export function supplierCosts(material: string, day: string, book: PriceBook, problems: CostingProblem[]): SupplierCost[] {
  const costs: SupplierCost[] = []
  for (const condition of book.conditions) {
    if (condition.material !== material || !validOn(condition, day)) continue
    const vendor = condition.vendor
    const submission = latest(book.approved.filter(a => a.material === material && a.vendor === vendor), day)
    const entry = latest(book.history.filter(h => h.material === material && h.vendor === vendor && !h.pending), day)
    let chosen: Omit<SupplierCost, 'rate' | 'rateDate' | 'myrPerUnit'>
    if (submission && submission.effective >= condition.validFrom) {
      chosen = { vendor, price: submission.price, currency: submission.currency, per: submission.per, basis: 'submission', ref: submission.id, validFrom: submission.effective }
    }
    else if (entry && agreesWithSap(entry, condition)) {
      chosen = { vendor, price: entry.price, currency: entry.currency || condition.currency, per: entry.per ?? condition.per, basis: 'price list', ref: entry.id, validFrom: entry.effective }
    }
    else {
      if (!entry) problems.push({ material, vendor, message: `no confirmed price in the price list on ${day}; SAP's rounded price ${condition.price} used` })
      else problems.push({ material, vendor, message: `SAP's ${condition.price} ${condition.currency} used; the price list says ${entry.price} ${entry.currency}` })
      chosen = { vendor, price: condition.price, currency: condition.currency, per: condition.per, basis: 'SAP', ref: null, validFrom: condition.validFrom }
    }
    const rate = rateOn(book.rates, chosen.currency, day)
    if (!rate) {
      problems.push({ material, vendor, message: `no ${chosen.currency} exchange rate on or before ${day}` })
      continue
    }
    const row = chosen.currency === HOME_CURRENCY ? null : rateRow(book.rates, chosen.currency, day)
    costs.push({ ...chosen, rate, rateDate: row?.validFrom ?? null, myrPerUnit: chosen.price.dividedBy(chosen.per).times(rate) })
  }
  return costs
}

export function averageCost(costs: SupplierCost[]): Decimal | null {
  if (!costs.length) return null
  return costs.reduce((sum, c) => sum.plus(c.myrPerUnit), new Decimal(0)).dividedBy(costs.length)
}

export function sapUnitCost(costs: SupplierCost[]): Decimal | null {
  const average = averageCost(costs)
  return average ? average.toDecimalPlaces(5, Decimal.ROUND_HALF_UP) : null
}

export function lineValue(qty: Decimal, unitCost: Decimal): Decimal {
  return qty.times(unitCost).toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
}

export function unitCostMatches(rebuilt: Decimal | null, sap: Decimal): boolean {
  return rebuilt !== null && rebuilt.minus(sap).abs().lessThanOrEqualTo(UNIT_TOLERANCE)
}
