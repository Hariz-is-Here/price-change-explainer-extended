import { getQuery, setHeader } from 'h3'
import { audit } from '../../utils/audit'
import { requireUser } from '../../utils/auth'
import { useDb } from '../../utils/db'
import { sapExportCsv } from '../../utils/sap-export'

export default defineEventHandler((event) => {
  const user = requireUser(event, ['item_manager'])
  const db = useDb()
  const all = getQuery(event).all === '1'
  const rows = db.prepare(`select s.*, d.name as decided_by_name from submissions s left join users d on d.id = s.decided_by
    where s.status = 'approved' ${all ? '' : 'and s.exported_at is null'} order by s.effective_date, s.id`).all() as Record<string, string | number>[]
  const now = new Date().toISOString()
  const mark = db.prepare('update submissions set exported_at = ? where id = ? and exported_at is null')
  db.transaction(() => {
    for (const row of rows) mark.run(now, row.id)
    audit(db, { userId: user.id, userEmail: user.email, action: 'sap_export', entity: 'export', newValue: { submissions: rows.map(r => r.id), all }, requestId: event.context.requestId })
  })()
  setHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setHeader(event, 'content-disposition', `attachment; filename="SAP_PRICE_UPDATE_${now.slice(0, 10)}.csv"`)
  return sapExportCsv(rows)
})
