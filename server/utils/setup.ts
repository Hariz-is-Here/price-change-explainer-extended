import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createError, getRequestIP, type H3Event } from 'h3'
import { EXPORT_FILES, findFile, findFolder } from '../legacy/load'
import { createUser } from './auth'
import type { Db } from './db'
import { isInstalled } from './settings'

export const DEMO_PASSWORD = 'Demo password 2027'
export const DEMO_SUPPLIER = '100009'

const LOCAL = ['127.0.0.1', '::1', '::ffff:127.0.0.1']

export function setupNeeded(db: Db): boolean {
  return isInstalled() && (db.prepare('select count(*) from users').pluck().get() as number) === 0
}

export function requireSetupOpen(event: H3Event, db: Db): void {
  if (!setupNeeded(db)) throw createError({ statusCode: 404, statusMessage: 'Setup is already done' })
  if (!LOCAL.includes(getRequestIP(event) ?? '')) throw createError({ statusCode: 403, statusMessage: 'Setup only works on this computer' })
}

export function folderProblems(exportsDir: string, companyFilesDir: string): string[] {
  const problems: string[] = []
  if (!exportsDir || !existsSync(exportsDir)) problems.push(`The exports folder ${exportsDir || '(empty)'} does not exist`)
  else {
    const missing = Object.values(EXPORT_FILES).filter(name => !findFile(exportsDir, name))
    if (missing.length) problems.push(`The exports folder has no ${missing.join(', ')}`)
  }
  if (!companyFilesDir || !existsSync(companyFilesDir)) problems.push(`The company files folder ${companyFilesDir || '(empty)'} does not exist`)
  else {
    for (const name of ['Old Product Bom', 'price_lists']) {
      if (!findFolder(companyFilesDir, name)) problems.push(`The company files folder has no '${name}' folder inside ${join(companyFilesDir)}`)
    }
  }
  return problems
}

export function createDemoAccounts(db: Db, adminId: number): void {
  const vendor = db.prepare('select vendor_id from vendors where vendor_id = ?').pluck().get(DEMO_SUPPLIER) as string | undefined
  if (vendor) createUser(db, { name: 'Demo supplier', email: 'supplier@demo.test', role: 'supplier', vendorId: vendor, password: DEMO_PASSWORD, demo: true }, adminId)
  createUser(db, { name: 'Demo item manager', email: 'manager@demo.test', role: 'item_manager', password: DEMO_PASSWORD, demo: true }, adminId)
  createUser(db, { name: 'Demo buyer', email: 'buyer@demo.test', role: 'procurement', password: DEMO_PASSWORD, demo: true }, adminId)
}
