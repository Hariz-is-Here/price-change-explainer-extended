import { Decimal } from '../legacy/common'
import {
  HOME_CURRENCY, lineValue, rateOn, sapUnitCost, supplierCosts, unitCostMatches,
  type ApprovedPrice, type CostingProblem, type HistoryPrice, type PriceBook, type SupplierCost,
} from '../legacy/costing'
import type { Db } from './db'

export interface Evidence {
  id: string
  kind: 'submission' | 'price list' | 'next year'
  item: string
  vendor: string
  supplier: string
  date: string
  price: string
  currency: string
  per: string
  text: string
  blank: boolean
  submissionId?: number
  submittedAt?: string
  approvedAt?: string | null
  approvedBy?: string | null
  file?: string
  sheet?: string
  row?: number
  pending?: boolean
}

export interface SupplierLine {
  vendor: string
  name: string
  inSap: boolean
  basis: SupplierCost['basis']
  price: string
  currency: string
  per: string
  myrPerUnit: string
  sapPrice: string | null
  lastYearPrice: string | null
  lastYearCurrency: string | null
  lastYearPer: string | null
  changedSinceLastYear: boolean
  changedSinceSap: boolean
  reasonStatus: 'same' | 'reason given' | 'no reason recorded' | 'unexplained'
  evidence: string[]
  upcoming: string[]
  waiting: { id: number, price: string, currency: string, per: number, effective: string }[]
}

export interface ItemLine {
  item: string
  description: string
  qty: string
  lastYear: { unitCost: string, value: string } | null
  sap: { unitCost: string, value: string, rebuilt: string | null, reproduced: boolean } | null
  recost: { unitCost: string, value: string } | null
  changeVsSap: string
  changeVsLastYear: string
  shareOfChangePct: string | null
  status: 'up' | 'down' | 'same' | 'new' | 'removed'
  priceEffect: string
  exchangeEffect: string
  otherEffect: string
  suppliers: SupplierLine[]
  notes: string[]
}

export interface ProductComparison {
  product: string
  description: string
  asOf: string
  sapCostingDate: string
  lastYearDate: string | null
  lastYearTotal: string | null
  sapTotal: string
  recostTotal: string
  changeVsSap: string
  changeVsLastYear: string | null
  changeVsLastYearPct: string | null
  reproduced: { matched: number, checked: number }
  approvedUsed: number
  waitingApproval: number
  rates: { currency: string, lastYear: string | null, now: string | null }[]
  items: ItemLine[]
  evidence: Evidence[]
  problems: string[]
}

function d(value: string | null | undefined): Decimal {
  return new Decimal(value || 0)
}

function money(value: Decimal, places = 4): string {
  return value.toDecimalPlaces(places, Decimal.ROUND_HALF_UP).toFixed(places)
}

export function loadPriceBook(db: Db, withApproved = true): PriceBook {
  const conditions = (db.prepare('select vendor_id, material, price, currency, per, valid_from, valid_to from price_conditions').all() as Record<string, string>[])
    .map(r => ({ vendor: r.vendor_id!, material: r.material!, price: d(r.price), currency: r.currency!, per: d(r.per), validFrom: r.valid_from!, validTo: r.valid_to! }))
  const history: HistoryPrice[] = (db.prepare(`select id, material, vendor_id, effective_date, price, currency, per, pending
    from price_history where price <> ''`).all() as Record<string, string | number>[])
    .map(r => ({
      id: Number(r.id), material: String(r.material), vendor: String(r.vendor_id), effective: String(r.effective_date),
      price: d(String(r.price)), currency: String(r.currency), per: r.per ? d(String(r.per)) : null, pending: Number(r.pending) === 1,
    }))
  const approved: ApprovedPrice[] = withApproved
    ? (db.prepare(`select id, material, vendor_id, effective_date, price, currency, per from submissions where status = 'approved'`)
        .all() as Record<string, string | number>[])
        .map(r => ({ id: Number(r.id), material: String(r.material), vendor: String(r.vendor_id), effective: String(r.effective_date), price: d(String(r.price)), currency: String(r.currency), per: d(String(r.per)) }))
    : []
  const rates = (db.prepare('select currency, valid_from, rate from fx_rates').all() as Record<string, string>[])
    .map(r => ({ currency: r.currency!, validFrom: r.valid_from!, rate: d(r.rate) }))
  return { conditions, history, approved, rates }
}

