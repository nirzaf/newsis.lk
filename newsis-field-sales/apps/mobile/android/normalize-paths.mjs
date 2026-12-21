// Bun can put dependencies on a different volume. Keep generated Gradle files portable.
import { readFileSync, writeFileSync } from 'node:fs'

const settings = new URL('./capacitor.settings.gradle', import.meta.url)
const source = readFileSync(settings, 'utf8').replace(
  /new File\('[^'\n]*\/node_modules\/@capacitor\/([\w-]+\/(?:android|capacitor))'\)/g,
  "new File('../../../node_modules/@capacitor/$1')",
)
if (source.includes('/tmp/') || source.includes('/Users/') || source.includes('/Volumes/')) {
  throw Error('Unexpected Android dependency path. Check capacitor.settings.gradle.')
}
writeFileSync(settings, source)
