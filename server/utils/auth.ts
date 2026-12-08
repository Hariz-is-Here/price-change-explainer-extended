import bcrypt from 'bcryptjs'
import { createHash, randomBytes } from 'node:crypto'
import { createError, deleteCookie, getCookie, setCookie, type H3Event } from 'h3'
import type { Role } from '../../shared/validation'
import type { Db } from './db'
import { getSetting } from './settings'

export const SESSION_COOKIE = 'pce_session'
export const SESSION_HOURS = 8
export const MAX_FAILED_LOGINS = 5
export const LOCK_MINUTES = 15
const BCRYPT_ROUNDS = 12

export interface SessionUser {
  id: number
  email: string
  name: string
  role: Role
  vendorId: string | null
  demo: boolean
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_ROUNDS)
}

export function checkPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash)
}

let dummy: string | undefined

function dummyHash(): string {
  dummy ??= hashPassword(randomBytes(16).toString('hex'))
  return dummy
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function createSession(db: Db, userId: number): string {
  const token = randomBytes(32).toString('base64url')
  const now = new Date()
  const expires = new Date(now.getTime() + SESSION_HOURS * 3600 * 1000)
  db.prepare('insert into sessions (token_hash, user_id, created_at, expires_at) values (?, ?, ?, ?)')
    .run(tokenHash(token), userId, now.toISOString(), expires.toISOString())
  return token
}

export function sessionUser(db: Db, token: string | undefined): SessionUser | null {
  if (!token) return null
  const row = db.prepare(`select u.id, u.email, u.name, u.role, u.vendor_id, u.demo, s.expires_at
    from sessions s join users u on u.id = s.user_id
    where s.token_hash = ? and u.active = 1`).get(tokenHash(token)) as Record<string, string | number | null> | undefined
  if (!row || String(row.expires_at) < new Date().toISOString()) return null
  return {
    id: Number(row.id),
    email: String(row.email),
    name: String(row.name),
    role: row.role as Role,
    vendorId: row.vendor_id ? String(row.vendor_id) : null,
    demo: Number(row.demo) === 1,
  }
}

export function endSession(db: Db, token: string | undefined): void {
  if (token) db.prepare('delete from sessions where token_hash = ?').run(tokenHash(token))
}

export function endAllSessions(db: Db, userId: number): void {
  db.prepare('delete from sessions where user_id = ?').run(userId)
}

export function setSessionCookie(event: H3Event, token: string): void {
  setCookie(event, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: getSetting('cookieSecure') === 'true',
    path: '/',
    maxAge: SESSION_HOURS * 3600,
  })
}

export function clearSessionCookie(event: H3Event): void {
  deleteCookie(event, SESSION_COOKIE, { path: '/' })
}

export function readSessionToken(event: H3Event): string | undefined {
  return getCookie(event, SESSION_COOKIE)
}

export type LoginResult =
  | { ok: true, user: SessionUser }
  | { ok: false, reason: 'unknown' | 'wrong password' | 'locked' | 'disabled', userId?: number, lockedUntil?: string }

export function attemptLogin(db: Db, email: string, password: string, now = new Date()): LoginResult {
  const row = db.prepare('select * from users where email = ?').get(email) as Record<string, string | number | null> | undefined
  if (!row) {
    checkPassword(password, dummyHash())
    return { ok: false, reason: 'unknown' }
  }
  const userId = Number(row.id)
  if (Number(row.active) !== 1) return { ok: false, reason: 'disabled', userId }
  if (row.locked_until && String(row.locked_until) > now.toISOString()) {
    return { ok: false, reason: 'locked', userId, lockedUntil: String(row.locked_until) }
  }
  if (!checkPassword(password, String(row.password_hash))) {
    const failed = Number(row.failed_logins) + 1
    const lockedUntil = failed >= MAX_FAILED_LOGINS ? new Date(now.getTime() + LOCK_MINUTES * 60000).toISOString() : null
    db.prepare('update users set failed_logins = ?, locked_until = ? where id = ?').run(lockedUntil ? 0 : failed, lockedUntil, userId)
    return lockedUntil ? { ok: false, reason: 'locked', userId, lockedUntil } : { ok: false, reason: 'wrong password', userId }
  }
  db.prepare('update users set failed_logins = 0, locked_until = null where id = ?').run(userId)
  return {
    ok: true,
    user: { id: userId, email: String(row.email), name: String(row.name), role: row.role as Role, vendorId: row.vendor_id ? String(row.vendor_id) : null, demo: Number(row.demo) === 1 },
  }
}

export function requireUser(event: H3Event, roles?: Role[]): SessionUser {
  const user = event.context.user as SessionUser | undefined
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Please sign in first' })
  if (roles && !roles.includes(user.role)) throw createError({ statusCode: 403, statusMessage: 'Your account may not do this' })
  return user
}

export function createUser(db: Db, input: { name: string, email: string, role: Role, vendorId?: string | null, password: string, demo?: boolean }, createdBy?: number | null): number {
  return Number(db.prepare(`insert into users (email, name, role, vendor_id, password_hash, demo, created_at, created_by)
    values (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    input.email.toLowerCase(), input.name, input.role, input.role === 'supplier' ? input.vendorId ?? null : null,
    hashPassword(input.password), input.demo ? 1 : 0, new Date().toISOString(), createdBy ?? null,
  ).lastInsertRowid)
}
