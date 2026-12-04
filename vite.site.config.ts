import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const root = import.meta.dirname

// The landing page's demo (site/demo) built into one script and one stylesheet in site/, so the
// page stays plain static files any host can serve. Rebuild with `npm run site:build` after
// changing site/demo or the app code it uses (the graph, the icons, the stageshow kit).
export default defineConfig({
  plugins: [react(), licenses()],
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: resolve(root, 'site'),
    emptyOutDir: false,
    lib: {
      entry: resolve(root, 'site/demo/main.tsx'),
      formats: ['iife'],
      name: 'TanomuDemo',
      fileName: () => 'demo.js',
      cssFileName: 'demo',
    },
    rolldownOptions: {
      output: { postBanner: '/*! Tanomu, the landing page demo. Source: github.com/skiezest/tanomu (PolyForm Noncommercial 1.0.0). Third-party licenses: demo.licenses.txt */' },
    },
  },
})

/** Writes the licenses of everything bundled into demo.js to demo.licenses.txt, beside it. */
function licenses(): Plugin {
  return {
    name: 'demo-licenses',
    generateBundle() {
      const packages = new Set<string>()
      for (const id of this.getModuleIds()) {
        const match = id.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//)
        if (match) packages.add(match[1])
      }
      const sections = [...packages].sort().map((name) => {
        const dir = resolve(root, 'node_modules', name)
        const { version, license } = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'))
        const file = readdirSync(dir).find((f) => /^licen[sc]e/i.test(f))
        return `${name} ${version} (${license})\n\n${file ? readFileSync(resolve(dir, file), 'utf8').trim() : ''}`
      })
      const kit = readFileSync(resolve(root, 'src/renderer/src/features/welcome/kit/LICENSE'), 'utf8').trim()
      sections.push(`Stageshow kit (src/renderer/src/features/welcome/kit)\n\n${kit}`)
      const source = `Third-party software in demo.js, the landing page's demo of Tanomu.\n\n${sections.join('\n\n────────\n\n')}\n`
      this.emitFile({ type: 'asset', fileName: 'demo.licenses.txt', source })
    },
  }
}
