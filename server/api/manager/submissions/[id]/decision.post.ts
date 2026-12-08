import { createError, getRouterParam } from 'h3'
import { decisionSchema } from '../../../../../shared/validation'
import { requireUser } from '../../../../utils/auth'
import { useDb } from '../../../../utils/db'
import { decideSubmission, SubmissionError } from '../../../../utils/submissions'
import { idParam, readValidBody } from '../../../../utils/validate'

export default defineEventHandler(async (event) => {
  const user = requireUser(event, ['item_manager'])
  const id = idParam(getRouterParam(event, 'id'))
  const { decision, note } = await readValidBody(event, decisionSchema)
  try {
    decideSubmission(useDb(), user, id, decision, note, event.context.requestId)
  }
  catch (error) {
    if (error instanceof SubmissionError) throw createError({ statusCode: error.statusCode, statusMessage: error.message })
    throw error
  }
  return { ok: true }
})
