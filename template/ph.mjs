// Search and cache low-resolution Poly Haven glTF models for local Three.js scenes.
// Poly Haven assets are CC0. The project uses its public API without a key and sends a distinctive User-Agent.
//   node ph.mjs search school bus
//   node ph.mjs get <asset-id> [--resolution 1k|2k|4k]
// Models are cached under models/polyhaven/<id>/; models/index.json points the renderer at the local glTF.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url)), DIR = path.join(ROOT, 'models')
const API = 'https://api.polyhaven.com'
const HEADERS = { 'user-agent': 'RobloxShorts/1.0 (https://github.com/pert3619-tech/Roblox; Three.js story-video assets)' }
const args = process.argv.slice(3)
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback }
const query = args.filter((x, i) => !x.startsWith('--') && !args.slice(0, i).some((a) => a.startsWith('--') && args.indexOf(a) + 1 === i)).join(' ').trim()
const readIndex = () => fs.existsSync(path.join(DIR, 'index.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8').replace(/^\uFEFF/, '')) : {}
async function json(url) {
  const r = await fetch(url, { headers: HEADERS })
  if (!r.ok) throw new Error(`Poly Haven API returned HTTP ${r.status}: ${url}`)
  return r.json()
}
async function download(file, dest) {
  const r = await fetch(file.url, { headers: HEADERS })
  if (!r.ok) throw new Error(`Download returned HTTP ${r.status}: ${file.url}`)
  const bytes = Buffer.from(await r.arrayBuffer())
  if (file.size && bytes.length !== file.size) throw new Error(`Incomplete Poly Haven file (${bytes.length}/${file.size} bytes)`)
  if (file.md5 && crypto.createHash('md5').update(bytes).digest('hex') !== file.md5) throw new Error(`Checksum mismatch for ${path.basename(dest)}`)
  fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, bytes)
}

const command = process.argv[2]
if (command === 'search') {
  if (!query) throw new Error('Usage: node ph.mjs search <words> [--n 12]')
  const singular = (word) => word.endsWith('ies') ? `${word.slice(0, -3)}y` : /(ches|shes|xes|zes|sses)$/.test(word) ? word.slice(0, -2) : word.replace(/s$/, '')
  const catalog = await json(`${API}/assets?type=models`), terms = query.toLowerCase().split(/\s+/).map(singular), limit = Math.min(30, Math.max(1, Number(opt('--n', '12')) || 12))
  const matches = Object.entries(catalog).map(([id, x]) => ({ id, ...x })).map((a) => {
    const name = (a.name.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(singular), tokens = new Set([...name, ...`${(a.categories ?? []).join(' ')} ${(a.tags ?? []).join(' ')}`.toLowerCase().match(/[a-z0-9]+/g) ?? []])
    return { ...a, score: terms.filter((t) => tokens.has(t)).length, nameHit: terms.every((t) => name.includes(t)) ? 1 : 0, nameEnd: terms.every((t) => name.includes(t)) && terms.every((t, i) => name[name.length - terms.length + i] === t) ? 1 : 0 }
  }).filter((a) => a.score === terms.length).sort((a, b) => b.nameEnd - a.nameEnd || b.nameHit - a.nameHit || a.polycount - b.polycount).slice(0, limit)
  if (!matches.length) console.log(`No Poly Haven models matched "${query}". Try broader words.`)
  for (const a of matches) console.log(`${a.id.padEnd(32)} ${a.name} · ${a.polycount?.toLocaleString() ?? '?'} tris · ${(a.tags ?? []).slice(0, 5).join(', ')}`)
} else if (command === 'get') {
  const id = query.split(/\s+/)[0], resolution = opt('--resolution', '1k')
  if (!id || !/^(1k|2k|4k)$/.test(resolution)) throw new Error('Usage: node ph.mjs get <asset-id> [--resolution 1k|2k|4k]')
  const catalog = await json(`${API}/assets?type=models`), info = catalog[id]
  if (!info) throw new Error(`Poly Haven model was not in the public catalog: ${id}`)
  const files = await json(`${API}/files/${encodeURIComponent(id)}`)
  const gltf = files.gltf?.[resolution]?.gltf
  if (!gltf?.url) throw new Error(`Poly Haven has no ${resolution} glTF for ${id}`)
  const folder = path.join(DIR, 'polyhaven', id), entryFile = path.basename(new URL(gltf.url).pathname)
  const target = path.join(folder, entryFile)
  if (!fs.existsSync(target)) await download(gltf, target)
  for (const [relative, asset] of Object.entries(gltf.include ?? {})) {
    const safe = path.normalize(relative)
    if (safe.startsWith('..') || path.isAbsolute(safe)) throw new Error(`Unsafe path in Poly Haven asset: ${relative}`)
    const dest = path.join(folder, safe)
    if (!fs.existsSync(dest)) await download(asset, dest)
  }
  const dimensions = info.dimensions ?? [1, 1, 1]
  const idx = readIndex()
  idx[`ph-${id}`] = {
    title: info.name, class: 'prop', size_m: { x: dimensions[0] / 100, y: dimensions[1] / 100, z: dimensions[2] / 100 },
    file: `/models/polyhaven/${id}/${entryFile}`, describe: info.description ?? '', source: 'Poly Haven', license: 'CC0',
    authors: Object.keys(info.authors ?? {}), polycount: info.polycount ?? null, resolution,
  }
  fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, 'index.json'), JSON.stringify(idx, null, 1) + '\n')
  console.log(`Cached ${info.name} (${id}) · ${resolution} · ${info.polycount?.toLocaleString() ?? '?'} tris`)
  console.log(`Use in scene: await loadModels(['ph-${id}']); const item = model('ph-${id}')`)
} else if (command === 'list') {
  for (const [id, a] of Object.entries(readIndex()).filter(([, a]) => a.source === 'Poly Haven')) console.log(`${id.padEnd(36)} ${a.title} · ${a.resolution}`)
} else {
  console.log('node ph.mjs search <words> [--n 12] | get <asset-id> [--resolution 1k|2k|4k] | list')
}
