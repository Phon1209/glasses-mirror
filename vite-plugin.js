// Vite plugin: when VITE_MIRROR_URL is set, swaps the Even Hub SDK for a shim
// that installs the glasses mirror. With no VITE_MIRROR_URL it does nothing.
//
//   import glassesMirror from 'glasses-mirror/vite'
//   export default defineConfig({ plugins: [glassesMirror()] })
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SDK = '@evenrealities/even_hub_sdk'
const here = path.dirname(fileURLToPath(import.meta.url))
const SHIM = path.join(here, 'client', 'sdk-shim.ts')

const normalize = p => {
  const clean = path.resolve(p.split('?')[0])
  return process.platform === 'win32' ? clean.toLowerCase() : clean
}

/** @returns {import('vite').Plugin} */
export default function glassesMirror() {
  let root = process.cwd()
  let enabled = false

  return {
    name: 'glasses-mirror',
    enforce: 'pre',

    // glasses-mirror/menu imports the SDK too. Resolve it from the app so there is
    // only one copy of the SDK, even when the mirror is off.
    config() {
      return { resolve: { dedupe: [SDK] } }
    },

    configResolved(config) {
      root = config.root
      enabled = Boolean(config.env.VITE_MIRROR_URL)
      // The shim lives outside the app folder; let the dev server serve it.
      config.server.fs.allow.push(here)
      if (enabled) config.logger.info(`[glasses-mirror] mirroring to ${config.env.VITE_MIRROR_URL}`)
    },

    async resolveId(source, importer, options) {
      if (source !== SDK) return null
      if (importer && normalize(importer) === normalize(SHIM)) {
        // The shim's own import: resolve the real SDK from the app, not from glasses-mirror.
        return this.resolve(source, path.join(root, 'index.html'), { ...options, skipSelf: true })
      }
      return enabled ? SHIM : null
    },
  }
}
