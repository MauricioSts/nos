import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'push-sw.js'],
      manifest: {
        name: 'Memories',
        short_name: 'Memories',
        description: 'Memórias a dois',
        lang: 'pt-BR',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#F2F2F7',
        background_color: '#000000',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        // push e clique na notificação (aviso de comentário)
        importScripts: ['/push-sw.js'],
        // a API JSON fica de fora do SW (quem cuida é o TanStack Query); só as imagens de /media/* entram
        runtimeCaching: [
          {
            // vídeo fica de fora: o <video> pede por Range (206) e o navegador já faz o cache dele
            urlPattern: ({ url }) => url.pathname.startsWith('/media/') && !url.pathname.endsWith('/video'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'memories-media',
              expiration: { maxEntries: 1500 },
              // só 200: resposta opaca (status 0, de <img> no-cors) não pode ir pro cache — ela esconderia
              // um 401/404 pra sempre e seria devolvida ao pedido CORS do WebGL (CircularGallery), que falha.
              cacheableResponse: { statuses: [200] },
              fetchOptions: { credentials: 'include' }
            }
          }
        ]
      }
    })
  ],
  build: { target: 'es2020' }
});
