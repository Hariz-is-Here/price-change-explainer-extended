import { createError } from 'h3'
import { requireUser } from '../../utils/auth'
import { useDb } from '../../utils/db'
import { configuredFolders, runImport } from '../../utils/import'
import { log } from '../../utils/log'

export default defineEventHandler((event) => {
  const admin = requireUser(event, ['admin'])
  const folders = configuredFolders()
  if (!folders) throw createError({ statusCode: 400, statusMessage: 'The two data folders are not set yet' })
  const summary = runImport(useDb(), folders, admin, event.context.requestId)
  log('info', 'import finished', { requestId: event.context.requestId, runId: summary.runId, status: summary.status, errors: summary.errors })
  return summary
})
