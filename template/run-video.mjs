import path from 'node:path'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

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
  const output = path.join('out', `roblox-story-${stamp}.mp4`)
  console.log('1/4 Gemini yeni İngilizce hikâye yazıyor...')
  await run(['generate-story.mjs'])
  console.log('\n2/4 İngilizce anlatım Vaaya ile hazırlanıyor...')
  try {
    await run(['voice.mjs', 'make', '--provider', 'vaaya', '--voice', 'am_adam'])
  } catch (error) {
    if (!/OUT_OF_CREDITS|free_daily_limit/i.test(error.output || '')) throw error
    console.log('\nVaaya günlük ücretsiz sınırı dolu; ücretsiz Microsoft Edge sesiyle devam ediliyor...')
    await run(['voice.mjs', 'make', '--provider', 'free', '--voice', 'en-US-AnaNeural', '--speed', '1.5'])
  }
  console.log('\n3/4 Görsel çekim planı ses zamanlamasına göre güncelleniyor...')
  await run(['plan-scene.mjs', 'story'])
  console.log('\n4/4 Video oluşturuluyor...')
  const renderArgs = ['render.mjs', 'video', '--out', output]
  // GitHub-hosted CPU rendering at 60 fps is impractically slow; 30 fps keeps
  // smooth Shorts playback while halving the number of frames to draw.
  renderArgs.push('--draft')
  const renderRes = Number(process.env.FK_RENDER_RES)
  if ([540, 720].includes(renderRes)) renderArgs.push('--res', String(renderRes))
  await run(renderArgs)
  fs.copyFileSync(path.join(root, 'story.json'), path.join(root, `${output}.story.json`))
  console.log(`\nBitti: ${path.resolve(root, output)}`)
} catch (error) {
  console.error(`\nVideo oluşturulamadı: ${error.message}`)
  process.exitCode = 1
}
