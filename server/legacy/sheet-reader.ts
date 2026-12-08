import { issue, type Issue, type Source } from './common'
import type { CellValue, Sheet } from './xlsx'

export function norm(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9%]/g, '')
}

function isYellowish(rgb: string): boolean {
  const red = parseInt(rgb.slice(0, 2), 16)
  const green = parseInt(rgb.slice(2, 4), 16)
  const blue = parseInt(rgb.slice(4, 6), 16)
  return red >= 0xE0 && green >= 0xC0 && blue <= 0xD8 && red - blue >= 0x20
}

function columnLetters(col: number): string {
  let letters = ''
  while (col > 0) {
    const rest = (col - 1) % 26
    letters = String.fromCharCode(65 + rest) + letters
    col = Math.floor((col - 1) / 26)
  }
  return letters
}

export class SheetReader {
  readonly issues: Issue[] = []
  private readonly mergedValues = new Map<string, CellValue>()

  constructor(readonly sheet: Sheet, readonly file: string, useMerged: boolean) {
    if (useMerged) {
      for (const block of sheet.merged) {
        const topLeft = sheet.cell(block.minRow, block.minCol)?.value ?? null
        for (let row = block.minRow; row <= block.maxRow; row++) {
          for (let col = block.minCol; col <= block.maxCol; col++) {
            if (row !== block.minRow || col !== block.minCol) this.mergedValues.set(`${row},${col}`, topLeft)
          }
        }
      }
    }
  }

  get maxRow(): number {
    return this.sheet.maxRow
  }

  get maxCol(): number {
    return this.sheet.maxCol
  }

  source(row: number): Source {
    return { file: this.file, sheet: this.sheet.name, row }
  }

  raw(row: number, col: number): CellValue {
    return this.sheet.cell(row, col)?.value ?? null
  }

  value(row: number, col: number): CellValue {
    const cell = this.sheet.cell(row, col)
    let value = cell?.value ?? null
    if (value === null && this.mergedValues.has(`${row},${col}`)) value = this.mergedValues.get(`${row},${col}`) ?? null
    if (cell?.formula) {
      this.issues.push(issue('warning', 'formula_ignored',
        `cell ${columnLetters(col)}${row} holds a formula; it is not run and the cell is treated as empty`, this.source(row)))
      return null
    }
    if (typeof value === 'boolean') {
      this.issues.push(issue('warning', 'odd_cell',
        `cell ${columnLetters(col)}${row} has unexpected content; treated as empty`, this.source(row)))
      return null
    }
    return value
  }

  rowIsEmpty(row: number): boolean {
    for (let col = 1; col <= this.maxCol; col++) {
      if (this.value(row, col) !== null) return false
    }
    return true
  }

  rowIsYellow(row: number): boolean {
    for (let col = 1; col <= this.maxCol; col++) {
      const cell = this.sheet.cell(row, col)
      const rgb = cell ? this.sheet.fillRgb(cell.style) : null
      if (rgb && isYellowish(rgb)) return true
    }
    return false
  }

  rowIsHidden(row: number): boolean {
    return this.sheet.hiddenRows.has(row)
  }

  findHeader(synonyms: Record<string, string>, minimum: number, lastRow = 25): { row: number, columns: Record<string, number> } | null {
    for (let row = 1; row <= Math.min(this.maxRow, lastRow); row++) {
      const columns: Record<string, number> = {}
      for (let col = 1; col <= this.maxCol; col++) {
        const value = this.raw(row, col)
        if (typeof value === 'string' && norm(value) in synonyms) {
          const field = synonyms[norm(value)]!
          if (!(field in columns)) columns[field] = col
        }
      }
      if (Object.keys(columns).length >= minimum) return { row, columns }
    }
    return null
  }
}
