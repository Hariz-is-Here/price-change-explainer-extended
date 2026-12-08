import type { SessionUser } from '../../utils/auth'
import { useDb } from '../../utils/db'

export default defineEventHandler((event) => {
  const user = event.context.user as SessionUser | undefined
  if (!user) return { user: null }
  const vendor = user.vendorId
    ? useDb().prepare('select name, in_sap from vendors where vendor_id = ?').get(user.vendorId) as { name: string, in_sap: number } | undefined
    : undefined
  return { user: { ...user, vendorName: vendor?.name ?? null } }
})
