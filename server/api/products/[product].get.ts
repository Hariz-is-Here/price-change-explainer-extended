import { createError, getRouterParam } from 'h3'
import { asOfSchema } from '../../../shared/validation'
import { savedAnswer } from '../../utils/ai'
import { requireUser } from '../../utils/auth'
import { compareProduct } from '../../utils/compare'
import { useDb } from '../../utils/db'
import { readValidQuery } from '../../utils/validate'

export default defineEventHandler((event) => {
  requireUser(event, ['procurement', 'item_manager', 'admin'])
  const product = String(getRouterParam(event, 'product') ?? '')
  if (!/^\d{1,18}$/.test(product)) throw createError({ statusCode: 400, statusMessage: 'Not a product number' })
  const { asOf } = readValidQuery(event, asOfSchema)
  const db = useDb()
  const comparison = compareProduct(db, product, asOf)
  if (!comparison) throw createError({ statusCode: 404, statusMessage: 'This product is not in SAP\'s costed BOM' })
  return { comparison, answer: savedAnswer(db, comparison) }
})
