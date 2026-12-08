import { readFileSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { unzipSync } from 'fflate'

const ALLOWED_TYPES = new Set(['.csv', '.txt', '.xlsx'])
const MAX_FILE_BYTES = 20 * 1024 * 1024
const MAX_UNZIPPED_BYTES = 100 * 1024 * 1024
const MAX_COMPRESSION_RATIO = 100

export function isExcelTempFile(name: string): boolean {
  return name.startsWith('~$')
}

export function checkFile(path: string): string | null {
  const suffix = extname(path).toLowerCase()
  if (!ALLOWED_TYPES.has(suffix)) return `file type '${suffix || 'none'}' is not accepted (only .csv, .txt and .xlsx)`
  const size = statSync(path).size
  if (size === 0) return 'the file is empty'
  if (size > MAX_FILE_BYTES) return `the file is ${Math.floor(size / (1024 * 1024))} MB, more than the 20 MB limit`
  const bytes = readFileSync(path)
  if (suffix === '.xlsx') {
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4B) return 'not a real .xlsx file (it may be renamed or damaged)'
    let total = 0
    let refusal: string | null = null
    try {
      unzipSync(bytes, {
        filter: (file) => {
          total += file.originalSize
          if (file.name.toLowerCase().endsWith('vbaproject.bin')) refusal ??= 'the workbook contains macros'
          if (file.originalSize > 1024 * 1024 && file.size && file.originalSize / file.size > MAX_COMPRESSION_RATIO) {
            refusal ??= 'the workbook is compressed in a suspicious way'
          }
          return false
        },
      })
    }
    catch {
      return 'not a real .xlsx file (it may be renamed or damaged)'
    }
    if (total > MAX_UNZIPPED_BYTES) return 'the workbook unpacks to more than 100 MB'
    return refusal
  }
  if (bytes.subarray(0, 65536).includes(0)) return 'not a text file'
  return null
}
