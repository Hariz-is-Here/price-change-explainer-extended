import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { decodeText, issue, type Issue } from './common'
import { averageCost, supplierCosts, unitCostMatches, type CostingProblem, type HistoryPrice, type PriceBook } from './costing'
import { SupplierMatcher, type SupplierMatch } from './matching'
import { readOldBom, type OldBom } from './old-bom'
import { isPending, readPriceList, type PriceEntry } from './price-lists'
import { checkFile, isExcelTempFile } from './safety'
import { readBom, readCostedBom, readPriceConditions, type BomLine, type CostedLine, type PriceCondition } from './sap-reports'
import { readFxRates, readMaterials, readVendors, type FxRate, type Material, type Vendor } from './se16'
import { readWorkbook } from './xlsx'

export const EXPORT_FILES = {
  bom: 'SAP_EXPORT_BOM.csv',
  costed: 'SAP_EXPORT_COSTED_BOM.csv',
  conditions: 'SAP_EXPORT_PRICE_CONDITIONS.csv',
  vendors: 'SE16_LFA1.txt',
  materials: 'SE16_MARA.txt',
  rates: 'SE16_TCURR.txt',
} as const

export interface FileRead {
  file: string
  kind: string
  status: 'read' | 'missing' | 'refused' | 'failed'
  detail: string
  lineCounts: Record<string, number>
}

export interface LegacyData {
  files: FileRead[]
  vendors: Vendor[]
  materials: Material[]
  rates: FxRate[]
  bom: BomLine[]
  costed: CostedLine[]
  costingDate: string | null
  conditions: PriceCondition[]
  oldBoms: OldBom[]
  priceEntries: (PriceEntry & { vendor: string | null, match: SupplierMatch })[]
  unitCostChecks: { product: string, material: string, sap: string, rebuilt: string | null, matches: boolean }[]
  issues: Issue[]
}

export function findFile(folder: string, name: string): string | null {
  if (!existsSync(folder) || !statSync(folder).isDirectory()) return null
  const found = readdirSync(folder).find(f => f.toLowerCase() === name.toLowerCase())
  return found ? join(folder, found) : null
}

export function findFolder(folder: string, name: string): string | null {
  const path = findFile(folder, name)
  return path && statSync(path).isDirectory() ? path : null
}

export function priceBook(data: LegacyData): PriceBook {
  const history: HistoryPrice[] = data.priceEntries
    .filter(e => e.vendor && e.price !== null)
    .map((e, index) => ({
      id: index + 1,
      material: e.material,
      vendor: e.vendor!,
      effective: e.effective,
      price: e.price!,
      currency: e.currency ?? '',
      per: e.per,
      pending: isPending(e),
    }))
  return {
    conditions: data.conditions,
    history,
    approved: [],
    rates: data.rates.filter(r => r.toCurrency === 'MYR').map(r => ({ currency: r.fromCurrency, validFrom: r.validFrom, rate: r.rate })),
  }
}

