import type { Role } from '#shared/validation'
import { homeFor, loadCurrentUser, useCurrentUser } from '~/composables/session'

const PUBLIC_PAGES = ['/login', '/setup']

export default defineNuxtRouteMiddleware(async (to) => {
  const user = useCurrentUser()
  if (!user.value) await loadCurrentUser()
  if (PUBLIC_PAGES.includes(to.path)) {
    if (to.path === '/login' && user.value) return navigateTo(homeFor(user.value.role))
    return
  }
  if (!user.value) return navigateTo('/login')
  if (to.path === '/') return navigateTo(homeFor(user.value.role))
  const roles = to.meta.roles as Role[] | undefined
  if (roles && !roles.includes(user.value.role)) return navigateTo(homeFor(user.value.role))
})
