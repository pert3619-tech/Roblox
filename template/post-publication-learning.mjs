import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { getYouTubeVideoStatus } from './youtube.mjs'

const root = path.dirname(fileURLToPath(import.meta.url))
const out = path.join(root, 'out')
const inputPath = path.resolve(root, process.argv[2] ?? '')
const performanceFile = path.join(out, 'video-performance.json')
const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) } catch { return fallback }
}

function run(script, args = []) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(root, script), ...args], {
      cwd: root, stdio: 'inherit', windowsHide: true,
    })
    child.once('error', (error) => resolve({ ok: false, message: error.message }))
    child.once('close', (code) => resolve({ ok: code === 0, message: `exit ${code}` }))
  })
}

if (!process.argv[2] || !fs.existsSync(inputPath)) {
  console.log('Post-publication learning skipped: no prior rendered video artifact was found.')
  process.exit(0)
}

try {
  const archive = readJson(performanceFile, [])
  const candidates = fs.statSync(inputPath).isDirectory()
    ? fs.readdirSync(inputPath).filter((name) => /^roblox-story-.+\.mp4$/i.test(name)).map((name) => path.join(inputPath, name))
    : [inputPath]
  const uploaded = Array.isArray(archive) ? archive.filter((entry) => entry.videoId && candidates.some((candidate) => path.basename(candidate) === entry.file)) : []
  uploaded.sort((a, b) => Date.parse(b.publishAt ?? b.uploadedAt ?? 0) - Date.parse(a.publishAt ?? a.uploadedAt ?? 0))
  if (!uploaded.length) {
    console.log('Post-publication learning skipped: no downloaded video has a YouTube upload record.')
    process.exit(0)
  }

  let published = null
  for (const record of uploaded) {
    const status = await getYouTubeVideoStatus(record.videoId)
    if (status?.privacyStatus === 'public') {
      published = { record, status, videoPath: candidates.find((candidate) => path.basename(candidate) === record.file) }
      break
    }
    console.log(`Skipping ${record.videoId}: YouTube reports ${status?.privacyStatus ?? 'unavailable'}, not public yet.`)
  }
  if (!published) {
    console.log('Post-publication learning skipped: none of the recent videos is public yet.')
    process.exit(0)
  }

  const { record, status, videoPath } = published
  console.log(`Confirmed public on YouTube: ${status.title || record.title} (${record.videoId}).`)
  const qualityFile = path.join(out, 'quality-learning.json')
  const learning = readJson(qualityFile, {})
  const lastAnalytics = Date.parse(learning.updatedAt ?? '')
  if (!Number.isFinite(lastAnalytics) || Date.now() - lastAnalytics >= 24 * 60 * 60 * 1000) {
    const analytics = await run('analytics-learning.mjs', ['update'])
    if (!analytics.ok) console.warn(`Channel analytics learning did not finish (${analytics.message}); publication is unaffected.`)
  } else {
    console.log('Channel analytics were refreshed within the last 24 hours; skipping a duplicate request.')
  }

  const visualFile = path.join(out, 'visual-guidance.json')
  const visualGuidance = readJson(visualFile, {})
  if (visualGuidance.source === record.file) {
    console.log(`Visual prompt guidance already includes ${record.file}; skipping a duplicate review.`)
  } else {
    const visual = await run('review-video.mjs', [path.relative(root, videoPath)])
    if (!visual.ok) console.warn(`Video quality prompt review did not finish (${visual.message}); publication is unaffected.`)
  }
} catch (error) {
  console.warn(`Post-publication learning unavailable; publication is unaffected. ${error.message}`)
}
