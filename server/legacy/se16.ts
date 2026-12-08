import { Decimal, issue, splitLines, stripZeros, type Issue, type Source } from './common'

export interface Se16Table {
  file: string
  name: string
  header: string[]
  rows: { row: Record<string, string>, source: Source }[]
  lineCounts: Record<string, number>
  issues: Issue[]
}

function count(counts: Record<string, number>, kind: string): void {
  counts[kind] = (counts[kind] ?? 0) + 1
}

export function readSe16(file: string, text: string): Se16Table {
  const table: Se16Table = { file, name: '', header: [], rows: [], lineCounts: {}, issues: [] }
  let expected: number | null = null
  splitLines(text).forEach((line, index) => {
    const source = { file, sheet: '', row: index + 1 }
    if (!line.trim()) return count(table.lineCounts, 'blank')
    let match = /^\s*Table:\s*(\S+)/.exec(line)
    if (match) {
      table.name = match[1]!
      return count(table.lineCounts, 'heading')
    }
    match = /^\s*Number of entries selected:\s*(\d+)/.exec(line)
    if (match) {
      expected = Number(match[1])
      return count(table.lineCounts, 'heading')
    }
    const parts = line.split('\t').map(p => p.trim())
    if (!table.header.length) {
      table.header = parts
      count(table.lineCounts, 'header')
    }
    else if (parts.length === table.header.length) {
      table.rows.push({ row: Object.fromEntries(table.header.map((h, i) => [h, parts[i]!])), source })
      count(table.lineCounts, 'data')
    }
    else {
      table.issues.push(issue('warning', 'malformed_row',
        `expected ${table.header.length} fields, found ${parts.length}; row left out`, source))
      count(table.lineCounts, 'unused')
    }
  })
  if (expected !== null && expected !== table.rows.length) {
    table.issues.push(issue('error', 'count_mismatch', `${file}: SAP says ${expected} entries, ${table.rows.length} read`))
  }
  return table
}

function hasColumns(table: Se16Table, columns: string[]): boolean {
  const missing = columns.filter(c => !table.header.includes(c))
  if (missing.length) table.issues.push(issue('error', 'missing_columns', `${table.file}: missing columns ${missing.join(', ')}`))
  return missing.length === 0
}

export interface Vendor {
  vendor: string
  name: string
  country: string
  city: string
  currency: string
  source: Source
}

export function readVendors(file: string, text: string): { vendors: Vendor[], table: Se16Table } {
  const table = readSe16(file, text)
  const vendors: Vendor[] = []
  if (hasColumns(table, ['LIFNR', 'NAME1', 'LAND1', 'ORT01', 'WAERS'])) {
    for (const { row, source } of table.rows) {
      vendors.push({ vendor: stripZeros(row.LIFNR), name: row.NAME1!, country: row.LAND1!, city: row.ORT01!, currency: row.WAERS!, source })
    }
  }
  return { vendors, table }
}

export interface Material {
  material: string
  materialType: string
  group: string
  description: string
  uom: string
  source: Source
}

export function readMaterials(file: string, text: string): { materials: Material[], table: Se16Table } {
  const table = readSe16(file, text)
  const materials: Material[] = []
  if (hasColumns(table, ['MATNR', 'MTART', 'MATKL', 'MAKTX', 'MEINS'])) {
    for (const { row, source } of table.rows) {
      materials.push({
        material: stripZeros(row.MATNR),
        materialType: row.MTART!,
        group: row.MATKL!,
        description: row.MAKTX!,
        uom: row.MEINS!,
        source,
      })
    }
  }
  return { materials, table }
}

export interface FxRate {
  fromCurrency: string
  toCurrency: string
  validFrom: string
  rate: Decimal
  source: Source
}

export function invertedDate(gdatu: string): string {
  const plain = 99999999 - Number(gdatu)
  if (!Number.isInteger(plain)) throw new Error(`not an inverted date: '${gdatu}'`)
  const year = Math.floor(plain / 10000)
  const month = Math.floor(plain / 100) % 100
  const day = plain % 100
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function readFxRates(file: string, text: string): { rates: FxRate[], table: Se16Table } {
  const table = readSe16(file, text)
  const rates: FxRate[] = []
  if (hasColumns(table, ['KURST', 'FCURR', 'TCURR', 'GDATU', 'UKURS', 'FFACT', 'TFACT'])) {
    for (const { row, source } of table.rows) {
      try {
        const rate = new Decimal(row.UKURS!.replace(',', '.')).times(row.TFACT!).dividedBy(row.FFACT!)
        if (!rate.isFinite()) throw new Error('rate is not a number')
        rates.push({ fromCurrency: row.FCURR!, toCurrency: row.TCURR!, validFrom: invertedDate(row.GDATU!), rate, source })
      }
      catch (error) {
        table.issues.push(issue('warning', 'bad_value', `${(error as Error).message}; rate left out`, source))
      }
      if (row.KURST !== 'M') table.issues.push(issue('info', 'rate_type', `rate type ${row.KURST} (not M)`, source))
    }
  }
  return { rates, table }
}
