import type { Decimal, Issue, Source} from './common';
import { cellText, issue, parseExcelDate, parsePer, parsePrice, toDecimal } from './common'
import { SheetReader } from './sheet-reader'
import type { Sheet } from './xlsx'

const COLUMNS: Record<string, string> = {
  'date': 'date', 'effective': 'date', 'effdate': 'date',
  'supplier': 'supplier', 'vendor': 'supplier', 'suppliername': 'supplier',
  'localos': 'origin', 'origin': 'origin',
  'cur': 'currency', 'curr': 'currency', 'ccy': 'currency',
  'per': 'per', 'uomqty': 'per',
  'oldprice': 'old_price', 'before': 'old_price',
  'price': 'price', 'newprice': 'price', 'after': 'price', 'unitprice': 'price',
  '%': 'change', 'chg': 'change', 'chg%': 'change',
  'why': 'remark', 'reasonsupplier': 'remark', 'remarks': 'remark', 'supplierremarks': 'remark',
  'daterecd': 'received', 'recv': 'received',
  'no': 'number',
}
const NEEDED = ['date', 'supplier', 'currency', 'price', 'remark']
const YEAR_HEADING = /^-*\s*\d{4}\s*-*$/

export interface PriceEntry {
  material: string
  supplierRaw: string
  origin: string | null
  effective: string
  currency: string | null
  per: Decimal | null
  oldPrice: Decimal | null
  price: Decimal | null
  change: Decimal | null
  remark: string | null
  received: string | null
  yellow: boolean
  layout: string
  source: Source
}

export function isPending(entry: PriceEntry): boolean {
  return entry.yellow || entry.price === null
}

export interface PriceListFile {
  file: string
  material: string
  layout: string
  entries: PriceEntry[]
  lineCounts: Record<string, number>
  issues: Issue[]
}

function layoutName(columns: Record<string, number>): string {
  if ('number' in columns) return 'numbered log'
  if ('old_price' in columns) return 'master list'
  if ('per' in columns) return 'year blocks'
  return 'simple history'
}

function parseChange(value: unknown): Decimal | null {
  if (typeof value === 'string') {
    const s = value.trim().replace('%', '')
    if (!s) return null
    return toDecimal(s)!.dividedBy(100)
  }
  return toDecimal(value)
}

