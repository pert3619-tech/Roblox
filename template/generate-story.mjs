import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { assertGeminiBudget, countGeminiInput, recordGeminiUsage, tokenBudgetError } from './gemini-usage.mjs'

const root = path.dirname(fileURLToPath(import.meta.url))
const storyFile = path.join(root, 'story.json')
const historyFile = path.join(root, 'out', 'story-history.json')
function env(name, fallback) {
  if (process.env[name]) return process.env[name]
  try { return fs.readFileSync(path.join(root, '.env'), 'utf8').match(new RegExp(`^\\s*${name}\\s*=\\s*(.+)\\s*$`, 'm'))?.[1]?.trim() || fallback } catch { return fallback }
}
const model = env('GEMINI_MODEL', 'gemini-3.1-flash-lite')
const apiKey = env('GEMINI_API_KEY', '')
const castIds = ['narrator', 'teacher', 'principal', 'friend']
const frames = ['wide', 'medium', 'face', 'low', 'two']
const ways = ['establish', 'action', 'reveal', 'reaction', 'result', 'payoff', 'whole', 'empty']
const effects = ['ting', 'whoosh', 'click', 'pop']
const phaseOrders = {
  'town-rule': [
    ['rule', 'proof', 'size_rule', 'funny_example', 'town_habit', 'town_habit', 'narrator_pride', 'friend_detail', 'friend_detail', 'friend_detail', 'crisis', 'help_limit', 'idea', 'attempt', 'failure', 'attempt', 'failure', 'attempt', 'failure', 'truth', 'oversized_solution', 'rescue', 'response', 'callback'],
    ['ordinary_day', 'odd_change', 'first_consequence', 'public_reaction', 'who_benefits', 'who_struggles', 'narrator_goal', 'small_test', 'unexpected_result', 'new_problem', 'wrong_guess', 'clue', 'second_test', 'complication', 'character_choice', 'cost', 'turning_point', 'new_plan', 'payoff_setup', 'payoff', 'comic_result', 'reaction', 'callback_setup', 'callback'],
  ],
  deception: [
    ['hook', 'social_rule', 'fakeout', 'clue', 'fakeout', 'clue', 'narrator_move', 'test', 'consequence', 'test', 'consequence', 'test', 'reveal', 'fallout', 'reaction', 'authority_response', 'contradiction', 'escape', 'private_cost', 'public_reaction', 'reversal', 'payoff', 'callback_setup', 'callback'],
    ['odd_claim', 'who_believes', 'first_clue', 'cover_story', 'new_witness', 'second_clue', 'narrator_choice', 'quiet_test', 'unexpected_evidence', 'wrong_suspect', 'hidden_motive', 'proof', 'reveal', 'denial', 'reaction', 'new_evidence', 'confession', 'consequence', 'relationship_cost', 'reversal', 'small_win', 'comic_payoff', 'callback_setup', 'callback'],
  ],
  choice: [
    ['show_options', 'option_a', 'option_b', 'choice', 'test_a', 'test_a', 'test_a', 'result_a', 'reaction_a', 'pivot', 'test_b', 'test_b', 'test_b', 'result_b', 'reaction_b', 'comparison', 'obstacle', 'twist', 'choice_cost', 'decision', 'payoff', 'payoff', 'reaction', 'callback'],
    ['goal', 'two_routes', 'first_constraint', 'option_a', 'first_action', 'first_result', 'new_constraint', 'option_b', 'second_action', 'second_result', 'comparison', 'surprise_rule', 'unexpected_cost', 'character_preference', 'obstacle', 'changed_plan', 'twist', 'final_choice', 'payoff_setup', 'payoff', 'reaction', 'comic_result', 'callback_setup', 'callback'],
  ],
}
const rooms = [
  { name: 'the classroom', build: 'room:classroom' }, { name: 'the cafeteria', build: 'room:diner' },
  { name: 'the hallway', build: 'room:hallway' }, { name: 'the library', build: 'room:library' },
  { name: 'the schoolyard', build: 'world:campus' }, { name: 'the town square', build: 'world:plaza' },
  { name: 'the neighborhood', build: 'world:suburb' }, { name: 'the park', build: 'world:park' },
]
const objects = {
  bell: [{ shape: 'cone', color: '#e7b94f', size: 0.85, at: [0, 0.25, 0], turn: [180, 0, 0] }, { shape: 'stick', color: '#8c6a34', size: 0.45, at: [0, 0.8, 0] }, { shape: 'ball', color: '#fff1ad', size: 0.14, at: [0, -0.1, 0.15] }],
  book: [{ shape: 'box', color: '#d24c43', size: 0.78, at: [0, 0, 0], turn: [0, 0, -8] }, { shape: 'stick', color: '#fff1cc', size: 0.62, at: [0.12, 0, 0.08] }],
  clock: [{ shape: 'box', color: '#e6bc58', size: 0.82, at: [0, 0, 0] }, { shape: 'stick', color: '#343c52', size: 0.38, at: [0, 0.05, 0.43] }, { shape: 'stick', color: '#343c52', size: 0.3, at: [0.1, 0.05, 0.43], turn: [0, 0, 90] }],
  backpack: [{ shape: 'box', color: '#4b79ca', size: 0.82, at: [0, 0.05, 0] }, { shape: 'box', color: '#f4c84f', size: 0.43, at: [0, -0.25, 0.27] }, { shape: 'stick', color: '#e7e8ef', size: 0.52, at: [0, 0.52, -0.08] }],
  trophy: [{ shape: 'cone', color: '#e7b94f', size: 0.72, at: [0, 0.28, 0], turn: [180, 0, 0] }, { shape: 'stick', color: '#e7b94f', size: 0.38, at: [0, -0.22, 0] }, { shape: 'box', color: '#a66b28', size: 0.42, at: [0, -0.48, 0] }, { shape: 'ball', color: '#fff1ad', size: 0.12, at: [0, 0.76, 0] }],
  mouse: [{ shape: 'ball', color: '#9297a1', size: 0.42, at: [0, 0, 0] }, { shape: 'ball', color: '#aeb2bb', size: 0.18, at: [0, 0.2, 0.27] }, { shape: 'ball', color: '#e8a6ad', size: 0.1, at: [-0.12, 0.28, 0.32] }, { shape: 'ball', color: '#e8a6ad', size: 0.1, at: [0.12, 0.28, 0.32] }, { shape: 'stick', color: '#b77b82', size: 0.5, at: [0, -0.1, -0.32] }],
  umbrella: [{ shape: 'cone', color: '#e96356', size: 0.72, at: [0, 0.32, 0], turn: [180, 0, 0] }, { shape: 'stick', color: '#5a4b42', size: 0.65, at: [0, -0.18, 0] }, { shape: 'stick', color: '#5a4b42', size: 0.2, at: [0.08, -0.52, 0], turn: [0, 0, 90] }],
  key: [{ shape: 'stick', color: '#e2bf56', size: 0.72, at: [0, 0, 0] }, { shape: 'ball', color: '#e2bf56', size: 0.22, at: [-0.34, 0, 0] }, { shape: 'stick', color: '#e2bf56', size: 0.22, at: [0.24, -0.13, 0] }, { shape: 'stick', color: '#e2bf56', size: 0.18, at: [0.37, -0.1, 0] }],
  balloon: [{ shape: 'ball', color: '#ee6c72', size: 0.55, at: [0, 0.25, 0] }, { shape: 'stick', color: '#fff0d6', size: 0.48, at: [0, -0.33, 0] }],
}
const MARKET_STORY_ITEMS = new Set(['bell', 'book', 'clock', 'trophy', 'balloon'])
const SCENE_PROP_WORDS = 'gate door crate box cart sprinkler flower sunflower tree plant clock bell book trophy balloon fence sign bench rock tile stairs fountain bag desk cabinet'.split(' ')
function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) } catch { return fallback } }
function shuffle(items) { const a = [...items]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]] } return a }
function chooseRooms(history, mode) {
  const groups = {
    'town-rule': [
      [{ name: 'the neighborhood', build: 'world:suburb' }, { name: 'the town square', build: 'world:plaza' }, { name: 'the town park', build: 'world:park' }],
      [{ name: 'the edge of town', build: 'world:suburb' }, { name: 'the mountain trail', build: 'world:hills' }, { name: 'the forest clearing', build: 'world:park' }],
      [{ name: 'the schoolyard', build: 'world:campus' }, { name: 'the school hallway', build: 'room:hallway' }, { name: 'the school cafeteria', build: 'room:diner' }],
      [{ name: 'the island village', build: 'world:suburb' }, { name: 'the island trail', build: 'world:hills' }, { name: 'the island grove', build: 'world:forest' }],
    ],
    deception: [
      [{ name: 'the schoolyard', build: 'world:campus' }, { name: 'the school hallway', build: 'room:hallway' }, { name: 'the school cafeteria', build: 'room:diner' }],
      [{ name: 'the town square', build: 'world:plaza' }, { name: 'the town hall', build: 'building:town hall:council hall' }, { name: 'the neighborhood', build: 'world:suburb' }],
      [{ name: 'the schoolyard', build: 'world:campus' }, { name: 'the school hallway', build: 'room:hallway' }, { name: 'the library', build: 'room:library' }],
    ],
    choice: [
      [{ name: 'the island village', build: 'world:suburb' }, { name: 'the island lookout', build: 'world:hills' }, { name: 'the island grove', build: 'world:forest' }],
      [{ name: 'the market street', build: 'world:market' }, { name: 'the apartment hallway', build: 'room:hallway' }, { name: 'the town square', build: 'world:plaza' }],
      [{ name: 'the schoolyard', build: 'world:campus' }, { name: 'the school hallway', build: 'room:hallway' }, { name: 'the school cafeteria', build: 'room:diner' }],
    ],
  }
  const pool = groups[mode] || [rooms.slice(0, 3)]
  const used = new Set((history.at(-1)?.places || []).map((p) => p.build))
  const score = (group) => group.filter((p) => used.has(p.build)).length
  const best = Math.min(...pool.map(score)), selected = shuffle(pool.filter((group) => score(group) === best))[0]
  if (!selected || selected.length !== 3) throw new Error('Could not select three coherent story locations.')
  return selected
}
const words = (beats) => beats.reduce((n, b) => n + b.line.trim().split(/\s+/).filter(Boolean).length, 0)
const storyFingerprint = (beats) => crypto.createHash('sha256').update(beats.map((b) => String(b.line ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()).join('|')).digest('hex')

function validate(data, recentTitles, phaseOrder, recentFingerprints, allowedItems) {
  if (!data || typeof data.title !== 'string' || !data.title.trim()) throw new Error('Missing story title.')
  if (!['town-rule', 'deception', 'choice'].includes(data.mode)) throw new Error('Choose one reference story mode.')
  if (!allowedItems.length) throw new Error('No central story object is available.')
  data.item = typeof data.item === 'string' ? data.item.trim().toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/\s+/g, ' ') : ''
  if (!Object.hasOwn(objects, data.item) || !allowedItems.includes(data.item)) {
    const fallbackItem = allowedItems[0]
    console.log(`Story draft used unsupported or recently used item "${data.item || 'empty'}"; using the allowed "${fallbackItem}" prop instead.`)
    data.item = fallbackItem
  }
  if (!Array.isArray(data.keys)) data.keys = typeof data.keys === 'string'
    ? data.keys.split(/[\s,]+/).filter(Boolean)
    : [...castIds]
  if (!Array.isArray(data.beats) || data.beats.length !== 24) throw new Error(`Expected 24 story beats; got ${data.beats?.length ?? 0}.`)
  data.title = data.title.trim()
  const seenLines = new Set()
  const uniqueBeats = data.beats.filter((b) => {
    if (typeof b.line !== 'string') return true
    const key = b.line.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (!key || seenLines.has(key)) return false
    seenLines.add(key)
    return true
  })
  const removed = data.beats.length - uniqueBeats.length
  if (removed) console.log(`Removed ${removed} repeated line${removed === 1 ? '' : 's'} from the draft.`)
  data.beats = uniqueBeats
  if (data.beats.length < 16) throw new Error(`Only ${data.beats.length} distinct beats remain after removing repeats; need at least 16.`)
  if (!/^\s*in this town\b/i.test(data.beats[0]?.line ?? '')) throw new Error('The first spoken line must begin with "In this town," so every video opens with the channel hook.')
  if (!/town|neighborhood|village|schoolyard|market/i.test(data.beats[0].action ?? '')) data.beats[0].action = `${data.beats[0].action ?? data.beats[0].line} in the wide opening view of the town.`
  const expectedPhases = phaseOrder
  let phaseCursor = -1
  for (const [i, beat] of data.beats.entries()) {
    const next = expectedPhases.findIndex((phase, index) => index > phaseCursor && phase === beat.phase)
    if (next < 0) throw new Error(`Beat ${i + 1} is out of order (${beat.phase}); keep the selected story arc in order.`)
    phaseCursor = next
  }
  const required = [...new Set([expectedPhases[0], expectedPhases[7], expectedPhases[17], expectedPhases.at(-1)])]
  const missingPhase = required.find((phase) => !data.beats.some((beat) => beat.phase === phase))
  if (missingPhase) throw new Error(`The draft is missing the key ${missingPhase} phase after repeated lines were removed.`)
  const itemTitle = data.item[0].toUpperCase() + data.item.slice(1)
  const descriptors = data.title.replace(new RegExp(`\\b${data.item}\\b`, 'gi'), ' ').replace(/\b(the|a|an|that|this|and|of|for|at|in|on|school|magical|magic)\b/gi, ' ').trim().split(/\s+/).slice(0, 2).join(' ')
  const titleShape = data.mode === 'town-rule' ? /^in this town\b/i : data.mode === 'choice' ? /^(you pick|choose)\b/i : /^(in this town|everybody|everyone)\b/i
  data.title = titleShape.test(data.title) ? data.title : `The ${descriptors || 'Magical'} ${itemTitle}`
  if (recentTitles.some((x) => x.toLowerCase() === data.title.toLowerCase())) throw new Error(`Repeated title: ${data.title}`)
  let dialogueCount = 0
  for (const [i, b] of data.beats.entries()) {
    if (typeof b.line !== 'string' || !b.line.trim()) throw new Error(`Story line ${i + 1} is empty.`)
    b.line = b.line.replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim()
    if (!castIds.includes(b.subject)) b.subject = 'narrator'
    const quotedLine = /["\u201c][^"\u201d]+["\u201d]/.test(b.line)
    b.lineType = b.lineType === 'dialogue' || quotedLine ? 'dialogue' : 'narration'
    if (b.lineType === 'dialogue') {
      dialogueCount++
      if (!castIds.includes(b.speaker) || b.speaker === 'narrator') b.speaker = castIds.includes(b.subject) && b.subject !== 'narrator' ? b.subject : ''
      if (!b.speaker) throw new Error(`Beat ${i + 1} dialogue needs a character speaker (teacher, principal, or friend).`)
      // The structured speaker is authoritative: remove screenplay tags and ensure
      // the line passed to TTS contains speech only, whether Gemini quoted it or not.
      const quoted = b.line.match(/"([^"\r\n]+)"/)
      let spoken = quoted?.[1] ?? b.line
      if (!quoted) spoken = spoken.replace(/^(?:the\s+)?(?:friend|teacher|principal)\s*(?:(?:says?|said|asks?|asked|whispers?|whispered|shouts?|shouted)\s*)?[:,]?\s*/i, '')
      if (/^(?:the\s+)?(?:friend|teacher|principal)\s+(?:points?|gestures?|waves?|walks?|runs?|steps?|climbs?|jumps?|lifts?|throws?|opens?|closes?|checks?|counts?|groans?|wipes?|leads?|examines?|admires?|smiles?|relaxes?|compares?|places?|cheers?|laughs?|carries?|sits?|stands?|turns?|grabs?|drops?|picks?|taps?|reaches?|kicks?|hugs?|measures?|sweeps?|pushes?|warns?|suggests?|declares?|insists?|explains?|discovers?|locks?|inflates?|ties?)\b/i.test(spoken)) throw new Error(`Beat ${i + 1} dialogue contains a stage direction instead of spoken words ("${spoken}").`)
      spoken = spoken.replace(/^\s*["\u201c]+|["\u201d]+\s*$/g, '').trim()
      if (spoken) b.line = `"${spoken}"`
      if (!/^"[^"\r\n]+"$/.test(b.line)) throw new Error(`Beat ${i + 1} dialogue has no usable spoken words (received "${b.line}").`)
      if (b.subject !== b.speaker) b.subject = b.speaker
    } else {
      b.speaker = 'narrator'
      if (/["\u201c\u201d]/.test(b.line)) throw new Error(`Beat ${i + 1} is marked narration but contains quoted dialogue; split the spoken dialogue into a dialogue beat.`)
    }
    b.action = typeof b.action === 'string' ? b.action.replace(/\s+/g, ' ').trim().slice(0, 220) : ''
    if (b.action.length < 18 || b.action.toLowerCase() === b.line.toLowerCase() || /^(?:\w+\s+)?(?:reacts?|looks?|points?|moves?|acts?)\s*(?:to the visible event)?[.!]?$/i.test(b.action)) throw new Error(`Beat ${i + 1} needs a specific visible action separate from its spoken line.`)
    b.thing = typeof b.thing === 'string' ? b.thing.toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/\s+/g, ' ').trim().slice(0, 48) : ''
    const stem = (word) => word.endsWith('ies') ? `${word.slice(0, -3)}y` : /(ches|shes|xes|zes|sses)$/.test(word) ? word.slice(0, -2) : word.replace(/s$/, '')
    const lineTokens = new Set((b.line.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(stem))
    const propTokens = b.thing.split(/\s+/).map(stem).filter(Boolean)
    const literalProp = propTokens.find((word) => SCENE_PROP_WORDS.includes(word) && lineTokens.has(word))
    // Only an explicitly selected story prop is a required prop match. Do not
    // promote every incidental noun (bench, tile, fence) in narration to one.
    b.thing = literalProp ?? ''
    // Props are materialized from `thing`/the spoken line by buildStory; the
    // model's action wording is reviewed later in the scene plan.
    // buildStory adds the central prop whenever line mentions it; do not make
    // Gemini retry just because its separate action description omits the noun.
  }
  if (dialogueCount < 4) throw new Error(`The story has ${dialogueCount} explicit dialogue beats; include at least four character lines, separate from narration.`)
  const uniqueLines = new Set(data.beats.map((b) => b.line.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()))
  if (uniqueLines.size !== data.beats.length) throw new Error(`The draft still has repeated lines (${uniqueLines.size}/${data.beats.length} unique).`)
  const visibleProps = new Set()
  for (const beat of data.beats) if (beat.thing && beat.thing !== data.item) { if (!visibleProps.has(beat.thing) && visibleProps.size >= 4) beat.thing = ''; else visibleProps.add(beat.thing) }
  if (recentFingerprints.includes(storyFingerprint(data.beats))) throw new Error('This is an exact repeat of a previously generated story. Keep the title style if useful, but create new events and dialogue.')
  const stopWords = new Set('a an and are as at be been but by did do does for from had has have he her here him his i if in is it its let me my narrator of on or our she so that the their them there they this to was we were what when where who will with you your town say said tell told'.split(' '))
  const objectWords = new Set([data.item, ...(data.item === 'mouse' ? ['mice', 'rat'] : [])])
  const contentWords = (line) => line.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).filter((x) => !stopWords.has(x) && !objectWords.has(x)).map((x) => x.replace(/(ing|ed|es|s)$/, '')).filter((x) => !stopWords.has(x) && !objectWords.has(x))
  const openings = new Map(), starts = new Map(), wordCounts = new Map()
  for (const beat of data.beats) {
    const tokens = contentWords(beat.line)
    if (tokens[0]) starts.set(tokens[0], (starts.get(tokens[0]) || 0) + 1)
    const firstTwo = tokens.slice(0, 2).join(' ')
    if (firstTwo) openings.set(firstTwo, (openings.get(firstTwo) || 0) + 1)
    for (const token of tokens) wordCounts.set(token, (wordCounts.get(token) || 0) + 1)
  }
  const repeatedOpening = [...openings].find(([, count]) => count > 3)
  if (repeatedOpening) console.log(`Story note: ${repeatedOpening[0]} opens ${repeatedOpening[1]} lines; checking the event sequence for actual repetition.`)
  const repeatedStart = [...starts].find(([, count]) => count > 7)
  if (repeatedStart) console.log(`Story note: ${repeatedStart[0]} starts ${repeatedStart[1]} lines; checking the event sequence for actual repetition.`)
  const overusedWord = [...wordCounts].find(([word, count]) => word.length > 2 && count > 10)
  if (overusedWord) throw new Error(`The story relies on ${overusedWord[0]} too often; replace repeated actions with new events.`)
  let similarIdeaPairs = 0
  for (let i = 1; i < data.beats.length; i++) for (let j = 0; j < i - 1; j++) {
    const earlier = new Set(contentWords(data.beats[j].line)), current = new Set(contentWords(data.beats[i].line))
    const shared = [...earlier].filter((word) => current.has(word)).length
    if (Math.min(earlier.size, current.size) >= 3 && shared / Math.min(earlier.size, current.size) > 0.7) similarIdeaPairs++
  }
  if (similarIdeaPairs > 3) throw new Error(`The story returns to the same idea ${similarIdeaPairs} times. Replace repeated events with new consequences or reversals.`)
  const total = words(data.beats)
  if (total > 230) throw new Error(`Story has ${total} words; shorten complete sentences to stay within 125-230 words. Do not cut sentences mid-phrase.`)
  const dangling = /\b(?:a|an|the|and|or|but|to|of|for|with|from|as|while|that|who|which|when|where|near|inside|into|behind|under|over|is|are|was|were|has|have|had|can|could|will|would|at|by|on)$/i
  const incomplete = data.beats.findIndex((beat) => dangling.test(beat.line.replace(/[.!?"'â€]+$/g, '').trim()))
  if (incomplete >= 0) throw new Error(`Beat ${incomplete + 1} ends mid-phrase. Rewrite it as a complete spoken sentence; never truncate a beat.`)
  if (total < 125 || total > 230) throw new Error(`Story has ${total} words; target is 125-230 for a video under 90 seconds.`)
  if (/(roblox|youtube|tiktok|instagram|minecraft|fortnite)/i.test(`${data.title} ${data.beats.map((b) => b.line).join(' ')}`)) throw new Error('A platform or game brand appeared in the story.')
}

async function askGemini(places, mode, phaseOrder, recentTitles, recentPremises, allowedItems, recentItems, correction = '') {
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing from template/.env.')
  const placeList = places.map((p, i) => `${i + 1}: ${p.name} (${p.build}), lines ${i * 8 + 1}-${(i + 1) * 8}`).join('\n')
  const phaseGuide = phaseOrder.map((phase, i) => `${i + 1}. ${phase}`).join('\n')
  const learning = readJson(path.join(root, 'out', 'quality-learning.json'), null)
  const visualLearning = readJson(path.join(root, 'out', 'visual-guidance.json'), null)
  const performanceGuidance = learning
    ? `Measured YouTube feedback (Analytics through ${learning.analyticsThrough}; ${learning.eligibleVideos} generated videos at least three days old; confidence ${learning.confidence}; revenue data ${learning.revenueAvailable ? `available in ${learning.currency ?? 'reported'} currency` : 'not available'}): ${JSON.stringify({ revenueAvailable: learning.revenueAvailable, currency: learning.currency, baseline: learning.baseline, higherPerformers: learning.higherPerformers, lowerPerformers: learning.lowerPerformers, recentVideos: learning.recentVideos, guidance: learning.guidance, lastVideoVisualReview: visualLearning?.visualGuidance ?? null, visualPlan: { preferredFrames: visualLearning?.preferredFrames, preferredCameras: visualLearning?.preferredCameras, lookPreference: visualLearning?.lookPreference } })}. The business objective is channel growth and revenue: when revenue data exists, favor repeatable storytelling and packaging patterns associated with revenue per day; also improve engaged views, retention, and subscribers. Use the 10%, 25%, 50%, 75%, and 90% retention points to identify whether the hook, middle, or payoff loses viewers, then strengthen that part. Never treat views alone as earnings. Improve hook clarity, comprehension, progression, visual opportunities, dialogue, and payoff. Apply the last video's visual review to the actual planned shots. Do not copy plots or claim causation. If evidence is sparse, do not overfit.`
    : `Measured YouTube and revenue feedback is not available yet. Do not invent results or assume views mean earnings; make the story clear, hold attention, and give viewers a reason to subscribe. ${visualLearning?.visualGuidance ? `Gemini reviewed the last rendered video and recommends: ${visualLearning.visualGuidance} Apply these camera preferences where the beat allows: ${JSON.stringify({ preferredFrames: visualLearning.preferredFrames, preferredCameras: visualLearning.preferredCameras, lookPreference: visualLearning.lookPreference })}.` : 'No Gemini video review is saved yet; vary camera framing, keep actions readable, and use purposeful lighting.'}`
  const visualBrief = `Visual continuity is mandatory: beat 8 exits toward a visible doorway or route; beat 9 arrives at the second location; beat 16 exits the second location; beat 17 arrives at the third. Keep cast identity and prop color, size, owner and state consistent. Do not place props in a shot unless the line or action uses them. The named subject must perform the visible action. Keep faces and story props large enough to read in a vertical frame. Avoid foreground bodies blocking the lens; prefer wide/medium framing except for a purposeful reaction. Add an object insert only when the spoken line names that object and enough time remains to show it.` + (mode === 'town-rule'
    ? 'Visual mode: natural town mystery. Open wide, then alternate readable close reactions, medium action, and object inserts. Use cool soft light for a storm or mystery, longer holds for the personal truth and payoff.'
    : mode === 'deception'
      ? 'Visual mode: bright social comedy. Establish the rule wide, then use distinct prop evidence, expressive close reactions, and a clear reveal. Keep color bright and the main prop readable.'
      : 'Visual mode: two-choice challenge. Open with both labeled choices together, then use one wide establishing view per option, distinct action shots, close reactions, and a final payoff.')
  const prompt = `Invent a genuinely new English story from scratch for a family audience. Do not adapt, paraphrase, or continue an earlier story. The selected visual format is ${mode}; use its framing with a fresh plot and varied character goals, relationships, conflict, cause-and-effect, comedy, dialogue and payoff. Do not force the same rescue, secret, friendship, three-attempt, or object-centered premise. The story may center on a place, goal, misunderstanding, unusual event, or one useful prop. If a prop helps, choose one central object from: ${allowedItems.join(', ')}. Avoid recent central objects: ${recentItems.join(', ') || 'none'}. Do not replace ordinary nouns with the central object or turn every object into it. A bench remains a bench; a balloon remains a balloon. Do not introduce magical transformations of a second central object. Keep cause and effect physically clear and consistent across all beats. Do not mention a platform, game, brand, or real person. Family-safe, no injuries, gore or swearing. Every story must begin with the recurring narration hook "In this town,"; the phrase can recur, but the plot, events, characters' goals and ending must be new. Avoid exact title repeats and copied underlying plots. Recent titles: ${recentTitles.join(' | ') || 'none'}. Recent premises for comparison only: ${recentPremises.join(' || ') || 'none yet'}.\n${performanceGuidance}
  Follow one causal spine from opening to ending: establish one rule or problem; make every clue, prop, character choice and location change help resolve that same problem; reveal one understandable motive; visibly resolve the opening problem; finish with a short callback to the opening. Do not introduce an unrelated side quest, object problem, or new conflict in the final third. Each beat adds an event or changes the stakes; do not spend several beats on routine travel, repeated setup, or the same prop action. The three locations form one connected route. Beats 1-8 use location 1, 9-16 use location 2, and 17-24 use location 3. Beat 8 shows the exit route, beat 9 the arrival; beat 16 shows the next exit, beat 17 the arrival. Keep cast identity and prop color, size, owner and state consistent. The thing field stays empty unless one catalog prop is central to that beat; if present, it must be named in line and used in action. Catalog: ${SCENE_PROP_WORDS.join(", ")}. The first line begins "In this town," and establishes the premise in an outdoor wide shot.
Follow this visual direction while inventing new characters, dialogue, props, and events. Never reuse a sample's wording or scene sequence. ${visualBrief}
The top-level mode field must be exactly "${mode}". The cast keys are narrator, teacher, principal and friend. Keep identity and motives consistent. Locations, in order:
${placeList}
Return one JSON object with exactly these top-level fields: title, mode, item, keys, beats. Return exactly 24 beats in phase order. Each beat has phase, lineType, line, speaker, subject, action and thing. lineType is exactly narration or dialogue. subject is a cast key and the person visibly acting. For narration, speaker is narrator. For dialogue, speaker is the actual character and subject must equal speaker. line is read verbatim by TTS:
${phaseGuide}
Write 145-205 spoken words total. Keep most beats to 5-8 spoken words and no beat above 10 words; use the opening for a clear premise. Non-dialogue narration is the narrator telling the story; it may naturally describe a character action, but never address the animator or include camera directions. Narration beats use lineType narration, speaker narrator, no quotation marks, and natural storyteller prose (normally first-person); never begin with a cast name followed by that character physical action. Dialogue beats use lineType dialogue, speaker as the cast key, and only exact words inside straight double quotes; do not put a speaker label or X says/whispers in line. Include at least four dialogue beats with distinct motives, spaced across the story. Put all movement, expression and camera directions in action, never line. Every beat is a complete concise sentence and advances cause and effect. Do not repeat actions, truncate sentences, or describe events the selected place cannot show. Example narration: I followed muddy footprints into the greenhouse. Example dialogue: "Stay back; the floor is moving!" with speaker and subject friend and action friend points toward the shifting floor.` + (correction ? `\nPrevious draft failed validation: ${correction}. Preserve all 24 phase slots; rewrite only to meet every failed validation. Keep dialogue lines as complete quoted speech with a named non-narrator speaker. Make each action a concrete physical movement that is not the spoken sentence. Keep 5-8 spoken words per beat where possible, and stay under 210 words total. Return a complete new JSON object.` : '')
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
  const payload = {
    systemInstruction: { parts: [{ text: 'Return only one valid JSON object with the exact fields requested by the user prompt. Do not use markdown or add explanations.' }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.85, maxOutputTokens: 2800 },
  }
  const request = { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, signal: AbortSignal.timeout(600_000), body: JSON.stringify(payload) }
  let res
  let countedInputTokens = 0
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      countedInputTokens = await countGeminiInput(model, apiKey, payload)
      assertGeminiBudget('story generation', countedInputTokens, payload.generationConfig.maxOutputTokens)
      res = await fetch(url, request)
      if (res.ok || res.status < 500 || attempt === 4) break
      const waitMs = attempt * 10_000
      console.log(`Gemini HTTP ${res.status}; temporary service error, retrying in ${waitMs / 1000}s (${attempt}/3)...`)
      await new Promise((resolve) => setTimeout(resolve, waitMs))
    } catch (error) {
      if (error.retryable === false || tokenBudgetError(error)) throw error
      if (attempt === 4) throw error
      const waitMs = attempt * 10_000
      console.log(`Gemini request failed (${error.message}); retrying in ${waitMs / 1000}s (${attempt}/3)...`)
      await new Promise((resolve) => setTimeout(resolve, waitMs))
    }
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 500)
    const error = res.status === 401 || res.status === 403
      ? new Error(`Gemini rejected the API key or this project's API access (HTTP ${res.status}). Check the key and AI Studio quota/access.`)
      : res.status === 429
        ? new Error('Gemini free-tier request or token limit reached (HTTP 429). Check the model quota in Google AI Studio and try after it resets.')
        : new Error(`Gemini HTTP ${res.status}: ${detail}`)
    error.retryable = false
    throw error
  }
  const response = await res.json()
  recordGeminiUsage('story generation', model, response.usageMetadata, { inputTokens: countedInputTokens })
  const text = response.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('') || ''
  try {
    const data = JSON.parse(text)
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      data.mode = mode
      if (Array.isArray(data.beats) && data.beats.length === phaseOrder.length) {
        data.beats.forEach((beat, index) => { if (beat && typeof beat === 'object') beat.phase = phaseOrder[index] })
      }
    }
    return data
  } catch { throw new Error('Gemini returned invalid or incomplete JSON.') }
}

function buildStory(base, data, places) {
  const visualLearning = readJson(path.join(root, 'out', 'visual-guidance.json'), {})
  const preferredFrames = Array.isArray(visualLearning.preferredFrames) ? visualLearning.preferredFrames.filter((value) => frames.includes(value)) : []
  const preferredCameras = Array.isArray(visualLearning.preferredCameras) ? visualLearning.preferredCameras.filter((value) => ['front', 'left', 'right', 'profile-left', 'profile-right', 'low', 'wide', 'two'].includes(value)) : []
  const perPlace = Math.ceil(data.beats.length / 3)
  const spans = Array.from({ length: 3 }, (_, i) => [i * perPlace + 1, Math.min((i + 1) * perPlace, data.beats.length)])
  const dialogueVoices = { teacher: 'en-US-JennyNeural', principal: 'en-US-GuyNeural', friend: 'en-GB-MaisieNeural' }
  const recentShotFrames = []
  const beats = data.beats.map((b, i) => {
    const actor = castIds.includes(b.subject) ? b.subject : 'narrator'
    const dialogue = b.lineType === 'dialogue'
    const pi = Math.min(2, Math.floor(i / perPlace))
    const itemPattern = data.item === 'mouse' ? /\b(?:mouse|mice|rat)\b/i : new RegExp(`\\b${data.item}s?\\b`, 'i')
    const showItem = itemPattern.test(b.line) || itemPattern.test(b.action)
    const reaction = /laugh|react|stare|gasp|shock|surprise|cry/i.test(`${b.line} ${b.action}`)
    const reveal = /appear|poof|reveal|discover|find|giant|secret|truth/i.test(`${b.line} ${b.action}`)
    const placeStart = i === 0 || i === perPlace || i === perPlace * 2
    let frame = placeStart ? 'wide' : dialogue ? 'medium' : reaction ? 'medium' : b.thing && b.thing !== data.item ? 'medium' : preferredFrames.length && i % 3 !== 1 ? preferredFrames[i % preferredFrames.length] : reveal ? 'medium' : showItem ? 'medium' : 'wide'
    if (!placeStart && recentShotFrames.length >= 2 && recentShotFrames.slice(-2).every((value) => value === frame)) frame = ['medium', 'low', 'two', 'wide', 'face'].find((value) => !recentShotFrames.slice(-2).includes(value)) ?? 'medium'
    const who = [actor]
    const how = i === 0 ? 'establish' : i === data.beats.length - 1 ? 'payoff' : /surprise|discover|realiz|reveal/i.test(`${b.line} ${b.action}`) ? 'reveal' : /laugh|react|stare|gasp/i.test(`${b.line} ${b.action}`) ? 'reaction' : i % 6 === 0 ? 'result' : 'action'
    const sfx = /poof|appear|pop|vanish/i.test(`${b.line} ${b.action}`) ? 'pop' : /ring|ding|buzz|clang/i.test(`${b.line} ${b.action}`) ? 'ting' : /click|snap/i.test(`${b.line} ${b.action}`) ? 'click' : placeStart && i > 0 ? 'whoosh' : null
    const camera = preferredCameras.length && i % 4 === 2 ? preferredCameras[Math.floor(i / 4) % preferredCameras.length] : null
    const shot = { on: 0, frame, ...(camera ? { camera } : {}), who, subject: actor, does: b.action, ...(sfx ? { sfx } : {}) }
    if (showItem || b.thing === data.item) {
      const scale = /tiny|small|miniature/i.test(`${b.line} ${b.action}`) ? 0.45 : /giant|horse-sized|enormous|huge/i.test(`${b.line} ${b.action}`) ? 2.2 : 0.85
      const motion = /\b(toss|tosses|throw|throws|threw|launch|launches)\b/i.test(`${b.line} ${b.action}`)
      const handled = /\b(hold|holds|holding|carry|carries|carrying|grab|grabs|catch|catches|caught|pick up|picks up|lift|lifts)\b/i.test(`${b.line} ${b.action}`)
      const clockMotion = data.item === 'clock' && /\bbackward|counterclockwise|reverse|resets?|resetting\b/i.test(`${b.line} ${b.action}`)
      shot.has = [{ thing: data.item, owner: actor, hold: handled, ...(motion ? { from: actor, to: 'front', speed: 'throw', arc: 2 } : !handled ? { at: data.item === 'clock' ? 'wall' : 'front' } : {}), ...(clockMotion ? { from: /\breset/i.test(`${b.line} ${b.action}`) ? '11:55' : '12:00', to: /\breset/i.test(`${b.line} ${b.action}`) ? '12:00' : '11:00', direction: /\bbackward|counterclockwise|reverse/i.test(`${b.line} ${b.action}`) ? 'reverse' : 'forward', spin: 1.2 } : {}), size: scale }]
    }
    if (b.thing && b.thing !== data.item) shot.has = [...(shot.has ?? []), { thing: b.thing, owner: actor, hold: false, at: 'front', source: 'polyhaven' }]
    const words = String(b.line).match(/[a-z0-9']+/gi) ?? []
    const mentionAt = data.item === 'mouse' ? words.findIndex((word) => /^(mouse|mice|rat)$/i.test(word)) : words.findIndex((word) => new RegExp(`^${data.item}s?$`, 'i').test(word))
    const mention = mentionAt >= 0 ? words[mentionAt] : null
    const shots = [shot]
    if (showItem && mention && !dialogue) shots.push({ on: mention, frame: 'insert', who: ['thing'], subject: data.item, thing: data.item, owner: actor, does: `close insert of the ${data.item}` })
    recentShotFrames.push(...shots.map((planned) => planned.frame))
    return { line: b.line, lineType: b.lineType, speaker: b.speaker, ...(dialogue && dialogueVoices[b.speaker] ? { voice: dialogueVoices[b.speaker] } : {}), place: places[pi].name, scene: 'story', style: 'town', see: b.action, how: [how], shots }
  })
  return {
    ...base, fps: 60, title: data.title.trim(), mode: data.mode, kind: data.mode === 'choice' ? 'adventure' : 'town', genre: 'comedy', look: visualLearning.lookPreference === 'natural' ? 'natural' : visualLearning.lookPreference === 'bright' ? undefined : data.mode === 'town-rule' ? 'natural' : undefined, taste: { life: { people: 0, cars: 0 } }, format: 'vertical', seed: crypto.randomInt(1, 2 ** 31 - 1),
    voice: { provider: 'free', id: 'en-US-AnaNeural' },
    keys: [...new Set([data.item, ...(data.keys || []).map((x) => x.trim()).filter(Boolean)])].slice(0, 8),
    caption: { style: 'low', words: 3, keyColors: ['#ffffff'], y: 0.66 },
    places: places.map((p, i) => ({ ...p, lines: [`${spans[i][0]}-${spans[i][1]}`] })),
    make: { [data.item]: objects[data.item] },
    cast: [
      { name: 'narrator', preset: 'kid', role: 'kid', why: 'the kid telling this original short story' },
      { name: 'teacher', preset: 'teacher', role: 'worker', why: 'a local adult reacting to the story events' },
      { name: 'principal', preset: 'bald principal', role: 'boss', why: 'the town authority or challenge host' },
      { name: 'friend', preset: 'kid', role: 'kid', why: 'the narratorâ€™s friend who tests the school rule' },
    ], beats,
  }
}

const base = readJson(storyFile, null)
if (!base) throw new Error('story.json is missing or invalid.')
const ledger = readJson(historyFile, [])
const titles = [...ledger.map((x) => x.title), base.title].filter(Boolean).slice(-20)
const recentPremises = ledger.slice(-5).map((x) => x.premise).filter(Boolean)
const recentFingerprints = ledger.map((x) => x.fingerprint).filter(Boolean)
const recentItems = ledger.slice(-5).map((x) => x.item).filter((x) => Object.hasOwn(objects, x))
let allowedItems = Object.keys(objects).filter((item) => MARKET_STORY_ITEMS.has(item) && !recentItems.includes(item))
if (!allowedItems.length) {
  const leastRecent = [...MARKET_STORY_ITEMS].sort((a, b) => {
    const ai = ledger.map((x) => x.item).lastIndexOf(a)
    const bi = ledger.map((x) => x.item).lastIndexOf(b)
    return ai - bi
  })
  allowedItems = leastRecent.slice(0, 2)
  console.log(`No fresh market prop remains after the recent-item guard; rotating the least recently used props: ${allowedItems.join(', ')}.`)
}
const historyPath = process.env.FK_HISTORY || path.join(os.homedir(), 'roblox-shorts', 'history.json')
const recent = readJson(historyPath, [])
  const modes = ['town-rule', 'deception', 'choice']
const recentModes = ledger.slice(-2).map((x) => x.mode).filter(Boolean)
const mode = modes.find((x) => !recentModes.includes(x)) || modes[crypto.randomInt(modes.length)]
const places = chooseRooms(recent, mode)
console.log(`Gemini ${model}: generating a fresh English ${mode} story from the reference pack...`)
let result, problem
const phaseOrder = phaseOrders[mode][crypto.randomInt(phaseOrders[mode].length)]
for (let i = 1; i <= 5; i++) {
  try { result = await askGemini(places, mode, phaseOrder, titles, recentPremises, allowedItems, recentItems, problem); validate(result, titles, phaseOrder, recentFingerprints, allowedItems); break }
  catch (e) { if (e.retryable === false || tokenBudgetError(e)) throw e; problem = e.message; result = null; if (i < 5) console.log(`Story draft ${i} needs another pass: ${problem}`) }
}
if (!result) throw new Error(`Could not generate a fresh story after five attempts: ${problem}`)
const story = buildStory(base, result, places)
fs.mkdirSync(path.dirname(historyFile), { recursive: true })
fs.writeFileSync(storyFile, JSON.stringify(story, null, 2) + '\n', 'utf8')
ledger.push({ at: new Date().toISOString(), title: story.title, item: result.item, mode: result.mode, places: places.map((x) => x.build), premise: result.beats.map((b) => b.line).join(' '), fingerprint: storyFingerprint(result.beats) })
fs.writeFileSync(historyFile, JSON.stringify(ledger.slice(-30), null, 2) + '\n', 'utf8')
console.log(`New story: ${story.title} (${words(result.beats)} words, ${result.beats.length} beats, ${result.mode}, ${result.item}, seed ${story.seed}).`)
