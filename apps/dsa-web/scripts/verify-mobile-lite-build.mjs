import { existsSync, readdirSync, readFileSync } from 'node:fs'

const buildInfo = JSON.parse(
  readFileSync(new URL('../../../static/build-info.json', import.meta.url), 'utf-8'),
)

if (buildInfo.profile !== 'mobile-lite' || buildInfo.mobileLite !== true) {
  throw new Error('Mobile Lite build verification failed: compiled feature flag is not enabled')
}

const assets = readdirSync(new URL('../../../static/assets/', import.meta.url))
const forbiddenPageChunks = [
  'AlertsPage-',
  'ChatPage-',
  'DecisionSignalsPage-',
  'HomePage-',
  'PortfolioPage-',
  'SettingsPage-',
  'TokenUsagePage-',
]
const leakedChunks = assets.filter((fileName) => (
  forbiddenPageChunks.some((prefix) => fileName.startsWith(prefix))
))
if (leakedChunks.length > 0) {
  throw new Error(`Mobile Lite build verification failed: full-only chunks found: ${leakedChunks.join(', ')}`)
}

const staticRoot = new URL('../../../static/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', staticRoot), 'utf-8'))
if (manifest.display !== 'standalone') {
  throw new Error('Mobile Lite build verification failed: PWA display mode is not standalone')
}
if (!existsSync(new URL('sw.js', staticRoot))) {
  throw new Error('Mobile Lite build verification failed: Service Worker is missing')
}
for (const icon of manifest.icons || []) {
  const relativePath = String(icon.src || '').replace(/^\//, '')
  if (!relativePath || !existsSync(new URL(relativePath, staticRoot))) {
    throw new Error(`Mobile Lite build verification failed: PWA icon is missing: ${icon.src || '(empty)'}`)
  }
}

console.log('Mobile Lite build verified')
