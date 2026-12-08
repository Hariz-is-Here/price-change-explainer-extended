import { cellText, Decimal, issue, parseExcelDate, parsePer, stripZeros, toDecimal, type Issue, type Source } from './common'
import { norm, SheetReader } from './sheet-reader'
import type { Sheet } from './xlsx'

const COLUMNS: Record<string, string> = {
  item: 'item', partno: 'part_no', partdescription: 'description', qty: 'qty', uom: 'uom',
  supplier: 'supplier', origin: 'origin', cur: 'currency', price: 'price', per: 'per',
  myrunit: 'myr_per_unit', unitcostavg: 'unit_cost', extcost: 'ext_cost',
}
const NEEDED = ['part_no', 'qty', 'supplier', 'currency', 'price', 'per', 'myr_per_unit', 'unit_cost', 'ext_cost']
const FX_COLUMNS: Record<string, string> = { currency: 'currency', myrper1unit: 'rate', validfrom: 'valid_from' }
const TOL_UNIT = new Decimal('0.00001')
const TOL_EXT = new Decimal('0.0001')

export interface OldSupplierPrice {
  supplierRaw: string
  origin: string | null
  currency: string
  price: Decimal
  per: Decimal
  myrPerUnit: Decimal
  source: Source
}

export interface OldBomItem {
  product: string
  itemNo: string
  material: string
  description: string
  category: string
  qty: Decimal
  uom: string
  unitCost: Decimal
  extCost: Decimal
  source: Source
  suppliers: OldSupplierPrice[]
}

export interface OldBom {
  product: string
  description: string
  file: string
  costingDate: string | null
  items: OldBomItem[]
  fx: Map<string, { rate: Decimal, validFrom: string | null, source: Source }>
  totalMaterial: Decimal | null
  labour: Decimal | null
  overhead: Decimal | null
  totalProduct: Decimal | null
  totalSource: Source | null
  lineCounts: Record<string, number>
  issues: Issue[]
}

function need(value: Decimal | null, name: string): Decimal {
  if (value === null) throw new Error(`${name} is empty`)
  return value
}

interface FoundSheet {
  reader: SheetReader
  row: number
  columns: Record<string, number>
}

export function readOldBom(file: string, sheets: Sheet[]): OldBom {
  const match = /OldBOM_[A-Za-z]*\d*_(\d+)/.exec(file)
  const bom: OldBom = {
    product: match ? match[1]! : '', description: '', file, costingDate: null, items: [], fx: new Map(),
    totalMaterial: null, labour: null, overhead: null, totalProduct: null, totalSource: null, lineCounts: {}, issues: [],
  }
  if (!match) bom.issues.push(issue('warning', 'file_name', `${file}: no product number in the file name`))

  let costing: FoundSheet | null = null
  let fxSheet: FoundSheet | null = null
  for (const sheet of sheets) {
    const reader = new SheetReader(sheet, file, false)
    const header = reader.findHeader(COLUMNS, NEEDED.length)
    if (!costing && header) {
      costing = { reader, ...header }
      continue
    }
    const fxHeader = reader.findHeader(FX_COLUMNS, 2)
    if (!fxSheet && fxHeader) fxSheet = { reader, ...fxHeader }
  }
  if (!costing) {
    bom.issues.push(issue('error', 'no_costing_sheet', `${file}: no sheet with the costing columns`))
    return bom
  }
  if (fxSheet) readFx(bom, fxSheet.reader, fxSheet.row, fxSheet.columns)
  else bom.issues.push(issue('warning', 'no_fx_sheet', `${file}: no exchange rate sheet found`))

  readHeading(bom, costing.reader, costing.row)
  readItems(bom, costing.reader, costing.row, costing.columns)
  check(bom)
  bom.issues.push(...costing.reader.issues)
  if (fxSheet) bom.issues.push(...fxSheet.reader.issues)
  return bom
}

function count(bom: OldBom, kind: string): void {
  bom.lineCounts[kind] = (bom.lineCounts[kind] ?? 0) + 1
}

function readHeading(bom: OldBom, reader: SheetReader, headerRow: number): void {
  for (let row = 1; row < headerRow; row++) {
    const values = Array.from({ length: reader.maxCol }, (_, i) => reader.value(row, i + 1))
    values.forEach((value, i) => {
      const after = values.slice(i + 1).filter(v => v !== null)
      if (norm(value) === 'product' && after.length) {
        const product = stripZeros(after[0])
        if (bom.product && product !== bom.product) {
          bom.issues.push(issue('warning', 'product_mismatch', `file name says product ${bom.product}, the sheet says ${product}`, reader.source(row)))
        }
        bom.product ||= product
        if (after.length > 1) bom.description = String(after[1]).trim()
      }
      else if (norm(value) === 'costingdate' && after.length) {
        try {
          bom.costingDate = parseExcelDate(after[0])
        }
        catch (error) {
          bom.issues.push(issue('warning', 'bad_value', (error as Error).message, reader.source(row)))
        }
      }
    })
  }
}

