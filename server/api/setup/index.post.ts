import { createError } from 'h3'
import { setupSchema } from '../../../shared/validation'
import { audit } from '../../utils/audit'
import { createSession, createUser, setSessionCookie } from '../../utils/auth'
import { useDb } from '../../utils/db'
import { runImport, sampleFolders } from '../../utils/import'
import { checkKey } from '../../utils/llm'
import { log } from '../../utils/log'
import { saveSettings } from '../../utils/settings'
import { createDemoAccounts, folderProblems, requireSetupOpen } from '../../utils/setup'
import { readValidBody } from '../../utils/validate'

export default defineEventHandler(async (event) => {
  const db = useDb()
  requireSetupOpen(event, db)
  const input = await readValidBody(event, setupSchema)
  const keyProblem = await checkKey(input.apiKey, input.model)
  if (keyProblem) throw createError({ statusCode: 400, statusMessage: `Key check failed: ${keyProblem}`, data: { fields: { apiKey: keyProblem } } })
  if (!input.useSample) {
    const problems = folderProblems(input.exportsDir, input.companyFilesDir)
    if (problems.length) throw createError({ statusCode: 400, statusMessage: problems[0], data: { fields: { exportsDir: problems.join('. ') } } })
  }

  saveSettings({
    openaiApiKey: input.apiKey,
    openaiModel: input.model,
    useSampleData: input.useSample ? 'true' : 'false',
    exportsDir: input.useSample ? '' : input.exportsDir,
    companyFilesDir: input.useSample ? '' : input.companyFilesDir,
  })
  const folders = input.useSample ? sampleFolders() : { exportsDir: input.exportsDir, companyFilesDir: input.companyFilesDir }
  const summary = runImport(db, folders, null, event.context.requestId)
  const adminId = createUser(db, { name: input.adminName, email: input.adminEmail, role: 'admin', password: input.adminPassword })
  audit(db, { userId: adminId, userEmail: input.adminEmail, action: 'user.create', entity: 'user', entityId: adminId, newValue: { role: 'admin', from: 'first-run setup' }, requestId: event.context.requestId })
  if (input.useSample) createDemoAccounts(db, adminId)
  setSessionCookie(event, createSession(db, adminId))
  log('info', 'first-run setup done', { requestId: event.context.requestId, sample: input.useSample, importStatus: summary.status })
  return { ok: true, sample: input.useSample, import: summary }
})
