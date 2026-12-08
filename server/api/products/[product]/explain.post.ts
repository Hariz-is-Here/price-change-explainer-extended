import { createError, getRouterParam } from 'h3'
import { asOfSchema } from '../../../../shared/validation'
import { answerProduct } from '../../../utils/ai'
import { requireUser } from '../../../utils/auth'
import { compareProduct } from '../../../utils/compare'
import { useDb } from '../../../utils/db'
import { PROMPT_VERSION } from '../../../utils/explain'
import { readValidBody } from '../../../utils/validate'

export default defineEventHandler(async (event) => {
  const user = requireUser(event, ['procurement', 'item_manager', 'admin'])
  const product = String(getRouterParam(event, 'product') ?? '')
  if (!/^\d{1,18}$/.test(product)) throw createError({ statusCode: 400, statusMessage: 'Not a product number' })
  const { asOf } = await readValidBody(event, asOfSchema)
  const db = useDb()
  const comparison = compareProduct(db, product, asOf)
  if (!comparison) throw createError({ statusCode: 404, statusMessage: 'This product is not in SAP\'s costed BOM' })
  const prompt = await useStorage('assets:prompts').getItem<string>(`${PROMPT_VERSION}.md`)
  if (!prompt) throw createError({ statusCode: 500, statusMessage: 'The prompt file is missing' })
  return await answerProduct(db, user, comparison, String(prompt), undefined, event.context.requestId)
})