export function readPriceList(file: string, sheets: Sheet[]): PriceListFile {
  const match = /PriceList_(\d+)/.exec(file)
  const result: PriceListFile = { file, material: match ? match[1]! : '', layout: '', entries: [], lineCounts: {}, issues: [] }
  if (!match) result.issues.push(issue('warning', 'file_name', `${file}: no item number in the file name`))

  let found: { reader: SheetReader, row: number, columns: Record<string, number> } | null = null
  for (const sheet of sheets) {
    const reader = new SheetReader(sheet, file, true)
    const header = reader.findHeader(COLUMNS, NEEDED.length)
    if (header) {
      found = { reader, ...header }
      break
    }
  }
  if (!found) {
    result.issues.push(issue('error', 'no_header', `${file}: no sheet with price list columns`))
    return result
  }
  const { reader, row: headerRow, columns } = found
  result.layout = layoutName(columns)
  checkItemNumber(result, reader, headerRow)
  const get = (row: number, name: string) => (name in columns ? reader.value(row, columns[name]!) : null)
  const count = (kind: string) => { result.lineCounts[kind] = (result.lineCounts[kind] ?? 0) + 1 }

  for (let row = headerRow + 1; row <= reader.maxRow; row++) {
    const source = reader.source(row)
    if (reader.rowIsEmpty(row)) {
      count('blank')
      continue
    }
    const supplier = cellText(get(row, 'supplier'))
    const dateValue = get(row, 'date')
    const first = cellText(reader.value(row, 1)) ?? ''
    if (YEAR_HEADING.test(first) && supplier === null) {
      count('year heading')
      continue
    }
    if (supplier === null && dateValue === null) {
      count('note')
      continue
    }
    if (supplier === null) {
      result.issues.push(issue('warning', 'no_supplier', 'price row without a supplier; left out', source))
      count('unused')
      continue
    }
    if (reader.rowIsHidden(row)) result.issues.push(issue('info', 'hidden_row', 'this row is hidden in Excel; it is still read', source))

    let entry: PriceEntry
    try {
      const effective = parseExcelDate(dateValue)
      if (effective === null) throw new Error('no effective date')
      const { price, currency: currencyInCell } = parsePrice(get(row, 'price'))
      const currency = (cellText(get(row, 'currency')) ?? '').toUpperCase() || currencyInCell
      if (currencyInCell && currencyInCell !== currency) {
        result.issues.push(issue('warning', 'currency_conflict', `price cell says ${currencyInCell} but the currency column says ${currency}`, source))
      }
      let received: string | null = null
      try {
        received = parseExcelDate(get(row, 'received'))
      }
      catch (error) {
        result.issues.push(issue('info', 'bad_value', `received date: ${(error as Error).message}`, source))
      }
      entry = {
        material: result.material,
        supplierRaw: supplier,
        origin: cellText(get(row, 'origin')),
        effective,
        currency,
        per: parsePer(get(row, 'per')),
        oldPrice: parsePrice(get(row, 'old_price')).price,
        price,
        change: parseChange(get(row, 'change')),
        remark: cellText(get(row, 'remark')),
        received,
        yellow: reader.rowIsYellow(row),
        layout: result.layout,
        source,
      }
    }
    catch (error) {
      result.issues.push(issue('warning', 'bad_value', `${(error as Error).message}; row left out`, source))
      count('unused')
      continue
    }
    result.entries.push(entry)
    count('price')
    if (entry.price === null && !entry.yellow) result.issues.push(issue('info', 'no_price', 'no price written in this row', source))
  }
  checkEntries(result)
  result.issues.push(...reader.issues)
  return result
}

function checkItemNumber(result: PriceListFile, reader: SheetReader, headerRow: number): void {
  for (let row = 1; row < headerRow; row++) {
    for (let col = 1; col <= reader.maxCol; col++) {
      const value = reader.value(row, col)
      if (typeof value !== 'string' && typeof value !== 'number') continue
      const match = /\b(\d{6})\b/.exec(String(value))
      if (match) {
        if (result.material && match[1] !== result.material) {
          result.issues.push(issue('warning', 'item_mismatch', `file name says item ${result.material}, the sheet says ${match[1]}`, reader.source(row)))
        }
        return
      }
    }
  }
}

function checkEntries(result: PriceListFile): void {
  const seen = new Map<string, PriceEntry>()
  for (const entry of result.entries) {
    const key = `${entry.supplierRaw.toUpperCase()}|${entry.effective}`
    const earlier = seen.get(key)
    if (earlier && !sameDecimal(earlier.price, entry.price)) {
      result.issues.push(issue('warning', 'conflicting_entries',
        `${entry.supplierRaw}: two different prices for ${entry.effective} (also at row ${earlier.source.row})`, entry.source))
    }
    if (!earlier) seen.set(key, entry)
    if (entry.oldPrice && !entry.oldPrice.isZero() && entry.price !== null && entry.change !== null) {
      const actual = entry.price.minus(entry.oldPrice).dividedBy(entry.oldPrice)
      if (actual.minus(entry.change).abs().greaterThan('0.005')) {
        result.issues.push(issue('info', 'change_mismatch',
          `written change ${entry.change.times(100).toFixed(1)}% but the prices give ${actual.times(100).toFixed(1)}%`, entry.source))
      }
    }
  }
}

function sameDecimal(a: Decimal | null, b: Decimal | null): boolean {
  if (a === null || b === null) return a === b
  return a.equals(b)
}
