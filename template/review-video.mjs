import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertGeminiBudget, countGeminiInput, recordGeminiUsage } from './gemini-usage.mjs'

const root = path.dirname(fileURLToPath(import.meta.url))
const outputFile = path.join(root, 'out', 'visual-guidance.json')
function env(name, fallback = '') {
  if (process.env[name]) return process.env[name]
  try { return fs.readFileSync(path.join(root, '.env'), 'utf8').match(new RegExp(`^\\s*${name}\\s*=\\s*(.+)\\s*$`, 'm'))?.[1]?.trim() || fallback } catch { return fallback }
}
const apiKey = env('GEMINI_API_KEY')
const model = env('GEMINI_MODEL', 'gemini-3.1-flash-lite')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function responseJson(response, label) {
  const body = await response.text()
  if (!response.ok) throw new Error(`${label}: HTTP ${response.status}: ${body.slice(0, 1200)}`)
  try { return JSON.parse(body) } catch { throw new Error(`${label}: Gemini returned invalid JSON.`) }
}

async function uploadVideo(filePath) {
  const bytes = fs.readFileSync(filePath)
  const start = await fetch('https://generativelanguage.googleapis.com/upload/v1beta/files', {
    method: 'POST',
    headers: {
      'content-type': 'application/json', 'x-goog-api-key': apiKey,
      'x-goog-upload-protocol': 'resumable', 'x-goog-upload-command': 'start',
      'x-goog-upload-header-content-length': String(bytes.length),
      'x-goog-upload-header-content-type': 'video/mp4',
    },
    body: JSON.stringify({ file: { display_name: path.basename(filePath) } }),
    signal: AbortSignal.timeout(120_000),
  })
  if (!start.ok) throw new Error(`Gemini video upload start: HTTP ${start.status}: ${(await start.text()).slice(0, 1000)}`)
  const uploadUrl = start.headers.get('x-goog-upload-url')
  if (!uploadUrl) throw new Error('Gemini did not return a resumable upload URL.')
  const uploaded = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'content-length': String(bytes.length), 'x-goog-upload-offset': '0', 'x-goog-upload-command': 'upload, finalize' },
    body: bytes,
    signal: AbortSignal.timeout(600_000),
  })
  const file = (await responseJson(uploaded, 'Gemini video upload')).file
  if (!file?.name || !file?.uri) throw new Error('Gemini upload response did not include a file name and URI.')
  return file
}

