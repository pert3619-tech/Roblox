import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateVideoMetadata, uploadToYouTube } from './youtube.mjs'

const root = path.dirname(fileURLToPath(import.meta.url))
const out = path.join(root, 'out')
const files = fs.readdirSync(out)
  .filter((name) => /^roblox-story-.+\.mp4$/i.test(name))
  .map((name) => ({ name, mtime: fs.statSync(path.join(out, name)).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime)
if (!files.length) throw new Error('No generated MP4 was found in template/out.')

function nextIstanbulMidnight(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const get = (type) => parts.find((part) => part.type === type)?.value
  const next = new Date(Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day')) + 1))
  const date = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`
  return new Date(`${date}T00:00:00+03:00`)
}

const file = files[0].name
const metadata = await generateVideoMetadata(file)
const publishAt = nextIstanbulMidnight().toISOString()
const result = await uploadToYouTube({
  file,
  title: metadata.title,
  description: metadata.description,
  privacyStatus: 'public',
  madeForKids: false,
  publishAt,
})
console.log(`YouTube scheduled: ${result.url}`)
console.log(`Publish time: ${publishAt} (Europe/Istanbul)`)
