import { createError, getRouterParam } from 'h3'
import { updateUserSchema } from '../../../../shared/validation'
import { audit } from '../../../utils/audit'
import { endAllSessions, hashPassword, requireUser } from '../../../utils/auth'
import { useDb } from '../../../utils/db'
import { idParam, readValidBody } from '../../../utils/validate'

export default defineEventHandler(async (event) => {
  const admin = requireUser(event, ['admin'])
  const id = idParam(getRouterParam(event, 'id'))
  const input = await readValidBody(event, updateUserSchema)
  const db = useDb()
  const user = db.prepare('select id, email, active from users where id = ?').get(id) as { id: number, email: string, active: number } | undefined
  if (!user) throw createError({ statusCode: 404, statusMessage: 'Account not found' })
  if (id === admin.id && input.active === false) throw createError({ statusCode: 400, statusMessage: 'You cannot disable your own account' })

  const requestId = event.context.requestId
  if (input.active !== undefined && input.active !== (user.active === 1)) {
    db.prepare('update users set active = ? where id = ?').run(input.active ? 1 : 0, id)
    if (!input.active) endAllSessions(db, id)
    audit(db, { userId: admin.id, userEmail: admin.email, action: input.active ? 'user.enable' : 'user.disable', entity: 'user', entityId: id,
      oldValue: { active: user.active === 1 }, newValue: { active: input.active }, requestId })
  }
  if (input.password) {
    db.prepare('update users set password_hash = ?, failed_logins = 0, locked_until = null where id = ?').run(hashPassword(input.password), id)
    endAllSessions(db, id)
    audit(db, { userId: admin.id, userEmail: admin.email, action: 'user.password_reset', entity: 'user', entityId: id, requestId })
  }
  if (input.unlock) {
    db.prepare('update users set failed_logins = 0, locked_until = null where id = ?').run(id)
    audit(db, { userId: admin.id, userEmail: admin.email, action: 'user.unlock', entity: 'user', entityId: id, requestId })
  }
  return { ok: true }
})
