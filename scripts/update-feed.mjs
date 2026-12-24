// Writes the feed installed copies update from, in the JSON file format of Electron's updater on macOS (Squirrel.Mac).
//
//   node scripts/update-feed.mjs <zip> <version> <folder url of the release's files> <output file>
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'

const [zip, version, folder, output] = process.argv.slice(2)
if (!output) {
  console.error('usage: update-feed.mjs <zip> <version> <folder url> <output file>')
  process.exit(2)
}
// The app reads three numbers and nothing else (newerRelease in app/src/main/updates.ts).
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`Not a release version: ${version}`)
  process.exit(1)
}
const bytes = readFileSync(zip)
const updateTo = {
  version,
  name: `Winch ${version}`,
  url: `${folder}/${basename(zip)}`,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  size: bytes.length,
}
writeFileSync(output, `${JSON.stringify({ currentRelease: version, releases: [{ version, updateTo }] }, null, 2)}\n`)
console.log(`update feed: ${output} -> ${updateTo.url}`)
