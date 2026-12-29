import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import { youtubeStatus, saveClientCredentials, connectYouTube, uploadToYouTube, generateVideoMetadata } from './youtube.mjs'
import { getAutomation, setAutomation, setGenerationKey, setRetryAt, dueGeneration, nextPublication, installStartupTask } from './automation.mjs'

const root = path.dirname(fileURLToPath(import.meta.url))
const host = '127.0.0.1'
const port = Number(process.env.SHORTS_STUDIO_PORT || 43127)
const outDir = path.join(root, 'out')
const state = { running: false, phase: 'Hazır', lines: [], child: null, video: null, startedAt: null, finishedAt: null, code: null }
const mime = { '.html': 'text/html; charset=utf-8', '.mp4': 'video/mp4', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg' }

function addLine(text) {
  for (const line of String(text).replaceAll('\r', '').split('\n')) {
    if (!line.trim()) continue
    state.lines.push(line)
    if (state.lines.length > 250) state.lines.shift()
    if (/0\/4|performans verisi/i.test(line)) state.phase = 'YouTube performans verisi inceleniyor'
    if (/1\/4|Gemini|hikâye yaz/i.test(line)) state.phase = 'Yeni hikâye yazılıyor'
    if (/2\/4|Vaaya|anlat.m/i.test(line)) state.phase = 'Seslendirme hazırlanıyor'
    if (/3\/4|plan-scene|çekim planı/i.test(line)) state.phase = 'Çekim planı güncelleniyor'
    if (/4\/4|Video olu.turuluyor|render/i.test(line)) state.phase = 'Video oluşturuluyor'
    const match = line.match(/Bitti:\s*(.+\.mp4)\s*$/i)
    if (match) state.video = path.resolve(match[1])
  }
}

function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function readBody(req, max = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0
    req.on('data', (chunk) => { size += chunk.length; if (size > max) { reject(new Error('İstek çok büyük.')); req.destroy(); return } chunks.push(chunk) })
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { reject(new Error('İstek JSON biçiminde olmalı.')) } })
    req.on('error', reject)
  })
}

function recentVideos() {
  try {
    return fs.readdirSync(outDir).filter((name) => /^roblox-story-.*\.mp4$/i.test(name))
      .map((name) => ({ name, time: fs.statSync(path.join(outDir, name)).mtimeMs }))
      .sort((a, b) => b.time - a.time).slice(0, 8)
  } catch { return [] }
}

async function finishAutomaticRun() {
  try {
    if (!state.video) throw new Error('Render finished but no video path was detected.')
    state.phase = 'Generating YouTube title and description'
    const metadata = await generateVideoMetadata(path.basename(state.video))
    const config = getAutomation()
    const publish = nextPublication(new Date(Date.now() + 60_000), config)
    if (!publish) throw new Error('Could not find the next publication time.')
    state.phase = 'Uploading and scheduling on YouTube'
    const result = await uploadToYouTube({ file: path.basename(state.video), title: metadata.title, description: metadata.description, privacyStatus: 'private', madeForKids: config.madeForKids, publishAt: publish.toISOString() })
    state.lines.push(`Automatic upload scheduled at ${publish.toLocaleString('tr-TR')}: ${result.url}`)
    state.phase = `Scheduled: ${publish.toLocaleString('tr-TR')}`
    state.code = 0
  } catch (error) {
    state.lines.push(`Automatic YouTube step failed: ${error.message}`)
    state.phase = 'Automatic YouTube step failed'
    state.code = 1
    if ((getAutomation().retryCount ?? 0) < 2) setRetryAt(new Date(Date.now() + 15 * 60_000))
  } finally { state.running = false; state.automatic = false; state.finishedAt = new Date().toISOString() }
}

