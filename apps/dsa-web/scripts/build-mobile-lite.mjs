import { spawnSync } from 'node:child_process'

const env = {
  ...process.env,
  VITE_MOBILE_LITE: 'true',
}

const runNode = (script, args = []) => {
  const result = spawnSync(process.execPath, [script, ...args], {
    env,
    stdio: 'inherit',
  })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

runNode('node_modules/typescript/bin/tsc', ['-b'])
runNode('node_modules/vite/bin/vite.js', ['build', '--mode', 'mobile-lite'])
runNode('scripts/verify-mobile-lite-build.mjs')
