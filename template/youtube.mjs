import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import https from 'node:https'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { assertGeminiBudget, countGeminiInput, recordGeminiUsage, tokenBudgetError } from './gemini-usage.mjs'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const CREDS = path.join(ROOT, 'youtube-client.json')
const TOKEN = path.join(ROOT, '.youtube-token.json')
const UPLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.upload'
const YOUTUBE_READ_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly'
const ANALYTICS_READ_SCOPE = 'https://www.googleapis.com/auth/yt-analytics.readonly'
const MONETARY_ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/yt-analytics-monetary.readonly'
const SCOPE = [UPLOAD_SCOPE, YOUTUBE_READ_SCOPE, ANALYTICS_READ_SCOPE, MONETARY_ANALYTICS_SCOPE].join(' ')

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
function readJsonSecret(name) {
  const value = process.env[name]
  if (!value) return null
  try { return JSON.parse(value) } catch { throw new Error(`${name} must contain valid JSON.`) }
}
function env(name, fallback) {
  if (process.env[name]) return process.env[name]
  try { return fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(new RegExp(`^\\s*${name}\\s*=\\s*(.+)\\s*$`, 'm'))?.[1]?.trim() || fallback } catch { return fallback }
}
function clientConfig() {
  const raw = readJsonSecret('YOUTUBE_CLIENT_JSON') ?? readJson(CREDS)
  const c = raw?.installed ?? raw?.web
  if (!c?.client_id || !c?.auth_uri || !c?.token_uri) return null
  return { id: c.client_id, secret: c.client_secret, auth: c.auth_uri, token: c.token_uri }
}
function request(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}
function jsonBody(result) { try { return JSON.parse(result.body.toString('utf8')) } catch { return {} } }
function openBrowser(url) {
  const command = process.platform === 'win32' ? 'rundll32.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', url] : [url]
  try { spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref() } catch {}
}

export function youtubeStatus() {
  const token = readJson(TOKEN)
  const scopes = new Set(String(token?.scope ?? '').split(/\s+/).filter(Boolean))
  const connected = Boolean(token?.refresh_token || (token?.access_token && token.expiry_date > Date.now()))
  const analyticsAuthorized = [UPLOAD_SCOPE, YOUTUBE_READ_SCOPE, ANALYTICS_READ_SCOPE].every((scope) => scopes.has(scope))
  const monetaryAuthorized = scopes.has(MONETARY_ANALYTICS_SCOPE)
  return { configured: Boolean(clientConfig()), connected, analyticsAuthorized, monetaryAuthorized, account: token?.account ?? null }
}

