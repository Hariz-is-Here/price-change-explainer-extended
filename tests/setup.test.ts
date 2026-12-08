import { describe, expect, it } from 'vitest'
import { setupSchema } from '../shared/validation'
import { attemptLogin, createUser } from '../server/utils/auth'
import { openDatabase } from '../server/utils/db'
import { runImport, sampleFolders } from '../server/utils/import'
import { createDemoAccounts, DEMO_PASSWORD, folderProblems, setupNeeded } from '../server/utils/setup'

describe('first-run setup', () => {
  it('is only open in the installed app while there are no accounts', () => {
    const db = openDatabase(':memory:')
    process.env.NUXT_INSTALLED = 'true'
    expect(setupNeeded(db)).toBe(true)
    createUser(db, { name: 'Admin', email: 'a@example.test', role: 'admin', password: 'Long enough 2027' })
    expect(setupNeeded(db)).toBe(false)
    delete process.env.NUXT_INSTALLED
    expect(setupNeeded(openDatabase(':memory:'))).toBe(false)
  })

  it('checks the two folders', () => {
    const sample = sampleFolders()
    expect(folderProblems(sample.exportsDir, sample.companyFilesDir)).toEqual([])
    expect(folderProblems('C:/does/not/exist', sample.companyFilesDir)[0]).toContain('does not exist')
    expect(folderProblems(sample.companyFilesDir, sample.exportsDir).length).toBeGreaterThan(0)
  })

  it('needs the folders or the sample, and a strong admin password', () => {
    const base = { apiKey: 'fake-key-for-tests-only-0123456789', useSample: false, adminName: 'Ali', adminEmail: 'ali@example.test', adminPassword: 'Long enough 2027' }
    expect(setupSchema.safeParse(base).success).toBe(false)
    expect(setupSchema.safeParse({ ...base, useSample: true }).success).toBe(true)
    expect(setupSchema.safeParse({ ...base, useSample: true, adminPassword: 'short' }).success).toBe(false)
  })

  it('makes demo accounts for the sample, marked as demo', () => {
    const db = openDatabase(':memory:')
    runImport(db, sampleFolders())
    const admin = createUser(db, { name: 'Admin', email: 'a@example.test', role: 'admin', password: 'Long enough 2027' })
    createDemoAccounts(db, admin)
    const result = attemptLogin(db, 'supplier@demo.test', DEMO_PASSWORD)
    expect(result.ok && result.user.demo && result.user.vendorId).toBe('100009')
    expect(db.prepare('select count(*) from users where demo = 1').pluck().get()).toBe(3)
  })
})
