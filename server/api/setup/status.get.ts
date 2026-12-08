import { useDb } from '../../utils/db'
import { setupNeeded } from '../../utils/setup'

export default defineEventHandler(() => {
  return { needed: setupNeeded(useDb()) }
})
