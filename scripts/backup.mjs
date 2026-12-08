import Database from 'better-sqlite3'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const dataDir = resolve(process.env.NUXT_DATA_DIR || '.data')
const source = join(dataDir, 'app.sqlite')
const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')
const target = resolve(process.argv[2] || join(dataDir, 'backups', `app-${stamp}.sqlite`))

if (!existsSync(source)) {
  console.error(`No database at ${source}. Set NUXT_DATA_DIR to the data folder.`)
  process.exit(1)
}
mkdirSync(dirname(target), { recursive: true })
const db = new Database(source, { readonly: true, fileMustExist: true })
await db.backup(target)
db.close()
const check = new Database(target, { readonly: true })
const result = check.pragma('integrity_check', { simple: true })
const submissions = check.prepare('select count(*) from submissions').pluck().get()
check.close()
if (result !== 'ok') {
  console.error(`Backup written to ${target} but the integrity check said: ${result}`)
  process.exit(1)
}
console.log(`Backup written to ${target} (${submissions} submissions, integrity ok)`)
