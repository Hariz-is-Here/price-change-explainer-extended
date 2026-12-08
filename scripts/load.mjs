import { Client, freePort, startServer, stopServer, testSettings } from './server.mjs'

const USERS = Number(process.env.LOAD_USERS || 20)
const SECONDS = Number(process.env.LOAD_SECONDS || 30)
const settings = testSettings()
const server = await startServer(settings, await freePort())
const password = 'Load test password 2027'

function percentile(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]
}

try {
  const admin = new Client(server.base)
  await admin.login(settings.adminEmail, settings.adminPassword)
  const { data: accounts } = await admin.call('GET', '/api/admin/users')
  const vendor = accounts.vendors.find(v => v.in_sap).vendor_id
  const clients = []
  for (let n = 0; n < USERS; n++) {
    const role = n % 4 === 0 ? 'supplier' : n % 4 === 1 ? 'item_manager' : 'procurement'
    const email = `load${n}@example.test`
    await admin.call('POST', '/api/admin/users', { name: `Load ${n}`, email, role, vendorId: role === 'supplier' ? vendor : '', password })
    const client = new Client(server.base)
    await client.login(email, password)
    client.role = role
    clients.push(client)
  }
  const products = (await admin.call('GET', '/api/products')).data.map(p => p.product)
  const paths = {
    supplier: ['/supplier', '/api/supplier/items', '/api/supplier/submissions'],
    item_manager: ['/manager', '/api/manager/submissions?status=pending', '/api/manager/submissions?status=decided'],
    procurement: ['/procurement', '/api/products', ...products.map(p => `/procurement/${p}`), ...products.map(p => `/api/products/${p}`)],
  }
  const times = {}
  let errors = 0
  const end = Date.now() + SECONDS * 1000
  await Promise.all(clients.map(async (client) => {
    while (Date.now() < end) {
      const list = paths[client.role]
      const path = list[Math.floor(Math.random() * list.length)]
      const started = performance.now()
      const { status } = await client.call('GET', path)
      const ms = performance.now() - started
      if (status !== 200) errors++
      const key = path.replace(/\d{6}/, ':product').replace(/\?.*/, '')
      ;(times[key] ??= []).push(ms)
      await new Promise(r => setTimeout(r, 1000 + Math.random() * 1000))
    }
  }))
  const all = Object.values(times).flat().sort((a, b) => a - b)
  console.log(`${USERS} users for ${SECONDS} s, ${all.length} requests, ${errors} errors`)
  console.log(`all pages: p50 ${percentile(all, 50).toFixed(0)} ms, p95 ${percentile(all, 95).toFixed(0)} ms, max ${all.at(-1).toFixed(0)} ms`)
  console.log('| Path | Requests | p50 ms | p95 ms |')
  console.log('| --- | --- | --- | --- |')
  for (const [path, list] of Object.entries(times).sort()) {
    list.sort((a, b) => a - b)
    console.log(`| ${path} | ${list.length} | ${percentile(list, 50).toFixed(0)} | ${percentile(list, 95).toFixed(0)} |`)
  }
  process.exitCode = percentile(all, 95) < 1000 && errors === 0 ? 0 : 1
}
finally {
  await stopServer(server)
}
