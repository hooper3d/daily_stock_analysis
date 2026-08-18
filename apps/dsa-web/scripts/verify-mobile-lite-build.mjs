import { readFileSync } from 'node:fs'

const buildInfo = JSON.parse(
  readFileSync(new URL('../../../static/build-info.json', import.meta.url), 'utf-8'),
)

if (buildInfo.profile !== 'mobile-lite' || buildInfo.mobileLite !== true) {
  throw new Error('Mobile Lite build verification failed: compiled feature flag is not enabled')
}

console.log('Mobile Lite build verified')
