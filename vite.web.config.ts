import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Runs the renderer as a plain web app (no Electron). The app falls back to the
 * in-browser bridge: local storage persistence and a simulated agent. This is the
 * seed of the phone/remote client, which talks to a Scop server instead.
 */
export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@': resolve(__dirname, 'src/renderer/src'),
    },
  },
  build: { outDir: resolve(__dirname, 'out/web'), emptyOutDir: true },
  server: { port: 5173 },
})
