import { spawn } from 'node:child_process'
import { createWriteStream, mkdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const appDir = dirname(fileURLToPath(import.meta.url))
const dataDir = process.env.PCE_DATA_DIR || join(process.env.APPDATA || appDir, 'PriceChangeExplainerExtended')
const openBrowser = !process.argv.includes('--no-browser')
const PREFERRED_PORT = 3517

function portFree(port) {
  return new Promise((resolvePort) => {
    const server = createServer()
    server.once('error', () => resolvePort(false))
    server.listen(port, '127.0.0.1', () => server.close(() => resolvePort(true)))
  })
}

async function choosePort() {
  if (await portFree(PREFERRED_PORT)) return PREFERRED_PORT
  return new Promise((resolvePort) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

mkdirSync(join(dataDir, 'logs'), { recursive: true })
const port = await choosePort()
const url = `http://127.0.0.1:${port}`
const logFile = createWriteStream(join(dataDir, 'logs', 'server.log'), { flags: 'a' })

const server = spawn(process.execPath, [join(appDir, 'app', 'server', 'index.mjs')], {
  env: {
    ...process.env,
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    NUXT_INSTALLED: 'true',
    NUXT_DATA_DIR: dataDir,
    NUXT_SAMPLE_DIR: join(appDir, 'sample_data'),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
server.stdout.pipe(logFile)
server.stderr.pipe(logFile)
server.on('exit', (code) => {
  console.log(`The app stopped (code ${code}). The log is in ${join(dataDir, 'logs', 'server.log')}`)
  process.exit(code ?? 0)
})

let ready = false
for (let i = 0; i < 60 && !ready; i++) {
  try {
    ready = (await fetch(`${url}/api/health`)).ok
  }
  catch {
    await new Promise(r => setTimeout(r, 500))
  }
}
if (!ready) {
  console.log(`The app did not start. Look at ${join(dataDir, 'logs', 'server.log')}`)
  server.kill()
  process.exit(1)
}

console.log('Price Change Explainer Extended is running.')
console.log(`Open ${url} in your browser if it did not open by itself.`)
console.log('Keep this window open while you use it. Close it to stop the app.')
if (openBrowser) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref()

for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
  process.on(signal, () => server.kill())
}
