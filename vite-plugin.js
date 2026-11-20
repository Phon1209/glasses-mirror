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

// Same rules as mirrorUrl() in client/mirror.ts: a bare "192.168.1.20" becomes
// "ws://192.168.1.20:8787".
export function mirrorUrl(raw) {
  let url = String(raw ?? '').trim().replace(/^['"]|['"]$/g, '')
  if (!url) return ''
  if (!/^[a-z]+:\/\//i.test(url)) url = 'ws://' + url
  url = url.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:')
  try {
    const u = new URL(url)
    if (!u.port) u.port = '8787'
    return `${u.protocol}//${u.host}`
  } catch {
    return url
  }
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
      const log = config.logger
      if (!enabled) {
        log.info('[glasses-mirror] off: VITE_MIRROR_URL is not set in .env.local')
        return
      }
      const url = mirrorUrl(config.env.VITE_MIRROR_URL)
      log.info(`[glasses-mirror] on: the app will connect to ${url}`)
      if (/\/\/(localhost|127\.0\.0\.1)[:/]/i.test(url + '/')) {
        log.warn(
          '[glasses-mirror] localhost only works for the simulator on this machine. ' +
            "For a phone, use this laptop's network address (npm start in glasses-mirror prints it).",
        )
      }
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
