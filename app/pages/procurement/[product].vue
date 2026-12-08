<script setup lang="ts">
import { errorText, malaysiaTime, signed, trend } from '~/utils/format'

definePageMeta({ roles: ['procurement', 'item_manager', 'admin'] })

const route = useRoute()
const product = String(route.params.product)
useHead({ title: `Product ${product}` })

const asOf = ref(typeof route.query.asOf === 'string' ? route.query.asOf : '')
const query = computed(() => asOf.value ? { asOf: asOf.value } : {})
const { data, error, refresh } = await useFetch(`/api/products/${product}`, { query })

const c = computed(() => data.value?.comparison)
const saved = computed(() => data.value?.answer ?? null)
const answer = computed(() => saved.value?.explanation)
const asking = ref(false)
const seconds = ref(0)
const askError = ref('')

const evidenceById = computed(() => new Map((c.value?.evidence ?? []).map(e => [e.id, e])))
const noReason = computed(() => (answer.value?.reasons ?? []).filter(r => r.compareStatus !== 'same' && r.status !== 'reason given'))

async function askAi() {
  asking.value = true
  askError.value = ''
  seconds.value = 0
  const timer = setInterval(() => { seconds.value += 1 }, 1000)
  try {
    await $fetch(`/api/products/${product}/explain`, { method: 'POST', body: query.value })
    await refresh()
  }
  catch (e) {
    askError.value = errorText(e)
  }
  finally {
    clearInterval(timer)
    asking.value = false
  }
}

function source(id: string) {
  const e = evidenceById.value.get(id)
  if (!e) return ''
  if (e.kind === 'submission') return `submission ${e.submissionId}${e.approvedBy ? `, approved by ${e.approvedBy}` : ''}`
  return `${e.file}, sheet ${e.sheet}, row ${e.row}`
}
</script>

