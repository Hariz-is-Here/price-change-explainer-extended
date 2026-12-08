import type { OutboxRow } from '../../shared/rows'
import { requireUser } from '../utils/auth'
import { useDb } from '../utils/db'

export default defineEventHandler((event) => {
  const user = requireUser(event)
  return useDb().prepare('select id, at, subject, body from outbox where to_user_id = ? or to_role = ? order by id desc limit 20').all(user.id, user.role) as OutboxRow[]
})