export async function generateVideoMetadata(file) {
  const name = path.basename(String(file ?? ''))
  if (!/^roblox-story-.*\.mp4$/i.test(name)) throw new Error('Video seçilmemiş veya dosya adı geçersiz.')
  const videoPath = path.join(ROOT, 'out', name)
  if (!fs.existsSync(videoPath)) throw new Error('Seçilen video bulunamadı.')
  const sidecar = readJson(`${videoPath}.story.json`)
  const story = sidecar ?? readJson(path.join(ROOT, 'story.json'))
  if (!story?.title || !Array.isArray(story.beats)) throw new Error('Video hikâyesi bulunamadı. Bu eski video için mevcut hikâye dosyası da eksik.')
  const model = env('GEMINI_MODEL', 'gemini-3.5-flash-lite')
  const apiKey = env('GEMINI_API_KEY', '')
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing from template/.env.')
  const lines = story.beats.map((beat) => String(beat.line ?? '')).filter(Boolean)
  const learning = readJson(path.join(ROOT, 'out', 'quality-learning.json'))
  const packagingEvidence = learning
    ? JSON.stringify({ confidence: learning.confidence, revenueAvailable: learning.revenueAvailable, guidance: learning.guidance, baseline: learning.baseline, higherPerformers: learning.higherPerformers?.map((video) => ({ title: video.title, views: video.views, engagedViews: video.engagedViews, averageViewPercentage: video.averageViewPercentage, estimatedRevenueUsd: video.estimatedRevenueUsd, revenuePerDayUsd: video.revenuePerDayUsd })) })
    : 'No channel performance evidence is available yet.'
  const payload = {
      systemInstruction: { parts: [{ text: 'Write YouTube metadata for a short English Roblox story video. Return only valid JSON with title and description. Keep the title under 65 characters, specific, readable, and curiosity-driving without inventing events. Write a concise 1-2 sentence English description that accurately summarizes the story and ends with 2-3 relevant hashtags. Use measured channel title and engagement evidence when confidence permits, prioritize revenue per day when monetized revenue exists, and never copy previous wording or promise earnings. No markdown.' }] },
      contents: [{ role: 'user', parts: [{ text: `Story title: ${story.title}\nStory mode: ${story.mode ?? story.kind ?? 'story'}\nMeasured channel packaging evidence: ${packagingEvidence}\nStory lines:\n${lines.join('\n')}` }] }],
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema: { type: 'object', additionalProperties: false, required: ['title', 'description'], properties: { title: { type: 'string' }, description: { type: 'string' } } }, temperature: 0.65, maxOutputTokens: 400 },
  }
  let countedInputTokens = 0
  try {
    countedInputTokens = await countGeminiInput(model, apiKey, payload)
    assertGeminiBudget('YouTube metadata', countedInputTokens, payload.generationConfig.maxOutputTokens)
  } catch (error) {
    if (!tokenBudgetError(error)) console.warn(`Gemini metadata token check failed; using a concise local title and description. ${error.message}`)
    else console.warn(`${error.message} Using local title and description to keep the upload within budget.`)
    const title = String(story.title).slice(0, 65)
    const description = `${lines.slice(0, 3).join(' ')} #shorts #storytime`.slice(0, 5000)
    return { title, description }
  }
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, signal: AbortSignal.timeout(180_000),
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error(`Gemini rejected the API key or project access (HTTP ${response.status}).`)
    if (response.status === 429) throw new Error('Gemini free-tier quota reached (HTTP 429). Check the active quota in Google AI Studio.')
    throw new Error(`Gemini HTTP ${response.status}: ${(await response.text()).slice(0, 250)}`)
  }
  const data = await response.json()
  recordGeminiUsage('YouTube metadata', model, data.usageMetadata, { inputTokens: countedInputTokens })
  let result
  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('') || ''
  try { result = JSON.parse(text) } catch { throw new Error('Gemini başlık ve açıklamayı geçerli JSON olarak döndürmedi.') }
  if (typeof result.title !== 'string' || !result.title.trim() || result.title.length > 65 || typeof result.description !== 'string' || result.description.length > 5000) throw new Error('Gemini geçerli bir YouTube başlığı/açıklaması üretmedi.')
  return { title: result.title.trim(), description: result.description.trim() }
}

export async function saveClientCredentials(text) {
  let parsed
  try { parsed = JSON.parse(text) } catch { throw new Error('Google istemci JSON dosyası geçerli JSON değil.') }
  const c = parsed?.installed ?? parsed?.web
  if (!c?.client_id || !c?.auth_uri || !c?.token_uri) throw new Error('JSON içinde OAuth istemci bilgileri bulunamadı. Google Cloud’dan OAuth istemci JSON dosyasını indir.')
  if (c.redirect_uris?.length && !c.redirect_uris.some((x) => x.includes('127.0.0.1') || x.includes('localhost'))) throw new Error('OAuth istemcisinde localhost geri dönüş adresi bulunamadı. Masaüstü uygulaması istemcisi oluştur.')
  fs.writeFileSync(CREDS, JSON.stringify(parsed, null, 2), { mode: 0o600 })
  return youtubeStatus()
}

