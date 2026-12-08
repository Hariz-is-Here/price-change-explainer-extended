<script setup lang="ts">
import { AI_MODELS, fieldErrors, setupSchema } from '#shared/validation'
import { useCurrentUser, type CurrentUser } from '~/composables/session'
import { errorText, fieldErrorsOf } from '~/utils/format'

useHead({ title: 'First-run setup' })
const current = useCurrentUser()
const { data: status } = await useFetch('/api/setup/status')
if (status.value && !status.value.needed) await navigateTo('/login')

const form = reactive({
  apiKey: '',
  model: 'gpt-6-luna' as typeof AI_MODELS[number],
  useSample: true,
  exportsDir: '',
  companyFilesDir: '',
  adminName: '',
  adminEmail: '',
  adminPassword: '',
})
const confirm = ref('')
const errors = ref<Record<string, string>>({})
const keyResult = ref<{ ok: boolean, message: string } | null>(null)
const folderResult = ref<{ ok: boolean, problems: string[] } | null>(null)
const failure = ref('')
const busy = ref('')

async function testKey() {
  busy.value = 'key'
  keyResult.value = null
  try {
    keyResult.value = await $fetch('/api/setup/check-key', { method: 'POST', body: { apiKey: form.apiKey, model: form.model } })
  }
  catch (e) {
    keyResult.value = { ok: false, message: errorText(e) }
  }
  finally {
    busy.value = ''
  }
}

async function checkFolders() {
  busy.value = 'folders'
  folderResult.value = null
  try {
    folderResult.value = await $fetch('/api/setup/check-folders', { method: 'POST', body: { exportsDir: form.exportsDir, companyFilesDir: form.companyFilesDir } })
  }
  catch (e) {
    folderResult.value = { ok: false, problems: [errorText(e)] }
  }
  finally {
    busy.value = ''
  }
}

async function save() {
  failure.value = ''
  const parsed = setupSchema.safeParse(form)
  errors.value = parsed.success ? {} : fieldErrors(parsed.error)
  if (form.adminPassword !== confirm.value) errors.value.confirm = 'The two passwords are not the same'
  if (!parsed.success || errors.value.confirm) return
  busy.value = 'save'
  try {
    await $fetch('/api/setup', { method: 'POST', body: parsed.data })
    const { user } = await $fetch('/api/auth/me')
    current.value = user as CurrentUser
    await navigateTo('/admin')
  }
  catch (e) {
    failure.value = errorText(e)
    errors.value = fieldErrorsOf(e)
  }
  finally {
    busy.value = ''
  }
}
</script>

<template>
  <section class="card narrow wide">
    <h1>Welcome. Let's set it up.</h1>
    <p class="muted">This only shows once. Everything is saved on this computer in your user folder, and the key is never shown in full again.</p>
    <form novalidate @submit.prevent="save">
      <h2>1. Your OpenAI API key</h2>
      <label for="apiKey">API key</label>
      <input id="apiKey" v-model="form.apiKey" type="password" autocomplete="off" :aria-invalid="!!errors.apiKey" aria-describedby="key-help">
      <p id="key-help" class="muted">From platform.openai.com/api-keys. Your OpenAI project pays for each answer, about a third of a US cent.</p>
      <button type="button" class="secondary" :disabled="busy === 'key'" @click="testKey">{{ busy === 'key' ? 'Testing...' : 'Test key' }}</button>
      <p v-if="keyResult" :class="keyResult.ok ? 'ok' : 'error'" role="status">{{ keyResult.message }}</p>
      <p v-if="errors.apiKey" class="error">{{ errors.apiKey }}</p>
      <details>
        <summary>Advanced</summary>
        <label for="model">Model</label>
        <select id="model" v-model="form.model">
          <option v-for="m in AI_MODELS" :key="m" :value="m">{{ m }}</option>
        </select>
      </details>

      <h2>2. Your data</h2>
      <label class="inline"><input v-model="form.useSample" type="radio" :value="true" name="data"> Use sample data (three products, with demo accounts)</label>
      <label class="inline"><input v-model="form.useSample" type="radio" :value="false" name="data"> Use my folders</label>
      <template v-if="!form.useSample">
        <label for="exportsDir">Folder with the SAP export files (SAP_EXPORT_*.csv, SE16_*.txt)</label>
        <input id="exportsDir" v-model="form.exportsDir" placeholder="C:\Capstone1\exports" :aria-invalid="!!errors.exportsDir">
        <label for="companyFilesDir">Folder with the company files (Old Product Bom, price_lists)</label>
        <input id="companyFilesDir" v-model="form.companyFilesDir" placeholder="C:\Capstone1\company_files">
        <button type="button" class="secondary" :disabled="busy === 'folders'" @click="checkFolders">{{ busy === 'folders' ? 'Checking...' : 'Check' }}</button>
        <p v-if="folderResult?.ok" class="ok" role="status">Both folders have what is needed.</p>
        <ul v-if="folderResult && !folderResult.ok" class="error" role="status">
          <li v-for="p in folderResult.problems" :key="p">{{ p }}</li>
        </ul>
        <p v-if="errors.exportsDir" class="error">{{ errors.exportsDir }}</p>
        <p class="muted">The files are only read, never changed.</p>
      </template>

      <h2>3. The first administrator</h2>
      <label for="adminName">Your name</label>
      <input id="adminName" v-model="form.adminName" autocomplete="name">
      <p v-if="errors.adminName" class="error">{{ errors.adminName }}</p>
      <label for="adminEmail">Email</label>
      <input id="adminEmail" v-model="form.adminEmail" type="email" autocomplete="username">
      <p v-if="errors.adminEmail" class="error">{{ errors.adminEmail }}</p>
      <label for="adminPassword">Password (at least 12 characters, letters and a number)</label>
      <input id="adminPassword" v-model="form.adminPassword" type="password" autocomplete="new-password">
      <p v-if="errors.adminPassword" class="error">{{ errors.adminPassword }}</p>
      <label for="confirm">Password again</label>
      <input id="confirm" v-model="confirm" type="password" autocomplete="new-password">
      <p v-if="errors.confirm" class="error">{{ errors.confirm }}</p>

      <p v-if="failure" class="error" role="alert">{{ failure }}</p>
      <button type="submit" :disabled="busy === 'save'">{{ busy === 'save' ? 'Reading the files and saving...' : 'Save and start' }}</button>
    </form>
  </section>
</template>
