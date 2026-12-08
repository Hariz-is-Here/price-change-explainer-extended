import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

const build = 'installer/build'
if (!existsSync('.output/server/index.mjs')) {
  console.error('Run npm run build first.')
  process.exit(1)
}
rmSync(build, { recursive: true, force: true })
cpSync('.output', join(build, 'app'), { recursive: true })
cpSync('sample_data/exports', join(build, 'sample_data', 'exports'), { recursive: true })
cpSync('sample_data/company_files', join(build, 'sample_data', 'company_files'), { recursive: true })
cpSync('installer/launcher.mjs', join(build, 'launcher.mjs'))
cpSync(process.execPath, join(build, 'node.exe'))
cpSync('LICENSE', join(build, 'LICENSE.txt'))

function files(folder) {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}
const all = files(build)
const problems = []
for (const file of all) {
  const name = file.toLowerCase()
  if (/(^|[\\/])\.env/.test(name)) problems.push(`env file: ${file}`)
  if (name.endsWith('.xlsx') && !name.includes('sample_data')) problems.push(`Excel file outside sample_data: ${file}`)
  if (!name.endsWith('.exe') && !name.endsWith('.node') && statSync(file).size < 5_000_000 && /sk-[A-Za-z0-9_-]{20,}/.test(readFileSync(file, 'latin1'))) problems.push(`looks like a key: ${file}`)
}
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`installer/build is ready: ${all.length} files, no .env, no key, only the sample data`)
