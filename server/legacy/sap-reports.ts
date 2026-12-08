import { Decimal, issue, parseSapDate, parseSapNumber, splitLines, stripZeros, type Issue, type Source } from './common'

export interface SapReport {
  file: string
  title: string
  header: string[]
  rows: { row: Record<string, string>, source: Source }[]
  subtotals: { parts: string[], source: Source }[]
  meta: Record<string, string>
  lineCounts: Record<string, number>
  issues: Issue[]
}

function count(report: SapReport, kind: string): void {
  report.lineCounts[kind] = (report.lineCounts[kind] ?? 0) + 1
}

function isUnderline(parts: string[]): boolean {
  return parts.some(p => p) && parts.every(p => /^-*$/.test(p))
}

function sameParts(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

export function readSapReport(file: string, text: string): SapReport {
  const report: SapReport = { file, title: '', header: [], rows: [], subtotals: [], meta: {}, lineCounts: {}, issues: [] }
  const lines = splitLines(text)
  lines.forEach((line, index) => {
    const parts = line.split(';').map(p => p.trim())
    const source = { file, sheet: '', row: index + 1 }
    const nextParts = index + 1 < lines.length ? lines[index + 1]!.split(';').map(p => p.trim()) : []
    const first = parts[0] ?? ''

    if (!parts.some(p => p)) {
      count(report, 'blank')
    }
    else if (isUnderline(parts)) {
      count(report, 'underline')
    }
    else if (first === '**') {
      const numbers = parts.slice(1).filter(p => /^\d+$/.test(p))
      if (numbers.length && Number(numbers[0]) !== report.rows.length) {
        report.issues.push(issue('error', 'grand_total_mismatch', `${file}: report says ${numbers[0]} rows, ${report.rows.length} read`, source))
      }
      count(report, 'grand total')
    }
    else if (first === '*') {
      report.subtotals.push({ parts, source })
      count(report, 'subtotal')
    }
    else if (/^\d+$/.test(first)) {
      if (!report.header.length) {
        report.issues.push(issue('error', 'row_before_header', 'data row before the column header', source))
        count(report, 'unused')
      }
      else if (parts.length !== report.header.length) {
        report.issues.push(issue('warning', 'malformed_row', `expected ${report.header.length} fields, found ${parts.length}; row left out`, source))
        count(report, 'unused')
      }
      else {
        report.rows.push({ row: Object.fromEntries(report.header.map((h, i) => [h, parts[i]!])), source })
        count(report, 'data')
      }
    }
    else if (report.header.length && sameParts(parts, report.header)) {
      count(report, 'repeated header')
    }
    else if (parts.every(p => p) && isUnderline(nextParts)) {
      report.header = parts
      count(report, 'header')
    }
    else if (first && !parts.slice(1).some(p => p)) {
      if (!report.title) report.title = first
      for (const match of first.matchAll(/([A-Za-z][A-Za-z ]*?):\s+(\S+)/g)) {
        const key = match[1]!.trim()
        if (!(key in report.meta)) report.meta[key] = match[2]!
      }
      count(report, 'page heading')
    }
    else {
      report.issues.push(issue('warning', 'unrecognised_line', `line not understood: '${line.slice(0, 80)}'`, source))
      count(report, 'unused')
    }
  })
  if (!report.header.length) report.issues.push(issue('error', 'no_header', `${file}: no column header found`))
  return report
}

function hasColumns(report: SapReport, columns: string[]): boolean {
  const missing = columns.filter(c => !report.header.includes(c))
  if (missing.length) report.issues.push(issue('error', 'missing_columns', `${report.file}: missing columns ${missing.join(', ')}`))
  return missing.length === 0
}

function subtotal(parts: string[], label: RegExp): { code: string, values: string[] } | null {
  for (let i = 0; i < parts.length; i++) {
    const match = label.exec(parts[i]!)
    if (match) return { code: stripZeros(match[1]), values: parts.slice(i + 1).filter(p => p) }
  }
  return null
}

function countBy<T>(items: T[], key: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1)
  return counts
}

function needNumber(text: string, name: string): Decimal {
  const value = parseSapNumber(text)
  if (value === null) throw new Error(`${name} is empty`)
  return value
}

function needDate(text: string, name: string): string {
  const value = parseSapDate(text)
  if (value === null) throw new Error(`${name} is empty`)
  return value
}

export interface BomLine {
  product: string
  productDescription: string
  itemNo: string
  material: string
  materialDescription: string
  qty: Decimal
  uom: string
  validFrom: string | null
  source: Source
}

const BOM_COLUMNS = ['Product', 'Product description', 'Item', 'Component', 'Component description', 'Qty', 'UoM', 'Valid from']

export function readBom(file: string, text: string): { lines: BomLine[], report: SapReport } {
  const report = readSapReport(file, text)
  const lines: BomLine[] = []
  if (!hasColumns(report, BOM_COLUMNS)) return { lines, report }
  for (const { row, source } of report.rows) {
    try {
      lines.push({
        product: stripZeros(row.Product),
        productDescription: row['Product description']!,
        itemNo: row.Item!,
        material: stripZeros(row.Component),
        materialDescription: row['Component description']!,
        qty: needNumber(row.Qty!, 'Qty'),
        uom: row.UoM!,
        validFrom: parseSapDate(row['Valid from']!),
        source,
      })
    }
    catch (error) {
      report.issues.push(issue('warning', 'bad_value', `${(error as Error).message}; row left out`, source))
    }
  }
  const counts = countBy(lines, line => line.product)
  for (const { parts, source } of report.subtotals) {
    const found = subtotal(parts, /^Components for (\d+):$/)
    if (found && found.values.length && Number(found.values[0]) !== (counts.get(found.code) ?? 0)) {
      report.issues.push(issue('error', 'subtotal_mismatch',
        `product ${found.code}: SAP says ${found.values[0]} components, ${counts.get(found.code) ?? 0} read`, source))
    }
  }
  return { lines, report }
}

