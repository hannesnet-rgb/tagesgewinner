import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from 'vite'

const outDir = join(import.meta.dirname, '../app/sport')

/** Schreibt Dateiliste und Version in sw.js. Die Version folgt aus dem Inhalt, niemand muss sie hochzählen. */
const serviceWorker = {
  name: 'service-worker',
  apply: 'build',
  closeBundle() {
    const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && f.name !== 'sw.js')
      .map((f) => join(f.parentPath, f.name).slice(outDir.length + 1).replaceAll('\\', '/'))
      .sort()
    const source = readFileSync(join(import.meta.dirname, 'sw.template.js'), 'utf8')
    const hash = createHash('sha256').update(source)
    for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)))
    const list = files.map((f) => (f === 'index.html' ? './' : f))
    writeFileSync(join(outDir, 'sw.js'), source
      .replace('__VERSION__', hash.digest('hex').slice(0, 12))
      .replace('__FILES__', JSON.stringify(list, null, 2)))
  },
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), serviceWorker],
  build: {
    outDir,
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
    // Feste Namen, damit im Repo keine alten Fassungen liegen bleiben.
    rollupOptions: {
      output: { entryFileNames: 'assets/app.js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' },
    },
  },
})
