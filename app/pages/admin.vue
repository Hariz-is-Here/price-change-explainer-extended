<script setup lang="ts">
import { createUserSchema, fieldErrors, ROLE_NAMES, ROLES, type Role } from '#shared/validation'
import { errorText, fieldErrorsOf, malaysiaTime } from '~/utils/format'

definePageMeta({ roles: ['admin'] })
useHead({ title: 'Admin' })

const { data: accounts, refresh: refreshAccounts } = await useFetch('/api/admin/users')
const { data: imports, refresh: refreshImports } = await useFetch('/api/admin/import')
const { data: audit, refresh: refreshAudit } = await useFetch('/api/audit')

const blank = () => ({ name: '', email: '', role: 'supplier' as Role, vendorId: '', password: '' })
const form = reactive(blank())
const errors = ref<Record<string, string>>({})
const message = ref('')
const failure = ref('')
const resetFor = ref<number | null>(null)
const newPassword = ref('')
const importing = ref(false)

async function createAccount() {
  message.value = ''
  failure.value = ''
  const parsed = createUserSchema.safeParse(form)
  errors.value = parsed.success ? {} : fieldErrors(parsed.error)
  if (!parsed.success) return
  try {
    await $fetch('/api/admin/users', { method: 'POST', body: parsed.data })
    message.value = `Account made for ${parsed.data.email}. Give the person the password in person or by phone.`
    Object.assign(form, blank())
    await Promise.all([refreshAccounts(), refreshAudit()])
  }
  catch (e) {
    failure.value = errorText(e)
    errors.value = fieldErrorsOf(e)
  }
}

async function update(id: number, body: Record<string, unknown>) {
  failure.value = ''
  message.value = ''
  try {
    await $fetch(`/api/admin/users/${id}`, { method: 'PATCH', body })
    message.value = 'Saved.'
    resetFor.value = null
    newPassword.value = ''
    await Promise.all([refreshAccounts(), refreshAudit()])
  }
  catch (e) {
    failure.value = errorText(e)
  }
}

async function runImport() {
  importing.value = true
  failure.value = ''
  try {
    await $fetch('/api/admin/import', { method: 'POST' })
    await Promise.all([refreshImports(), refreshAudit()])
  }
  catch (e) {
    failure.value = errorText(e)
  }
  finally {
    importing.value = false
  }
}

function locked(until: string | null) {
  return !!until && until > new Date().toISOString()
}
</script>

