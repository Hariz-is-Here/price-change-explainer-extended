import type { Db } from './db'

export interface AuditEntry {
  userId?: number | null
  userEmail?: string | null
  action: string
  entity?: string
  entityId?: string | number
  oldValue?: unknown
  newValue?: unknown
  reason?: string | null
  requestId?: string
}

function asText(value: unknown): string | null {
  if (value === undefined || value === null) return null
  return typeof value === 'string' ? value : JSON.stringify(value)
}

export function audit(db: Db, entry: AuditEntry): void {
  db.prepare(`insert into audit_log (at, user_id, user_email, action, entity, entity_id, old_value, new_value, reason, request_id)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    new Date().toISOString(),
    entry.userId ?? null,
    entry.userEmail ?? null,
    entry.action,
    entry.entity ?? null,
    entry.entityId === undefined ? null : String(entry.entityId),
    asText(entry.oldValue),
    asText(entry.newValue),
    entry.reason ?? null,
    entry.requestId ?? null,
  )
}
