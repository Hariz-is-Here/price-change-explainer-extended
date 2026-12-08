import { beforeAll, describe, expect, it } from 'vitest'
import type { H3Event } from 'h3'
import { attemptLogin, createSession, createUser, endSession, requireUser, sessionUser, type SessionUser } from '../server/utils/auth'
import { openDatabase, type Db } from '../server/utils/db'

let db: Db
const password = 'Long enough 2027'

beforeAll(() => {
  db = openDatabase(':memory:')
  createUser(db, { name: 'Buyer', email: 'Buyer@Test.my', role: 'procurement', password })
})

function eventWith(user?: SessionUser): H3Event {
  return { context: { user } } as unknown as H3Event
}

describe('sign-in', () => {
  it('stores a hash, never the password', () => {
    const hash = db.prepare('select password_hash from users where email = ?').pluck().get('buyer@test.my') as string
    expect(hash).not.toContain(password)
    expect(hash.startsWith('$2')).toBe(true)
  })

  it('signs in with the right password and gives a session that ends on logout', () => {
    const result = attemptLogin(db, 'buyer@test.my', password)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const token = createSession(db, result.user.id)
    expect(sessionUser(db, token)?.email).toBe('buyer@test.my')
    expect(db.prepare('select count(*) from sessions where token_hash = ?').pluck().get(token)).toBe(0)
    endSession(db, token)
    expect(sessionUser(db, token)).toBeNull()
  })

  it('gives the same answer for an unknown email and a wrong password', () => {
    const unknown = attemptLogin(db, 'nobody@test.my', password)
    const wrong = attemptLogin(db, 'buyer@test.my', 'wrong password 1')
    expect(unknown.ok).toBe(false)
    expect(wrong.ok).toBe(false)
  })

  it('locks the account for 15 minutes after 5 wrong passwords', () => {
    createUser(db, { name: 'Lock', email: 'lock@test.my', role: 'admin', password })
    const now = new Date('2026-12-08T02:00:00Z')
    let last = attemptLogin(db, 'lock@test.my', 'wrong', now)
    for (let i = 0; i < 4; i++) last = attemptLogin(db, 'lock@test.my', 'wrong', now)
    expect(last).toMatchObject({ ok: false, reason: 'locked' })
    expect(attemptLogin(db, 'lock@test.my', password, new Date('2026-12-08T02:10:00Z'))).toMatchObject({ ok: false, reason: 'locked' })
    expect(attemptLogin(db, 'lock@test.my', password, new Date('2026-12-08T02:16:00Z')).ok).toBe(true)
  })

  it('refuses a disabled account', () => {
    const id = createUser(db, { name: 'Gone', email: 'gone@test.my', role: 'admin', password })
    db.prepare('update users set active = 0 where id = ?').run(id)
    expect(attemptLogin(db, 'gone@test.my', password)).toMatchObject({ ok: false, reason: 'disabled' })
  })
})

describe('roles', () => {
  const supplier: SessionUser = { id: 9, email: 's@test.my', name: 'S', role: 'supplier', vendorId: '0000100001', demo: false }

  it('asks to sign in when there is no session', () => {
    expect(() => requireUser(eventWith())).toThrow(expect.objectContaining({ statusCode: 401 }))
  })

  it('refuses a role that is not on the list', () => {
    expect(() => requireUser(eventWith(supplier), ['item_manager'])).toThrow(expect.objectContaining({ statusCode: 403 }))
    expect(() => requireUser(eventWith(supplier), ['admin', 'procurement'])).toThrow(expect.objectContaining({ statusCode: 403 }))
    expect(requireUser(eventWith(supplier), ['supplier']).vendorId).toBe('0000100001')
  })
})
