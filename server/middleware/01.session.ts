import { createError, getHeader, getRequestHost } from 'h3'
import { readSessionToken, sessionUser } from '../utils/auth'
import { useDb } from '../utils/db'

function hostOf(url: string): string {
  try {
    return new URL(url).host
  }
  catch {
    return ''
  }
}

export default defineEventHandler((event) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(event.method)) {
    const origin = getHeader(event, 'origin')
    if (origin && hostOf(origin) !== getRequestHost(event, { xForwardedHost: true })) {
      throw createError({ statusCode: 403, statusMessage: 'Request from another site refused' })
    }
  }
  const user = sessionUser(useDb(), readSessionToken(event))
  if (user) event.context.user = user
})
