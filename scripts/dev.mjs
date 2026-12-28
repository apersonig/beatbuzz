import { createServer } from 'vite'
import { spawn } from 'node:child_process'
import electronPath from 'electron'
import { buildElectron } from './build-electron.mjs'

await buildElectron({ production: false })

const server = await createServer({
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})
await server.listen()
const url = server.resolvedUrls?.local?.[0] ?? 'http://127.0.0.1:5173/'
console.log(`\n  Drift dev renderer: ${url}\n`)

const child = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url },
})

child.on('exit', async (code) => {
  await server.close()
  process.exit(code ?? 0)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    child.kill()
  })
}
