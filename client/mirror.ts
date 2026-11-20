// Mirrors what an Even Hub app draws on the glasses to the glasses-mirror relay.
//
// installMirror() patches the display methods on the SDK's bridge instance.
// Every call still goes to the glasses first; afterwards the mirror updates its
// own copy of the page and sends the whole page to the relay. The mirror never
// throws into the app and never delays a glasses call: if the relay is down,
// updates are dropped and the socket keeps reconnecting in the background.

type AnyBridge = Record<string | symbol, any>

export type BoxKind = 'text' | 'list' | 'image'

export interface MirrorBox {
  kind: BoxKind
  id?: number
  name?: string
  x: number
  y: number
  w: number
  h: number
  z?: number
  borderWidth: number
  borderColor: number
  borderRadius: number
  padding: number
  capture: boolean
  content?: string
  items?: string[]
  itemWidth?: number
  selectBorder?: boolean
  selected?: number
  image?: string // base64 of the bytes the app sent
}

export interface MirrorSnapshot {
  page: number // increases on every create/rebuild
  boxes: MirrorBox[]
  closed: boolean
}

const INSTALLED = Symbol.for('glasses-mirror.installed')

const EVENT_NAMES: Record<number, string> = {
  0: 'click',
  1: 'up',
  2: 'down',
  3: 'double_click',
  4: 'foreground',
  5: 'background',
  6: 'abnormal_exit',
  7: 'exit',
}

export function installMirror(bridge: AnyBridge, url: string): void {
  if (!bridge || !url || bridge[INSTALLED]) return
  bridge[INSTALLED] = true

  const state: MirrorSnapshot = { page: 0, boxes: [], closed: false }
  const socket = new RelaySocket(mirrorUrl(url) + '/app', () => sendSnapshot(true))

  let snapshotTimer: ReturnType<typeof setTimeout> | null = null
  function sendSnapshot(now = false) {
    if (now) {
      socket.send({ t: 'snapshot', app: document.title || location.host, state })
      return
    }
    // Coalesce bursts (e.g. a rebuild followed by several text upgrades) into one message.
    if (snapshotTimer !== null) return
    snapshotTimer = setTimeout(() => {
      snapshotTimer = null
      sendSnapshot(true)
    }, 16)
  }

  function findBox(id?: number, name?: string): MirrorBox | undefined {
    return state.boxes.find(b => (name != null && b.name === name) || (id != null && b.id === id))
  }

  function setPage(container: any) {
    state.page += 1
    state.closed = false
    state.boxes = readPage(container)
    sendSnapshot()
  }

  patch(bridge, 'createStartUpPageContainer', ([c]) => setPage(c))
  patch(bridge, 'rebuildPageContainer', ([c]) => setPage(c))

  patch(bridge, 'textContainerUpgrade', ([u]) => {
    const box = findBox(u?.containerID, u?.containerName)
    if (!box) return
    const next = String(u.content ?? '')
    const offset = Number(u.contentOffset ?? 0)
    const length = Number(u.contentLength ?? 0)
    // offset 0 + length 0 means "replace everything"; otherwise splice the range.
    box.content = offset === 0 && length === 0 ? next : spliceText(box.content ?? '', offset, length, next)
    sendSnapshot()
  })

  patch(bridge, 'updateImageRawData', ([d]) => {
    const box = findBox(d?.containerID, d?.containerName)
    if (!box) return
    box.image = toBase64(d.imageData)
    sendSnapshot()
  })

  patch(bridge, 'shutDownPageContainer', ([mode]) => {
    socket.send({ t: 'event', name: mode === 1 ? 'exit_prompt' : 'exit' })
    if (mode !== 1) {
      state.closed = true
      sendSnapshot()
    }
  })

  try {
    bridge.onEvenHubEvent?.((event: any) => {
      try {
        handleEvent(event)
      } catch {
        // never let the mirror break the app's own event handling
      }
    })
  } catch {
    // bridge not ready for listeners; the screen mirror still works without input events
  }

  function handleEvent(event: any) {
    if (!event || event.audioEvent) return
    const env = event.listEvent ?? event.textEvent ?? event.sysEvent
    if (!env) return
    const type = env.eventType ?? 0 // a missing eventType means CLICK_EVENT
    if (type === 8) return // IMU data, far too chatty to forward

    // Native lists scroll inside the firmware without telling the app, so the
    // mirror only learns the highlighted item when the user taps it.
    let item: string | undefined
    if (event.listEvent) {
      const box = findBox(env.containerID, env.containerName)
      const index = env.currentSelectItemIndex ?? 0 // index 0 arrives as undefined
      item = env.currentSelectItemName ?? box?.items?.[index]
      if (box && box.selected !== index) {
        box.selected = index
        sendSnapshot()
      }
    }
    socket.send({
      t: 'event',
      name: EVENT_NAMES[type] ?? `event_${type}`,
      container: env.containerName,
      item,
    })
    if (event.sysEvent && (type === 6 || type === 7)) {
      // The user confirmed the system exit dialog (or the app crashed): the glasses are blank now.
      state.closed = true
      sendSnapshot()
    }
  }

  ;(globalThis as any).__glassesMirror = { state, socket }
}