export function loadLegacyFiles(exportsDir: string, companyDir: string): LegacyData {
  const data: LegacyData = {
    files: [], vendors: [], materials: [], rates: [], bom: [], costed: [], costingDate: null,
    conditions: [], oldBoms: [], priceEntries: [], unitCostChecks: [], issues: [],
  }

  function readSafely<T>(path: string, kind: string, reader: (file: string, bytes: Buffer) => T & { lineCounts?: Record<string, number> }): T | null {
    const file = path.split(/[\\/]/).pop()!
    const reason = checkFile(path)
    if (reason) {
      data.files.push({ file, kind, status: 'refused', detail: reason, lineCounts: {} })
      data.issues.push(issue('error', 'file_refused', `${file}: ${reason}`))
      return null
    }
    try {
      const result = reader(file, readFileSync(path))
      data.files.push({ file, kind, status: 'read', detail: '', lineCounts: result.lineCounts ?? {} })
      return result
    }
    catch (error) {
      data.files.push({ file, kind, status: 'failed', detail: (error as Error).message, lineCounts: {} })
      data.issues.push(issue('error', 'file_failed', `${file}: could not be read (${(error as Error).message})`))
      return null
    }
  }

  function exportFile<T>(name: string, kind: string, reader: (file: string, text: string) => T & { lineCounts?: Record<string, number> }): T | null {
    const path = findFile(exportsDir, name)
    if (!path) {
      data.files.push({ file: name, kind, status: 'missing', detail: '', lineCounts: {} })
      data.issues.push(issue('error', 'file_missing', `${name} is not in the export folder`))
      return null
    }
    return readSafely(path, kind, (file, bytes) => reader(file, decodeText(bytes)))
  }

  if (!existsSync(exportsDir)) {
    data.issues.push(issue('error', 'folder_missing', `export folder not found: ${exportsDir}`))
  }

  const vendors = exportFile(EXPORT_FILES.vendors, 'SAP vendors', (f, t) => {
    const r = readVendors(f, t)
    data.issues.push(...r.table.issues)
    return { ...r, lineCounts: r.table.lineCounts }
  })
  data.vendors = vendors?.vendors ?? []
  const materials = exportFile(EXPORT_FILES.materials, 'SAP materials', (f, t) => {
    const r = readMaterials(f, t)
    data.issues.push(...r.table.issues)
    return { ...r, lineCounts: r.table.lineCounts }
  })
  data.materials = materials?.materials ?? []
  const rates = exportFile(EXPORT_FILES.rates, 'SAP exchange rates', (f, t) => {
    const r = readFxRates(f, t)
    data.issues.push(...r.table.issues)
    return { ...r, lineCounts: r.table.lineCounts }
  })
  data.rates = rates?.rates ?? []
  const bom = exportFile(EXPORT_FILES.bom, 'SAP BOM', (f, t) => {
    const r = readBom(f, t)
    data.issues.push(...r.report.issues)
    return { ...r, lineCounts: r.report.lineCounts }
  })
  data.bom = bom?.lines ?? []
  const costed = exportFile(EXPORT_FILES.costed, 'SAP costed BOM', (f, t) => {
    const r = readCostedBom(f, t)
    data.issues.push(...r.report.issues)
    return { ...r, lineCounts: r.report.lineCounts }
  })
  data.costed = costed?.lines ?? []
  data.costingDate = costed?.costingDate ?? null
  const conditions = exportFile(EXPORT_FILES.conditions, 'SAP price conditions', (f, t) => {
    const r = readPriceConditions(f, t)
    data.issues.push(...r.report.issues)
    return { ...r, lineCounts: r.report.lineCounts }
  })
  data.conditions = conditions?.conditions ?? []

  const oldBomDir = findFolder(companyDir, 'Old Product Bom')
  const priceListDir = findFolder(companyDir, 'price_lists')
  if (!oldBomDir) data.issues.push(issue('error', 'folder_missing', `no 'Old Product Bom' folder in ${companyDir}`))
  if (!priceListDir) data.issues.push(issue('error', 'folder_missing', `no 'price_lists' folder in ${companyDir}`))

  for (const name of oldBomDir ? readdirSync(oldBomDir).sort() : []) {
    if (isExcelTempFile(name) || !/^OldBOM_.*\.xlsx$/i.test(name)) continue
    const result = readSafely(join(oldBomDir!, name), 'old product BOM', (file, bytes) => readOldBom(file, readWorkbook(bytes)))
    if (result) {
      data.oldBoms.push(result)
      data.issues.push(...result.issues)
    }
  }

  const matcher = new SupplierMatcher(new Map(data.vendors.map(v => [v.vendor, v.name])))
  const unmatched = new Set<string>()
  for (const name of priceListDir ? readdirSync(priceListDir).sort() : []) {
    if (isExcelTempFile(name) || !/^PriceList_.*\.xlsx$/i.test(name)) continue
    const result = readSafely(join(priceListDir!, name), 'price list', (file, bytes) => readPriceList(file, readWorkbook(bytes)))
    if (!result) continue
    data.issues.push(...result.issues)
    for (const entry of result.entries) {
      const match = matcher.match(entry.supplierRaw)
      if (!match.vendor && !unmatched.has(entry.supplierRaw)) {
        unmatched.add(entry.supplierRaw)
        data.issues.push(issue('warning', 'unmatched_supplier',
          `supplier '${entry.supplierRaw}' is not in SAP's vendor list; its rows are kept but flagged`, entry.source))
      }
      data.priceEntries.push({ ...entry, vendor: match.vendor, match })
    }
  }

  const knownMaterials = new Set(data.materials.map(m => m.material))
  for (const line of data.bom) {
    if (!knownMaterials.has(line.material)) {
      data.issues.push(issue('warning', 'unknown_item', `item ${line.material} is in the BOM but not in SAP's material list`, line.source))
    }
  }

  if (data.costingDate && data.costed.length) {
    const book = priceBook(data)
    const problems: CostingProblem[] = []
    const cache = new Map<string, ReturnType<typeof averageCost>>()
    for (const line of data.costed) {
      if (!cache.has(line.material)) cache.set(line.material, averageCost(supplierCosts(line.material, data.costingDate, book, problems)))
      const rebuilt = cache.get(line.material) ?? null
      const matches = unitCostMatches(rebuilt, line.unitCost)
      data.unitCostChecks.push({ product: line.product, material: line.material, sap: line.unitCost.toString(), rebuilt: rebuilt?.toFixed(6) ?? null, matches })
      if (!matches) {
        data.issues.push(issue('warning', 'unit_cost_not_rebuilt',
          `product ${line.product}, item ${line.material}: SAP unit cost ${line.unitCost}, rebuilt from the files ${rebuilt?.toFixed(5) ?? 'none'}`, line.source))
      }
    }
    const seen = new Set<string>()
    for (const p of problems) {
      const key = `${p.material}|${p.vendor}|${p.message}`
      if (seen.has(key)) continue
      seen.add(key)
      data.issues.push(issue('info', 'sap_price_used', `item ${p.material}, vendor ${p.vendor}: ${p.message}`))
    }
  }
  return data
}
