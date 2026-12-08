import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const SETTINGS = {
  openaiApiKey: { env: 'NUXT_OPENAI_API_KEY', fallback: '' },
  openaiModel: { env: 'NUXT_OPENAI_MODEL', fallback: 'gpt-6-luna' },
  aiDailyCapUsd: { env: 'NUXT_AI_DAILY_CAP_USD', fallback: '1.00' },
  aiCallsPerUserPerHour: { env: 'NUXT_AI_CALLS_PER_USER_PER_HOUR', fallback: '20' },
  exportsDir: { env: 'NUXT_EXPORTS_DIR', fallback: '' },
  companyFilesDir: { env: 'NUXT_COMPANY_FILES_DIR', fallback: '' },
  useSampleData: { env: 'NUXT_USE_SAMPLE_DATA', fallback: 'false' },
  initialAdminName: { env: 'NUXT_INITIAL_ADMIN_NAME', fallback: '' },
  initialAdminEmail: { env: 'NUXT_INITIAL_ADMIN_EMAIL', fallback: '' },
  initialAdminPassword: { env: 'NUXT_INITIAL_ADMIN_PASSWORD', fallback: '' },
  cookieSecure: { env: 'NUXT_COOKIE_SECURE', fallback: 'false' },
  priceChangeFlagPct: { env: 'NUXT_PRICE_CHANGE_FLAG_PCT', fallback: '30' },
} as const

export type SettingName = keyof typeof SETTINGS

let fileCache: Record<string, string> | undefined

export function dataDir(): string {
  return resolve(process.env.NUXT_DATA_DIR || join(process.cwd(), '.data'))
}

export function settingsFile(): string {
  return join(dataDir(), 'settings.json')
}

export function isInstalled(): boolean {
  return process.env.NUXT_INSTALLED === 'true'
}

function readSettingsFile(): Record<string, string> {
  if (fileCache) return fileCache
  const file = settingsFile()
  fileCache = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  return fileCache!
}

export function getSetting(name: SettingName): string {
  const { env, fallback } = SETTINGS[name]
  const fromEnv = process.env[env]
  if (fromEnv) return fromEnv
  const fromFile = readSettingsFile()[env]
  if (fromFile) return fromFile
  return fallback
}

export function settingFromEnv(name: SettingName): boolean {
  return Boolean(process.env[SETTINGS[name].env])
}

export function saveSettings(values: Partial<Record<SettingName, string>>): void {
  const current = { ...readSettingsFile() }
  for (const [name, value] of Object.entries(values)) {
    current[SETTINGS[name as SettingName].env] = value ?? ''
  }
  mkdirSync(dataDir(), { recursive: true })
  writeFileSync(settingsFile(), JSON.stringify(current, null, 2), 'utf8')
  fileCache = current
}

export function maskKey(key: string): string {
  return key ? `....${key.slice(-4)}` : ''
}
