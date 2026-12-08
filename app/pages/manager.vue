<script setup lang="ts">
import { errorText, malaysiaTime, signed } from '~/utils/format'

definePageMeta({ roles: ['item_manager'] })
useHead({ title: 'Approval queue' })

const { data: pending, refresh: refreshPending } = await useFetch('/api/manager/submissions', { query: { status: 'pending' } })
const { data: decided, refresh: refreshDecided } = await useFetch('/api/manager/submissions', { query: { status: 'decided' } })
const { data: messages } = await useFetch('/api/notifications')

const notes = reactive<Record<number, string>>({})
const problems = reactive<Record<number, string>>({})
const busy = ref<number | null>(null)
const includeExported = ref(false)

async function decide(id: number, decision: 'approve' | 'reject') {
  problems[id] = ''
  if (decision === 'reject' && (notes[id] ?? '').trim().length < 5) {
    problems[id] = 'Say why the submission is rejected (at least 5 characters)'
    return
  }
  busy.value = id
  try {
    await $fetch(`/api/manager/submissions/${id}/decision`, { method: 'POST', body: { decision, note: notes[id] ?? '' } })
    await Promise.all([refreshPending(), refreshDecided()])
  }
  catch (e) {
    problems[id] = errorText(e)
  }
  finally {
    busy.value = null
  }
}

const exportLink = computed(() => includeExported.value ? '/api/manager/export?all=1' : '/api/manager/export')
</script>

<template>
  <div>
    <h1>Approval queue</h1>

    <section class="card">
      <h2>Waiting for you ({{ pending?.length ?? 0 }})</h2>
      <p v-if="!pending?.length" class="muted">No prices are waiting.</p>
      <article v-for="s in pending" :key="s.id" class="submission">
        <h3>Item {{ s.material }} {{ s.description }}</h3>
        <p>
          <strong>{{ s.vendor_name ?? s.vendor_id }}</strong>
          <span v-if="!Number(s.in_sap)" class="badge warn">not in SAP</span>
          sent {{ malaysiaTime(s.submitted_at) }}
        </p>
        <p>
          New price <strong>{{ s.price }} {{ s.currency }} per {{ s.per }}</strong> from {{ s.effective_date }}.
          <template v-if="s.previous_price">Before: {{ s.previous_price }} {{ s.previous_currency }} per {{ Number(s.previous_per) }}.</template>
          <template v-if="s.change_pct"> Change {{ signed(s.change_pct) }}%.</template>
        </p>
        <p>Reason given: <q class="quote">{{ s.reason }}</q></p>
        <p v-if="s.flags.length">
          <span v-for="flag in s.flags" :key="flag" class="badge warn">{{ flag }}</span>
        </p>
        <label :for="`note-${s.id}`">Note to the supplier (needed to reject)</label>
        <textarea :id="`note-${s.id}`" v-model="notes[s.id]" rows="2" maxlength="1000" />
        <p v-if="problems[s.id]" class="error" role="alert">{{ problems[s.id] }}</p>
        <div class="actions">
          <button type="button" :disabled="busy === s.id" @click="decide(s.id, 'approve')">Approve</button>
          <button type="button" class="danger" :disabled="busy === s.id" @click="decide(s.id, 'reject')">Reject</button>
        </div>
      </article>
    </section>

    <section class="card">
      <h2>File for SAP</h2>
      <p class="muted">Approved prices as a semicolon file for the SAP team to load with their usual upload. This app never writes to SAP.</p>
      <label class="inline"><input v-model="includeExported" type="checkbox"> Include prices already in an earlier file</label>
      <p><a :href="exportLink" class="button" download>Download the SAP file</a></p>
    </section>

    <section class="card">
      <h2>Decided</h2>
      <p v-if="!decided?.length" class="muted">Nothing decided yet.</p>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr><th scope="col">Item</th><th scope="col">Supplier</th><th scope="col">Price</th><th scope="col">From</th><th scope="col">Status</th><th scope="col">By</th><th scope="col">Note</th><th scope="col">In SAP file</th></tr>
          </thead>
          <tbody>
            <tr v-for="s in decided" :key="s.id">
              <td>{{ s.material }}</td>
              <td>{{ s.vendor_name ?? s.vendor_id }}</td>
              <td class="num">{{ s.price }} {{ s.currency }} / {{ s.per }}</td>
              <td>{{ s.effective_date }}</td>
              <td><span :class="['badge', s.status]">{{ s.status }}</span></td>
              <td>{{ s.decided_by_name }} {{ malaysiaTime(s.decided_at) }}</td>
              <td>{{ s.decision_note }}</td>
              <td>{{ s.exported_at ? malaysiaTime(s.exported_at) : '' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>Messages</h2>
      <p class="muted">Email is simulated. These are the messages the system would send.</p>
      <ul>
        <li v-for="m in messages" :key="m.id">{{ malaysiaTime(m.at) }} {{ m.subject }}. {{ m.body }}</li>
      </ul>
    </section>
  </div>
</template>
