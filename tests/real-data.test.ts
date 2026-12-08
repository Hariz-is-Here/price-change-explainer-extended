import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadLegacyFiles } from '../server/legacy/load'

const folder = process.env.PCE_REAL_DATA ?? ''
const run = folder && existsSync(folder) ? describe : describe.skip

run('the real legacy files', () => {
  const data = loadLegacyFiles(join(folder, 'exports'), join(folder, 'company_files'))

  it('reads every file', () => {
    expect(data.files.filter(f => f.status !== 'read')).toEqual([])
    expect(data.oldBoms).toHaveLength(12)
    expect(data.files.filter(f => f.kind === 'price list')).toHaveLength(49)
  })

  it('rebuilds every SAP unit cost from the files', () => {
    const failed = data.unitCostChecks.filter(c => !c.matches)
    expect(failed).toEqual([])
    expect(data.unitCostChecks).toHaveLength(214)
  })
})