export interface CostedLine {
  product: string
  productDescription: string
  itemNo: string
  material: string
  materialDescription: string
  qty: Decimal
  uom: string
  unitCost: Decimal
  value: Decimal
  currency: string
  source: Source
}

export interface CostedBomFile {
  lines: CostedLine[]
  totals: Map<string, { total: Decimal, currency: string, source: Source }>
  costingDate: string | null
  report: SapReport
}

const COSTED_COLUMNS = [...BOM_COLUMNS.slice(0, 7), 'Unit cost', 'Value', 'Crcy']

export function readCostedBom(file: string, text: string): CostedBomFile {
  const report = readSapReport(file, text)
  const lines: CostedLine[] = []
  const totals: CostedBomFile['totals'] = new Map()
  let costingDate: string | null = null
  if (report.meta['Costing date']) costingDate = parseSapDate(report.meta['Costing date'])
  else report.issues.push(issue('error', 'no_costing_date', `${file}: no 'Costing date' in the heading`))
  if (!hasColumns(report, COSTED_COLUMNS)) return { lines, totals, costingDate, report }

  for (const { row, source } of report.rows) {
    try {
      lines.push({
        product: stripZeros(row.Product),
        productDescription: row['Product description']!,
        itemNo: row.Item!,
        material: stripZeros(row.Component),
        materialDescription: row['Component description']!,
        qty: needNumber(row.Qty!, 'Qty'),
        uom: row.UoM!,
        unitCost: needNumber(row['Unit cost']!, 'Unit cost'),
        value: needNumber(row.Value!, 'Value'),
        currency: row.Crcy!,
        source,
      })
    }
    catch (error) {
      report.issues.push(issue('warning', 'bad_value', `${(error as Error).message}; row left out`, source))
    }
  }
  for (const { parts, source } of report.subtotals) {
    const found = subtotal(parts, /^Material cost (\d+):$/)
    if (found && found.values.length) {
      totals.set(found.code, { total: needNumber(found.values[0]!, 'total'), currency: found.values[1] ?? '', source })
    }
  }
  for (const [product, { total, source }] of totals) {
    const added = lines.filter(l => l.product === product).reduce((sum, l) => sum.plus(l.value), new Decimal(0))
    if (added.minus(total).abs().greaterThan(new Decimal('0.0001').times(Math.max(1, lines.length)))) {
      report.issues.push(issue('error', 'total_mismatch', `product ${product}: lines add up to ${added}, SAP total is ${total}`, source))
    }
  }
  return { lines, totals, costingDate, report }
}

export interface PriceCondition {
  vendor: string
  vendorName: string
  material: string
  materialDescription: string
  price: Decimal
  currency: string
  per: Decimal
  uom: string
  validFrom: string
  validTo: string
  changePct: Decimal | null
  source: Source
}

export function validOn(condition: { validFrom: string, validTo: string }, day: string): boolean {
  return condition.validFrom <= day && day <= condition.validTo
}

const CONDITION_COLUMNS = ['Vendor', 'Vendor name', 'Material', 'Material description', 'Net price', 'Crcy',
  'Per', 'UoM', 'Valid from', 'Valid to', 'Chg %']

export function readPriceConditions(file: string, text: string): { conditions: PriceCondition[], report: SapReport } {
  const report = readSapReport(file, text)
  const conditions: PriceCondition[] = []
  if (!hasColumns(report, CONDITION_COLUMNS)) return { conditions, report }
  for (const { row, source } of report.rows) {
    try {
      conditions.push({
        vendor: stripZeros(row.Vendor),
        vendorName: row['Vendor name']!,
        material: stripZeros(row.Material),
        materialDescription: row['Material description']!,
        price: needNumber(row['Net price']!, 'Net price'),
        currency: row.Crcy!,
        per: needNumber(row.Per!, 'Per'),
        uom: row.UoM!,
        validFrom: needDate(row['Valid from']!, 'Valid from'),
        validTo: needDate(row['Valid to']!, 'Valid to'),
        changePct: parseSapNumber(row['Chg %']!),
        source,
      })
    }
    catch (error) {
      report.issues.push(issue('warning', 'bad_value', `${(error as Error).message}; row left out`, source))
    }
  }
  const counts = countBy(conditions, c => c.vendor)
  for (const { parts, source } of report.subtotals) {
    const found = subtotal(parts, /^Vendor (\d+):$/)
    if (found && found.values.length && Number(found.values[0]) !== (counts.get(found.code) ?? 0)) {
      report.issues.push(issue('error', 'subtotal_mismatch',
        `vendor ${found.code}: SAP says ${found.values[0]} lines, ${counts.get(found.code) ?? 0} read`, source))
    }
  }
  const byKey = new Map<string, PriceCondition[]>()
  for (const c of conditions) {
    const key = `${c.vendor}|${c.material}`
    byKey.set(key, [...(byKey.get(key) ?? []), c])
  }
  for (const [key, items] of byKey) {
    items.sort((a, b) => a.validFrom.localeCompare(b.validFrom))
    for (let i = 1; i < items.length; i++) {
      if (items[i]!.validFrom <= items[i - 1]!.validTo) {
        const [vendor, material] = key.split('|')
        report.issues.push(issue('warning', 'overlapping_prices', `vendor ${vendor}, item ${material}: two prices valid at the same time`, items[i]!.source))
      }
    }
  }
  return { conditions, report }
}
