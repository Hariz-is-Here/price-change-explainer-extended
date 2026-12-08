import type { Role } from '#shared/validation'
import { homeFor, loadCurrentUser, useCurrentUser } from '~/composables/session'

const PUBLIC_PAGES = ['/login', '/setup']

export default defineNuxtRouteMiddleware(async (to) => {
  const user = useCurrentUser()
  const fetcher = useRequestFetch()
  if (!user.value) await loadCurrentUser()
  if (PUBLIC_PAGES.includes(to.path)) {
    if (user.value) return navigateTo(homeFor(user.value.role))
    return
  }
  if (!user.value) {
    const status = await fetcher('/api/setup/status').catch(() => ({ needed: false }))
    return navigateTo(status.needed ? '/setup' : '/login')
  }
  if (to.path === '/') return navigateTo(homeFor(user.value.role))
  const roles = to.meta.roles as Role[] | undefined
  if (roles && !roles.includes(user.value.role)) return navigateTo(homeFor(user.value.role))
})
