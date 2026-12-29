import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getVideoAnalytics } from './youtube.mjs'

const root = path.dirname(fileURLToPath(import.meta.url))
const out = path.join(root, 'out')
const archiveFile = path.join(out, 'video-performance.json')
const learningFile = path.join(out, 'quality-learning.json')
const read = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) } catch { return fallback } }
const round = (value, digits = 1) => Number.isFinite(value) ? Number(value.toFixed(digits)) : 0
const median = (values) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (!sorted.length) return 0
  const middle = Math.floor(sorted.length / 2)
  return round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2)
}

function publicBrief(video) {
  return {
    title: video.title,
    mode: video.mode,
    views: video.metrics.views,
    engagedViews: video.metrics.engagedViews,
    engagedViewRate: video.metrics.views > 0 ? round(video.metrics.engagedViews / video.metrics.views, 3) : 0,
    viewsPerDay: round(video.viewsPerDay, 2),
    averageViewPercentage: round(video.metrics.averageViewPercentage, 1),
    averageViewDuration: round(video.metrics.averageViewDuration, 1),
    subscribersGained: video.metrics.subscribersGained,
    retentionCurve: Array.isArray(video.metrics.retentionCurve) ? video.metrics.retentionCurve : null,
    estimatedRevenueUsd: Number.isFinite(video.metrics.estimatedRevenue) ? round(video.metrics.estimatedRevenue, 4) : null,
    revenuePerDayUsd: Number.isFinite(video.revenuePerDayUsd) ? round(video.revenuePerDayUsd, 4) : null,
    estimatedUsdPerThousandViews: Number.isFinite(video.metrics.estimatedRevenue) && video.metrics.views > 0 ? round(video.metrics.estimatedRevenue * 1000 / video.metrics.views, 4) : null,
    hook: video.hook,
    middle: video.middle,
    ending: video.ending,
  }
}

function words(text) {
  return new Set(String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(/\s+/).filter((word) => word.length > 2 && !['the', 'and', 'for', 'with', 'from', 'this', 'that', 'which'].includes(word)))
}

function historicalStory(video, history, used) {
  const titleWords = words(video.title)
  let best = null, bestScore = 0
  for (const entry of history) {
    if (used.has(entry) || !entry.title || !entry.premise) continue
    const candidateWords = words(entry.title)
    const shared = [...titleWords].filter((word) => candidateWords.has(word)).length
    const score = shared / Math.max(1, Math.min(titleWords.size, candidateWords.size))
    if (score > bestScore) { best = entry; bestScore = score }
  }
  if (!best || bestScore < 0.55) return null
  used.add(best)
  const beats = best.premise.split(/(?<=[.!?])\s+/).filter(Boolean)
  if (!beats.length) return null
  return {
    videoId: video.videoId,
    file: null,
    title: video.title,
    mode: best.mode ?? 'story',
    item: best.item ?? null,
    hook: beats.slice(0, 3).join(' '),
    middle: beats.slice(10, 17).join(' '),
    ending: beats.slice(-4).join(' '),
    wordCount: best.premise.trim().split(/\s+/).length,
    publishAt: video.publishedAt,
    uploadedAt: video.publishedAt,
    linkedFromHistory: true,
  }
}