// Accepts "192.168.1.20", "192.168.1.20:8787", "http://…" or "ws://…" and returns
// "ws://host:port". Same rules as mirrorUrl() in vite-plugin.js.
export function mirrorUrl(raw: string): string {
  let url = String(raw ?? '').trim().replace(/^['"]|['"]$/g, '')
  if (!/^[a-z]+:\/\//i.test(url)) url = 'ws://' + url
  url = url.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:')
  try {
    const u = new URL(url)
    if (!u.port) u.port = '8787'
    return `${u.protocol}//${u.host}`
  } catch {
    return url.replace(/\/+$/, '')
  }
}

function patch(bridge: AnyBridge, name: string, after: (args: any[], result: unknown) => void) {
  const original = bridge[name]
  if (typeof original !== 'function') return
  bridge[name] = async function (this: unknown, ...args: any[]) {
    const result = await original.apply(bridge, args) // glasses first, untouched
    try {
      after(args, result)
    } catch (err) {
      console.warn('[glasses-mirror]', name, err)
    }
    return result
  }
}

function readPage(c: any): MirrorBox[] {
  if (!c) return []
  const boxes: MirrorBox[] = []
  for (const t of c.textObject ?? []) {
    boxes.push({ ...frame(t), kind: 'text', content: String(t.content ?? '') })
  }
  for (const l of c.listObject ?? []) {
    const item = l.itemContainer ?? {}
    boxes.push({
      ...frame(l),
      kind: 'list',
      items: (item.itemName ?? []).map(String),
      itemWidth: Number(item.itemWidth ?? 0),
      selectBorder: Number(item.isItemSelectBorderEn ?? 0) === 1,
      selected: 0,
    })
  }
  for (const i of c.imageObject ?? []) {
    boxes.push({ ...frame(i), kind: 'image' })
  }
  // With zOrderIndex the firmware stacks by it; otherwise declaration order decides.
  if (boxes.some(b => b.z != null)) boxes.sort((a, b) => (a.z ?? 0) - (b.z ?? 0))
  return boxes
}

function frame(o: any) {
  return {
    id: o.containerID,
    name: o.containerName,
    x: Number(o.xPosition ?? 0),
    y: Number(o.yPosition ?? 0),
    w: Number(o.width ?? 0),
    h: Number(o.height ?? 0),
    z: o.zOrderIndex == null ? undefined : Number(o.zOrderIndex),
    borderWidth: Number(o.borderWidth ?? 0),
    borderColor: Number(o.borderColor ?? 0),
    borderRadius: Number(o.borderRadius ?? 0),
    padding: Number(o.paddingLength ?? 0),
    capture: Number(o.isEventCapture ?? 0) === 1,
  }
}

function spliceText(text: string, offset: number, length: number, insert: string) {
  const chars = Array.from(text)
  chars.splice(offset, length, ...Array.from(insert))
  return chars.join('')
}

function toBase64(data: unknown): string | undefined {
  if (data == null) return undefined
  if (typeof data === 'string') return data // the SDK accepts base64 strings as-is
  let bytes: Uint8Array
  if (data instanceof Uint8Array) bytes = data
  else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data)
  else if (Array.isArray(data)) bytes = Uint8Array.from(data as number[])
  else return undefined
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

class RelaySocket {
  private ws: WebSocket | null = null
  private delay = 1000

  constructor(
    private url: string,
    private onOpen: () => void,
  ) {
    this.connect()
  }

  send(message: unknown) {
    if (this.ws?.readyState !== WebSocket.OPEN) return
    try {
      this.ws.send(JSON.stringify(message))
    } catch {
      // dropped; the next snapshot carries the full state anyway
    }
  }

  private connect() {
    let ws: WebSocket
    try {
      ws = new WebSocket(this.url)
    } catch {
      this.retry()
      return
    }
    this.ws = ws
    ws.onopen = () => {
      this.delay = 1000
      console.info('[glasses-mirror] connected to', this.url)
      this.onOpen()
    }
    ws.onmessage = e => {
      // The relay asks for a fresh snapshot whenever a viewer joins.
      try {
        if (JSON.parse(String(e.data)).t === 'sync') this.onOpen()
      } catch {
        // ignore anything that isn't ours
      }
    }
    ws.onclose = () => this.retry()
    ws.onerror = () => ws.close()
  }

  private retry() {
    this.ws = null
    setTimeout(() => this.connect(), this.delay)
    this.delay = Math.min(this.delay * 2, 5000)
  }
}
