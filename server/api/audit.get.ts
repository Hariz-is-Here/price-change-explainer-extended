import { getQuery } from 'h3'
import type { AuditRow } from '../../shared/rows'
import { requireUser } from '../utils/auth'
import { useDb } from '../utils/db'

export default defineEventHandler((event) => {
  requireUser(event, ['admin', 'item_manager', 'procurement'])
  const query = getQuery(event)
  const entity = typeof query.entity === 'string' ? query.entity : ''
  const entityId = typeof query.entityId === 'string' ? query.entityId : ''
  const db = useDb()
  if (entity && entityId) {
    return db.prepare('select * from audit_log where entity = ? and entity_id = ? order by id desc limit 100').all(entity, entityId) as AuditRow[]
  }
  return db.prepare('select * from audit_log order by id desc limit 200').all() as AuditRow[]
})
