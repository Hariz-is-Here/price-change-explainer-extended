import { join } from 'node:path'
import { loadLegacyFiles } from '../legacy/load'
import { normaliseName, SupplierMatcher } from '../legacy/matching'
import { audit } from './audit'
import type { Db } from './db'
import { getSetting } from './settings'

export interface ImportFolders {
  exportsDir: string
  companyFilesDir: string
}

export function sampleFolders(): ImportFolders {
  const base = process.env.NUXT_SAMPLE_DIR || join(process.cwd(), 'sample_data')
  return { exportsDir: join(base, 'exports'), companyFilesDir: join(base, 'company_files') }
}

export function configuredFolders(): ImportFolders | null {
  if (getSetting('useSampleData') === 'true') return sampleFolders()
  const exportsDir = getSetting('exportsDir')
  const companyFilesDir = getSetting('companyFilesDir')
  return exportsDir && companyFilesDir ? { exportsDir, companyFilesDir } : null
}

export function newVendorId(name: string): string {
  return `NOSAP-${normaliseName(name).replace(/ /g, '-')}`
}

export interface ImportSummary {
  runId: number
  status: 'done' | 'done with errors'
  files: number
  vendors: number
  materials: number
  bomLines: number
  priceRows: number
  unitCostsRebuilt: number
  unitCostsChecked: number
  issues: number
  errors: number
}

