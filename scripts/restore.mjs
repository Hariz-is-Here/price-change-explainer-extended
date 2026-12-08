import Database from 'better-sqlite3'
import { copyFileSync, existsSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const file = process.argv[2]
if (!file || !existsSync(file)) {
  console.error('Give the backup file to restore: node scripts/restore.mjs <backup.sqlite>')
  process.exit(1)
}
const check = new Database(resolve(file), { readonly: true })
const result = check.pragma('integrity_check', { simple: true })
check.close()
if (result !== 'ok') {
  console.error(`The backup failed its integrity check: ${result}. Nothing was changed.`)
  process.exit(1)
}
const dataDir = resolve(process.env.NUXT_DATA_DIR || '.data')
const target = join(dataDir, 'app.sqlite')
if (existsSync(target)) {
  const keep = `${target}.before-restore`
  copyFileSync(target, keep)
  console.log(`The current database was kept as ${keep}`)
}
for (const extra of ['-wal', '-shm']) rmSync(`${target}${extra}`, { force: true })
copyFileSync(resolve(file), target)
console.log(`Restored ${file} to ${target}. Start the app again.`)
