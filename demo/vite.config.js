import { defineConfig } from 'vite'
import glassesMirror from '../vite-plugin.js'

export default defineConfig({
  root: import.meta.dirname,
  envDir: import.meta.dirname,
  plugins: [glassesMirror()],
  server: { host: true, port: 5174 },
  build: { target: 'esnext' },
})
