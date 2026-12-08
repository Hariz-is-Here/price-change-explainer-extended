import { passwordSchema } from '../../shared/validation'
import { audit } from '../utils/audit'
import { createUser } from '../utils/auth'
import { useDb } from '../utils/db'
import { configuredFolders, runImport } from '../utils/import'
import { log } from '../utils/log'
import { getSetting } from '../utils/settings'

export default defineNitroPlugin(() => {
  const db = useDb()
  const users = db.prepare('select count(*) from users').pluck().get() as number
  const email = getSetting('initialAdminEmail')
  const password = getSetting('initialAdminPassword')
  if (users === 0 && email && password) {
    const strong = passwordSchema.safeParse(password)
    if (!strong.success) {
      log('error', 'NUXT_INITIAL_ADMIN_PASSWORD is too weak, no administrator created', { rule: strong.error.issues[0]?.message })
    }
    else {
      const id = createUser(db, { name: getSetting('initialAdminName') || 'Administrator', email, role: 'admin', password })
      audit(db, { userId: id, userEmail: email, action: 'user.create', entity: 'user', entityId: id, newValue: { role: 'admin', from: 'environment' } })
      log('info', 'first administrator created from the environment', { userId: id })
    }
  }
  else if (users === 0) {
    log('warn', 'no accounts yet: set NUXT_INITIAL_ADMIN_EMAIL and NUXT_INITIAL_ADMIN_PASSWORD, or use the first-run page of the installed app')
  }

  const materials = db.prepare('select count(*) from materials').pluck().get() as number
  const folders = configuredFolders()
  if (materials === 0 && folders) {
    try {
      const summary = runImport(db, folders)
      log('info', 'first import done', { runId: summary.runId, status: summary.status, errors: summary.errors, unitCosts: `${summary.unitCostsRebuilt}/${summary.unitCostsChecked}` })
    }
    catch (error) {
      log('error', 'first import failed', { error: (error as Error).message })
    }
  }
})
