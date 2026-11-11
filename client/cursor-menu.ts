// A menu drawn in one text container, with the app moving a "> " cursor.
//
// Native list containers move their highlight inside the firmware and never tell
// the app, so nobody else (the mirror, analytics, the app itself) knows what is
// selected until the wearer taps. With a text container, swipes do reach the app,
// so this menu always knows the selection, and every move shows up in the mirror.
//
//   const menu = new CursorMenu(bridge, {
//     containerID: 3, containerName: 'menu',
//     xPosition: 0, yPosition: 60, width: 400, height: 228,
//     items: ['Warm-up question', 'Exit ticket', 'Group timer'],
//   })
//   // in the page: textObject: [..., menu.container()]
//   bridge.onEvenHubEvent(e => {
//     const r = menu.handle(e)
//     if (r?.type === 'select') open(r.index)
//   })
//
// Works with or without the mirror; it only uses the public SDK.
import { TextContainerProperty, TextContainerUpgrade } from '@evenrealities/even_hub_sdk'

const LINE = 27 // firmware line height in px

export interface CursorMenuOptions {
  containerID: number
  containerName: string
  xPosition: number
  yPosition: number
  width: number
  height: number
  items: string[]
  selected?: number
  paddingLength?: number
  borderWidth?: number
  borderColor?: number
  borderRadius?: number
  /** Drawn before the selected item. Default '> '. */
  marker?: string
  /**
   * Drawn before every other item, so labels line up. Default three spaces,
   * which is exactly as wide as '> ' in the firmware font (10 + 5 = 3 × 5 px).
   */
  blank?: string
  /** Go from the last item back to the first (and the other way). Default false. */
  wrap?: boolean
  /** Visible rows. Default: as many 27 px lines as fit inside the container. */
  rows?: number
}

export type CursorMenuResult =
  | { type: 'move'; index: number; item: string }
  | { type: 'select'; index: number; item: string }

type Bridge = { textContainerUpgrade(u: TextContainerUpgrade): Promise<unknown> }

export class CursorMenu {
  private items: string[]
  private index: number
  private top = 0 // first visible item
  private sending = false
  private dirty = false

  constructor(
    private bridge: Bridge,
    private opts: CursorMenuOptions,
  ) {
    this.items = opts.items.slice()
    this.index = clamp(opts.selected ?? 0, 0, Math.max(0, this.items.length - 1))
    this.scrollIntoView()
  }

  get selected() {
    return this.index
  }

  get selectedItem(): string | undefined {
    return this.items[this.index]
  }

  /** The text container to put in the page. It captures input. */
  container(): TextContainerProperty {
    const o = this.opts
    return new TextContainerProperty({
      xPosition: o.xPosition,
      yPosition: o.yPosition,
      width: o.width,
      height: o.height,
      borderWidth: o.borderWidth ?? 0,
      borderColor: o.borderColor ?? 0,
      borderRadius: o.borderRadius ?? 0,
      paddingLength: o.paddingLength ?? 0,
      containerID: o.containerID,
      containerName: o.containerName,
      content: this.render(),
      isEventCapture: 1,
    })
  }

  /**
   * Feed every SDK event here. Swipes move the cursor and redraw (returns 'move'),
   * a single tap returns 'select'. Everything else, such as double-tap, returns
   * null so the app can handle it.
   */
  handle(event: any): CursorMenuResult | null {
    if (!this.items.length) return null
    const text = event?.textEvent
    if (text && this.isMine(text)) {
      const type = text.eventType ?? 0
      if (type === 1) return this.move(-1)
      if (type === 2) return this.move(1)
      return null
    }
    // On a text container, taps arrive as sysEvent, not textEvent.
    const sys = event?.sysEvent
    if (sys && (sys.eventType ?? 0) === 0 && !sys.imuData) {
      return { type: 'select', index: this.index, item: this.items[this.index] }
    }
    return null
  }

  /** Move the cursor to an item and redraw. */
  select(index: number) {
    const next = clamp(index, 0, this.items.length - 1)
    if (next === this.index) return
    this.index = next
    this.scrollIntoView()
    this.redraw()
  }

  /** Replace the items (for example after loading new data) and redraw. */
  setItems(items: string[], selected = this.index) {
    this.items = items.slice()
    this.index = clamp(selected, 0, Math.max(0, items.length - 1))
    this.scrollIntoView()
    this.redraw()
  }

  private move(step: number): CursorMenuResult | null {
    const n = this.items.length
    let next = this.index + step
    if (this.opts.wrap) next = (next + n) % n
    else next = clamp(next, 0, n - 1)
    if (next !== this.index) {
      this.index = next
      this.scrollIntoView()
      this.redraw()
    }
    return { type: 'move', index: this.index, item: this.items[this.index] }
  }

  private get rows() {
    const o = this.opts
    if (o.rows) return o.rows
    const inner = o.height - 2 * ((o.paddingLength ?? 0) + (o.borderWidth ?? 0))
    return Math.max(1, Math.floor(inner / LINE))
  }

  private scrollIntoView() {
    const rows = this.rows
    if (this.index < this.top) this.top = this.index
    if (this.index >= this.top + rows) this.top = this.index - rows + 1
    this.top = clamp(this.top, 0, Math.max(0, this.items.length - rows))
  }

  private render(): string {
    const marker = this.opts.marker ?? '> '
    const blank = this.opts.blank ?? '   '
    return this.items
      .slice(this.top, this.top + this.rows)
      .map((item, i) => (this.top + i === this.index ? marker : blank) + item)
      .join('\n')
  }

  // Only one update in flight; fast swipes collapse into one redraw of the latest state.
  private async redraw() {
    if (this.sending) {
      this.dirty = true
      return
    }
    this.sending = true
    try {
      do {
        this.dirty = false
        await this.bridge.textContainerUpgrade(
          new TextContainerUpgrade({
            containerID: this.opts.containerID,
            containerName: this.opts.containerName,
            content: this.render(),
          }),
        )
      } while (this.dirty)
    } catch (err) {
      console.warn('[cursor-menu] redraw failed', err)
    } finally {
      this.sending = false
    }
  }

  private isMine(e: { containerID?: number; containerName?: string }) {
    // Events usually name the capturing container; accept unnamed ones too.
    if (e.containerName != null) return e.containerName === this.opts.containerName
    if (e.containerID != null) return e.containerID === this.opts.containerID
    return true
  }
}

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n))
}