export async function connectYouTube() {
  const cfg = clientConfig()
  if (!cfg) throw new Error('Önce Google OAuth istemci JSON dosyasını ekle.')
  const state = randomUUID()
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1')
      if (u.pathname !== '/oauth2callback') { res.writeHead(404).end(); return }
      if (u.searchParams.get('state') !== state) { res.writeHead(400).end('Invalid OAuth state.'); server.close(); reject(new Error('Google OAuth state doğrulaması başarısız.')); return }
      const error = u.searchParams.get('error')
      const code = u.searchParams.get('code')
      res.writeHead(error || !code ? 400 : 200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(`<meta charset="utf-8"><title>YouTube bağlantısı</title><p>${error ? 'YouTube bağlantısı iptal edildi. Bu pencereyi kapatabilirsin.' : 'YouTube bağlantısı tamamlandı. Bu pencereyi kapatabilirsin.'}</p>`)
      server.close()
      if (error) reject(new Error(`Google yetkilendirmesi tamamlanmadı: ${error}`))
      else exchangeCode(cfg, code, redirect).then(resolve, reject)
    })
    server.once('error', reject)
    let redirect
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      redirect = `http://127.0.0.1:${port}/oauth2callback`
      const url = new URL(cfg.auth)
      url.searchParams.set('client_id', cfg.id)
      url.searchParams.set('redirect_uri', redirect)
      url.searchParams.set('response_type', 'code')
      url.searchParams.set('scope', SCOPE)
      url.searchParams.set('access_type', 'offline')
      url.searchParams.set('prompt', 'consent')
      url.searchParams.set('state', state)
      openBrowser(url.toString())
    })
  })
}

async function exchangeCode(cfg, code, redirect) {
  const token = await tokenRequest(cfg, { code, redirect_uri: redirect, grant_type: 'authorization_code' })
  fs.writeFileSync(TOKEN, JSON.stringify({ ...token, expiry_date: Date.now() + (token.expires_in ?? 3600) * 1000 }, null, 2), { mode: 0o600 })
  return youtubeStatus()
}

async function tokenRequest(cfg, values) {
  const body = new URLSearchParams({ client_id: cfg.id, ...(cfg.secret ? { client_secret: cfg.secret } : {}), ...values }).toString()
  const r = await request(cfg.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) }, body })
  const data = jsonBody(r)
  if (r.status < 200 || r.status >= 300) throw new Error(data.error_description ?? data.error ?? `Google token request failed (${r.status}).`)
  return data
}

async function accessToken() {
  const cfg = clientConfig()
  if (!cfg) throw new Error('Google OAuth istemci dosyası eklenmemiş.')
  let token = readJsonSecret('YOUTUBE_TOKEN_JSON') ?? readJson(TOKEN)
  if (!token) throw new Error('YouTube hesabı bağlı değil.')
  if (token.access_token && token.expiry_date > Date.now() + 60000) return token.access_token
  if (!token.refresh_token) throw new Error('YouTube bağlantısı yenilenemiyor. Hesabı yeniden bağla.')
  const fresh = await tokenRequest(cfg, { refresh_token: token.refresh_token, grant_type: 'refresh_token' })
  token = { ...token, ...fresh, refresh_token: fresh.refresh_token ?? token.refresh_token, expiry_date: Date.now() + (fresh.expires_in ?? 3600) * 1000 }
  fs.writeFileSync(TOKEN, JSON.stringify(token, null, 2), { mode: 0o600 })
  return token.access_token
}

function dateOffset(date, days) {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}
function roundAnalytics(value, digits = 3) { return Number.isFinite(value) ? Number(value.toFixed(digits)) : 0 }

async function authorizedGet(url, access) {
  const response = await fetch(url, { headers: { authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(30_000) })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error?.message ?? `YouTube API request failed (${response.status}).`)
  return data
}

export async function getYouTubeVideoStatus(videoId) {
  if (!videoId) throw new Error('YouTube video ID is required.')
  const access = await accessToken()
  const url = new URL('https://www.googleapis.com/youtube/v3/videos')
  url.searchParams.set('part', 'status,snippet')
  url.searchParams.set('id', videoId)
  const data = await authorizedGet(url, access)
  const video = data.items?.[0]
  if (!video) return null
  return {
    videoId: video.id,
    privacyStatus: video.status?.privacyStatus ?? 'unknown',
    publishAt: video.status?.publishAt ?? null,
    title: video.snippet?.title ?? '',
  }
}

