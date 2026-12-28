import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

export async function buildElectron({ production = true } = {}) {
  const shared = {
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    sourcemap: production ? false : 'inline',
    minify: false,
    external: ['electron', 'koffi', 'ws'],
    logLevel: 'warning',
  }
  await build({
    ...shared,
    entryPoints: ['src/main/index.ts'],
    outfile: 'dist-electron/main.cjs',
  })
  await build({
    ...shared,
    entryPoints: ['src/preload/index.ts'],
    outfile: 'dist-electron/preload.cjs',
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildElectron()
  console.log('Built Electron main and preload.')
}