<template>
  <div>
    <h1>Admin</h1>
    <p v-if="failure" class="error" role="alert">{{ failure }}</p>
    <p v-if="message" class="ok" role="status">{{ message }}</p>

    <section class="card">
      <h2>Accounts</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Supplier</th><th scope="col">State</th><th scope="col">Actions</th></tr>
          </thead>
          <tbody>
            <tr v-for="u in accounts?.users" :key="u.id">
              <td>{{ u.name }}</td>
              <td>{{ u.email }}</td>
              <td>{{ ROLE_NAMES[u.role as Role] }}</td>
              <td>{{ u.vendor_name ?? u.vendor_id }}</td>
              <td>
                <span :class="['badge', u.active ? 'approved' : 'rejected']">{{ u.active ? 'active' : 'disabled' }}</span>
                <span v-if="locked(u.locked_until)" class="badge warn">locked</span>
              </td>
              <td class="actions">
                <button type="button" class="secondary" @click="update(u.id, { active: !u.active })">{{ u.active ? 'Disable' : 'Enable' }}</button>
                <button v-if="locked(u.locked_until)" type="button" class="secondary" @click="update(u.id, { unlock: true })">Unlock</button>
                <button type="button" class="secondary" @click="resetFor = resetFor === u.id ? null : u.id">New password</button>
                <form v-if="resetFor === u.id" class="inline" @submit.prevent="update(u.id, { password: newPassword })">
                  <label :for="`pw-${u.id}`" class="sr-only">New password for {{ u.email }}</label>
                  <input :id="`pw-${u.id}`" v-model="newPassword" type="password" autocomplete="new-password" placeholder="At least 12 characters">
                  <button type="submit">Save</button>
                </form>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h3>New account</h3>
      <form novalidate @submit.prevent="createAccount">
        <div class="row">
          <div>
            <label for="name">Name</label>
            <input id="name" v-model="form.name" autocomplete="off">
            <p v-if="errors.name" class="error">{{ errors.name }}</p>
          </div>
          <div>
            <label for="new-email">Email</label>
            <input id="new-email" v-model="form.email" type="email" autocomplete="off">
            <p v-if="errors.email" class="error">{{ errors.email }}</p>
          </div>
          <div>
            <label for="role">Role</label>
            <select id="role" v-model="form.role">
              <option v-for="r in ROLES" :key="r" :value="r">{{ ROLE_NAMES[r] }}</option>
            </select>
          </div>
          <div v-if="form.role === 'supplier'">
            <label for="vendor">Supplier</label>
            <select id="vendor" v-model="form.vendorId">
              <option value="">Choose the supplier</option>
              <option v-for="v in accounts?.vendors" :key="v.vendor_id" :value="v.vendor_id">{{ v.name }} ({{ v.vendor_id }}{{ v.in_sap ? '' : ', not in SAP' }})</option>
            </select>
            <p v-if="errors.vendorId" class="error">{{ errors.vendorId }}</p>
          </div>
          <div>
            <label for="new-password">First password</label>
            <input id="new-password" v-model="form.password" type="password" autocomplete="new-password">
            <p v-if="errors.password" class="error">{{ errors.password }}</p>
          </div>
        </div>
        <button type="submit">Make the account</button>
      </form>
    </section>

    <section class="card">
      <h2>Import from SAP exports and company files</h2>
      <p v-if="imports?.folders" class="muted">
        Exports: {{ imports.folders.exportsDir }}<br>
        Company files: {{ imports.folders.companyFilesDir }}<br>
        <template v-if="imports.folders.sample">Using the sample data.</template>
      </p>
      <p v-else class="error">The two data folders are not set yet.</p>
      <p class="muted">Files are only read. Nothing is written back to them or to SAP.</p>
      <button type="button" :disabled="importing || !imports?.folders" @click="runImport">{{ importing ? 'Reading the files...' : 'Run the import again' }}</button>
      <div v-if="imports?.runs?.length" class="table-wrap">
        <table>
          <thead><tr><th scope="col">Run</th><th scope="col">Started</th><th scope="col">Status</th><th scope="col">Summary</th></tr></thead>
          <tbody>
            <tr v-for="r in imports.runs" :key="r.id">
              <td>{{ r.id }}</td>
              <td>{{ malaysiaTime(r.started_at) }}</td>
              <td>{{ r.status }}</td>
              <td><template v-if="r.summary">{{ r.summary.unitCostsRebuilt }} of {{ r.summary.unitCostsChecked }} SAP unit costs rebuilt, {{ r.summary.priceRows }} price rows, {{ r.summary.issues }} issues, {{ r.summary.errors }} errors</template></td>
            </tr>
          </tbody>
        </table>
      </div>
      <details v-if="imports?.issues?.length">
        <summary>Issues found in the latest run ({{ imports.issues.length }})</summary>
        <div class="table-wrap">
          <table>
            <thead><tr><th scope="col">Level</th><th scope="col">What</th><th scope="col">File</th><th scope="col">Row</th></tr></thead>
            <tbody>
              <tr v-for="(i, n) in imports.issues" :key="n">
                <td>{{ i.severity }}</td>
                <td>{{ i.message }}</td>
                <td>{{ i.source_file }}</td>
                <td>{{ i.source_row }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </section>

    <section class="card">
      <h2>Audit log</h2>
      <p class="muted">Every sign-in, price change, decision, export and account change. Entries cannot be edited or deleted.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">On</th><th scope="col">Reason</th></tr></thead>
          <tbody>
            <tr v-for="a in audit" :key="a.id">
              <td>{{ malaysiaTime(a.at) }}</td>
              <td>{{ a.user_email }}</td>
              <td>{{ a.action }}</td>
              <td>{{ a.entity }} {{ a.entity_id }}</td>
              <td>{{ a.reason }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