async function waitUntilActive(file) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/${file.name}`
  const deadline = Date.now() + 5 * 60_000
  while (Date.now() < deadline) {
    const response = await fetch(endpoint, { headers: { 'x-goog-api-key': apiKey }, signal: AbortSignal.timeout(30_000) })
    const current = await responseJson(response, 'Gemini video processing')
    if (current.state === 'ACTIVE') return
    if (current.state === 'FAILED') throw new Error(`Gemini could not process the video: ${JSON.stringify(current.error ?? {})}`)
    console.log('Gemini is processing the video...')
    await sleep(5000)
  }
  throw new Error('Gemini video processing timed out after five minutes.')
}

async function review(file, story) {
  const beatGuide = (story.beats ?? []).map((beat, index) => `${index + 1}. ${beat.line ?? ''} | place: ${beat.place ?? 'unknown'} | visible action: ${beat.see ?? ''}`).join('\n')
  const prompt = `Review the attached rendered vertical short as a video editor. Story title: ${story.title ?? 'unknown'}. Story format: ${story.mode ?? 'unknown'}. Compare the pictures with this exact narration and intended action, beat by beat:\n${beatGuide}\nCheck whether each shot visibly matches its line and action, whether named props actually participate instead of appearing as decoration, whether character identity and object state persist, whether location changes have a visible departure/arrival bridge, whether camera framing serves the action or reaction, whether captions display readable phrase groups instead of isolated words, and whether the hook, progression, payoff, lighting, and pace are clear. Ground every criticism in a visible mismatch; do not infer details that cannot be seen, and say when the clip does not provide enough evidence. Return JSON only with these fields: visualGuidance (3 concise reusable sentences focused on the most important visible fixes), preferredFrames (exactly 6 values chosen only from wide, medium, face, low, two; arrange a varied sequence for the next video), preferredCameras (up to 3 values chosen only from front, left, right, profile-left, profile-right, low, wide, two), and lookPreference (one of natural, bright, keep). Choose lookPreference only when the clip provides clear evidence; otherwise use keep. Preserve approaches that work. Do not suggest new plot ideas.`
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
  const payload = {
    contents: [{ role: 'user', parts: [
      { file_data: { mime_type: 'video/mp4', file_uri: file.uri }, media_processing: 'STATIC', video_metadata: { fps: 0.25, content_layers: ['FRAMES'] }, media_resolution: 'low' },
      { text: prompt },
    ] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.25, maxOutputTokens: 280 },
  }
  const inputTokens = await countGeminiInput(model, apiKey, payload)
  assertGeminiBudget('video review', inputTokens, payload.generationConfig.maxOutputTokens, 700)
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(600_000),
  })
  const result = await responseJson(response, 'Gemini video review')
  recordGeminiUsage('video review', model, result.usageMetadata, { inputTokens })
  const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim()
  if (!text) throw new Error('Gemini returned an empty video review.')
  const parsed = JSON.parse(text)
  if (typeof parsed.visualGuidance !== 'string' || !parsed.visualGuidance.trim()) throw new Error('Gemini review did not include visualGuidance text.')
  const allowedFrames = new Set(['wide', 'medium', 'face', 'low', 'two'])
  const allowedCameras = new Set(['front', 'left', 'right', 'profile-left', 'profile-right', 'low', 'wide', 'two'])
  return {
    visualGuidance: parsed.visualGuidance.trim().slice(0, 1200),
    preferredFrames: Array.isArray(parsed.preferredFrames) ? parsed.preferredFrames.filter((value) => allowedFrames.has(value)).slice(0, 6) : [],
    preferredCameras: Array.isArray(parsed.preferredCameras) ? parsed.preferredCameras.filter((value) => allowedCameras.has(value)).slice(0, 3) : [],
    lookPreference: ['natural', 'bright', 'keep'].includes(parsed.lookPreference) ? parsed.lookPreference : 'keep',
  }
}

const relativeVideoPath = process.argv[2]
if (!relativeVideoPath) throw new Error('Usage: node review-video.mjs <rendered-video.mp4>')
const videoPath = path.resolve(root, relativeVideoPath)
if (!fs.existsSync(videoPath)) throw new Error(`Rendered video not found: ${videoPath}`)
if (!apiKey) {
  console.warn('Gemini video review skipped: GEMINI_API_KEY is not set.')
  process.exit(0)
}

let file
try {
  const story = JSON.parse(fs.readFileSync(path.join(root, 'story.json'), 'utf8').replace(/^\uFEFF/, ''))
  file = await uploadVideo(videoPath)
  await waitUntilActive(file)
  const reviewResult = await review(file, story)
  const result = { updatedAt: new Date().toISOString(), model, source: path.basename(videoPath), ...reviewResult }
  fs.mkdirSync(path.dirname(outputFile), { recursive: true })
  fs.writeFileSync(outputFile, `${JSON.stringify(result, null, 2)}\n`)
  console.log(`Gemini video review saved. Camera frames: ${(reviewResult.preferredFrames ?? []).join(' → ') || 'no change'}; look: ${reviewResult.lookPreference}. ${reviewResult.visualGuidance}`)
} catch (error) {
  console.warn(`Gemini video review unavailable; video generation remains successful. ${error.message}`)
} finally {
  if (file?.name) {
    try { await fetch(`https://generativelanguage.googleapis.com/v1beta/${file.name}`, { method: 'DELETE', headers: { 'x-goog-api-key': apiKey }, signal: AbortSignal.timeout(30_000) }) } catch {}
  }
}
