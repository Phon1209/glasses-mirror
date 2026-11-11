// Stands in for '@evenrealities/even_hub_sdk' when the glasses-mirror Vite plugin
// is on. It re-exports the real SDK unchanged and installs the mirror on the
// bridge, so the app's own code needs no changes.
//
// The plugin resolves the import below to the real SDK (and every other import
// of the SDK in the app to this file).
import { EvenAppBridge, waitForEvenAppBridge as realWaitForEvenAppBridge } from '@evenrealities/even_hub_sdk'
import { installMirror } from './mirror'

export * from '@evenrealities/even_hub_sdk'

const url = import.meta.env.VITE_MIRROR_URL as string | undefined

// Apps that use EvenAppBridge.getInstance() share the same singleton, so
// patching it here covers them too.
if (url) {
  try {
    installMirror(EvenAppBridge.getInstance() as any, url)
  } catch (err) {
    console.warn('[glasses-mirror] could not patch the bridge early', err)
  }
}

export async function waitForEvenAppBridge() {
  const bridge = await realWaitForEvenAppBridge()
  if (url) installMirror(bridge as any, url) // no-op if already installed
  return bridge
}
