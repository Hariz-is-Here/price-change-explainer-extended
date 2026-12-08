import { createError } from 'h3'
import { submissionSchema } from '../../../shared/validation'
import { requireUser } from '../../utils/auth'
import { useDb } from '../../utils/db'
import { createSubmission, SubmissionError } from '../../utils/submissions'
import { readValidBody } from '../../utils/validate'

export default defineEventHandler(async (event) => {
  const user = requireUser(event, ['supplier'])
  const input = await readValidBody(event, submissionSchema)
  try {
    return { id: createSubmission(useDb(), user, input, event.context.requestId) }
  }
  catch (error) {
    if (error instanceof SubmissionError) throw createError({ statusCode: error.statusCode, statusMessage: error.message })
    throw error
  }
})
