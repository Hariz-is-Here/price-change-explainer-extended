import type { ImportIssueRow, ImportRunRow } from '../../../shared/rows'
import { requireUser } from '../../utils/auth'
import { useDb } from '../../utils/db'
import { configuredFolders, type ImportSummary } from '../../utils/import'
import { getSetting } from '../../utils/settings'

export default defineEventHandler((event) => {
  requireUser(event, ['admin'])
  const db = useDb()
  const runs = db.prepare('select id, started_at, finished_at, status, summary from import_runs order by id desc limit 10').all() as ImportRunRow[]
  const latest = runs[0]
  const issues = latest
    ? db.prepare('select severity, code, message, source_file, source_row from import_issues where run_id = ? order by case severity when \'error\' then 0 when \'warning\' then 1 else 2 end, id limit 500').all(latest.id) as ImportIssueRow[]
    : []
  const folders = configuredFolders()
  return {
    folders: folders ? { ...folders, sample: getSetting('useSampleData') === 'true' } : null,
    runs: runs.map(r => ({ ...r, summary: r.summary ? JSON.parse(r.summary) as ImportSummary : null })),
    issues,
  }
})
