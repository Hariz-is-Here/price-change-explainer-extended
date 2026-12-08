interface FetchProblem {
  statusCode?: number
  statusMessage?: string
  message?: string
  data?: { statusMessage?: string, message?: string, data?: { fields?: Record<string, string> } }
}

export function errorText(error: unknown): string {
  const e = error as FetchProblem
  if (!e?.statusCode && !e?.data) return 'Cannot reach the app. Check that it is still running, then try again.'
  return e?.data?.statusMessage || e?.data?.message || e?.statusMessage || 'Something went wrong. Try again.'
}

export function fieldErrorsOf(error: unknown): Record<string, string> {
  return (error as FetchProblem)?.data?.data?.fields ?? {}
}

export function signed(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  return Number(value) > 0 ? `+${value}` : value
}

export function trend(value: string | null | undefined): 'up' | 'down' | 'same' {
  const n = Number(value ?? 0)
  if (n > 0.00005) return 'up'
  if (n < -0.00005) return 'down'
  return 'same'
}

export function malaysiaTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const time = new Date(iso).getTime()
  if (Number.isNaN(time)) return iso
  return new Date(time + 8 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ')
}
