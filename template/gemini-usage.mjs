import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const reportFile = path.join(root, 'out', 'gemini-usage.json')
const read = () => { try { return JSON.parse(fs.readFileSync(reportFile, 'utf8')) } catch { return { runs: [] } } }
const runId = () => process.env.GEMINI_RUN_ID || process.env.GITHUB_RUN_ID || `local-${new Date().toISOString().slice(0, 10)}`
const cap = () => {
  const value = Number(process.env.GEMINI_MAX_RUN_TOKENS)
  return Number.isFinite(value) && value > 0 ? value : Infinity
}

function save(data) {
  fs.mkdirSync(path.dirname(reportFile), { recursive: true })
  data.runs = (data.runs ?? []).slice(-30)
  fs.writeFileSync(reportFile, `${JSON.stringify(data, null, 2)}\n`)
}

export function beginGeminiRun(id = runId()) {
  process.env.GEMINI_RUN_ID = String(id)
  const data = read()
  data.runs ??= []
  data.runs = data.runs.filter((run) => run.runId !== String(id))
  data.runs.push({ runId: String(id), startedAt: new Date().toISOString(), capTokens: Number.isFinite(cap()) ? cap() : null, calls: [] })
  save(data)
  console.log(`Gemini usage tracking started${Number.isFinite(cap()) ? ` (cap ${cap().toLocaleString()} tokens)` : ' (no run-level token cap)'}.`)
}

export async function countGeminiInput(model, apiKey, payload) {
  const contents = structuredClone(payload.contents ?? [])
  const systemText = payload.systemInstruction?.parts?.map((part) => part.text ?? '').filter(Boolean).join('\n')
  if (systemText) {
    if (!contents.length) contents.push({ role: 'user', parts: [{ text: systemText }] })
    else {
      const first = contents[0]
      if (Array.isArray(first.parts)) first.parts.unshift({ text: systemText })
      else contents[0] = { role: 'user', parts: [{ text: systemText }, { text: JSON.stringify(first) }] }
    }
  }
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:countTokens`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({ contents }),
    signal: AbortSignal.timeout(60_000),
  })
  const text = await response.text()
  if (!response.ok) {
    const error = new Error(`Gemini countTokens failed (${response.status}): ${text.slice(0, 500)}`)
    error.retryable = response.status >= 500
    throw error
  }
  const result = JSON.parse(text)
  const tokens = Number(result.totalTokens ?? result.total_tokens)
  if (!Number.isFinite(tokens)) throw new Error('Gemini countTokens did not return a token count.')
  return tokens
}

export function assertGeminiBudget(label, inputTokens, outputReserve = 0, futureReserve = 0) {
  const data = read()
  const run = [...(data.runs ?? [])].reverse().find((entry) => entry.runId === runId())
  const used = (run?.calls ?? []).reduce((sum, call) => sum + Number(call.totalTokens ?? call.inputTokens + call.outputTokens ?? 0), 0)
  const projected = used + inputTokens + outputReserve + futureReserve
  if (Number.isFinite(cap()) && projected > cap()) throw new Error(`Gemini token budget would be exceeded before ${label}: used ${used}, request up to ${inputTokens + outputReserve}, reserved ${futureReserve}, cap ${cap()}.`)
  console.log(`Gemini usage estimate (${label}): ${inputTokens} input + up to ${outputReserve} output${Number.isFinite(cap()) ? `; projected ${projected}/${cap()} tokens` : '; no run-level cap'}.`)
}

export function recordGeminiUsage(label, model, usage = {}, fallback = {}) {
  const data = read()
  data.runs ??= []
  let run = [...data.runs].reverse().find((entry) => entry.runId === runId())
  if (!run) {
    run = { runId: runId(), startedAt: new Date().toISOString(), capTokens: Number.isFinite(cap()) ? cap() : null, calls: [] }
    data.runs.push(run)
  }
  const call = {
    label, model, at: new Date().toISOString(),
    inputTokens: Number(usage.promptTokenCount ?? fallback.inputTokens ?? 0),
    outputTokens: Number(usage.candidatesTokenCount ?? 0),
    thinkingTokens: Number(usage.thoughtsTokenCount ?? 0),
    totalTokens: Number(usage.totalTokenCount ?? 0),
  }
  if (!call.totalTokens) call.totalTokens = call.inputTokens + call.outputTokens + call.thinkingTokens
  if (!Number(usage.totalTokenCount)) call.estimated = true
  run.calls.push(call)
  run.totalTokens = run.calls.reduce((sum, item) => sum + item.totalTokens, 0)
  run.remainingTokens = Number.isFinite(cap()) ? Math.max(0, cap() - run.totalTokens) : null
  save(data)
  console.log(`Gemini tokens (${label}): input ${call.inputTokens}, output ${call.outputTokens}, thinking ${call.thinkingTokens}, total ${call.totalTokens}; run total ${run.totalTokens}.`)
}

export function tokenBudgetError(error) { return /token budget would be exceeded/i.test(String(error?.message ?? error)) }