async function update() {
  fs.mkdirSync(out, { recursive: true })
  const archive = read(archiveFile, [])
  if (!Array.isArray(archive)) throw new Error('video-performance.json must be an array.')
  const report = await getVideoAnalytics({ days: 90, lagDays: 3 })
  const records = new Map(archive.map((entry) => [entry.videoId, entry]))
  const history = read(path.join(out, 'story-history.json'), [])
  const usedHistory = new Set()
  let linked = 0
  for (const video of report.videos) {
    if (records.has(video.videoId)) continue
    const record = historicalStory(video, Array.isArray(history) ? history : [], usedHistory)
    if (record) { records.set(video.videoId, record); linked++ }
  }
  if (linked) console.log(`Linked ${linked} older channel video${linked === 1 ? '' : 's'} to the saved story history.`)
  const through = new Date(`${report.endDate}T23:59:59Z`).getTime()
  const matureBefore = Date.now() - 3 * 86_400_000
  for (const video of report.videos) {
    const record = records.get(video.videoId)
    if (!record) continue
    const publishedAt = video.publishedAt ?? record.publishAt ?? record.uploadedAt
    const ageDays = publishedAt ? Math.max(0, (through - Date.parse(publishedAt)) / 86_400_000) : null
    records.set(video.videoId, {
      ...record,
      title: video.title || record.title,
      publishedAt,
      analyticsThrough: report.endDate,
      metrics: { ...record.metrics, ...video.metrics, ...(video.metrics.retentionCurve ? {} : record.metrics?.retentionCurve ? { retentionCurve: record.metrics.retentionCurve } : {}) },
      ...(Number.isFinite(ageDays) ? { viewsPerDay: round(video.metrics.views / Math.max(1, ageDays), 2) } : {}),
      ...(Number.isFinite(video.metrics.estimatedRevenue) && Number.isFinite(ageDays) ? { revenuePerDayUsd: round(video.metrics.estimatedRevenue / Math.max(1, ageDays), 4) } : {}),
    })
  }
  const all = [...records.values()].sort((a, b) => Date.parse(a.publishAt ?? a.publishedAt ?? a.uploadedAt ?? 0) - Date.parse(b.publishAt ?? b.publishedAt ?? b.uploadedAt ?? 0)).slice(-80)
  fs.writeFileSync(archiveFile, `${JSON.stringify(all, null, 2)}\n`)
  const eligible = all.filter((video) => video.metrics && video.analyticsThrough === report.endDate && (video.publishedAt ?? video.publishAt ?? video.uploadedAt) && Date.parse(video.publishedAt ?? video.publishAt ?? video.uploadedAt) <= matureBefore)
  const rankBy = (items, value) => new Map([...items].sort((a, b) => value(a) - value(b)).map((item, index) => [item.videoId, index / Math.max(1, items.length - 1)]))
  const viewRanks = rankBy(eligible, (video) => video.viewsPerDay)
  const engagedRanks = rankBy(eligible, (video) => video.metrics.engagedViews ?? 0)
  const retentionRanks = rankBy(eligible, (video) => {
    const early = video.metrics.retentionCurve?.find((point) => point.atPercent === 25)?.audienceWatchRatio
    return Number.isFinite(early) ? early : video.metrics.averageViewPercentage
  })
  const hasRevenue = report.revenueAvailable && eligible.some((video) => Number(video.metrics.estimatedRevenue) > 0)
  const revenueRanks = hasRevenue ? rankBy(eligible, (video) => video.revenuePerDayUsd ?? 0) : null
  const score = (video) => (viewRanks.get(video.videoId) ?? 0) + (engagedRanks.get(video.videoId) ?? 0) + (retentionRanks.get(video.videoId) ?? 0) + (revenueRanks ? (revenueRanks.get(video.videoId) ?? 0) * 1.5 : 0)
  const sorted = [...eligible].sort((a, b) => score(b) - score(a))
  const enoughEvidence = eligible.length >= 6 && median(eligible.map((v) => v.metrics.views)) >= 20
  const learning = {
    updatedAt: new Date().toISOString(),
    analyticsThrough: report.endDate,
    eligibleVideos: eligible.length,
    confidence: enoughEvidence ? 'moderate' : 'low',
    revenueAvailable: report.revenueAvailable,
    currency: report.currency,
    baseline: {
      medianViews: median(eligible.map((v) => v.metrics.views)),
      medianEngagedViews: median(eligible.map((v) => v.metrics.engagedViews ?? 0)),
      medianEngagedViewRate: median(eligible.map((v) => v.metrics.views > 0 ? (v.metrics.engagedViews ?? 0) / v.metrics.views : 0), 3),
      medianViewsPerDay: median(eligible.map((v) => v.viewsPerDay)),
      medianAverageViewPercentage: median(eligible.map((v) => v.metrics.averageViewPercentage)),
      medianAverageViewDuration: median(eligible.map((v) => v.metrics.averageViewDuration)),
      medianSubscribersGained: median(eligible.map((v) => v.metrics.subscribersGained)),
      medianEstimatedRevenueUsd: median(eligible.map((v) => Number(v.metrics.estimatedRevenue)).filter(Number.isFinite)),
      medianRevenuePerDayUsd: median(eligible.map((v) => Number(v.revenuePerDayUsd)).filter(Number.isFinite)),
      medianEstimatedUsdPerThousandViews: median(eligible.map((v) => Number.isFinite(v.metrics.estimatedRevenue) && v.metrics.views > 0 ? v.metrics.estimatedRevenue * 1000 / v.metrics.views : NaN).filter(Number.isFinite), 4),
    },
    higherPerformers: enoughEvidence ? sorted.slice(0, 3).map(publicBrief) : [],
    lowerPerformers: enoughEvidence ? sorted.slice(-3).reverse().map(publicBrief) : [],
    recentVideos: !enoughEvidence ? sorted.slice(0, 3).map(publicBrief) : [],
    guidance: enoughEvidence
      ? `Compare higher and lower performers for plausible hook, pacing, clarity, escalation, payoff, and${hasRevenue ? ' estimated revenue per day' : ' subscriber gain'} patterns. Treat associations as hypotheses, keep successful elements while inventing new plots, and do not copy story details.`
      : `Evidence is too small or sparse for reliable performance patterns. ${report.revenueAvailable ? 'Use estimated revenue only when positive and compare it with retention and views.' : 'Revenue data is unavailable; do not assume views equal income.'} Keep improving story clarity and visual variety without claiming a winning formula or overfitting.`,
  }
  fs.writeFileSync(learningFile, `${JSON.stringify(learning, null, 2)}\n`)
  console.log(`Analytics learning updated: ${eligible.length} generated videos, data through ${report.endDate}, confidence ${learning.confidence}.`)
  if (!enoughEvidence) console.log('Not enough mature channel data for a reliable winner/loser comparison; story generation will avoid overfitting.')
}

if (process.argv[2] !== 'update') throw new Error('Usage: node analytics-learning.mjs update')
try {
  await update()
} catch (error) {
  console.warn(`Analytics learning unavailable; continuing with the last saved guidance. ${error.message}`)
}
