<script setup lang="ts">
import { ROLE_NAMES } from '#shared/validation'
import { useCurrentUser } from '~/composables/session'

const user = useCurrentUser()

const links = computed(() => {
  const role = user.value?.role
  if (role === 'supplier') return [{ to: '/supplier', label: 'My prices' }]
  if (role === 'item_manager') return [{ to: '/manager', label: 'Approval queue' }, { to: '/procurement', label: 'Products' }]
  if (role === 'admin') return [{ to: '/admin', label: 'Admin' }, { to: '/procurement', label: 'Products' }]
  if (role === 'procurement') return [{ to: '/procurement', label: 'Products' }]
  return []
})

async function signOut() {
  await $fetch('/api/auth/logout', { method: 'POST' }).catch(() => null)
  user.value = null
  await navigateTo('/login')
}
</script>

<template>
  <div>
    <a href="#main" class="skip">Skip to the content</a>
    <header class="top">
      <NuxtLink to="/" class="brand">Price change explainer</NuxtLink>
      <nav v-if="user" aria-label="Main">
        <NuxtLink v-for="link in links" :key="link.to" :to="link.to">{{ link.label }}</NuxtLink>
      </nav>
      <div v-if="user" class="who">
        <span>{{ user.name }}, {{ ROLE_NAMES[user.role] }}<template v-if="user.vendorName"> for {{ user.vendorName }}</template></span>
        <button type="button" class="secondary" @click="signOut">Sign out</button>
      </div>
    </header>
    <p v-if="user?.demo" class="demo-note">Demo account. The data is the sample cut from the company files.</p>
    <main id="main" class="page" tabindex="-1">
      <slot />
    </main>
  </div>
</template>
