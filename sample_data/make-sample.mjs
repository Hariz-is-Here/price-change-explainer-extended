import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const SAMPLE_PRODUCTS = ['200001', '200002', '200004']
const HERE = dirname(fileURLToPath(import.meta.url))

const stripZeros = text => String(text).trim().replace(/^0+/, '') || '0'
const readLines = path => readFileSync(path).toString('latin1').match(/[^\n]*\n|[^\n]+$/g) ?? []
const writeLines = (path, lines) => writeFileSync(path, Buffer.from(lines.join(''), 'latin1'))
const fields = line => line.replace(/\r?\n$/, '').split(';').map(p => p.trim())
const isDigits = text => /^\d+$/.test(text)

function holdoutProducts() {
  const text = readFileSync(join(HERE, '..', 'eval', 'holdout.txt'), 'utf8')
  return new Set([...text.matchAll(/^(\d{6})\s{2,}\S/gm)].map(m => m[1]))
}

function numberAfter(parts, label) {
  for (const part of parts) {
    const match = new RegExp(`^${label}$`).exec(part)
    if (match) return stripZeros(match[1])
  }
  return null
}

function countAfterLabel(parts) {
  const index = parts.findIndex(p => p.endsWith(':'))
  if (index < 0) return null
  const number = parts.slice(index + 1).find(isDigits)
  return number === undefined ? null : Number(number)
}

function lowerCount(line, label, leftOut) {
  const match = new RegExp(`${label}(;*\\s*)(\\d+)`).exec(line)
  if (!match || !leftOut) return line
  const start = match.index + match[0].length - match[2].length
  return line.slice(0, start) + String(Number(match[2]) - leftOut) + line.slice(start + match[2].length)
}

function reportWidth(lines) {
  for (let i = 0; i + 1 < lines.length; i++) {
    const parts = fields(lines[i])
    const dashes = fields(lines[i + 1])
    if (parts.every(Boolean) && dashes.some(Boolean) && dashes.every(p => /^-*$/.test(p))) return parts.length
  }
  return null
}

function cutBomReport(path, out) {
  const lines = readLines(path)
  const width = reportWidth(lines)
  const kept = []
  let leftOut = 0
  for (let line of lines) {
    const parts = fields(line)
    if (isDigits(parts[0])) {
      if (SAMPLE_PRODUCTS.includes(stripZeros(parts[0]))) kept.push(line)
      else if (parts.length === width) leftOut++
      continue
    }
    if (parts[0] === '*' && !SAMPLE_PRODUCTS.includes(numberAfter(parts, '(?:Components for|Material cost) (\\d+):'))) continue
    if (parts[0] === '**') line = lowerCount(line, 'Total lines', leftOut)
    kept.push(line)
  }
  writeLines(join(out, path.split(/[\\/]/).pop()), kept)
}

function cutPriceConditions(path, items, out) {
  const lines = readLines(path)
  const width = reportWidth(lines)
  const kept = []
  const leftOutByVendor = new Map()
  let leftOut = 0
  for (let line of lines) {
    const parts = fields(line)
    if (isDigits(parts[0])) {
      if (parts.length > 2 && items.has(stripZeros(parts[2]))) kept.push(line)
      else if (parts.length === width) {
        leftOut++
        const vendor = stripZeros(parts[0])
        leftOutByVendor.set(vendor, (leftOutByVendor.get(vendor) ?? 0) + 1)
      }
      continue
    }
    if (parts[0] === '*') {
      const vendorLeftOut = leftOutByVendor.get(numberAfter(parts, 'Vendor (\\d+):')) ?? 0
      if (countAfterLabel(parts) === vendorLeftOut) continue
      line = lowerCount(line, 'Vendor \\d+:', vendorLeftOut)
    }
    else if (parts[0] === '**') {
      line = lowerCount(line, 'Total conditions', leftOut)
    }
    kept.push(line)
  }
  writeLines(join(out, path.split(/[\\/]/).pop()), kept)
}

