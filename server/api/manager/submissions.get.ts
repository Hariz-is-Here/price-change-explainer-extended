import { getQuery } from 'h3'
import type { SubmissionRow } from '../../../shared/rows'
import { requireUser } from '../../utils/auth'
import { useDb } from '../../utils/db'

export default defineEventHandler((event) => {
  requireUser(event, ['item_manager', 'procurement', 'admin'])
  const status = getQuery(event).status
  const where = status === 'pending' ? `where s.status = 'pending'` : status === 'decided' ? `where s.status <> 'pending'` : ''
  const rows = useDb().prepare(`select s.*, m.description, v.name as vendor_name, v.in_sap, su.name as submitted_by_name, d.name as decided_by_name
    from submissions s
    left join materials m on m.material = s.material
    left join vendors v on v.vendor_id = s.vendor_id
    left join users su on su.id = s.submitted_by
    left join users d on d.id = s.decided_by
    ${where} order by s.submitted_at ${status === 'pending' ? 'asc' : 'desc'}, s.id limit 300`).all() as SubmissionRow[]
  return rows.map(r => ({ ...r, flags: JSON.parse(r.flags || '[]') as string[] }))
})
