<script setup lang="ts">
import { signed, trend } from '~/utils/format'

definePageMeta({ roles: ['procurement', 'item_manager', 'admin'] })
useHead({ title: 'Products' })

const asOf = ref('')
const query = computed(() => asOf.value ? { asOf: asOf.value } : {})
const { data: products, error } = await useFetch('/api/products', { query })
</script>

<template>
  <div>
    <h1>Products</h1>
    <p class="muted">Material cost per product: last year's BOM, SAP's costing now, and a re-costing with the prices the item manager approved.</p>
    <label for="as-of">Re-cost as of (leave empty for SAP's costing date)</label>
    <input id="as-of" v-model="asOf" type="date">
    <p v-if="error" class="error" role="alert">{{ error.statusMessage }}</p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">Product</th><th scope="col" class="num">Last year (MYR)</th><th scope="col" class="num">SAP now</th>
            <th scope="col" class="num">Re-costed</th><th scope="col" class="num">Change since last year</th><th scope="col">Approved prices used</th><th scope="col">Waiting</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in products" :key="p.product">
            <td><NuxtLink :to="{ path: `/procurement/${p.product}`, query }">{{ p.product }} {{ p.description }}</NuxtLink></td>
            <td class="num">{{ p.lastYearTotal ?? 'no BOM' }}</td>
            <td class="num">{{ p.sapTotal }}</td>
            <td class="num">{{ p.recostTotal }}</td>
            <td :class="['num', trend(p.changeVsLastYear)]">{{ signed(p.changeVsLastYear) }} <template v-if="p.changeVsLastYearPct">({{ signed(p.changeVsLastYearPct) }}%)</template></td>
            <td>{{ p.approvedUsed }}</td>
            <td>{{ p.waitingApproval }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
