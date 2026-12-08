import { requireUser } from '../../utils/auth'
import { useDb } from '../../utils/db'
import { currentPrice, suppliedItems, todayInMalaysia } from '../../utils/submissions'

export default defineEventHandler((event) => {
  const user = requireUser(event, ['supplier'])
  const db = useDb()
  const today = todayInMalaysia()
  return suppliedItems(db, user.vendorId!).map(item => ({ ...item, current: currentPrice(db, user.vendorId!, item.material, today) }))
})
