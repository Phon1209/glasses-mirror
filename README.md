# glasses-mirror

Shows what an Even Hub G2 app draws on the glasses on a laptop screen. One person wears the glasses, and the room watches along on a projector or a screen share.

```
Phone (Even Hub app) ──BLE──▶ Glasses             (unchanged)
      │
      └─ WebSocket ──▶ relay (laptop) ──▶ viewer page ──▶ projector / screen share
```

It doesn't film the glasses. The app's own display calls are copied to the laptop, and the viewer page redraws the screen with the firmware's line breaks and layout. Swipes, taps and double-taps are shown as a short label under the screen.

> **Only for apps you build.** The mirror is added when the app is built, so it can't show apps from the Even Hub store or any app whose code you don't control.

- [Set up an app](#set-up-an-app-once-per-app)
- [On the day](#on-the-day)
- [Menus the audience can follow](#menus-the-audience-can-follow)
- [Images](#images)
- [Try it without glasses](#try-it-without-glasses)
- [Troubleshooting](#troubleshooting)
- [How close is it?](#how-close-is-it)
- [Working on glasses-mirror](#working-on-glasses-mirror)

## Set up an app (once per app)

The app must use Vite and `@evenrealities/even_hub_sdk` (0.0.10 or newer).

### 1. Install

From the private GitHub repo (you need read access to it):

```bash
npm install --save-dev github:YOUR-USER/glasses-mirror
```

To pin a version, add a tag: `github:YOUR-USER/glasses-mirror#v0.1.0`.

If `glasses-mirror` sits next to the app on your computer, you can link it instead. Changes then show up straight away:

```bash
npm install --save-dev ../glasses-mirror
```

### 2. Add the plugin

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import glassesMirror from 'glasses-mirror/vite'

export default defineConfig({
  plugins: [glassesMirror()],
})
```

That's the only code change. The plugin swaps the SDK import for a thin wrapper that copies display calls to the relay.

### 3. Turn it on when you need it

The mirror is on only while `VITE_MIRROR_URL` is set. Put it in the app's `.env.local` (not committed):

```
VITE_MIRROR_URL=ws://192.168.1.20:8787
```

A bare address works too (`192.168.1.20`). The mirror adds `ws://` and port 8787. When the dev server starts, it prints whether the mirror is on and which address it will use.

When the setting is empty or missing, the plugin does nothing and the build contains no mirror code. So you can leave the plugin in the app for good.

### 4. Allow the connection (packaged apps)

When the app is loaded from a dev server by QR code, no permission is needed. A packaged `.ehpk` may be blocked from network connections it hasn't declared. If so, add the relay to the `network` permission in `app.json`:

```json
{ "name": "network", "desc": "Mirror the display to a projector.", "whitelist": ["ws://192.168.1.20:8787"] }
```

## On the day

You need the laptop connected to the projector, the phone with the Even Hub app, and the glasses.

1. **Put the phone and the laptop on the same network.** Venue Wi-Fi often stops devices from reaching each other, so a phone hotspot is the safest choice.

2. **Start the relay on the laptop.** You can run it from the `glasses-mirror` folder:

   ```bash
   npm install
   npm start
   ```

   Or from an app that has glasses-mirror installed:

   ```bash
   npx glasses-mirror
   ```

   It prints the viewer address and a `VITE_MIRROR_URL` line for each of the laptop's network addresses:

   ```
   Viewer (open this on the projector laptop):  http://localhost:8787

   In the app's .env.local, set one of:
     VITE_MIRROR_URL=ws://192.168.1.20:8787
     VITE_MIRROR_URL=ws://localhost:8787   (simulator on this machine)
   ```

   A laptop often has several addresses (Wi-Fi, virtual adapters). Use the one on the same network as the phone. On a hotspot or home Wi-Fi it usually starts with `192.168.` or `172.20.`. Addresses starting with `169.254.` never work.

3. **Point the app at the relay.** Copy the `VITE_MIRROR_URL` line into the app's `.env.local` (and `app.json`, see above). Then restart the app's dev server, or rebuild it.

4. **Open the viewer** at `http://localhost:8787` and put it on the projector. The dot in the top left turns green and says **Live** when the app connects.

   | Key | What it does |
   |---|---|
   | **F** | Full screen, hides the top bar |
   | **G** | Shows or hides the swipe and tap labels |
   | **L** | Soft glow, closer to how the lens looks |

5. **Open the app on the glasses.** The viewer follows along.

If the network drops, the app keeps working on the glasses and reconnects to the relay every few seconds. A viewer opened in the middle of a demo shows the current screen straight away.

The relay uses port 8787. To use another one, set the `PORT` environment variable before starting it, and change the URL to match.

## Menus the audience can follow

A native list container moves its highlight inside the firmware and never tells the app. The projector can only show which item is selected once the wearer taps it.

Use `CursorMenu` instead. It draws the menu in one text container and moves a `> ` cursor itself, so every swipe shows on the projector:

```
  Warm-up question
> Exit ticket
  Group timer
```

```ts
import { CursorMenu } from 'glasses-mirror/menu'

const menu = new CursorMenu(bridge, {
  containerID: 3, containerName: 'menu',
  xPosition: 0, yPosition: 60, width: 400, height: 228, paddingLength: 8,
  items: ['Warm-up question', 'Exit ticket', 'Group timer'],
})

// put menu.container() in the page's textObject list

bridge.onEvenHubEvent(event => {
  const r = menu.handle(event)   // a swipe moves the cursor and returns 'move'
  if (r?.type === 'select') open(r.index)   // a tap returns 'select'
  // double-tap and everything else return null: handle those yourself
})
```

| Option | Default | What it does |
|---|---|---|
| `selected` | `0` | Item the cursor starts on |
| `wrap` | `false` | Go from the last item back to the first |
| `rows` | fits the height | How many items are visible; longer menus scroll |
| `marker` / `blank` | `'> '` / three spaces | What goes in front of the selected item and the others |

- **Changing the menu:** `menu.setItems(items)` replaces the items and `menu.select(i)` moves the cursor. `menu.selected` and `menu.selectedItem` read the current selection.
- **Labels:** keep each label to one line. A label that wraps throws the rows out of line.
- **Highlight style:** the selection is a `> ` marker, not the rounded box a native list draws.
- **Mirror not needed:** it works without the mirror too.

## Images

The glasses don't show greys the way a monitor does. Measured in the simulator:

- Anything from about **28% grey and up is full brightness**.
- Only very dark greys show as dimmer shades.

So gradients and mid-grey fills turn into solid bright blobs, and the viewer draws them the same way. Design images as black-and-white shapes, and cut details out in black rather than drawing them in a lighter shade.

## Try it without glasses

From the `glasses-mirror` folder, run each command in its own terminal:

```bash
npm start
```

```bash
npm run demo
```

```bash
npm run demo:sim
```

1. The first starts the relay.
2. The second starts the demo app.
3. The third opens the simulator with the demo app.

Then open `http://localhost:8787`. Swipe and tap in the simulator, and the viewer follows.

To mirror your own app in the simulator, set `VITE_MIRROR_URL=ws://localhost:8787` in the app's `.env.local`.

> **After a hot reload, the simulator keeps the first page.** `createStartUpPageContainer` only works once. Close and restart the simulator to see a changed start page.

## Troubleshooting

| What you see | Try |
|---|---|
| "Relay offline, retrying…" | The relay isn't running. Start it with `npm start`. |
| "Relay connected, waiting for the app…" or "App not connected" | Work through these in order:<br>1. When the app's dev server starts, it should print `[glasses-mirror] on: the app will connect to ws://…`. If it says `off`, `VITE_MIRROR_URL` isn't set in that app's `.env.local`, or the server was started before you set it.<br>2. Open `http://<laptop address>:8787` in the phone's browser. The relay window should log `viewer opened from …`. If the page doesn't load, the phone can't reach the laptop: check the Wi-Fi, the firewall, or a VPN.<br>3. If the phone's browser works but the app still doesn't connect, add the relay to the `network` whitelist in `app.json`. |
| Works in the simulator, not on the glasses | Use the laptop's network address, not `localhost`. Add the address to `app.json`. Try a phone hotspot. |
| "App disconnected, showing the last screen" | The phone lost the network or the app closed. It reconnects by itself. |
| The menu highlight doesn't move on the projector | The app uses a native list. Switch to `CursorMenu`. |
| An image looks solid on the projector | That's what the glasses show too. See [Images](#images). |
| The relay won't start: port 8787 in use | Another relay is already running. Close it, or start this one on another `PORT`. |

## How close is it?

Checked against the official simulator:

- **Text:** line breaks and widths match exactly. They come from `@evenrealities/pretext`, which has the firmware font's glyph widths. The letter shapes differ slightly, because the viewer uses a browser font stretched to the firmware widths.
- **Layout:** text, list and image positions match:
  - 27 px lines
  - 40 px list items
  - the selection border
  - unselected list items dimmed
- **Images:** they use the measured brightness curve. Raw 4-bit pixel data hasn't been measured and is drawn as 16 even levels.

Known gaps:

- **Native list highlights only update on tap.** Use `CursorMenu`.
- **Text that overflows its container:** the firmware scrolls it without telling the app. The viewer shows the first lines and a scrollbar hint.
- **The exit dialog:** the firmware draws it, so the viewer shows an "Exit?" label instead.
- **Border brightness:** the viewer uses `borderColor` (0–15), as the SDK docs describe. The simulator draws every border at full brightness.

Tested on real glasses (2026-11-19) with the app loaded from a dev server by QR code: the screen, cursor menu and gestures came through, with no `app.json` whitelist needed. Packaged `.ehpk` builds haven't been tried yet.

## Working on glasses-mirror

```bash
npm install
npm run demo   # plus npm start and npm run demo:sim, as above
```

To release a version that apps can pin:

```bash
npm version patch
```

```bash
git push --follow-tags
```

An app installed from GitHub stays on the commit it installed, because `package-lock.json` records it. To move an app to the latest version, run its install command again (`npm install --save-dev github:YOUR-USER/glasses-mirror`), or change the tag.

| File | Purpose |
|---|---|
| `vite-plugin.js` | Points SDK imports at the wrapper when `VITE_MIRROR_URL` is set |
| `client/sdk-shim.ts` | Re-exports the SDK and installs the mirror |
| `client/mirror.ts` | Patches the bridge, keeps a copy of the page, sends it to the relay |
| `client/cursor-menu.ts` | `CursorMenu` (`glasses-mirror/menu`) |
| `relay/server.js` | WebSocket relay (`/app`, `/view`) and the viewer web server |
| `viewer/` | The projector page (canvas renderer) |
| `demo/` | Test app for the simulator (not included in installs) |