<template>
  <div>
    <p><NuxtLink :to="{ path: '/procurement', query }">All products</NuxtLink></p>
    <p v-if="error" class="error" role="alert">{{ error.statusMessage }}</p>
    <template v-if="c">
      <h1>Product {{ c.product }} {{ c.description }}</h1>
      <label for="as-of">Re-cost as of</label>
      <input id="as-of" v-model="asOf" type="date">

      <div class="totals">
        <div class="card">
          <h2>Last year</h2>
          <p class="big">{{ c.lastYearTotal ?? 'no BOM' }} <small>MYR</small></p>
          <p class="muted">Old BOM costed {{ c.lastYearDate }}</p>
        </div>
        <div class="card">
          <h2>SAP now</h2>
          <p class="big">{{ c.sapTotal }} <small>MYR</small></p>
          <p class="muted">Costed {{ c.sapCostingDate }}. Rebuilt from the price data for {{ c.reproduced.matched }} of {{ c.reproduced.checked }} items.</p>
        </div>
        <div class="card">
          <h2>Re-costed</h2>
          <p class="big">{{ c.recostTotal }} <small>MYR</small></p>
          <p class="muted">As of {{ c.asOf }}, with {{ c.approvedUsed }} approved prices. {{ c.waitingApproval }} waiting for approval.</p>
        </div>
      </div>
      <p>
        Change since last year:
        <strong :class="trend(c.changeVsLastYear)">{{ signed(c.changeVsLastYear) }} MYR <template v-if="c.changeVsLastYearPct">({{ signed(c.changeVsLastYearPct) }}%)</template></strong>.
        Change against SAP now: <strong :class="trend(c.changeVsSap)">{{ signed(c.changeVsSap) }} MYR</strong>.
      </p>

      <section class="card">
        <h2>Why it changed</h2>
        <p class="muted">Every number comes from code. The AI only groups the suppliers' reasons and must cite them by evidence ID. Supplier text is shown exactly as typed.</p>
        <button type="button" :disabled="asking" @click="askAi">{{ asking ? `Asking the AI... ${seconds} s` : saved ? 'Ask the AI again' : 'Explain with AI' }}</button>
        <p v-if="asking" role="status" class="muted">This can take up to a minute on a big product.</p>
        <p v-if="askError" class="error" role="alert">{{ askError }}</p>
        <template v-if="answer">
          <p class="muted">
            {{ answer.aiUsed ? `Answer from ${saved?.model}` : 'Answer from code only' }}, {{ malaysiaTime(saved?.createdAt) }}.
            <template v-if="answer.fallbackReason">The AI was not used: {{ answer.fallbackReason }}.</template>
          </p>
          <p>{{ answer.answer.summary }}</p>
          <template v-if="answer.answer.themes.length">
            <h3>Main reasons</h3>
            <ul>
              <li v-for="(t, i) in answer.answer.themes" :key="i">
                <strong>{{ t.title }}</strong>. {{ t.explanation }}
                <a v-for="id in t.evidence_ids" :key="id" :href="`#evidence-${id}`" class="evidence">{{ id }}</a>
              </li>
            </ul>
          </template>
          <h3>Per item</h3>
          <ul>
            <li v-for="item in answer.answer.items" :key="item.item">
              <strong>{{ item.item }}</strong> {{ item.explanation }}
              <a v-for="id in item.evidence_ids" :key="id" :href="`#evidence-${id}`" class="evidence">{{ id }}</a>
            </li>
          </ul>
          <template v-if="noReason.length">
            <h3>Changes with no reason recorded</h3>
            <ul>
              <li v-for="r in noReason" :key="`${r.item}-${r.vendor}`">Item {{ r.item }}, {{ r.supplier }}: {{ r.status === 'unexplained' ? 'unexplained' : 'no reason recorded' }}</li>
            </ul>
          </template>
          <template v-if="answer.answer.remark_flags.length">
            <h3>Remarks that are not real reasons</h3>
            <ul>
              <li v-for="f in answer.answer.remark_flags" :key="f.evidence_id">
                <a :href="`#evidence-${f.evidence_id}`" class="evidence">{{ f.evidence_id }}</a> {{ f.problem }}. {{ f.note }}
              </li>
            </ul>
          </template>
          <h3>What comes next</h3>
          <p>
            {{ answer.answer.outlook.explanation }}
            <a v-for="id in answer.answer.outlook.evidence_ids" :key="id" :href="`#evidence-${id}`" class="evidence">{{ id }}</a>
          </p>
          <details v-if="answer.problems.length">
            <summary>What the checker removed from the AI answer ({{ answer.problems.length }})</summary>
            <ul>
              <li v-for="(p, i) in answer.problems" :key="i">{{ p }}</li>
            </ul>
          </details>
        </template>
      </section>

      <section class="card">
        <h2>Items</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Item</th><th scope="col" class="num">Qty</th><th scope="col" class="num">Last year</th><th scope="col" class="num">SAP now</th>
                <th scope="col" class="num">Re-costed</th><th scope="col" class="num">Change</th><th scope="col" class="num">Share</th><th scope="col">Suppliers and reasons</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="i in c.items" :key="i.item">
                <td>{{ i.item }} {{ i.description }} <span :class="['badge', i.status]">{{ i.status }}</span></td>
                <td class="num">{{ i.qty }}</td>
                <td class="num">{{ i.lastYear?.value ?? '' }}</td>
                <td class="num">{{ i.sap?.value ?? '' }}</td>
                <td class="num">{{ i.recost?.value ?? '' }}</td>
                <td :class="['num', trend(i.changeVsLastYear)]">
                  {{ signed(i.changeVsLastYear) }}
                  <small v-if="Number(i.exchangeEffect)" class="muted">price {{ signed(i.priceEffect) }}, rate {{ signed(i.exchangeEffect) }}</small>
                </td>
                <td class="num">{{ i.shareOfChangePct ? `${i.shareOfChangePct}%` : '' }}</td>
                <td>
                  <ul class="plain">
                    <li v-for="s in i.suppliers" :key="s.vendor">
                      {{ s.name }}: {{ s.price }} {{ s.currency }}/{{ s.per }} ({{ s.basis }})
                      <template v-if="s.lastYearPrice">, last year {{ s.lastYearPrice }} {{ s.lastYearCurrency }}/{{ s.lastYearPer }}</template>.
                      <span :class="['badge', s.reasonStatus === 'reason given' || s.reasonStatus === 'same' ? '' : 'warn']">{{ s.reasonStatus }}</span>
                      <a v-for="id in s.evidence" :key="id" :href="`#evidence-${id}`" class="evidence">{{ id }}</a>
                    </li>
                  </ul>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <h2>Evidence</h2>
        <p class="muted">Each reason with where it came from. Text in quotes is exactly what the supplier typed.</p>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th scope="col">ID</th><th scope="col">Item</th><th scope="col">Supplier</th><th scope="col">Date</th><th scope="col">Price</th><th scope="col">Reason</th><th scope="col">Source</th></tr>
            </thead>
            <tbody>
              <tr v-for="e in c.evidence" :id="`evidence-${e.id}`" :key="e.id">
                <td>{{ e.id }}</td>
                <td>{{ e.item }}</td>
                <td>{{ e.supplier }}</td>
                <td>{{ e.date }} <span v-if="e.pending" class="badge warn">pending</span><span v-if="e.kind === 'next year'" class="badge">later</span></td>
                <td class="num">{{ e.price }} {{ e.currency }}/{{ e.per }}</td>
                <td><q v-if="!e.blank" class="quote">{{ e.text }}</q><em v-else>no reason recorded</em></td>
                <td>{{ source(e.id) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="c.rates.length" class="card">
        <h2>Exchange rates to MYR</h2>
        <table>
          <thead><tr><th scope="col">Currency</th><th scope="col" class="num">Last year</th><th scope="col" class="num">Now</th></tr></thead>
          <tbody>
            <tr v-for="r in c.rates" :key="r.currency"><td>{{ r.currency }}</td><td class="num">{{ r.lastYear }}</td><td class="num">{{ r.now }}</td></tr>
          </tbody>
        </table>
      </section>

      <section v-if="c.problems.length" class="card">
        <h2>Things to check</h2>
        <ul><li v-for="(p, i) in c.problems" :key="i">{{ p }}</li></ul>
      </section>
    </template>
  </div>
</template>
