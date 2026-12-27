import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const FILE = path.join(ROOT, 'automation-settings.json')
const DEFAULTS = { enabled: false, cadence: 'daily', publishTime: '00:00', madeForKids: false, lastGenerationKey: null, retryAt: null, retryCount: 0 }
let settings = (() => { try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) } } catch { return { ...DEFAULTS } } })()

export function getAutomation() { return { ...settings } }
export function setAutomation(next) { settings = { ...settings, ...next }; fs.writeFileSync(FILE, JSON.stringify(settings, null, 2), 'utf8'); return getAutomation() }
export function setGenerationKey(key) {
  if (settings.lastGenerationKey !== key) { settings.retryCount = 0; settings.retryAt = null }
  settings.lastGenerationKey = key; settings.retryCount = (settings.retryCount ?? 0) + 1; settings.retryAt = null
  fs.writeFileSync(FILE, JSON.stringify(settings, null, 2), 'utf8')
}
export function setRetryAt(date) { settings.retryAt = date?.toISOString?.() ?? null; fs.writeFileSync(FILE, JSON.stringify(settings, null, 2), 'utf8') }

function allowed(date, cadence) {
  const day = date.getDay()
  return cadence === 'daily' || (cadence === 'weekdays' && day >= 1 && day <= 5) || (cadence === 'mwf' && [1, 3, 5].includes(day))
}
function dateKey(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }
export function nextPublication(after, config = settings) {
  const [hours, minutes] = config.publishTime.split(':').map(Number)
  for (let offset = 0; offset < 15; offset++) {
    const date = new Date(after.getFullYear(), after.getMonth(), after.getDate() + offset, hours, minutes, 0, 0)
    if (allowed(date, config.cadence) && date.getTime() > after.getTime()) return date
  }
  return null
}
export function dueGeneration(after = new Date(), config = settings) {
  if (!config.enabled) return null
  const publication = nextPublication(after, config)
  if (!publication) return null
  const generation = new Date(publication.getTime() - 8 * 60 * 60 * 1000)
  const key = dateKey(publication)
  if (generation > after) return null
  if (key === config.lastGenerationKey && ((config.retryCount ?? 0) >= 2 || !config.retryAt || new Date(config.retryAt) > after)) return null
  return { publication, generation, key }
}

export function installStartupTask() {
  if (process.platform !== 'win32') return Promise.resolve()
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'install-auto-start.ps1')], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''; child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8')
    child.stdout.on('data', (x) => { output += x }); child.stderr.on('data', (x) => { output += x })
    child.once('error', reject)
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(output.trim() || `Could not register Windows startup task (${code}).`)))
  })
}