export async function getVideoAnalytics({ days = 90, lagDays = 3 } = {}) {
  const access = await accessToken()
  const token = readJsonSecret('YOUTUBE_TOKEN_JSON') ?? readJson(TOKEN)
  const monetaryAuthorized = String(token?.scope ?? '').split(/\s+/).includes(MONETARY_ANALYTICS_SCOPE)
  const endDate = dateOffset(new Date().toISOString().slice(0, 10), -lagDays)
  const startDate = dateOffset(endDate, -days)
  const reportUrl = new URL('https://youtubeanalytics.googleapis.com/v2/reports')
  reportUrl.searchParams.set('ids', 'channel==MINE')
  reportUrl.searchParams.set('startDate', startDate)
  reportUrl.searchParams.set('endDate', endDate)
  reportUrl.searchParams.set('dimensions', 'video')
  const getReport = (includeRevenue) => {
    const url = new URL(reportUrl)
    url.searchParams.set('metrics', `views,engagedViews,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained${includeRevenue ? ',estimatedRevenue' : ''}`)
    url.searchParams.set('sort', '-views')
    url.searchParams.set('maxResults', '200')
    if (includeRevenue) url.searchParams.set('currency', 'USD')
    return authorizedGet(url, access)
  }
  let revenueAvailable = monetaryAuthorized
  let report
  try { report = await getReport(revenueAvailable) }
  catch (error) {
    if (!revenueAvailable) throw error
    console.warn(`YouTube revenue report unavailable; continuing with views and retention only. ${error.message}`)
    revenueAvailable = false
    report = await getReport(false)
  }
  const columns = (report.columnHeaders ?? []).map((column) => column.name)
  const metrics = new Map((report.rows ?? []).map((row) => {
    const values = Object.fromEntries(columns.slice(1).map((name, index) => [name, Number(row[index + 1] ?? 0)]))
    return [String(row[0]), values]
  }))
  const ids = [...metrics.keys()]
  const videos = []
  for (let offset = 0; offset < ids.length; offset += 50) {
    const url = new URL('https://www.googleapis.com/youtube/v3/videos')
    url.searchParams.set('part', 'snippet,status')
    url.searchParams.set('id', ids.slice(offset, offset + 50).join(','))
    const response = await authorizedGet(url, access)
    for (const video of response.items ?? []) {
      const scheduled = video.status?.privacyStatus === 'private' ? video.status?.publishAt : null
      videos.push({
        videoId: video.id,
        title: video.snippet?.title ?? '',
        publishedAt: scheduled ?? video.snippet?.publishedAt ?? null,
        privacyStatus: video.status?.privacyStatus ?? 'unknown',
        metrics: metrics.get(video.id),
      })
    }
  }
  const cutoff = Date.now() - 3 * 86_400_000
  const mature = videos.filter((video) => video.publishedAt && Date.parse(video.publishedAt) <= cutoff && video.metrics.views >= 20)
  const selected = new Map()
  for (const video of [...mature].sort((a, b) => (b.metrics.engagedViews ?? 0) - (a.metrics.engagedViews ?? 0)).slice(0, 6)) selected.set(video.videoId, video)
  for (const video of [...mature].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, 4)) selected.set(video.videoId, video)
  for (const video of selected.values()) {
    const url = new URL('https://youtubeanalytics.googleapis.com/v2/reports')
    url.searchParams.set('ids', 'channel==MINE')
    const videoStart = dateOffset(video.publishedAt.slice(0, 10), 0)
    url.searchParams.set('startDate', videoStart > startDate ? videoStart : startDate)
    url.searchParams.set('endDate', endDate)
    url.searchParams.set('dimensions', 'elapsedVideoTimeRatio')
    url.searchParams.set('metrics', 'audienceWatchRatio,relativeRetentionPerformance')
    url.searchParams.set('filters', `video==${video.videoId}`)
    try {
      const curve = await authorizedGet(url, access)
      const headers = (curve.columnHeaders ?? []).map((column) => column.name)
      const values = (curve.rows ?? []).map((row) => Object.fromEntries(headers.map((name, index) => [name, Number(row[index])]))).filter((row) => Number.isFinite(row.elapsedVideoTimeRatio))
      const points = [0.1, 0.25, 0.5, 0.75, 0.9, 1].map((target) => values.reduce((best, point) => !best || Math.abs(point.elapsedVideoTimeRatio - target) < Math.abs(best.elapsedVideoTimeRatio - target) ? point : best, null)).filter(Boolean)
      if (points.length) video.metrics.retentionCurve = points.map((point) => ({
        atPercent: Math.round(point.elapsedVideoTimeRatio * 100),
        audienceWatchRatio: roundAnalytics(point.audienceWatchRatio, 3),
        relativeRetentionPerformance: roundAnalytics(point.relativeRetentionPerformance, 3),
      }))
    } catch (error) {
      console.warn(`Retention curve unavailable for ${video.videoId}; continuing with aggregate retention. ${error.message}`)
    }
  }
  return { startDate, endDate, revenueAvailable, currency: revenueAvailable ? 'USD' : null, videos }
}

