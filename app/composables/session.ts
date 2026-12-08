import type { Role } from '#shared/validation'

export interface CurrentUser {
  id: number
  email: string
  name: string
  role: Role
  vendorId: string | null
  vendorName: string | null
  demo: boolean
}

export function useCurrentUser() {
  return useState<CurrentUser | null>('current-user', () => null)
}

export async function loadCurrentUser(): Promise<CurrentUser | null> {
  const current = useCurrentUser()
  const fetcher = useRequestFetch()
  const { user } = await fetcher('/api/auth/me')
  current.value = user as CurrentUser | null
  return current.value
}

export function homeFor(role: Role): string {
  if (role === 'supplier') return '/supplier'
  if (role === 'item_manager') return '/manager'
  if (role === 'admin') return '/admin'
  return '/procurement'
}