function perUnit(price: string | null, per: string | null): Decimal | null {
  if (price === null || price === '') return null
  return d(price).dividedBy(per ? d(per) : 1)
}

export function sapCostingDate(db: Db): string | null {
  return (db.prepare('select max(costing_date) from costed_lines').pluck().get() as string | null) ?? null
}

export function compareProduct(db: Db, product: string, asOfInput?: string): ProductComparison | null {
  const sapLines = db.prepare(`select c.position, c.item, c.quantity, c.unit_cost, c.line_value, c.costing_date, m.description
    from costed_lines c left join materials m on m.material = c.item where c.product = ? order by c.position`).all(product) as Record<string, string>[]
  if (!sapLines.length) return null
  const sapDate = sapLines[0]!.costing_date!
  const asOf = asOfInput && asOfInput > sapDate ? asOfInput : sapDate
  const productRow = db.prepare('select description from materials where material = ?').get(product) as { description: string } | undefined
  const oldProduct = db.prepare('select * from old_bom_products where product = ?').get(product) as Record<string, string> | undefined
  const oldLines = db.prepare('select * from old_bom_lines where product = ?').all(product) as Record<string, string>[]
  const oldPrices = db.prepare('select * from old_bom_prices where product = ?').all(product) as Record<string, string>[]
  const oldFx: Record<string, string> = oldProduct ? JSON.parse(oldProduct.fx_rates || '{}') : {}
  const vendors = new Map((db.prepare('select vendor_id, name, in_sap from vendors').all() as Record<string, string | number>[])
    .map(v => [String(v.vendor_id), { name: String(v.name), inSap: Number(v.in_sap) === 1 }]))

  const book = loadPriceBook(db, true)
  const baseBook = { ...book, approved: [] }
  const problems: CostingProblem[] = []
  const evidence: Evidence[] = []
  const nextId = () => `E${evidence.length + 1}`
  const lastYearDate = oldProduct?.costing_date ?? null

  const submissions = db.prepare(`select s.*, u.name as approver from submissions s left join users u on u.id = s.decided_by
    where s.material = ? and s.status in ('approved', 'pending') order by s.effective_date, s.id`)
  const history = db.prepare(`select * from price_history where material = ? and vendor_id = ? order by effective_date, id`)

  const items: ItemLine[] = []
  const seenItems = new Set<string>()
  let matched = 0
  let approvedUsed = 0
  let waitingApproval = 0

  for (const line of sapLines) {
    const item = line.item!
    seenItems.add(item)
    const qty = d(line.quantity)
    const old = oldLines.find(l => l.item === item)
    const baseCosts = supplierCosts(item, sapDate, baseBook, [])
    const rebuilt = baseCosts.length ? baseCosts.reduce((s, c) => s.plus(c.myrPerUnit), new Decimal(0)).dividedBy(baseCosts.length) : null
    const reproduced = unitCostMatches(rebuilt, d(line.unit_cost))
    if (reproduced) matched++
    const costs = supplierCosts(item, asOf, book, problems)
    const unitCost = sapUnitCost(costs)
    const value = unitCost ? lineValue(qty, unitCost) : new Decimal(0)
    const oldValue = old ? d(old.line_cost) : null
    const changeVsLastYear = oldValue ? value.minus(oldValue) : value

    const itemSubmissions = submissions.all(item) as Record<string, string | number | null>[]
    const suppliers: SupplierLine[] = []
    const notes: string[] = []
    let priceEffect = new Decimal(0)
    let exchangeEffect = new Decimal(0)
    const oldSuppliers = oldPrices.filter(p => p.item === item)

    for (const cost of costs) {
      const vendor = vendors.get(cost.vendor)
      const base = baseCosts.find(c => c.vendor === cost.vendor)
      const oldPrice = oldSuppliers.find(p => p.vendor_id === cost.vendor) ?? null
      const nowUnit = cost.price.dividedBy(cost.per)
      const sapUnit = base ? base.price.dividedBy(base.per) : null
      const oldUnit = oldPrice ? perUnit(oldPrice.price!, oldPrice.per!) : null
      const sameCurrency = oldPrice ? oldPrice.currency === cost.currency : false
      const changedSinceLastYear = !oldUnit || !sameCurrency || !oldUnit.equals(nowUnit)
      const changedSinceSap = !sapUnit || !sapUnit.equals(nowUnit) || (base?.currency !== cost.currency)

      if (oldUnit && sameCurrency && costs.length === oldSuppliers.length) {
        const oldRate = cost.currency === HOME_CURRENCY ? new Decimal(1) : d(oldFx[cost.currency] ?? null)
        if (!oldRate.isZero()) {
          priceEffect = priceEffect.plus(nowUnit.minus(oldUnit).times(oldRate).times(qty).dividedBy(costs.length))
          exchangeEffect = exchangeEffect.plus(nowUnit.times(cost.rate.minus(oldRate)).times(qty).dividedBy(costs.length))
        }
      }

      const ids: string[] = []
      const upcoming: string[] = []
      const rows = history.all(item, cost.vendor) as Record<string, string | number>[]
      for (const row of rows) {
        const effective = String(row.effective_date)
        if (lastYearDate && effective <= lastYearDate) continue
        const future = effective > asOf
        const id = nextId()
        evidence.push({
          id, kind: future ? 'next year' : 'price list', item, vendor: cost.vendor, supplier: vendor?.name ?? String(row.vendor_name),
          date: effective, price: String(row.price), currency: String(row.currency), per: String(row.per || '1'),
          text: String(row.remark ?? ''), blank: !String(row.remark ?? '').trim(),
          file: String(row.source_file), sheet: String(row.source_sheet), row: Number(row.source_row), pending: Number(row.pending) === 1,
        })
        if (future) upcoming.push(id)
        else ids.push(id)
      }

      const waiting: SupplierLine['waiting'] = []
      for (const s of itemSubmissions.filter(x => x.vendor_id === cost.vendor)) {
        const pending = s.status === 'pending'
        if (pending) {
          waiting.push({ id: Number(s.id), price: String(s.price), currency: String(s.currency), per: Number(s.per), effective: String(s.effective_date) })
          waitingApproval++
        }
        const later = pending || String(s.effective_date) > asOf
        const id = nextId()
        evidence.push({
          id, kind: 'submission', item, vendor: cost.vendor, supplier: vendor?.name ?? cost.vendor, date: String(s.effective_date),
          price: String(s.price), currency: String(s.currency), per: String(s.per), text: String(s.reason), blank: !String(s.reason).trim(),
          submissionId: Number(s.id), submittedAt: String(s.submitted_at), approvedAt: s.decided_at ? String(s.decided_at) : null,
          approvedBy: s.approver ? String(s.approver) : null, pending,
        })
        if (later) {
          upcoming.push(id)
          continue
        }
        ids.push(id)
        if (cost.basis === 'submission' && cost.ref === Number(s.id)) approvedUsed++
      }

      const changed = changedSinceLastYear || changedSinceSap
      const reasons = ids.filter((id) => {
        const row = evidence.find(e => e.id === id)!
        return !row.blank && !row.pending
      })
      const reasonStatus: SupplierLine['reasonStatus'] = !changed ? 'same' : reasons.length ? 'reason given' : ids.length ? 'no reason recorded' : 'unexplained'
      if (vendor && !vendor.inSap) notes.push(`${vendor.name} is not in SAP's vendor list`)

      suppliers.push({
        vendor: cost.vendor, name: vendor?.name ?? cost.vendor, inSap: vendor?.inSap ?? false, basis: cost.basis,
        price: cost.price.toString(), currency: cost.currency, per: cost.per.toString(), myrPerUnit: money(cost.myrPerUnit, 5),
        sapPrice: base ? base.price.toString() : null,
        lastYearPrice: oldPrice?.price ?? null, lastYearCurrency: oldPrice?.currency ?? null, lastYearPer: oldPrice?.per ?? null,
        changedSinceLastYear, changedSinceSap, reasonStatus, evidence: ids, upcoming, waiting,
      })
    }
    for (const old of oldSuppliers) {
      if (!costs.some(c => c.vendor === old.vendor_id)) notes.push(`${old.vendor_name} supplied this item last year but is not costed now`)
    }
    if (!reproduced) notes.push(`SAP's unit cost ${line.unit_cost} could not be rebuilt from the files`)

    const status: ItemLine['status'] = !old ? 'new' : changeVsLastYear.isZero() ? 'same' : changeVsLastYear.greaterThan(0) ? 'up' : 'down'
    items.push({
      item, description: line.description ?? old?.description ?? '', qty: qty.toString(),
      lastYear: old ? { unitCost: old.unit_cost!, value: old.line_cost! } : null,
      sap: { unitCost: line.unit_cost!, value: line.line_value!, rebuilt: rebuilt ? money(rebuilt, 5) : null, reproduced },
      recost: unitCost ? { unitCost: unitCost.toFixed(5), value: money(value) } : null,
      changeVsSap: money(value.minus(d(line.line_value))),
      changeVsLastYear: money(changeVsLastYear),
      shareOfChangePct: null,
      status,
      priceEffect: money(priceEffect),
      exchangeEffect: money(exchangeEffect),
      otherEffect: money(changeVsLastYear.minus(priceEffect).minus(exchangeEffect)),
      suppliers,
      notes,
    })
  }
  for (const old of oldLines) {
    if (seenItems.has(old.item!)) continue
    items.push({
      item: old.item!, description: old.description ?? '', qty: old.quantity!, lastYear: { unitCost: old.unit_cost!, value: old.line_cost! },
      sap: null, recost: null, changeVsSap: '0.0000', changeVsLastYear: money(d(old.line_cost).negated()), shareOfChangePct: null,
      status: 'removed', priceEffect: '0.0000', exchangeEffect: '0.0000', otherEffect: money(d(old.line_cost).negated()), suppliers: [],
      notes: ['in last year\'s BOM but not in SAP\'s BOM now'],
    })
  }

  const recostTotal = items.reduce((s, i) => s.plus(d(i.recost?.value)), new Decimal(0))
  const sapTotal = sapLines.reduce((s, l) => s.plus(d(l.line_value)), new Decimal(0))
  const lastYearTotal = oldProduct ? d(oldProduct.material_cost) : null
  const change = lastYearTotal ? recostTotal.minus(lastYearTotal) : null
  for (const item of items) {
    if (change && !change.isZero()) item.shareOfChangePct = d(item.changeVsLastYear).dividedBy(change).times(100).toFixed(1)
  }
  const currencies = [...new Set(items.flatMap(i => i.suppliers.map(s => s.currency)).filter(c => c !== HOME_CURRENCY))].sort()
  const seenProblems = new Set(problems.map(p => `item ${p.material}${p.vendor ? `, vendor ${p.vendor}` : ''}: ${p.message}`))

  return {
    product,
    description: productRow?.description ?? oldProduct?.description ?? '',
    asOf,
    sapCostingDate: sapDate,
    lastYearDate,
    lastYearTotal: lastYearTotal ? money(lastYearTotal) : null,
    sapTotal: money(sapTotal),
    recostTotal: money(recostTotal),
    changeVsSap: money(recostTotal.minus(sapTotal)),
    changeVsLastYear: change ? money(change) : null,
    changeVsLastYearPct: change && lastYearTotal && !lastYearTotal.isZero() ? change.dividedBy(lastYearTotal).times(100).toFixed(2) : null,
    reproduced: { matched, checked: sapLines.length },
    approvedUsed,
    waitingApproval,
    rates: currencies.map(currency => ({ currency, lastYear: oldFx[currency] ?? null, now: rateOn(book.rates, currency, asOf)?.toString() ?? null })),
    items,
    evidence,
    problems: [...seenProblems],
  }
}
