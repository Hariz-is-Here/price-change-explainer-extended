<script setup lang="ts">
import { firstError, loginSchema } from '#shared/validation'
import { homeFor, useCurrentUser, type CurrentUser } from '~/composables/session'
import { errorText } from '~/utils/format'

useHead({ title: 'Sign in' })
const current = useCurrentUser()
const email = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)

async function signIn() {
  error.value = ''
  const parsed = loginSchema.safeParse({ email: email.value, password: password.value })
  if (!parsed.success) {
    error.value = firstError(parsed.error)
    return
  }
  busy.value = true
  try {
    await $fetch('/api/auth/login', { method: 'POST', body: parsed.data })
    const { user } = await $fetch('/api/auth/me')
    current.value = user as CurrentUser
    await navigateTo(homeFor(current.value.role))
  }
  catch (e) {
    error.value = errorText(e)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="card narrow">
    <h1>Sign in</h1>
    <form novalidate @submit.prevent="signIn">
      <label for="email">Email</label>
      <input id="email" v-model="email" type="email" autocomplete="username" required>
      <label for="password">Password</label>
      <input id="password" v-model="password" type="password" autocomplete="current-password" required>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button type="submit" :disabled="busy">{{ busy ? 'Signing in...' : 'Sign in' }}</button>
    </form>
    <p class="muted">Accounts are made by the administrator. There is no self sign-up.</p>
  </section>
</template>