function readItems(bom: OldBom, reader: SheetReader, headerRow: number, columns: Record<string, number>): void {
  let category = ''
  let current: OldBomItem | null = null
  const get = (row: number, name: string) => (name in columns ? reader.value(row, columns[name]!) : null)

  for (let row = headerRow + 1; row <= reader.maxRow; row++) {
    if (reader.rowIsEmpty(row)) {
      count(bom, 'blank')
      continue
    }
    const first = cellText(reader.value(row, 1))
    const partNo = get(row, 'part_no')
    const supplier = cellText(get(row, 'supplier'))
    try {
      if (partNo !== null) {
        current = {
          product: bom.product,
          itemNo: first ?? '',
          material: stripZeros(partNo),
          description: cellText(get(row, 'description')) ?? '',
          category,
          qty: need(toDecimal(get(row, 'qty')), 'Qty'),
          uom: cellText(get(row, 'uom')) ?? '',
          unitCost: need(toDecimal(get(row, 'unit_cost')), 'Unit cost'),
          extCost: need(toDecimal(get(row, 'ext_cost')), 'Ext. cost'),
          source: reader.source(row),
          suppliers: [],
        }
        bom.items.push(current)
        count(bom, 'item')
      }
      else if (supplier && current) {
        count(bom, 'extra supplier')
      }
      else if (first) {
        category = readLabelRow(bom, reader, row, first, get(row, 'ext_cost')) ?? category
        continue
      }
      else {
        bom.issues.push(issue('warning', 'unrecognised_row', 'row not understood; left out', reader.source(row)))
        count(bom, 'unused')
        continue
      }
      if (supplier && current) {
        current.suppliers.push({
          supplierRaw: supplier,
          origin: cellText(get(row, 'origin')),
          currency: (cellText(get(row, 'currency')) ?? '').toUpperCase(),
          price: need(toDecimal(get(row, 'price')), 'Price'),
          per: need(parsePer(get(row, 'per')), 'Per'),
          myrPerUnit: need(toDecimal(get(row, 'myr_per_unit')), 'MYR / unit'),
          source: reader.source(row),
        })
      }
    }
    catch (error) {
      bom.issues.push(issue('warning', 'bad_value', `${(error as Error).message}; row left out`, reader.source(row)))
      count(bom, 'unused')
      if (partNo !== null) current = null
    }
  }
}

function readLabelRow(bom: OldBom, reader: SheetReader, row: number, label: string, value: unknown): string | null {
  const low = label.toLowerCase()
  const amount = value !== null ? toDecimal(value) : null
  if (low.startsWith('sub-total') || low.startsWith('subtotal')) {
    count(bom, 'subtotal')
  }
  else if (low.startsWith('total material')) {
    bom.totalMaterial = amount
    bom.totalSource = reader.source(row)
    count(bom, 'total')
  }
  else if (low.includes('labour')) {
    bom.labour = amount
    count(bom, 'total')
  }
  else if (low.includes('overhead')) {
    bom.overhead = amount
    count(bom, 'total')
  }
  else if (low.startsWith('total product')) {
    bom.totalProduct = amount
    count(bom, 'total')
  }
  else if (label === label.toUpperCase() && /[A-Z]/.test(label)) {
    count(bom, 'category')
    return label.toLowerCase().replace(/\b\w/g, ch => ch.toUpperCase())
  }
  else {
    count(bom, 'note')
  }
  return null
}

function readFx(bom: OldBom, reader: SheetReader, headerRow: number, columns: Record<string, number>): void {
  for (let row = headerRow + 1; row <= reader.maxRow; row++) {
    const currency = cellText(reader.value(row, columns.currency!))
    if (!currency) continue
    try {
      const rate = need(toDecimal(reader.value(row, columns.rate!)), 'rate')
      const validFrom = 'valid_from' in columns ? parseExcelDate(reader.value(row, columns.valid_from!)) : null
      bom.fx.set(currency.toUpperCase(), { rate, validFrom, source: reader.source(row) })
    }
    catch (error) {
      bom.issues.push(issue('warning', 'bad_value', `${(error as Error).message}; rate left out`, reader.source(row)))
    }
  }
}

function check(bom: OldBom): void {
  for (const item of bom.items) {
    if (!item.suppliers.length) {
      bom.issues.push(issue('warning', 'no_supplier', `item ${item.material} has no supplier price`, item.source))
      continue
    }
    const average = item.suppliers.reduce((sum, s) => sum.plus(s.myrPerUnit), new Decimal(0)).dividedBy(item.suppliers.length)
    if (average.minus(item.unitCost).abs().greaterThan(TOL_UNIT)) {
      bom.issues.push(issue('warning', 'average_mismatch',
        `item ${item.material}: unit cost ${item.unitCost} but suppliers average ${average.toFixed(5)}`, item.source))
    }
    for (const s of item.suppliers) {
      const rate = s.currency === 'MYR' ? new Decimal(1) : bom.fx.get(s.currency)?.rate
      if (!rate) {
        bom.issues.push(issue('warning', 'no_fx_rate', `no exchange rate for ${s.currency}`, s.source))
      }
      else if (s.price.dividedBy(s.per).times(rate).minus(s.myrPerUnit).abs().greaterThan(TOL_UNIT)) {
        bom.issues.push(issue('warning', 'conversion_mismatch',
          `item ${item.material}: ${s.price} ${s.currency} per ${s.per} does not give ${s.myrPerUnit} MYR`, s.source))
      }
    }
    if (item.qty.times(item.unitCost).minus(item.extCost).abs().greaterThan(TOL_EXT)) {
      bom.issues.push(issue('warning', 'ext_cost_mismatch', `item ${item.material}: qty x unit cost is not the extended cost`, item.source))
    }
  }
  if (bom.totalMaterial === null) {
    bom.issues.push(issue('error', 'no_total', `${bom.file}: no TOTAL MATERIAL COST row`))
  }
  else {
    const added = bom.items.reduce((sum, item) => sum.plus(item.extCost), new Decimal(0))
    if (added.minus(bom.totalMaterial).abs().greaterThan('0.001')) {
      bom.issues.push(issue('error', 'total_mismatch', `${bom.file}: items add up to ${added}, the sheet total is ${bom.totalMaterial}`, bom.totalSource ?? undefined))
    }
  }
}
