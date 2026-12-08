import { requireUser } from '../utils/auth'
import { compareProduct } from '../utils/compare'
import { useDb } from '../utils/db'
import { readValidQuery } from '../utils/validate'
import { asOfSchema } from '../../shared/validation'

export default defineEventHandler((event) => {
  requireUser(event, ['procurement', 'item_manager', 'admin'])
  const { asOf } = readValidQuery(event, asOfSchema)
  const db = useDb()
  const products = db.prepare('select distinct product from costed_lines order by product').pluck().all() as string[]
  return products.map((product) => {
    const c = compareProduct(db, product, asOf)!
    return {
      product,
      description: c.description,
      asOf: c.asOf,
      lastYearTotal: c.lastYearTotal,
      sapTotal: c.sapTotal,
      recostTotal: c.recostTotal,
      changeVsLastYear: c.changeVsLastYear,
      changeVsLastYearPct: c.changeVsLastYearPct,
      changeVsSap: c.changeVsSap,
      approvedUsed: c.approvedUsed,
      waitingApproval: c.waitingApproval,
    }
  })
})
