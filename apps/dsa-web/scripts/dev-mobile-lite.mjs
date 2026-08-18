import { spawnSync } from 'node:child_process'

const env = {
  ...process.env,
  VITE_MOBILE_LITE: 'true',
  DSA_WEB_DEV_API_TARGET: process.env.DSA_WEB_DEV_API_TARGET || 'http://127.0.0.1:8199',
}

const result = spawnSync(
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--mode', 'mobile-lite', '--host', '127.0.0.1', '--port', '8200', '--strictPort'],
  { env, stdio: 'inherit' },
)

process.exit(result.status ?? 1)
