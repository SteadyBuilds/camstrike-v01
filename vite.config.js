import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'CamStrike',
        short_name: 'CamStrike',
        description: 'Zero-gear multiplayer camera FPS.',
        display: 'fullscreen',
        orientation: 'landscape',
        start_url: './',
        scope: './',
        theme_color: '#090d12',
        background_color: '#090d12',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png}']
      }
    })
  ]
});
