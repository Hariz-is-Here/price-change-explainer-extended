import { audit } from '../../utils/audit'
import { clearSessionCookie, endSession, readSessionToken, type SessionUser } from '../../utils/auth'
import { useDb } from '../../utils/db'

export default defineEventHandler((event) => {
  const db = useDb()
  const user = event.context.user as SessionUser | undefined
  endSession(db, readSessionToken(event))
  clearSessionCookie(event)
  if (user) audit(db, { userId: user.id, userEmail: user.email, action: 'logout', requestId: event.context.requestId })
  return { ok: true }
})
