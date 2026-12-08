import { randomUUID } from 'node:crypto'
import { getHeader, getRequestURL, getResponseStatus, setHeader } from 'h3'
import { closeDb, useDb } from '../utils/db'
import { log } from '../utils/log'

export default defineNitroPlugin((nitroApp) => {
  useDb()
  log('info', 'server started', { node: process.version })

  nitroApp.hooks.hook('request', (event) => {
    const given = getHeader(event, 'x-request-id') ?? ''
    const requestId = /^[\w-]{8,64}$/.test(given) ? given : randomUUID()
    event.context.requestId = requestId
    event.context.startedAt = performance.now()
    setHeader(event, 'x-request-id', requestId)
  })

  nitroApp.hooks.hook('afterResponse', (event) => {
    const path = getRequestURL(event).pathname
    if (path.startsWith('/_nuxt/')) return
    log('info', 'request', {
      requestId: event.context.requestId,
      method: event.method,
      path,
      status: getResponseStatus(event),
      ms: Math.round(performance.now() - (event.context.startedAt ?? performance.now())),
      user: event.context.user?.id,
    })
  })

  nitroApp.hooks.hook('error', (error, { event }) => {
    const status = (error as { statusCode?: number }).statusCode ?? 500
    log(status < 500 ? 'warn' : 'error', status < 500 ? 'request refused' : 'unhandled error', {
      requestId: event?.context.requestId,
      path: event ? getRequestURL(event).pathname : undefined,
      status,
      error: error.message,
    })
  })

  nitroApp.hooks.hook('close', () => {
    closeDb()
    log('info', 'server stopped')
  })
})
