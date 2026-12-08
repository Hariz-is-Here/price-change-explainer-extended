<script setup lang="ts">
import { CURRENCIES, fieldErrors, PRICE_UNITS, submissionSchema } from '#shared/validation'
import { errorText, fieldErrorsOf, malaysiaTime, signed } from '~/utils/format'

definePageMeta({ roles: ['supplier'] })
useHead({ title: 'My prices' })

const { data: items } = await useFetch('/api/supplier/items')
const { data: history, refresh: refreshHistory } = await useFetch('/api/supplier/submissions')

const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
const blank = () => ({ material: '', price: '', currency: 'MYR', per: '1', effectiveDate: today, reason: '' })
const form = reactive(blank())
const errors = ref<Record<string, string>>({})
const message = ref('')
const failure = ref('')
const busy = ref(false)

const selected = computed(() => items.value?.find(i => i.material === form.material))
watch(selected, (item) => {
  if (item?.current) {
    form.currency = item.current.currency
    form.per = String(Number(item.current.per))
  }
})

async function send() {
  message.value = ''
  failure.value = ''
  const parsed = submissionSchema.safeParse(form)
  errors.value = parsed.success ? {} : fieldErrors(parsed.error)
  if (!parsed.success) return
  busy.value = true
  try {
    const { id } = await $fetch('/api/supplier/submissions', { method: 'POST', body: parsed.data })
    message.value = `Sent. Submission ${id} now waits for the item manager.`
    Object.assign(form, blank())
    await refreshHistory()
  }
  catch (e) {
    failure.value = errorText(e)
    errors.value = fieldErrorsOf(e)
  }
  finally {
    busy.value = false
  }
}

function described(field: string) {
  return errors.value[field] ? `${field}-error` : undefined
}
</script>

<template>
  <div>
    <h1>My prices</h1>
    <section class="card">
      <h2>Submit a new price</h2>
      <p class="muted">The item manager checks every price before it is used. Give the real reason for the change, because procurement shows it to customers.</p>
      <form novalidate @submit.prevent="send">
        <label for="material">Item</label>
        <select id="material" v-model="form.material" :aria-invalid="!!errors.material" :aria-describedby="described('material')">
          <option value="">Choose one of your items</option>
          <option v-for="item in items" :key="item.material" :value="item.material">{{ item.material }} {{ item.description }}</option>
        </select>
        <p v-if="errors.material" id="material-error" class="error">{{ errors.material }}</p>
        <p v-if="selected?.current" class="muted">Price in use now: {{ selected.current.price }} {{ selected.current.currency }} per {{ Number(selected.current.per) }} ({{ selected.current.source }})</p>

        <div class="row">
          <div>
            <label for="price">New price</label>
            <input id="price" v-model="form.price" inputmode="decimal" :aria-invalid="!!errors.price" :aria-describedby="described('price')">
            <p v-if="errors.price" id="price-error" class="error">{{ errors.price }}</p>
          </div>
          <div>
            <label for="currency">Currency</label>
            <select id="currency" v-model="form.currency">
              <option v-for="c in CURRENCIES" :key="c" :value="c">{{ c }}</option>
            </select>
          </div>
          <div>
            <label for="per">Price per</label>
            <select id="per" v-model="form.per" :aria-invalid="!!errors.per">
              <option v-for="p in PRICE_UNITS" :key="p" :value="String(p)">{{ p }} units</option>
            </select>
          </div>
          <div>
            <label for="effectiveDate">Effective from</label>
            <input id="effectiveDate" v-model="form.effectiveDate" type="date" :min="today" :aria-invalid="!!errors.effectiveDate" :aria-describedby="described('effectiveDate')">
            <p v-if="errors.effectiveDate" id="effectiveDate-error" class="error">{{ errors.effectiveDate }}</p>
          </div>
        </div>

        <label for="reason">Reason for the change</label>
        <textarea id="reason" v-model="form.reason" rows="3" maxlength="1000" :aria-invalid="!!errors.reason" :aria-describedby="described('reason')" />
        <p v-if="errors.reason" id="reason-error" class="error">{{ errors.reason }}</p>

        <p v-if="failure" class="error" role="alert">{{ failure }}</p>
        <p v-if="message" class="ok" role="status">{{ message }}</p>
        <button type="submit" :disabled="busy">{{ busy ? 'Sending...' : 'Send for approval' }}</button>
      </form>
    </section>

    <section class="card">
      <h2>My submissions</h2>
      <p v-if="!history?.length" class="muted">Nothing sent yet.</p>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr><th scope="col">Item</th><th scope="col">Price</th><th scope="col">Change</th><th scope="col">From</th><th scope="col">Status</th><th scope="col">Note from the item manager</th><th scope="col">Sent</th></tr>
          </thead>
          <tbody>
            <tr v-for="s in history" :key="s.id">
              <td>{{ s.material }} {{ s.description }}</td>
              <td class="num">{{ s.price }} {{ s.currency }} / {{ s.per }}</td>
              <td class="num">{{ s.change_pct ? `${signed(s.change_pct)}%` : '' }}</td>
              <td>{{ s.effective_date }}</td>
              <td><span :class="['badge', s.status]">{{ s.status }}</span><span v-if="s.inEffect" class="badge">in effect</span></td>
              <td>{{ s.decision_note }}</td>
              <td>{{ malaysiaTime(s.submitted_at) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
