import { beforeAll, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../server/utils/db'
import { compareProduct } from '../server/utils/compare'
import { runImport, sampleFolders } from '../server/utils/import'

let db: Db

beforeAll(() => {
  db = openDatabase(':memory:')
  runImport(db, sampleFolders())
})

function addApproved(vendor: string, material: string, price: string, currency: string, per: number, effective: string, reason: string): number {
  db.prepare(`insert or ignore into users (id, email, name, role, password_hash, created_at) values (1, 's@test', 'S', 'supplier', 'x', '2026-12-08')`).run()
  return Number(db.prepare(`insert into submissions (vendor_id, material, price, currency, per, effective_date, reason, status, submitted_by, submitted_at, decided_at)
    values (?, ?, ?, ?, ?, ?, ?, 'approved', 1, '2026-12-08T00:00:00Z', '2026-12-08T01:00:00Z')`)
    .run(vendor, material, price, currency, per, effective, reason).lastInsertRowid)
}

describe('import of the sample', () => {
  it('reads the sample files and rebuilds every SAP unit cost', () => {
    const summary = runImport(db, sampleFolders())
    expect(summary.errors).toBe(0)
    expect(summary.unitCostsChecked).toBeGreaterThan(40)
    expect(summary.unitCostsRebuilt).toBe(summary.unitCostsChecked)
  })

  it('can run again without doubling anything', () => {
    const before = db.prepare('select count(*) from price_history').pluck().get()
    runImport(db, sampleFolders())
    expect(db.prepare('select count(*) from price_history').pluck().get()).toBe(before)
  })

  it('keeps suppliers that SAP does not know, flagged', () => {
    const unknown = db.prepare('select count(*) from vendors where in_sap = 0').pluck().get() as number
    const flagged = db.prepare(`select count(*) from import_issues where code = 'unmatched_supplier' and run_id = (select max(id) from import_runs)`).pluck().get() as number
    expect(unknown).toBe(flagged)
  })
})

describe('re-costing', () => {
  it('reproduces SAP\'s cost when no submission is approved', () => {
    const c = compareProduct(db, '200001')!
    expect(c.reproduced.matched).toBe(c.reproduced.checked)
    expect(c.recostTotal).toBe(c.sapTotal)
    expect(c.changeVsSap).toBe('0.0000')
  })

  it('item changes add up to the product change since last year', () => {
    const c = compareProduct(db, '200001')!
    const sum = c.items.reduce((s, i) => s + Number(i.changeVsLastYear), 0)
    expect(sum).toBeCloseTo(Number(c.changeVsLastYear), 3)
  })

  it('uses an approved price from its effective date, and traces it to the submission', () => {
    const before = compareProduct(db, '200001', '2027-01-01')!
    const item = before.items.find(i => i.suppliers.length === 1)!
    const supplier = item.suppliers[0]!
    const newPrice = (Number(supplier.price) * 1.1).toFixed(4)
    const id = addApproved(supplier.vendor, item.item, newPrice, supplier.currency, Number(supplier.per), '2027-01-01', 'Resin price up 10%')

    const onSapDate = compareProduct(db, '200001')!
    expect(onSapDate.recostTotal).toBe(onSapDate.sapTotal)

    const after = compareProduct(db, '200001', '2027-01-01')!
    const changed = after.items.find(i => i.item === item.item)!
    expect(Number(after.recostTotal)).toBeGreaterThan(Number(before.recostTotal))
    expect(changed.suppliers[0]!.basis).toBe('submission')
    const evidence = after.evidence.find(e => e.submissionId === id)!
    expect(evidence.kind).toBe('submission')
    expect(evidence.text).toBe('Resin price up 10%')
    expect(changed.suppliers[0]!.evidence).toContain(evidence.id)
  })
})
