import { useDb } from '../utils/db'

export default defineEventHandler((event) => {
  try {
    const db = useDb()
    const migrations = db.prepare('select count(*) from schema_migrations').pluck().get() as number
    const items = db.prepare('select count(*) from materials').pluck().get() as number
    return { status: 'ok', database: 'ok', migrations, materials: items, time: new Date().toISOString() }
  }
  catch {
    setResponseStatus(event, 503)
    return { status: 'error', database: 'unavailable', time: new Date().toISOString() }
  }
})
