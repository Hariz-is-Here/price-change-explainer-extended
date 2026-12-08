import type { SubmissionRow } from '../../../shared/rows'
import { requireUser } from '../../utils/auth'
import { useDb } from '../../utils/db'
import { todayInMalaysia } from '../../utils/submissions'

export default defineEventHandler((event) => {
  const user = requireUser(event, ['supplier'])
  const rows = useDb().prepare(`select s.id, s.material, m.description, s.price, s.currency, s.per, s.effective_date, s.reason, s.status,
      s.submitted_at, s.decided_at, s.decision_note, s.change_pct
    from submissions s left join materials m on m.material = s.material
    where s.vendor_id = ? order by s.submitted_at desc, s.id desc`).all(user.vendorId) as SubmissionRow[]
  const today = todayInMalaysia()
  return rows.map(r => ({ ...r, inEffect: r.status === 'approved' && r.effective_date <= today }))
})
