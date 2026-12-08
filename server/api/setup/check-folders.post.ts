import { z } from 'zod'
import { useDb } from '../../utils/db'
import { folderProblems, requireSetupOpen } from '../../utils/setup'
import { readValidBody } from '../../utils/validate'

const schema = z.object({ exportsDir: z.string().trim().max(500), companyFilesDir: z.string().trim().max(500) })

export default defineEventHandler(async (event) => {
  requireSetupOpen(event, useDb())
  const { exportsDir, companyFilesDir } = await readValidBody(event, schema)
  const problems = folderProblems(exportsDir, companyFilesDir)
  return { ok: problems.length === 0, problems }
})