function cutSe16(path, keep, out) {
  const lines = readLines(path)
  let header = null
  const kept = []
  let leftOut = 0
  for (const line of lines) {
    const text = line.replace(/\r?\n$/, '')
    if (!text.trim() || /^\s*(Table:|Number of entries selected:)/.test(text)) {
      kept.push(line)
      continue
    }
    const parts = text.split('\t').map(p => p.trim())
    if (header === null) header = parts
    else if (parts.length === header.length && !keep(Object.fromEntries(header.map((h, i) => [h, parts[i]])))) {
      leftOut++
      continue
    }
    kept.push(line)
  }
  writeLines(join(out, path.split(/[\\/]/).pop()), kept.map(line => lowerCount(line, 'Number of entries selected:', leftOut)))
}

function main() {
  const { values } = parseArgs({ options: { exports: { type: 'string' }, company: { type: 'string' }, out: { type: 'string', default: HERE } } })
  if (!values.exports || !values.company) {
    console.error('Usage: node sample_data/make-sample.mjs --exports <folder> --company <folder>')
    process.exit(1)
  }
  const unseen = SAMPLE_PRODUCTS.filter(p => holdoutProducts().has(p))
  if (unseen.length) {
    console.error(`Refused: ${unseen.join(', ')} are kept unseen for the evaluation.`)
    process.exit(2)
  }
  const exportsDir = resolve(values.exports)
  const companyDir = resolve(values.company)
  const out = resolve(values.out)

  const items = new Set()
  for (const line of readLines(join(exportsDir, 'SAP_EXPORT_BOM.csv'))) {
    const parts = fields(line)
    if (isDigits(parts[0]) && SAMPLE_PRODUCTS.includes(stripZeros(parts[0])) && parts[3]) items.add(stripZeros(parts[3]))
  }
  const vendors = new Set()
  for (const line of readLines(join(exportsDir, 'SAP_EXPORT_PRICE_CONDITIONS.csv'))) {
    const parts = fields(line)
    if (isDigits(parts[0]) && parts.length > 2 && items.has(stripZeros(parts[2]))) vendors.add(stripZeros(parts[0]))
  }

  const outExports = join(out, 'exports')
  const outBoms = join(out, 'company_files', 'Old Product Bom')
  const outLists = join(out, 'company_files', 'price_lists')
  for (const folder of [outExports, outBoms, outLists]) {
    if (existsSync(folder)) rmSync(folder, { recursive: true })
    mkdirSync(folder, { recursive: true })
  }

  cutBomReport(join(exportsDir, 'SAP_EXPORT_BOM.csv'), outExports)
  cutBomReport(join(exportsDir, 'SAP_EXPORT_COSTED_BOM.csv'), outExports)
  cutPriceConditions(join(exportsDir, 'SAP_EXPORT_PRICE_CONDITIONS.csv'), items, outExports)
  cutSe16(join(exportsDir, 'SE16_LFA1.txt'), row => vendors.has(stripZeros(row.LIFNR)), outExports)
  cutSe16(join(exportsDir, 'SE16_MARA.txt'), row => items.has(stripZeros(row.MATNR)) || SAMPLE_PRODUCTS.includes(stripZeros(row.MATNR)), outExports)
  copyFileSync(join(exportsDir, 'SE16_TCURR.txt'), join(outExports, 'SE16_TCURR.txt'))

  let copied = 0
  const copyFrom = (folder, target, test) => {
    if (!existsSync(folder)) return
    for (const name of readdirSync(folder).sort()) {
      if (test(name)) {
        copyFileSync(join(folder, name), join(target, name))
        copied++
      }
    }
  }
  copyFrom(join(companyDir, 'Old Product Bom'), outBoms, name => SAMPLE_PRODUCTS.includes(/^OldBOM_FY\d+_(\d+)_/.exec(name)?.[1]))
  copyFrom(join(companyDir, 'price_lists'), outLists, name => items.has(/^PriceList_(\d+)_/.exec(name)?.[1]))

  console.log(`Sample written to ${out}: products ${SAMPLE_PRODUCTS.join(', ')}, ${items.size} items, ${vendors.size} suppliers in SAP, ${copied} Excel files.`)
}

main()
