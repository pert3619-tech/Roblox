import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { ffmpegPath } from './lib/ffmpeg.mjs'

const root = path.dirname(fileURLToPath(import.meta.url))
const videoPath = path.resolve(root, process.argv[2] ?? '')
if (!process.argv[2] || !fs.existsSync(videoPath)) throw new Error('Usage: node qa-video.mjs <rendered-video.mp4>')
const ffmpeg = await ffmpegPath()
const input = spawnSync(ffmpeg, ['-hide_banner', '-i', videoPath], { encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024 })
const details = input.stderr ?? ''
const errors = []
const durationMatch = details.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/)
const duration = durationMatch ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3]) : null
const videoMatch = details.match(/Video:.*?(\d{3,4})x(\d{3,4}).*?([\d.]+) fps/i)
const width = videoMatch ? Number(videoMatch[1]) : null
const height = videoMatch ? Number(videoMatch[2]) : null
const fps = videoMatch ? Number(videoMatch[3]) : null
const hasAudio = /Audio:/i.test(details)

if (!duration || !Number.isFinite(duration)) errors.push('Could not read the MP4 duration.')
if (duration != null && (duration < 15 || duration > 90)) errors.push(`Duration ${duration.toFixed(1)}s is outside the 15-90 second target.`)
if (!videoMatch) errors.push('Could not read the MP4 video dimensions or frame rate.')
if (width && height && (width / height > 0.58 || width / height < 0.53)) errors.push(`The frame is not vertical 9:16 (${width}x${height}).`)
if (fps != null && fps < 59) errors.push(`The rendered frame rate is ${fps} fps; expected 60 fps.`)
if (!hasAudio) errors.push('The MP4 has no audio stream.')

// pix_th is the fraction of each pixel's maximum luma considered black. 0.98
// classified almost every ordinary pixel as black; use a conventional 10% cutoff.
const analysis = spawnSync(ffmpeg, ['-hide_banner', '-i', videoPath, '-vf', 'blackdetect=d=2.5:pix_th=0.10', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8', timeout: 180_000, maxBuffer: 8 * 1024 * 1024 })
const analysisText = analysis.stderr ?? ''
if (analysis.error || analysis.status !== 0) errors.push(`FFmpeg could not decode the complete video: ${(analysis.stderr || analysis.error?.message || 'unknown error').slice(0, 500)}`)
const blackDuration = [...analysisText.matchAll(/black_duration:([\d.]+)/g)].reduce((sum, match) => sum + Number(match[1]), 0)
const meanMatch = analysisText.match(/mean_volume:\s*(-?[\d.]+)\s*dB/i)
const meanVolumeDb = meanMatch ? Number(meanMatch[1]) : null
if (duration && blackDuration > Math.max(5, duration * 0.1)) errors.push(`The video contains ${blackDuration.toFixed(1)} seconds of near-black footage.`)
if (meanVolumeDb != null && meanVolumeDb < -55) errors.push(`The audio is nearly silent (mean level ${meanVolumeDb.toFixed(1)} dB).`)

const report = {
  checkedAt: new Date().toISOString(), file: path.basename(videoPath), durationSeconds: duration,
  width, height, fps, hasAudio, meanVolumeDb, blackDurationSeconds: Number(blackDuration.toFixed(2)), passed: errors.length === 0, errors,
}
const reportPath = path.join(root, 'out', 'video-quality.json')
fs.mkdirSync(path.dirname(reportPath), { recursive: true })
fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`)
if (errors.length) {
  console.error(`Video quality gate failed: ${errors.join(' ')}`)
  process.exitCode = 1
} else {
  console.log(`Video quality gate passed: ${width}x${height}, ${fps} fps, ${duration.toFixed(1)}s, audio present, full decode clean.`)
}