export async function uploadToYouTube({ file, title, description, privacyStatus, madeForKids, publishAt }) {
  if (!['private', 'unlisted', 'public'].includes(privacyStatus)) throw new Error('Gizlilik ayarı seçilmemiş veya geçersiz.')
  if (typeof madeForKids !== 'boolean') throw new Error('“Made for kids” seçeneğini belirt.')
  if (publishAt) {
    const time = new Date(publishAt)
    if (!Number.isFinite(time.getTime()) || time.getTime() < Date.now() + 60_000) throw new Error('Planlı yayın saati gelecekte olmalı; yükleme ve işleme için en az bir dakika sonrası seç.')
    publishAt = time.toISOString()
    privacyStatus = 'private'
  }
  title = String(title ?? '').trim()
  description = String(description ?? '').trim()
  if (!title || title.length > 100) throw new Error('Başlık 1–100 karakter olmalı.')
  if (description.length > 5000) throw new Error('Açıklama 5000 karakteri geçemez.')
  const videoPath = path.resolve(ROOT, 'out', path.basename(String(file ?? '')))
  if (path.dirname(videoPath) !== path.join(ROOT, 'out') || !/^roblox-story-.*\.mp4$/i.test(path.basename(videoPath))) throw new Error('Yüklenecek video template/out içinden seçilmeli.')
  const stat = fs.statSync(videoPath)
  const access = await accessToken()
  const status = { privacyStatus, selfDeclaredMadeForKids: madeForKids, ...(publishAt ? { publishAt } : {}) }
  const meta = JSON.stringify({ snippet: { title, description, categoryId: '24' }, status })
  const start = await request('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json; charset=UTF-8', 'content-length': Buffer.byteLength(meta), 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': stat.size }, body: meta,
  })
  if (start.status < 200 || start.status >= 300 || !start.headers.location) { const d = jsonBody(start); throw new Error(d.error?.message ?? `YouTube upload session could not start (${start.status}).`) }
  const chunkSize = 8 * 1024 * 1024
  const fd = fs.openSync(videoPath, 'r')
  try {
    let offset = 0
    while (offset < stat.size) {
      const length = Math.min(chunkSize, stat.size - offset)
      const chunk = Buffer.allocUnsafe(length)
      fs.readSync(fd, chunk, 0, length, offset)
      const end = offset + length - 1
      const r = await request(start.headers.location, { method: 'PUT', headers: { authorization: `Bearer ${access}`, 'content-type': 'video/mp4', 'content-length': length, 'content-range': `bytes ${offset}-${end}/${stat.size}` }, body: chunk })
      if (r.status === 308) {
        const range = String(r.headers.range ?? '').match(/(\d+)$/)
        offset = range ? Number(range[1]) + 1 : end + 1
        continue
      }
      if (r.status < 200 || r.status >= 300) { const d = jsonBody(r); throw new Error(d.error?.message ?? `YouTube upload failed (${r.status}).`) }
      const d = jsonBody(r)
      if (!d.id) throw new Error('YouTube did not return a video ID after upload.')
      return { id: d.id, url: `https://www.youtube.com/watch?v=${d.id}`, privacyStatus, publishAt: d.status?.publishAt ?? publishAt ?? null }
    }
  } finally { fs.closeSync(fd) }
  throw new Error('YouTube upload ended without a video ID.')
}

