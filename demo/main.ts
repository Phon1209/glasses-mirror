// A small app that exercises what the mirror draws: a bordered text box,
// a live-updating text box, a cursor menu and an image.
// It knows nothing about the mirror; the Vite plugin adds it.
// The menu is a CursorMenu (one text container) instead of a native list, so
// every swipe reaches the app and shows up in the mirror.
import {
  waitForEvenAppBridge,
  CreateStartUpPageContainer,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  ImageContainerProperty,
  ImageRawDataUpdate,
  OsEventTypeList,
} from '@evenrealities/even_hub_sdk'
import { CursorMenu } from '../client/cursor-menu'

const log = (text: string) => {
  document.getElementById('log')!.textContent = text
  console.log('[demo]', text)
}

const MOMENTS = [
  'Lost my place mid-lesson',
  'Who has not spoken yet?',
  'Ten minutes of group work left',
  'Follow up with group 3',
  'Key question for today',
]

const DETAILS = [
  'Slide 4 of 9: photosynthesis. Next: ask the class why leaves are green before showing the diagram.',
  'Not yet heard from: Ana, Ben, Chai, Dara. Try an open question to the back row.',
  'Groups 1 and 4 are done. Group 2 needs a nudge on part B. Wrap up at 10:40.',
  'Group 3 mixed up mass and weight. Bring an example with the bathroom scale.',
  'What would happen to the food chain if the bees disappeared?',
]

const bridge = await waitForEvenAppBridge()
let page: 'home' | 'detail' = 'home'

const menu = new CursorMenu(bridge, {
  containerID: 3, containerName: 'moments',
  xPosition: 0, yPosition: 60, width: 408, height: 228, paddingLength: 8,
  items: MOMENTS,
})

function homeContainers() {
  return {
    containerTotalNum: 4,
    textObject: [
      new TextContainerProperty({
        xPosition: 0, yPosition: 0, width: 360, height: 48,
        borderWidth: 2, borderColor: 9, borderRadius: 6, paddingLength: 8,
        containerID: 1, containerName: 'title',
        content: 'Classroom cues',
      }),
      new TextContainerProperty({
        xPosition: 376, yPosition: 0, width: 200, height: 48,
        borderWidth: 0, borderColor: 0, paddingLength: 8,
        containerID: 2, containerName: 'clock',
        content: '00:00',
      }),
      menu.container(),
    ],
    imageObject: [
      new ImageContainerProperty({
        xPosition: 424, yPosition: 96, width: 144, height: 144,
        containerID: 4, containerName: 'badge',
      }),
    ],
  }
}

function detailContainers(i: number) {
  return {
    containerTotalNum: 2,
    textObject: [
      new TextContainerProperty({
        xPosition: 0, yPosition: 0, width: 576, height: 48,
        borderWidth: 2, borderColor: 9, borderRadius: 6, paddingLength: 8,
        containerID: 1, containerName: 'title',
        content: MOMENTS[i],
      }),
      new TextContainerProperty({
        xPosition: 0, yPosition: 60, width: 576, height: 228,
        borderWidth: 0, borderColor: 0, paddingLength: 8,
        containerID: 5, containerName: 'detail',
        content: DETAILS[i] + '\n\nDouble-tap to go back.',
        isEventCapture: 1,
      }),
    ],
  }
}

// A 144×144 badge: a bright ring and disc with the text cut out in black.
// Image greys above about 28% are drawn at full brightness, so gradients and
// mid-greys turn into solid blobs. Stick to black and white shapes.
async function badgePng(): Promise<number[]> {
  const c = document.createElement('canvas')
  c.width = c.height = 144
  const g = c.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, 144, 144)
  g.strokeStyle = '#fff'
  g.lineWidth = 6
  g.beginPath()
  g.arc(72, 72, 64, 0, Math.PI * 2)
  g.stroke()
  g.fillStyle = '#fff'
  g.beginPath()
  g.arc(72, 72, 52, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#000'
  g.font = 'bold 44px sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('G2', 72, 74)
  const blob = await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png'))
  return Array.from(new Uint8Array(await blob.arrayBuffer()))
}

async function showHome(first = false) {
  page = 'home'
  const c = homeContainers()
  const ok = first
    ? await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(c))
    : await bridge.rebuildPageContainer(new RebuildPageContainer(c))
  const image = await bridge.updateImageRawData(
    new ImageRawDataUpdate({ containerID: 4, containerName: 'badge', imageData: await badgePng() }),
  )
  log(`home page: ${JSON.stringify(ok)}, image: ${JSON.stringify(image)}`)
}

async function showDetail(i: number) {
  page = 'detail'
  await bridge.rebuildPageContainer(new RebuildPageContainer(detailContainers(i)))
  log(`detail page ${i}`)
}

await showHome(true)

const started = Date.now()
setInterval(() => {
  if (page !== 'home') return
  const s = Math.floor((Date.now() - started) / 1000)
  const text = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
  bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: 2, containerName: 'clock', content: text }))
}, 1000)

bridge.onEvenHubEvent(event => {
  if (page === 'home') {
    const r = menu.handle(event)
    if (r) {
      log(`${r.type}: ${r.item}`)
      if (r.type === 'select') showDetail(r.index)
      return
    }
  }
  const env = event.textEvent ?? event.sysEvent
  if ((env?.eventType ?? -1) === OsEventTypeList.DOUBLE_CLICK_EVENT) {
    if (page === 'detail') showHome()
    else bridge.shutDownPageContainer(1)
  }
})
