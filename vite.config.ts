import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),

    VitePWA({
      // Auto-update the service worker in the background without user prompt
      registerType: 'autoUpdate',

      // Assets to pre-cache (beyond build output)
      includeAssets: [
        'favicon.ico',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
      ],

      // ── Web App Manifest ───────────────────────────────────────
      manifest: {
        name:             'Minhas Finanças',
        short_name:       'Finanças',
        description:      'Controle financeiro sem fricção para pessoas com TDAH',

        // Cottagecore theme — matches CSS custom properties
        theme_color:      '#87A96B', // --color-sage
        background_color: '#FDFDF9', // --color-bg

        // standalone = installed app feel (no browser chrome)
        display:          'standalone',
        orientation:      'portrait-primary',

        // Entry point when launched from home screen
        start_url:        '/',
        scope:            '/',
        lang:             'pt-BR',

        // App category for store listings
        categories:       ['finance', 'productivity'],

        icons: [
          {
            src:     'pwa-192x192.png',
            sizes:   '192x192',
            type:    'image/png',
            purpose: 'any',
          },
          {
            src:     'pwa-512x512.png',
            sizes:   '512x512',
            type:    'image/png',
            purpose: 'any',
          },
          {
            // maskable = adaptive icon on Android (no white border)
            src:     'pwa-512x512.png',
            sizes:   '512x512',
            type:    'image/png',
            purpose: 'maskable',
          },
        ],

        // App shortcuts — appear on long-press of home screen icon (Android)
        shortcuts: [
          {
            name:        'Registrar gasto',
            short_name:  'Novo gasto',
            description: 'Abre o gravador de voz para registrar um gasto',
            url:         '/?action=voice',
            icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }],
          },
        ],
      },

      // ── Service Worker (Workbox) ───────────────────────────────
      workbox: {
        // Cache strategies per asset type
        runtimeCaching: [
          {
            // Google Fonts — cache-first (fonts rarely change)
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler:    'CacheFirst',
            options: {
              cacheName:        'google-fonts',
              expiration: {
                maxEntries:       10,
                maxAgeSeconds:    60 * 60 * 24 * 365, // 1 year
              },
            },
          },
          {
            // Supabase API — network-first (need fresh data)
            urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
            handler:    'NetworkFirst',
            options: {
              cacheName:        'supabase-api',
              networkTimeoutSeconds: 5,
              expiration: {
                maxEntries:       50,
                maxAgeSeconds:    60 * 60, // 1 hour
              },
            },
          },
        ],
        // Ensure the app loads offline (even if data is stale)
        navigateFallback: '/index.html',
      },

      // Inject service worker registration into the app entry point
      injectRegister: 'auto',

      // Dev options — enable SW in development for testing
      devOptions: {
        enabled: false, // Set to true to test SW behavior in dev mode
      },
    }),
  ],
})
