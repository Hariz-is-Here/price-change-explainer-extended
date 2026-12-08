import { unzipSync } from 'fflate'
import { XMLParser } from 'fast-xml-parser'

export type CellValue = string | number | boolean | Date | null

export interface Cell {
  value: CellValue
  formula: boolean
  style: number
}

export interface Sheet {
  name: string
  maxRow: number
  maxCol: number
  cell(row: number, col: number): Cell | undefined
  merged: { minRow: number, minCol: number, maxRow: number, maxCol: number }[]
  hiddenRows: Set<number>
  fillRgb(style: number): string | null
}

type XmlNode = Record<string, unknown>

const MAX_PART_BYTES = 50 * 1024 * 1024
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  processEntities: true,
  isArray: (name, _path, _leaf, isAttribute) => !isAttribute && ['sheet', 'Relationship', 'si', 'r', 'row', 'c', 'mergeCell', 'xf', 'fill', 'numFmt'].includes(name),
})

function isNode(value: unknown): value is XmlNode {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function list(value: unknown): XmlNode[] {
  if (Array.isArray(value)) return value.filter(isNode)
  return isNode(value) ? [value] : []
}

function child(node: unknown, ...path: string[]): XmlNode | undefined {
  let current: unknown = node
  for (const name of path) current = isNode(current) ? current[name] : undefined
  return isNode(current) ? current : undefined
}

function attr(node: XmlNode | undefined, name: string): string {
  const value = node?.[name]
  return typeof value === 'string' ? value : ''
}

function text(node: unknown): string {
  if (typeof node === 'string') return node
  if (isNode(node) && '#text' in node) return String(node['#text'])
  return ''
}

function richText(node: XmlNode | undefined): string {
  if (!node) return ''
  if ('t' in node) return text(node.t)
  return list(node.r).map(run => text(run.t)).join('')
}

function columnNumber(letters: string): number {
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}

function cellRef(ref: string): { row: number, col: number } {
  const match = /^([A-Z]+)(\d+)$/.exec(ref)
  if (!match) throw new Error(`bad cell reference ${ref}`)
  return { row: Number(match[2]), col: columnNumber(match[1]!) }
}

function isDateFormat(code: string): boolean {
  const plain = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '')
  return /[dmyhs]/i.test(plain) && !/^general$/i.test(plain)
}

function serialToDate(serial: number): Date {
  return new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86400000))
}

export function readWorkbook(data: Uint8Array): Sheet[] {
  const files = unzipSync(data, {
    filter: (file) => {
      if (file.originalSize > MAX_PART_BYTES) throw new Error('a part of the workbook is too large')
      return file.name.endsWith('.xml') || file.name.endsWith('.rels')
    },
  })
  const xml = (path: string): XmlNode | undefined => {
    const bytes = files[path]
    return bytes ? parser.parse(new TextDecoder().decode(bytes)) as XmlNode : undefined
  }

  const sharedStrings = list(child(xml('xl/sharedStrings.xml'), 'sst')?.si).map(si => richText(si))

  const styles = child(xml('xl/styles.xml'), 'styleSheet')
  const customFormats = new Map<number, string>()
  for (const fmt of list(child(styles, 'numFmts')?.numFmt)) customFormats.set(Number(attr(fmt, 'numFmtId')), attr(fmt, 'formatCode'))
  const cellXfs = list(child(styles, 'cellXfs')?.xf)
  const fills = list(child(styles, 'fills')?.fill)
  const isDateStyle = (style: number) => {
    const xf = cellXfs[style]
    if (!xf) return false
    const id = Number(attr(xf, 'numFmtId') || 0)
    if (DATE_FORMAT_IDS.has(id)) return true
    const custom = customFormats.get(id)
    return custom ? isDateFormat(custom) : false
  }
  const fillRgb = (style: number): string | null => {
    const xf = cellXfs[style]
    const pattern = xf ? child(fills[Number(attr(xf, 'fillId') || 0)], 'patternFill') : undefined
    const type = attr(pattern, 'patternType')
    if (!pattern || !type || type === 'none') return null
    const rgb = attr(child(pattern, 'fgColor'), 'rgb')
    return rgb ? rgb.slice(-6).toUpperCase() : null
  }

  const rels = new Map<string, string>()
  for (const rel of list(child(xml('xl/_rels/workbook.xml.rels'), 'Relationships')?.Relationship)) {
    rels.set(attr(rel, 'Id'), attr(rel, 'Target'))
  }

  const sheets: Sheet[] = []
  for (const entry of list(child(xml('xl/workbook.xml'), 'workbook', 'sheets')?.sheet)) {
    const target = rels.get(attr(entry, 'r:id'))
    if (!target) continue
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
    const worksheet = child(xml(path), 'worksheet')
    if (!worksheet) continue

    const cells = new Map<string, Cell>()
    const hiddenRows = new Set<number>()
    let maxRow = 0
    let maxCol = 0
    for (const row of list(child(worksheet, 'sheetData')?.row)) {
      const hidden = attr(row, 'hidden')
      if (hidden === '1' || hidden === 'true') hiddenRows.add(Number(attr(row, 'r')))
      for (const c of list(row.c)) {
        const { row: r, col } = cellRef(attr(c, 'r'))
        const style = Number(attr(c, 's') || 0)
        const type = attr(c, 't')
        const raw = text(c.v)
        let value: CellValue = null
        if (type === 's') value = sharedStrings[Number(raw)] ?? ''
        else if (type === 'inlineStr') value = richText(child(c, 'is'))
        else if (type === 'b') value = raw === '1'
        else if (type === 'str' || type === 'e') value = raw
        else if (type === 'd') value = raw ? new Date(raw) : null
        else if (raw !== '') value = isDateStyle(style) ? serialToDate(Number(raw)) : Number(raw)
        const formula = 'f' in c
        if (value === '' && !formula) value = null
        cells.set(`${r},${col}`, { value, formula, style })
        maxRow = Math.max(maxRow, r)
        maxCol = Math.max(maxCol, col)
      }
    }
    const merged = list(child(worksheet, 'mergeCells')?.mergeCell).map((m) => {
      const [a, b] = attr(m, 'ref').split(':')
      const start = cellRef(a!)
      const end = cellRef(b ?? a!)
      return { minRow: start.row, minCol: start.col, maxRow: end.row, maxCol: end.col }
    })
    sheets.push({
      name: attr(entry, 'name'),
      maxRow,
      maxCol,
      cell: (row, col) => cells.get(`${row},${col}`),
      merged,
      hiddenRows,
      fillRgb,
    })
  }
  return sheets
}
