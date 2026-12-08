import type { Role } from '#shared/validation'
import { homeFor, loadCurrentUser, useCurrentUser } from '~/composables/session'

export default defineNuxtRouteMiddleware(async (to) => {
  const user = useCurrentUser()
  const fetcher = useRequestFetch()
  if (!user.value) await loadCurrentUser()

  if (user.value) {
    if (to.path === '/' || to.path === '/login' || to.path === '/setup') return navigateTo(homeFor(user.value.role))
    const roles = to.meta.roles as Role[] | undefined
    if (roles && !roles.includes(user.value.role)) return navigateTo(homeFor(user.value.role))
    return
  }

  const status = await fetcher('/api/setup/status').catch(() => ({ needed: false }))
  if (status.needed) return to.path === '/setup' ? undefined : navigateTo('/setup')
  if (to.path !== '/login') return navigateTo('/login')
})
