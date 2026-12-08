import { createError, getRequestIP } from 'h3'
import { loginSchema } from '../../../shared/validation'
import { audit } from '../../utils/audit'
import { attemptLogin, createSession, setSessionCookie } from '../../utils/auth'
import { useDb } from '../../utils/db'
import { overLimit } from '../../utils/rate-limit'
import { readValidBody } from '../../utils/validate'

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
  if (overLimit(`login:${ip}`, 100, 15 * 60 * 1000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many sign-in attempts from this computer. Wait 15 minutes and try again.' })
  }
  const { email, password } = await readValidBody(event, loginSchema)
  const db = useDb()
  const result = attemptLogin(db, email, password)
  if (!result.ok) {
    audit(db, { userId: result.userId ?? null, userEmail: email, action: 'login.failed', reason: result.reason, requestId: event.context.requestId })
    if (result.reason === 'locked') {
      throw createError({ statusCode: 423, statusMessage: 'This account is locked for 15 minutes after too many failed sign-ins. Try again later or ask the administrator to unlock it.' })
    }
    throw createError({ statusCode: 401, statusMessage: 'The email or password is not right, or the account is disabled.' })
  }
  setSessionCookie(event, createSession(db, result.user.id))
  audit(db, { userId: result.user.id, userEmail: result.user.email, action: 'login', requestId: event.context.requestId })
  return { user: result.user }
})