function startAutomaticRun() {
  if (state.running) return false
  state.running = true; state.automatic = true; state.phase = 'Automatic video generation'; state.lines = []; state.video = null; state.startedAt = new Date().toISOString(); state.finishedAt = null; state.code = null
  const child = spawn(process.execPath, [path.join(root, 'run-video.mjs')], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  state.child = child
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8')
  child.stdout.on('data', addLine); child.stderr.on('data', addLine)
  child.once('error', (error) => { addLine(error.message); state.running = false; state.automatic = false; state.phase = 'Automatic generation failed'; state.code = 1; state.finishedAt = new Date().toISOString() })
  child.once('close', (code) => {
    state.child = null; state.code = code
    if (code === 0) { state.phase = 'Preparing automatic YouTube upload'; void finishAutomaticRun() }
    else { state.running = false; state.automatic = false; state.phase = 'Automatic generation failed'; state.finishedAt = new Date().toISOString(); if ((getAutomation().retryCount ?? 0) < 2) setRetryAt(new Date(Date.now() + 15 * 60_000)) }
  })
  return true
}

function schedulerTick() {
  const config = getAutomation()
  if (!config.enabled || state.running || !youtubeStatus().connected || typeof config.madeForKids !== 'boolean') return
  const due = dueGeneration()
  if (!due) return
  setGenerationKey(due.key)
  state.lines = [`Daily automatic creation started. Target publication: ${due.publication.toLocaleString('tr-TR')}.`]
  startAutomaticRun()
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${host}:${port}`)
  if (req.method === 'GET' && url.pathname === '/api/status') {
    return json(res, 200, { running: state.running, automatic: state.automatic, phase: state.phase, lines: state.lines, video: state.video ? path.basename(state.video) : null, startedAt: state.startedAt, finishedAt: state.finishedAt, code: state.code, recent: recentVideos() })
  }
  if (req.method === 'GET' && url.pathname === '/api/youtube/status') return json(res, 200, youtubeStatus())
  if (req.method === 'GET' && url.pathname === '/api/automation/status') {
    const config = getAutomation(); const due = dueGeneration()
    return json(res, 200, { ...config, nextGeneration: due?.generation?.toISOString() ?? null, phase: state.running && state.automatic ? state.phase : null })
  }
  if (url.pathname.startsWith('/api/youtube/') && req.method === 'POST' && req.headers.origin !== `http://${host}:${port}`) return json(res, 403, { error: 'Bu yerel YouTube işlemi yalnızca stüdyo arayüzünden başlatılabilir.' })
  if (url.pathname.startsWith('/api/automation/') && req.method === 'POST' && req.headers.origin !== `http://${host}:${port}`) return json(res, 403, { error: 'Use the local studio to change automation settings.' })
  if (req.method === 'POST' && url.pathname === '/api/youtube/credentials') {
    readBody(req).then(({ content }) => saveClientCredentials(String(content ?? '')))
      .then((status) => json(res, 200, status)).catch((error) => json(res, 400, { error: error.message }))
    return
  }
  if (req.method === 'POST' && url.pathname === '/api/youtube/connect') {
    connectYouTube().then((status) => json(res, 200, status)).catch((error) => json(res, 400, { error: error.message }))
    return
  }
  if (req.method === 'POST' && url.pathname === '/api/youtube/metadata') {
    readBody(req).then(({ file }) => generateVideoMetadata(file))
      .then((metadata) => json(res, 200, metadata)).catch((error) => json(res, 400, { error: error.message }))
    return
  }
  if (req.method === 'POST' && url.pathname === '/api/youtube/upload') {
    readBody(req).then((body) => uploadToYouTube(body))
      .then((result) => json(res, 200, result)).catch((error) => json(res, 400, { error: error.message }))
    return
  }
  if (req.method === 'POST' && url.pathname === '/api/automation/settings') {
    readBody(req).then(async (body) => {
      if (typeof body.enabled !== 'boolean' || !['daily', 'weekdays', 'mwf'].includes(body.cadence) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.publishTime) || typeof body.madeForKids !== 'boolean') throw new Error('Choose a cadence, publication time, and made-for-kids setting.')
      if (body.enabled && !youtubeStatus().connected) throw new Error('Connect YouTube before enabling automation.')
      const saved = setAutomation({ enabled: body.enabled, cadence: body.cadence, publishTime: body.publishTime, madeForKids: body.madeForKids, lastGenerationKey: body.enabled ? getAutomation().lastGenerationKey : null })
      if (saved.enabled) await installStartupTask()
      return saved
    }).then((saved) => { json(res, 200, saved); schedulerTick() }).catch((error) => json(res, 400, { error: error.message }))
    return
  }
  if (req.method === 'POST' && url.pathname === '/api/create') {
    if (state.running) return json(res, 409, { error: 'Üretim zaten çalışıyor.' })
    state.running = true; state.phase = 'Seslendirme hazırlanıyor'; state.lines = []; state.video = null; state.startedAt = new Date().toISOString(); state.finishedAt = null; state.code = null
    const child = spawn(process.execPath, [path.join(root, 'run-video.mjs')], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    state.child = child
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8')
    child.stdout.on('data', addLine); child.stderr.on('data', addLine)
    child.once('error', (error) => { addLine(error.message); state.running = false; state.phase = 'Hata'; state.finishedAt = new Date().toISOString() })
    child.once('close', (code) => {
      state.code = code; state.running = false; state.child = null; state.finishedAt = new Date().toISOString()
      state.phase = code === 0 ? 'Tamamlandı' : 'Hata'
    })
    return json(res, 202, { ok: true })
  }
  if (req.method === 'GET' && url.pathname.startsWith('/files/')) {
    const name = path.basename(decodeURIComponent(url.pathname.slice('/files/'.length)))
    const file = path.join(outDir, name)
    if (!name.endsWith('.mp4') || !fs.existsSync(file)) { res.writeHead(404); return res.end('Dosya bulunamadı') }
    const size = fs.statSync(file).size
    const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
    if (range) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
      const end = range[2] && range[1] ? Math.min(size - 1, Number(range[2])) : size - 1
      if (start > end || start >= size) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end() }
      res.writeHead(206, { 'content-type': 'video/mp4', 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'cache-control': 'no-store' })
      return fs.createReadStream(file, { start, end }).pipe(res)
    }
    res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': size, 'cache-control': 'no-store', 'accept-ranges': 'bytes' })
    return fs.createReadStream(file).pipe(res)
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/studio.html')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    return fs.createReadStream(path.join(root, 'studio.html')).pipe(res)
  }
  res.writeHead(404); res.end('Not found')
})

server.listen(port, host, async () => {
  const address = `http://${host}:${port}/`
  console.log(`Roblox Shorts Studio: ${address}`)
  const command = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  const args = process.platform === 'win32' ? ['/c', 'start', '', address] : [address]
  if (!process.argv.includes('--background')) { try { spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref() } catch {} }
  schedulerTick()
})
setInterval(schedulerTick, 60_000).unref()

process.on('SIGINT', () => { state.child?.kill(); server.close(() => process.exit(0)) })
