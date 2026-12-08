import { z } from 'zod'
import { AI_MODELS } from '../../../shared/validation'
import { useDb } from '../../utils/db'
import { checkKey } from '../../utils/llm'
import { overLimit } from '../../utils/rate-limit'
import { requireSetupOpen } from '../../utils/setup'
import { readValidBody } from '../../utils/validate'

const schema = z.object({ apiKey: z.string().trim().max(300), model: z.enum(AI_MODELS).default('gpt-6-luna') })

export default defineEventHandler(async (event) => {
  requireSetupOpen(event, useDb())
  if (overLimit('setup:check-key', 20, 10 * 60 * 1000)) return { ok: false, message: 'Too many tries. Wait a few minutes.' }
  const { apiKey, model } = await readValidBody(event, schema)
  const problem = await checkKey(apiKey, model)
  return problem ? { ok: false, message: problem } : { ok: true, message: `The key works with ${model}.` }
})
