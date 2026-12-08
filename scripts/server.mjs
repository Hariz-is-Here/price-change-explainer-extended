import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function freePort() {
  return new Promise((resolvePort) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

export function testSettings() {
  return {
    dataDir: mkdtempSync(join(tmpdir(), 'pce-run-')),
    adminEmail: 'admin@example.test',
    adminPassword: `Run ${randomBytes(9).toString('base64url')} 1`,
  }
}

export async function startServer(settings, port) {
  const child = spawn(process.execPath, ['.output/server/index.mjs'], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      NODE_ENV: 'production',
      NUXT_DATA_DIR: settings.dataDir,
      NUXT_USE_SAMPLE_DATA: 'true',
      NUXT_OPENAI_API_KEY: '',
      NUXT_INITIAL_ADMIN_NAME: 'Test admin',
      NUXT_INITIAL_ADMIN_EMAIL: settings.adminEmail,
      NUXT_INITIAL_ADMIN_PASSWORD: settings.adminPassword,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (d) => { output += d })
  child.stderr.on('data', (d) => { output += d })
  const base = `http://127.0.0.1:${port}`
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(`${base}/api/health`)
      if (response.ok) return { child, base, output: () => output }
    }
    catch {
      await new Promise(r => setTimeout(r, 500))
    }
  }
  child.kill()
  throw new Error(`The server did not start:\n${output}`)
}

export function stopServer(server) {
  return new Promise((resolveStop) => {
    server.child.once('exit', resolveStop)
    server.child.kill('SIGTERM')
  })
}

export class Client {
  constructor(base) {
    this.base = base
    this.cookie = ''
  }

  async call(method, path, body) {
    const response = await fetch(`${this.base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'origin': this.base, ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    })
    const setCookie = response.headers.get('set-cookie')
    if (setCookie) this.cookie = setCookie.split(';')[0]
    const type = response.headers.get('content-type') ?? ''
    const data = type.includes('json') ? await response.json() : await response.text()
    return { status: response.status, data, headers: response.headers }
  }

  login(email, password) {
    return this.call('POST', '/api/auth/login', { email, password })
  }
}
