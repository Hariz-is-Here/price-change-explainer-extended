import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Client, freePort, startServer, stopServer, testSettings } from './server.mjs'

if (!existsSync('.output/server/index.mjs')) {
  console.error('Run npm run build first. This test runs against the production build.')
  process.exit(1)
}

let failures = 0
function check(ok, what, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !detail ? '' : `: ${JSON.stringify(detail).slice(0, 300)}`}`)
  if (!ok) failures++
}

const settings = testSettings()
const port = await freePort()
let server = await startServer(settings, port)
const password = 'End to end test 2027'

try {
  const anonymous = new Client(server.base)
  check((await anonymous.call('GET', '/api/products')).status === 401, 'products need a sign-in')
  check((await anonymous.call('GET', '/supplier')).status === 302, 'pages send visitors to the sign-in page')

  const admin = new Client(server.base)
  check((await admin.login(settings.adminEmail, settings.adminPassword)).status === 200, 'first administrator from the environment can sign in')
  const { data: accounts } = await admin.call('GET', '/api/admin/users')
  const vendors = accounts.vendors.filter(v => v.in_sap)
  for (const [name, email, role, vendorId] of [
    ['Supplier one', 'supplier1@example.test', 'supplier', vendors[0].vendor_id],
    ['Supplier two', 'supplier2@example.test', 'supplier', vendors[1].vendor_id],
    ['Item manager', 'manager@example.test', 'item_manager', ''],
    ['Buyer', 'buyer@example.test', 'procurement', ''],
  ]) {
    const made = await admin.call('POST', '/api/admin/users', { name, email, role, vendorId, password })
    check(made.status === 200, `admin creates the ${role} account ${email}`, made.data)
  }

  const supplier = new Client(server.base)
  await supplier.login('supplier1@example.test', password)
  const { data: items } = await supplier.call('GET', '/api/supplier/items')
  const item = items.find(i => i.current)
  const newPrice = (Number(item.current.price) * 1.08).toFixed(4)
  const sent = await supplier.call('POST', '/api/supplier/submissions', {
    material: item.material, price: newPrice, currency: item.current.currency, per: Number(item.current.per),
    effectiveDate: '2027-02-01', reason: 'Raw material cost went up 8% in November 2026',
  })
  check(sent.status === 200, 'supplier submits a new price', sent.data)
  const again = await supplier.call('POST', '/api/supplier/submissions', {
    material: item.material, price: newPrice, currency: item.current.currency, per: Number(item.current.per),
    effectiveDate: '2027-02-01', reason: 'Raw material cost went up 8% in November 2026',
  })
  check(again.status === 409, 'the same price twice is refused', again.data)
  const bad = await supplier.call('POST', '/api/supplier/submissions', { material: item.material, price: '-5', currency: 'MYR', per: 1, effectiveDate: '2027-02-01', reason: 'x' })
  check(bad.status === 400 && bad.data.data?.fields?.price, 'a bad price gets a field error', bad.data)
  check((await supplier.call('GET', '/api/manager/submissions')).status === 403, 'supplier cannot read the approval queue')
  check((await supplier.call('GET', '/api/products/200001')).status === 403, 'supplier cannot read product costs')

  const other = new Client(server.base)
  await other.login('supplier2@example.test', password)
  const { data: otherHistory } = await other.call('GET', '/api/supplier/submissions')
  check(Array.isArray(otherHistory) && otherHistory.length === 0, 'another supplier does not see this submission')

  const manager = new Client(server.base)
  await manager.login('manager@example.test', password)
  const { data: queue } = await manager.call('GET', '/api/manager/submissions?status=pending')
  check(queue.length === 1 && queue[0].previous_price && !Number.isNaN(Number(queue[0].change_pct)), 'item manager sees it with the old price and the change worked out', queue[0])
  const id = queue[0].id
  check((await manager.call('POST', `/api/manager/submissions/${id}/decision`, { decision: 'reject', note: '' })).status === 400, 'a rejection needs a note')
  check((await manager.call('POST', `/api/manager/submissions/${id}/decision`, { decision: 'approve' })).status === 200, 'item manager approves')
  const file = await manager.call('GET', '/api/manager/export')
  check(file.status === 200 && String(file.data).includes(item.material.padStart(18, '0')), 'approved price is in the SAP file')

  const buyer = new Client(server.base)
  await buyer.login('buyer@example.test', password)
  const product = (await admin.call('GET', '/api/products')).data.find(p => p.product)
  const before = await buyer.call('GET', `/api/products/${product.product}?asOf=2027-01-31`)
  const after = await buyer.call('GET', `/api/products/${product.product}?asOf=2027-02-01`)
  check(before.status === 200 && after.status === 200, 'buyer opens the product')
  const traced = after.data.comparison.evidence.find(e => e.submissionId === id)
  const uses = after.data.comparison.items.some(i => i.item === item.material)
  if (uses) {
    check(Number(after.data.comparison.recostTotal) > Number(before.data.comparison.recostTotal), 'the re-costing goes up from the effective date')
    check(!!traced, 'the reason is traced to the submission', after.data.comparison.evidence.slice(0, 2))
  }
  const answer = await buyer.call('POST', `/api/products/${product.product}/explain`, { asOf: '2027-02-01' })
  check(answer.status === 200 && answer.data.aiUsed === false && answer.data.explanation.fallbackReason === 'no AI key is set', 'with no key the answer comes from code and says why', answer.data)

  const { data: audit } = await admin.call('GET', '/api/audit')
  for (const action of ['login', 'submission.create', 'submission.approve', 'price.change', 'sap_export']) {
    check(audit.some(a => a.action === action), `audit has ${action}`)
  }

  const page = await buyer.call('GET', '/procurement')
  check(page.status === 200 && /content-security-policy/i.test([...page.headers.keys()].join(' ')), 'pages have a content security policy')

  const backupFile = join(settings.dataDir, 'test-backup.sqlite')
  execFileSync(process.execPath, ['scripts/backup.mjs', backupFile], { env: { ...process.env, NUXT_DATA_DIR: settings.dataDir } })
  const later = await supplier.call('POST', '/api/supplier/submissions', {
    material: item.material, price: newPrice, currency: item.current.currency, per: Number(item.current.per),
    effectiveDate: '2027-03-01', reason: 'Made after the backup, so it should be gone after the restore',
  })
  check(later.status === 200, 'a second submission after the backup')
  await stopServer(server)
  execFileSync(process.execPath, ['scripts/restore.mjs', backupFile], { env: { ...process.env, NUXT_DATA_DIR: settings.dataDir } })
  server = await startServer(settings, port)
  const restored = new Client(server.base)
  await restored.login('supplier1@example.test', password)
  const { data: history } = await restored.call('GET', '/api/supplier/submissions')
  check(history.some(s => s.id === id) && !history.some(s => s.effective_date === '2027-03-01'), 'after the restore the first submission is back and the later one is gone', history)
}
catch (error) {
  failures++
  console.error(error)
  console.error(server.output())
}
finally {
  await stopServer(server)
}

console.log(failures ? `${failures} checks failed` : 'All end-to-end checks passed')
process.exit(failures ? 1 : 0)
