import { describe, expect, it } from 'vitest'
import { openDatabase } from '../server/utils/db'

describe('database', () => {
  it('runs every migration once', () => {
    const db = openDatabase(':memory:')
    const count = db.prepare('select count(*) from schema_migrations').pluck().get()
    expect(count).toBeGreaterThan(0)
  })

  it('keeps the audit log append only', () => {
    const db = openDatabase(':memory:')
    db.prepare(`insert into audit_log (at, action) values ('2026-12-08T00:00:00Z', 'login')`).run()
    expect(() => db.prepare(`update audit_log set action = 'changed'`).run()).toThrow(/cannot be changed/)
    expect(() => db.prepare('delete from audit_log').run()).toThrow(/cannot be deleted/)
  })
})
