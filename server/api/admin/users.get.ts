import type { UserRow, VendorRow } from '../../../shared/rows'
import { requireUser } from '../../utils/auth'
import { useDb } from '../../utils/db'

export default defineEventHandler((event) => {
  requireUser(event, ['admin'])
  const db = useDb()
  const users = db.prepare(`select u.id, u.email, u.name, u.role, u.vendor_id, v.name as vendor_name, u.active, u.demo,
      u.locked_until, u.failed_logins, u.created_at
    from users u left join vendors v on v.vendor_id = u.vendor_id order by u.role, u.name`).all() as UserRow[]
  const vendors = db.prepare('select vendor_id, name, in_sap from vendors order by in_sap desc, name').all() as VendorRow[]
  return { users, vendors }
})
