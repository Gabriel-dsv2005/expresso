import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'

function loadLocalEnvOverrides() {
  const envLocalPath = path.resolve(process.cwd(), '.env.local')
  if (!fs.existsSync(envLocalPath)) return
  const content = fs.readFileSync(envLocalPath, 'utf8')
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eqIndex = line.indexOf('=')
    if (eqIndex <= 0) continue
    const key = line.slice(0, eqIndex).trim()
    const value = line.slice(eqIndex + 1).trim().replace(/^['"]|['"]$/g, '')
    const current = process.env[key]
    if (!current || current.startsWith('your-')) {
      process.env[key] = value
    }
  }
}

loadLocalEnvOverrides()

const buildVersion = new Date().toISOString()

// https://vite.dev/config/
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(buildVersion),
  },
  plugins: [{
    name: 'emit-build-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ version: buildVersion }),
      })
    },
  }],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
})
