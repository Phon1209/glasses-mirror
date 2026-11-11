#!/usr/bin/env node
// glasses-mirror relay: apps connect to /app, viewer pages connect to /view.
// It keeps the latest snapshot so a viewer opened mid-demo shows the current
// screen straight away, and serves the viewer page itself over HTTP.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'

const PORT = Number(process.env.PORT ?? 8787)
const here = path.dirname(fileURLToPath(import.meta.url))

const files = {
  '/': [path.join(here, '..', 'viewer', 'index.html'), 'text/html; charset=utf-8'],
  '/viewer.js': [path.join(here, '..', 'viewer', 'viewer.js'), 'text/javascript; charset=utf-8'],
  '/vendor/pretext.js': [fileURLToPath(import.meta.resolve('@evenrealities/pretext')), 'text/javascript; charset=utf-8'],
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const entry = files[url.pathname]
  if (!entry) {
    res.writeHead(404).end('Not found')
    return
  }
  fs.readFile(entry[0], (err, body) => {
    if (err) {
      res.writeHead(500).end(String(err))
      return
    }
    res.writeHead(200, { 'Content-Type': entry[1], 'Cache-Control': 'no-cache' }).end(body)
  })
})

const apps = new Set()
const viewers = new Set()
let lastSnapshot = null
let appName = null

const wss = new WebSocketServer({ noServer: true })

server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost')
  if (pathname !== '/app' && pathname !== '/view') {
    socket.destroy()
    return
  }
  wss.handleUpgrade(req, socket, head, ws => (pathname === '/app' ? onApp(ws, req) : onViewer(ws)))
})

function broadcast(data) {
  for (const v of viewers) if (v.readyState === v.OPEN) v.send(data)
}

function status() {
  return JSON.stringify({ t: 'status', appConnected: apps.size > 0, app: appName, viewers: viewers.size })
}

function onApp(ws, req) {
  apps.add(ws)
  log(`app connected from ${req.socket.remoteAddress}`)
  broadcast(status())

  ws.on('message', raw => {
    const text = raw.toString()
    let msg
    try {
      msg = JSON.parse(text)
    } catch {
      return
    }
    if (msg.t === 'snapshot') {
      lastSnapshot = text
      if (msg.app && msg.app !== appName) {
        appName = msg.app
        broadcast(status())
      }
    }
    broadcast(text)
  })

  ws.on('close', () => {
    apps.delete(ws)
    log('app disconnected')
    broadcast(status())
  })
}

function onViewer(ws) {
  viewers.add(ws)
  ws.send(status())
  if (lastSnapshot) ws.send(lastSnapshot)
  // Ask the app for a fresh copy in case the cached one is stale.
  for (const a of apps) if (a.readyState === a.OPEN) a.send(JSON.stringify({ t: 'sync' }))
  ws.on('close', () => {
    viewers.delete(ws)
    broadcast(status())
  })
}

function log(message) {
  console.log(`[${new Date().toLocaleTimeString()}] ${message}`)
}

function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter(a => a && a.family === 'IPv4' && !a.internal)
    .map(a => a.address)
}

server.listen(PORT, '0.0.0.0', () => {
  const ips = lanAddresses()
  console.log('glasses-mirror relay running\n')
  console.log(`  Viewer (open this on the projector laptop):  http://localhost:${PORT}`)
  console.log('\n  In the app\'s .env.local, set one of:')
  for (const ip of ips) console.log(`    VITE_MIRROR_URL=ws://${ip}:${PORT}`)
  console.log(`    VITE_MIRROR_URL=ws://localhost:${PORT}   (simulator on this machine)\n`)
})
