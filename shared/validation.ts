import { z } from 'zod'

export const ROLES = ['supplier', 'item_manager', 'procurement', 'admin'] as const
export type Role = typeof ROLES[number]

export const ROLE_NAMES: Record<Role, string> = {
  supplier: 'Supplier',
  item_manager: 'Item manager',
  procurement: 'Procurement',
  admin: 'Administrator',
}

export const CURRENCIES = ['MYR', 'USD', 'EUR', 'CNY'] as const
export const PRICE_UNITS = [1, 100, 1000] as const

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-01-01')
  .refine(value => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'This is not a real date')

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter the email address of your account').max(200),
  password: z.string().min(1, 'Enter your password').max(200),
})

export const passwordSchema = z.string()
  .min(12, 'Use at least 12 characters')
  .max(72, 'Use at most 72 characters')
  .refine(value => /[a-zA-Z]/.test(value) && /\d/.test(value), 'Use letters and at least one number')

export const submissionSchema = z.object({
  material: z.string().trim().regex(/^\d{1,18}$/, 'Choose one of your items'),
  price: z.string().trim()
    .regex(/^\d{1,9}(\.\d{1,6})?$/, 'Write the price as a number, for example 12.50 (up to 6 decimals)')
    .refine(value => Number(value) > 0, 'The price must be more than zero'),
  currency: z.enum(CURRENCIES, { message: 'Choose a currency' }),
  per: z.coerce.number().refine(value => (PRICE_UNITS as readonly number[]).includes(value), 'Choose price per 1, 100 or 1000 units'),
  effectiveDate: isoDate,
  reason: z.string().trim()
    .min(10, 'Give the reason for the change in at least 10 characters')
    .max(1000, 'Keep the reason under 1000 characters'),
})
export type SubmissionInput = z.infer<typeof submissionSchema>

export const decisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(1000).optional().default(''),
}).refine(value => value.decision === 'approve' || value.note.length >= 5, {
  message: 'Say why the submission is rejected (at least 5 characters)',
  path: ['note'],
})

export const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Enter the person\'s name').max(100),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(200),
  role: z.enum(ROLES),
  vendorId: z.string().trim().max(60).optional().default(''),
  password: passwordSchema,
}).refine(value => value.role !== 'supplier' || value.vendorId.length > 0, {
  message: 'A supplier account needs its supplier',
  path: ['vendorId'],
})

export const updateUserSchema = z.object({
  active: z.boolean().optional(),
  password: passwordSchema.optional(),
  unlock: z.boolean().optional(),
})

export const asOfSchema = z.object({
  asOf: isoDate.optional(),
})

export function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Some of the input is not valid'
}

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form')
    errors[key] ??= issue.message
  }
  return errors
}

export const AI_MODELS = ['gpt-6-luna', 'gpt-5.6-luna'] as const

export const setupSchema = z.object({
  apiKey: z.string().trim().min(20, 'Paste your OpenAI API key').max(300),
  model: z.enum(AI_MODELS).default('gpt-6-luna'),
  useSample: z.boolean(),
  exportsDir: z.string().trim().max(500).optional().default(''),
  companyFilesDir: z.string().trim().max(500).optional().default(''),
  adminName: z.string().trim().min(2, 'Enter your name').max(100),
  adminEmail: z.string().trim().toLowerCase().email('Enter a valid email address').max(200),
  adminPassword: passwordSchema,
}).refine(value => value.useSample || (value.exportsDir.length > 0 && value.companyFilesDir.length > 0), {
  message: 'Choose the two folders, or use the sample data',
  path: ['exportsDir'],
})
