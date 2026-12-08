import { createError } from 'h3'
import { createUserSchema } from '../../../shared/validation'
import { audit } from '../../utils/audit'
import { createUser, requireUser } from '../../utils/auth'
import { useDb } from '../../utils/db'
import { readValidBody } from '../../utils/validate'

export default defineEventHandler(async (event) => {
  const admin = requireUser(event, ['admin'])
  const input = await readValidBody(event, createUserSchema)
  const db = useDb()
  if (db.prepare('select 1 from users where email = ?').get(input.email)) {
    throw createError({ statusCode: 409, statusMessage: 'An account with this email already exists' })
  }
  if (input.role === 'supplier' && !db.prepare('select 1 from vendors where vendor_id = ?').get(input.vendorId)) {
    throw createError({ statusCode: 400, statusMessage: 'Choose a supplier from the list' })
  }
  const id = createUser(db, input, admin.id)
  audit(db, {
    userId: admin.id, userEmail: admin.email, action: 'user.create', entity: 'user', entityId: id,
    newValue: { email: input.email, name: input.name, role: input.role, vendorId: input.role === 'supplier' ? input.vendorId : null },
    requestId: event.context.requestId,
  })
  return { id }
})
