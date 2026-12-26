import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const BUILD_ID = String(Date.now());

function buildMetaPlugin() {
  return {
    name: 'camstrike-build-meta',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'build.json',
        source: JSON.stringify({ build: BUILD_ID })
      });
    }
  };
}

export default defineConfig({
  base: './',
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID)
  },
  plugins: [
    buildMetaPlugin(),
    VitePWA({
      selfDestroying: true,
      injectRegister: null,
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
      }
    })
  ]
});
