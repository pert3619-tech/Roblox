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
const workflowRunId = process.env.GEMINI_RUN_ID || process.env.GITHUB_RUN_ID || null
if (workflowRunId) {
  let prior = []
  try { prior = JSON.parse(fs.readFileSync(path.join(out, 'video-performance.json'), 'utf8')) } catch {}
  const alreadyUploaded = Array.isArray(prior) ? prior.find((entry) => entry.workflowRunId === workflowRunId && entry.videoId) : null
  if (alreadyUploaded) {
    console.log(`This GitHub Actions run already uploaded video ${alreadyUploaded.videoId}; skipping duplicate upload.`)
    process.exit(0)
  }
}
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
const storyFile = path.join(out, `${file}.story.json`)
const story = (() => { try { return JSON.parse(fs.readFileSync(storyFile, 'utf8').replace(/^\uFEFF/, '')) } catch { return null } })()
if (story?.title && Array.isArray(story.beats)) {
  try {
    const performanceFile = path.join(out, 'video-performance.json')
    let archive = []
    try { archive = JSON.parse(fs.readFileSync(performanceFile, 'utf8')) } catch {}
    if (!Array.isArray(archive)) archive = []
    archive = archive.filter((entry) => entry.videoId !== result.id)
    archive.push({
      videoId: result.id,
      file,
      title: metadata.title,
      mode: story.mode ?? story.kind ?? 'story',
      item: story.make ? Object.keys(story.make)[0] ?? null : null,
      hook: story.beats.slice(0, 3).map((beat) => beat.line).join(' '),
      middle: story.beats.slice(10, 17).map((beat) => beat.line).join(' '),
      ending: story.beats.slice(-4).map((beat) => beat.line).join(' '),
      wordCount: story.beats.reduce((sum, beat) => sum + String(beat.line ?? '').trim().split(/\s+/).filter(Boolean).length, 0),
      publishAt,
      uploadedAt: new Date().toISOString(),
      workflowRunId,
    })
    fs.writeFileSync(performanceFile, `${JSON.stringify(archive.slice(-80), null, 2)}\n`)
    console.log('Saved story structure for later, mature YouTube performance comparisons.')
  } catch (error) {
    console.warn(`Could not save the story structure for later analytics learning: ${error.message}`)
  }
}
console.log(`YouTube scheduled: ${result.url}`)
console.log(`Publish time: ${publishAt} (Europe/Istanbul)`)