export function runImport(db: Db, folders: ImportFolders, user?: { id: number, email: string } | null, requestId?: string): ImportSummary {
  const started = new Date().toISOString()
  const runId = Number(db.prepare(`insert into import_runs (started_at, started_by, status) values (?, ?, 'running')`)
    .run(started, user?.id ?? null).lastInsertRowid)
  const data = loadLegacyFiles(folders.exportsDir, folders.companyFilesDir)

  const write = db.transaction(() => {
    const upsertVendor = db.prepare(`insert into vendors (vendor_id, name, country, city, currency, in_sap)
      values (?, ?, ?, ?, ?, ?)
      on conflict (vendor_id) do update set name = excluded.name, country = excluded.country,
        city = excluded.city, currency = excluded.currency, in_sap = excluded.in_sap`)
    for (const v of data.vendors) upsertVendor.run(v.vendor, v.name, v.country, v.city, v.currency, 1)
    const unknownNames = new Map<string, string>()
    for (const entry of data.priceEntries) {
      if (!entry.vendor) unknownNames.set(newVendorId(entry.supplierRaw), entry.supplierRaw)
    }
    for (const [id, name] of unknownNames) upsertVendor.run(id, name, null, null, null, 0)

    const upsertMaterial = db.prepare(`insert into materials (material, description, kind, material_group, unit)
      values (?, ?, ?, ?, ?)
      on conflict (material) do update set description = excluded.description, kind = excluded.kind,
        material_group = excluded.material_group, unit = excluded.unit`)
    for (const m of data.materials) upsertMaterial.run(m.material, m.description, m.materialType === 'ROH' ? 'item' : 'product', m.group, m.uom)

    for (const table of ['bom_lines', 'costed_lines', 'price_conditions', 'fx_rates', 'old_bom_products', 'old_bom_lines', 'old_bom_prices', 'price_history']) {
      db.prepare(`delete from ${table}`).run()
    }
    const bom = db.prepare('insert or replace into bom_lines (product, position, item, quantity, unit, valid_from) values (?, ?, ?, ?, ?, ?)')
    for (const l of data.bom) bom.run(l.product, l.itemNo, l.material, l.qty.toString(), l.uom, l.validFrom)

    const costed = db.prepare(`insert or replace into costed_lines (product, position, item, quantity, unit_cost, line_value, currency, costing_date, source_row)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const l of data.costed) {
      costed.run(l.product, l.itemNo, l.material, l.qty.toString(), l.unitCost.toString(), l.value.toString(), l.currency, data.costingDate, l.source.row)
    }

    const condition = db.prepare(`insert into price_conditions (vendor_id, material, price, currency, per, valid_from, valid_to, source_row)
      values (?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const c of data.conditions) {
      condition.run(c.vendor, c.material, c.price.toString(), c.currency, c.per.toString(), c.validFrom, c.validTo, c.source.row)
    }

    const rate = db.prepare('insert or replace into fx_rates (currency, valid_from, rate) values (?, ?, ?)')
    for (const r of data.rates) if (r.toCurrency === 'MYR') rate.run(r.fromCurrency, r.validFrom, r.rate.toString())

    const matcher = new SupplierMatcher(new Map(data.vendors.map(v => [v.vendor, v.name])))
    const product = db.prepare(`insert or replace into old_bom_products (product, description, costing_date, material_cost, fx_rates, source_file)
      values (?, ?, ?, ?, ?, ?)`)
    const line = db.prepare(`insert into old_bom_lines (product, item, description, quantity, unit_cost, line_cost, source_file, source_sheet, source_row)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    const oldPrice = db.prepare(`insert into old_bom_prices (product, item, vendor_id, vendor_name, currency, price, per, myr_per_unit, source_file, source_sheet, source_row)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const b of data.oldBoms) {
      if (!b.product || !b.totalMaterial) continue
      const fx = Object.fromEntries([...b.fx].map(([currency, r]) => [currency, r.rate.toString()]))
      product.run(b.product, b.description, b.costingDate, b.totalMaterial.toString(), JSON.stringify(fx), b.file)
      for (const item of b.items) {
        line.run(b.product, item.material, item.description, item.qty.toString(), item.unitCost.toString(), item.extCost.toString(),
          item.source.file, item.source.sheet, item.source.row)
        for (const s of item.suppliers) {
          const match = matcher.match(s.supplierRaw).vendor
          oldPrice.run(b.product, item.material, match, s.supplierRaw, s.currency, s.price.toString(), s.per.toString(),
            s.myrPerUnit.toString(), s.source.file, s.source.sheet, s.source.row)
        }
      }
    }

    const history = db.prepare(`insert into price_history (material, match_method, vendor_id, vendor_name, effective_date, price, currency, per, remark, pending, source_file, source_sheet, source_row)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const e of data.priceEntries) {
      history.run(e.material, e.match.method, e.vendor ?? newVendorId(e.supplierRaw), e.supplierRaw, e.effective,
        e.price?.toString() ?? '', e.currency ?? '', e.per?.toString() ?? '', e.remark ?? '', e.yellow || e.price === null ? 1 : 0,
        e.source.file, e.source.sheet, e.source.row)
    }

    const issue = db.prepare(`insert into import_issues (run_id, severity, code, message, source_file, source_row) values (?, ?, ?, ?, ?, ?)`)
    for (const i of data.issues) issue.run(runId, i.severity, i.check, i.message, i.source?.file ?? null, i.source?.row ?? null)
    for (const f of data.files) {
      if (f.status !== 'read') issue.run(runId, 'error', `file_${f.status}`, `${f.file}: ${f.status}${f.detail ? ` (${f.detail})` : ''}`, f.file, null)
    }
  })
  write()

  const errors = data.issues.filter(i => i.severity === 'error').length + data.files.filter(f => f.status !== 'read').length
  const summary: ImportSummary = {
    runId,
    status: errors ? 'done with errors' : 'done',
    files: data.files.filter(f => f.status === 'read').length,
    vendors: data.vendors.length,
    materials: data.materials.length,
    bomLines: data.bom.length,
    priceRows: data.priceEntries.length,
    unitCostsRebuilt: data.unitCostChecks.filter(c => c.matches).length,
    unitCostsChecked: data.unitCostChecks.length,
    issues: data.issues.length,
    errors,
  }
  db.prepare('update import_runs set finished_at = ?, status = ?, summary = ? where id = ?')
    .run(new Date().toISOString(), summary.status, JSON.stringify(summary), runId)
  audit(db, { userId: user?.id, userEmail: user?.email, action: 'import', entity: 'import_run', entityId: runId, newValue: summary, requestId })
  return summary
}
