export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  modules: ['@nuxt/eslint', 'nuxt-security'],
  css: ['~/assets/main.css'],
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'Price change explainer extended',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
    },
  },
  runtimeConfig: {},
  nitro: {
    externals: { external: ['better-sqlite3'] },
    serverAssets: [{ baseName: 'prompts', dir: '../prompts' }],
  },
  security: {
    removeLoggers: false,
    corsHandler: false,
    headers: {
      contentSecurityPolicy: {
        'default-src': ["'self'"],
        'script-src': ["'self'", "'strict-dynamic'", "'nonce-{{nonce}}'"],
        'style-src': ["'self'", "'nonce-{{nonce}}'"],
        'img-src': ["'self'", 'data:'],
        'connect-src': ["'self'"],
        'font-src': ["'self'"],
        'object-src': ["'none'"],
        'base-uri': ["'none'"],
        'form-action': ["'self'"],
        'frame-ancestors': ["'none'"],
        'upgrade-insecure-requests': false,
      },
      crossOriginEmbedderPolicy: false,
      xFrameOptions: 'DENY',
      xContentTypeOptions: 'nosniff',
      referrerPolicy: 'no-referrer',
      strictTransportSecurity: false,
    },
    rateLimiter: {
      tokensPerInterval: 1200,
      interval: 60000,
    },
    requestSizeLimiter: {
      maxRequestSizeInBytes: 100000,
      maxUploadFileRequestInBytes: 1000000,
    },
    xssValidator: false,
  },
  typescript: {
    strict: true,
  },
})
