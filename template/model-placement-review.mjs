import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertGeminiBudget, countGeminiInput, recordGeminiUsage } from './gemini-usage.mjs'

const root = path.dirname(fileURLToPath(import.meta.url))

function env(name, fallback = '') {
  if (process.env[name]) return process.env[name]
  try { return fs.readFileSync(path.join(root, '.env'), 'utf8').match(new RegExp(`^\\s*${name}\\s*=\\s*(.+)\\s*$`, 'm'))?.[1]?.trim() || fallback } catch { return fallback }
}

export async function reviewModelPlacements(plan, beats) {
  const index = JSON.parse(fs.readFileSync(path.join(root, 'models', 'index.json'), 'utf8').replace(/^\uFEFF/, ''))
  const uses = []
  for (const [lineIndex, line] of (plan.lines ?? []).entries()) {
    for (const [shotIndex, shot] of (line.shots ?? []).entries()) {
      for (const thing of shot.things ?? []) {
        if (!['model', 'vehicle'].includes(thing.kind) || !thing.id) continue
        const model = index[thing.id]
        if (!model) throw new Error(`Model placement review: ${thing.id} is missing from models/index.json.`)
        const movingVehicle = thing.kind === 'vehicle' && Boolean(thing.opts?.from)
        uses.push({
          use: uses.length,
          thing,
          data: {
            use: uses.length,
            line: lineIndex + 1,
            shot: shotIndex + 1,
            spoken: String(beats[lineIndex]?.line ?? '').slice(0, 130),
            action: String(beats[lineIndex]?.shots?.[shotIndex]?.does ?? '').slice(0, 130),
            place: String(line.place ?? ''),
            placeType: plan.spot?.[line.place]?.outside ? 'outdoor' : plan.spot?.[line.place]?.building ? 'building' : String(plan.spot?.[line.place]?.kind ?? 'room'),
            frame: String(beats[lineIndex]?.shots?.[shotIndex]?.frame ?? 'medium'),
            model: String(model.title ?? thing.id),
            modelClass: String(model.class ?? 'prop'),
            modelSource: String(model.source ?? 'market catalog'),
            dimensionsStuds: model.size_m
              ? Object.fromEntries(Object.entries(model.size_m).map(([axis, size]) => [axis, Number((Number(size) * (model.units === 'studs' ? 1 : 2.9)).toFixed(2))]))
              : null,
            anchorNow: thing.opts?.at ?? (thing.hold ? 'held' : 'side'),
            sizeNow: thing.opts?.height ?? thing.opts?.size ?? null,
            held: Boolean(thing.hold),
            movingVehicle,
          },
        })
      }
    }
  }
  if (!uses.length) return 0

  const apiKey = env('GEMINI_API_KEY')
  if (!apiKey) throw new Error('GEMINI_API_KEY is required to review model sizes and placements.')
  const model = env('GEMINI_MODEL', 'gemini-3.1-flash-lite')
  const prompt = `Review every listed marketplace model use individually for this vertical Roblox-style scene plan. Recommend its physical height in studs and a placement anchor that matches its actual role in the spoken action and location. Treat each use id independently, even when model names repeat. Preserve held props as held; do not move a held object to the floor. For a moving vehicle, preserve its planned route and use anchor "keep", yaw 0, and zero offsets; recommend only a readable, realistic scale. Use "wall" only when the narration/action explicitly mounts or uses a wall object and the location is indoors. Use "table" only when the location reasonably has a tabletop and the object belongs there. Otherwise choose "front" for an object the character is using, or "side" for a readable nearby object. Set height to keep the whole model readable without covering a character's face or dominating a shot; use the provided physical dimensions and class. Recommend yaw in degrees so the model's useful/front side faces the camera or actor. Set rightOffsetStuds and forwardOffsetStuds to fine-tune each object's position relative to its chosen anchor; keep each between -3 and 3, and use zero for held props and moving vehicles. Return JSON only: {"placements":[{"use":0,"heightStuds":1.2,"anchor":"side","yawDeg":0,"rightOffsetStuds":0,"forwardOffsetStuds":0}]}. Return exactly one result for every use id and no other keys. Keep heightStuds between 0.35 and 18; yawDeg between -180 and 180.\nUses:\n${JSON.stringify(uses.map((entry) => entry.data))}`
  const payload = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.15, maxOutputTokens: Math.min(4000, 160 + uses.length * 88) },
  }
  const inputTokens = await countGeminiInput(model, apiKey, payload)
  assertGeminiBudget('model placement review', inputTokens, payload.generationConfig.maxOutputTokens)
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(180_000),
  })
  const body = await response.text()
  if (!response.ok) throw new Error(`Gemini model placement review failed (HTTP ${response.status}): ${body.slice(0, 1000)}`)
  const result = JSON.parse(body)
  recordGeminiUsage('model placement review', model, result.usageMetadata, { inputTokens })
  const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim()
  if (!text) throw new Error('Gemini returned an empty model placement review.')
  let reviewed
  try { reviewed = JSON.parse(text) } catch {
    const start = text.indexOf('{'), end = text.lastIndexOf('}')
    if (start >= 0 && end > start) { try { reviewed = JSON.parse(text.slice(start, end + 1)) } catch {} }
  }
  if (!reviewed) throw new Error('Gemini model placement review was not valid JSON.')
  if (!Array.isArray(reviewed.placements) || reviewed.placements.length !== uses.length) throw new Error(`Gemini reviewed ${reviewed.placements?.length ?? 0} of ${uses.length} marketplace model uses.`)

  const byUse = new Map(reviewed.placements.map((item) => [Number(item.use), item]))
  const anchors = new Set(['keep', 'front', 'side', 'wall', 'table'])
  let safeFallbacks = 0
  for (const entry of uses) {
    const item = byUse.get(entry.use) ?? {}
    const rawAnchor = String(item.anchor ?? '').trim().toLowerCase()
    const anchorAliases = { 'in front': 'front', nearby: 'side', ground: 'side', held: 'keep', 'on wall': 'wall', 'on table': 'table' }
    const suggestedAnchor = anchorAliases[rawAnchor] ?? rawAnchor
    const anchorValid = anchors.has(suggestedAnchor)
    const finiteOr = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback
    if (!anchorValid || !Number.isFinite(Number(item.heightStuds)) || !Number.isFinite(Number(item.yawDeg)) || !Number.isFinite(Number(item.rightOffsetStuds)) || !Number.isFinite(Number(item.forwardOffsetStuds))) safeFallbacks++
    const opts = entry.thing.opts ?? (entry.thing.opts = {})
    const height = Math.max(0.35, Math.min(18, finiteOr(item.heightStuds, Number(entry.data.sizeNow) || 1.2)))
    opts.height = entry.data.held ? Math.min(1.3, height) : height
    opts.yawDeg = entry.data.movingVehicle ? 0 : Math.max(-180, Math.min(180, finiteOr(item.yawDeg, 0)))
    opts.rightOffsetStuds = entry.data.held || entry.data.movingVehicle ? 0 : Math.max(-3, Math.min(3, finiteOr(item.rightOffsetStuds, 0)))
    opts.forwardOffsetStuds = entry.data.held || entry.data.movingVehicle ? 0 : Math.max(-3, Math.min(3, finiteOr(item.forwardOffsetStuds, 0)))
    const anchor = entry.data.placeType === 'outdoor' && ['wall', 'table'].includes(suggestedAnchor) ? 'side' : (anchorValid ? suggestedAnchor : 'front')
    if (!entry.data.held && !entry.data.movingVehicle && anchor !== 'keep') opts.at = anchor
  }
  console.log(`Gemini reviewed ${uses.length} marketplace model placements; sizes and anchors are attached to the shot plan.${safeFallbacks ? ` ${safeFallbacks} malformed placement${safeFallbacks === 1 ? ' used a safe fallback' : 's used safe fallbacks'}.` : ''}`)
  return uses.length
}
