import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const alias = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@': resolve(__dirname, 'src/renderer/src'),
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias },
    build: {
      rolldownOptions: {
        // The Scop MCP server is a separate script that Claude Code launches for each agent run.
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          'mcp-server': resolve(__dirname, 'src/main/agent/mcp-server.ts'),
        },
      },
    },
  },
  // CommonJS so the window can run with Chromium's sandbox on: sandboxed preloads can't be ES modules.
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias },
    build: { rolldownOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: { plugins: [react()], resolve: { alias } },
})
