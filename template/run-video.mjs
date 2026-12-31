import path from 'node:path'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { beginGeminiRun } from './gemini-usage.mjs'

const root = path.dirname(fileURLToPath(import.meta.url))
process.env.PUPPETEER_CACHE_DIR ||= path.join(root, '.puppeteer-cache')

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let output = ''
    for (const [stream, target] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      stream.on('data', (chunk) => {
        target.write(chunk)
        output = (output + chunk.toString()).slice(-8000)
      })
    }
    child.once('error', reject)
    child.once('close', (code) => code === 0 ? resolve() : reject(Object.assign(new Error(`Komut ${code ?? 'bilinmeyen bir kod'} ile durdu.`), { output })))
  })
}

try {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  const istanbulDay = (value) => {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value))
    return `${parts.find((part) => part.type === 'year').value}-${parts.find((part) => part.type === 'month').value}-${parts.find((part) => part.type === 'day').value}`
  }
  if (process.env.GITHUB_RUN_ID) {
    let archive = []
    try { archive = JSON.parse(fs.readFileSync(path.join(root, 'out', 'video-performance.json'), 'utf8').replace(/^\uFEFF/, '')) } catch {}
    const today = istanbulDay(Date.now())
    if (Array.isArray(archive) && archive.some((entry) => entry.videoId && entry.uploadedAt && istanbulDay(entry.uploadedAt) === today)) {
      console.log(`A video was already uploaded today in Europe/Istanbul (${today}); skipping a duplicate daily generation.`)
      if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'skip_upload=true\n')
      process.exit(0)
    }
    if (Array.isArray(archive) && archive.some((entry) => entry.workflowRunId === process.env.GITHUB_RUN_ID && entry.videoId)) {
      console.log(`GitHub Actions run ${process.env.GITHUB_RUN_ID} already has an uploaded video; skipping generation and upload.`)
      process.exit(0)
    }
  }
  process.env.GEMINI_RUN_ID ||= process.env.GITHUB_RUN_ID || `local-${stamp}`
  beginGeminiRun(process.env.GEMINI_RUN_ID)
  const output = path.join('out', `roblox-story-${stamp}.mp4`)
  console.log('1/4 Gemini yeni İngilizce hikâye yazıyor...')
  await run(['generate-story.mjs'])
  console.log('\n2/4 İngilizce anlatım ücretsiz sesle hazırlanıyor...')
  await run(['voice.mjs', 'make', '--provider', 'free', '--voice', 'en-US-AnaNeural', '--speed', '1.5'])
  console.log('\n3/4 Görsel çekim planı ses zamanlamasına göre güncelleniyor...')
  await run(['plan-scene.mjs', 'story'])
  console.log('\n4/4 Video oluşturuluyor...')
  const renderArgs = ['render.mjs', 'video', '--out', output]
  // Render the generated story at its full 60 fps. Do not use --draft here.
  const renderRes = Number(process.env.FK_RENDER_RES)
  if ([540, 720].includes(renderRes)) renderArgs.push('--res', String(renderRes))
  await run(renderArgs)
  console.log('\n5/5 Render edilen video teknik kalite kontrolünden geçiyor...')
  try {
    await run(['qa-video.mjs', output])
  } catch (error) {
    console.warn(`Technical QA reported an issue; continuing to the YouTube step as configured. ${error.message}`)
  }
  fs.copyFileSync(path.join(root, 'story.json'), path.join(root, `${output}.story.json`))
  console.log(`\nBitti: ${path.resolve(root, output)}`)
} catch (error) {
  console.error(`\nVideo oluşturulamadı: ${error.message}`)
  process.exitCode = 1
}
