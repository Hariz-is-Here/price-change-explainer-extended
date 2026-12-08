import Decimal from 'decimal.js'

Decimal.set({ precision: 40 })

export { Decimal }

export interface Source {
  file: string
  sheet: string
  row: number
}

export type Severity = 'error' | 'warning' | 'info'

export interface Issue {
  severity: Severity
  check: string
  message: string
  source?: Source
}

export function issue(severity: Severity, check: string, message: string, source?: Source): Issue {
  return { severity, check, message, source }
}

export function sourceText(source: Source): string {
  return source.sheet ? `${source.file}, sheet '${source.sheet}', row ${source.row}` : `${source.file}, line ${source.row}`
}

export function decodeText(raw: Buffer): string {
  if (raw.includes(0)) throw new Error('contains NUL bytes, so it is not a text file')
  const utf8 = new TextDecoder('utf-8', { fatal: true })
  try {
    const decoded = utf8.decode(raw)
    return decoded.charCodeAt(0) === 0xFEFF ? decoded.slice(1) : decoded
  }
  catch {
    return new TextDecoder('windows-1252').decode(raw)
  }
}

export function splitLines(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/)
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  return lines
}

export function stripZeros(code: unknown): string {
  const text = String(code).trim()
  return text.replace(/^0+/, '') || '0'
}

export function parseSapNumber(text: string): Decimal | null {
  const s = text.trim()
  if (!s) return null
  const negative = s.endsWith('-') || s.startsWith('-')
  const plain = s.replace(/^-+|-+$/g, '').replace(/\./g, '').replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(plain)) throw new Error(`not a SAP number: '${text}'`)
  const value = new Decimal(plain)
  return negative ? value.negated() : value
}

export function isoDate(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`not a date: ${year}-${month}-${day}`)
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function parseSapDate(text: string): string | null {
  const s = text.trim()
  if (!s) return null
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s)
  if (!match) throw new Error(`not a SAP date: '${text}'`)
  return isoDate(Number(match[3]), Number(match[2]), Number(match[1]))
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function fullYear(text: string): number {
  const year = Number(text)
  if (text.length === 4) return year
  return year < 69 ? 2000 + year : 1900 + year
}

export function excelSerialToIso(serial: number): string {
  const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000)
  return date.toISOString().slice(0, 10)
}

export function parseExcelDate(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'number' && value > 20000 && value < 80000) return excelSerialToIso(value)
  if (typeof value === 'string') {
    const s = value.trim()
    if (!s) return null
    let match = /^(\d{1,2})-([A-Za-z]{3})-(\d{2}|\d{4})$/.exec(s)
    if (match && MONTHS.includes(match[2]!.toLowerCase())) {
      return isoDate(fullYear(match[3]!), MONTHS.indexOf(match[2]!.toLowerCase()) + 1, Number(match[1]))
    }
    match = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2}|\d{4})$/.exec(s)
    if (match) return isoDate(fullYear(match[3]!), Number(match[2]), Number(match[1]))
    match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
    if (match) return isoDate(Number(match[1]), Number(match[2]), Number(match[3]))
  }
  throw new Error(`not a date: '${String(value)}'`)
}

export function toDecimal(value: unknown): Decimal | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean') throw new Error(`not a number: ${value}`)
  if (value instanceof Decimal) return value
  if (typeof value === 'number') return new Decimal(String(value))
  if (typeof value === 'string') {
    const s = value.trim().replace(/,/g, '')
    if (!s) return null
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) throw new Error(`not a number: '${value}'`)
    return new Decimal(s)
  }
  throw new Error(`not a number: ${String(value)}`)
}

const NO_PRICE_WORDS = new Set(['-', 'TBC', 'N/A', 'NA', 'NIL'])

export function parsePrice(value: unknown): { price: Decimal | null, currency: string | null } {
  if (typeof value === 'string') {
    const s = value.trim().toUpperCase()
    if (!s || NO_PRICE_WORDS.has(s)) return { price: null, currency: null }
    const match = /^([A-Z]{3})\s*([\d.,]+)$/.exec(s)
    if (match) return { price: new Decimal(match[2]!.replace(/,/g, '')), currency: match[1]! }
  }
  return { price: toDecimal(value), currency: null }
}

export function parsePer(value: unknown): Decimal | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase()
    if (['pc', 'pcs', 'ea', 'each', 'unit'].includes(s)) return new Decimal(1)
    const match = /^(\d+)\s*(pc|pcs|ea)?$/.exec(s)
    if (match) return new Decimal(match[1]!)
    throw new Error(`not a price unit: '${value}'`)
  }
  return toDecimal(value)
}

export function cellText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = (value instanceof Date ? value.toISOString().slice(0, 10) : String(value)).trim()
  return text || null
}
