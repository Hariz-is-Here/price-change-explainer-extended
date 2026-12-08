import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { MIGRATIONS } from '../database/migrations'
import { dataDir } from './settings'

export type Db = Database.Database

let connection: Db | undefined

export function migrate(db: Db): number {
  db.exec(`create table if not exists schema_migrations (
    id integer primary key,
    name text not null,
    applied_at text not null
  )`)
  const done = new Set(db.prepare('select id from schema_migrations').pluck().all() as number[])
  let applied = 0
  for (const migration of MIGRATIONS) {
    if (done.has(migration.id)) continue
    db.transaction(() => {
      db.exec(migration.sql)
      db.prepare('insert into schema_migrations (id, name, applied_at) values (?, ?, ?)')
        .run(migration.id, migration.name, new Date().toISOString())
    })()
    applied++
  }
  return applied
}

export function openDatabase(file: string): Db {
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  migrate(db)
  return db
}

export function databaseFile(): string {
  return join(dataDir(), 'app.sqlite')
}

export function useDb(): Db {
  if (!connection) {
    mkdirSync(dataDir(), { recursive: true })
    connection = openDatabase(databaseFile())
  }
  return connection
}

export function closeDb(): void {
  connection?.close()
  connection = undefined
}
