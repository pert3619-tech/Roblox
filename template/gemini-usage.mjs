import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const reportFile = path.join(root, 'out', 'gemini-usage.json')
const read = () => { try { return JSON.parse(fs.readFileSync(reportFile, 'utf8').replace(/^\uFEFF/, '')) } catch { return { runs: [] } } }
const runId = () => process.env.GEMINI_RUN_ID || process.env.GITHUB_RUN_ID || `local-${new Date().toISOString().slice(0, 10)}`
const learningCap = () => {
  const value = Number(process.env.GEMINI_MAX_LEARNING_TOKENS ?? 6000)
  return Number.isFinite(value) && value > 0 ? value : 6000
}
const learningUsed = (data, since = Date.now() - 24 * 60 * 60 * 1000) => (data.runs ?? [])
  .flatMap((run) => run.calls ?? [])
  .filter((call) => call.label === 'video review' && Date.parse(call.at) >= since)
  .reduce((sum, call) => sum + Number(call.totalTokens ?? 0), 0)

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
  data.runs.push({ runId: String(id), startedAt: new Date().toISOString(), capTokens: null, calls: [] })
  save(data)
  console.log('Gemini usage tracking started (production generation has no token cap).')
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
  const limited = label === 'video review'
  const cap = limited ? learningCap() : Infinity
  const used = limited ? learningUsed(data) : 0
  const projected = used + inputTokens + outputReserve + futureReserve
  if (projected > cap) throw new Error(`Gemini learning token budget would be exceeded before ${label}: used ${used} in the last 24 hours, request up to ${inputTokens + outputReserve}, reserved ${futureReserve}, cap ${cap}.`)
  console.log(`Gemini usage estimate (${label}): ${inputTokens} input + up to ${outputReserve} output${limited ? `; projected ${projected}/${cap} learning tokens over 24 hours` : '; production generation has no token cap'}.`)
}

export function recordGeminiUsage(label, model, usage = {}, fallback = {}) {
  const data = read()
  data.runs ??= []
  let run = [...data.runs].reverse().find((entry) => entry.runId === runId())
  if (!run) {
    run = { runId: runId(), startedAt: new Date().toISOString(), capTokens: null, calls: [] }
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
  if (label === 'video review') {
    run.learningCapTokens = learningCap()
    run.learningTokensLast24Hours = learningUsed(data)
    run.learningTokensRemaining = Math.max(0, learningCap() - run.learningTokensLast24Hours)
  } else {
    run.remainingTokens = null
  }
  save(data)
  console.log(`Gemini tokens (${label}): input ${call.inputTokens}, output ${call.outputTokens}, thinking ${call.thinkingTokens}, total ${call.totalTokens}; run total ${run.totalTokens}.`)
}

export function tokenBudgetError(error) { return /token budget would be exceeded/i.test(String(error?.message ?? error)) }
