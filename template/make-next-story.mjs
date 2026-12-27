import fs from 'node:fs'

const rows = [
  ['Our school bell rings whenever someone lies.', 'the classroom', ['narrator', 'teacher', 'friend'], 'teacher', 'wide', 'The teacher holds up the little bell as a student fibs.', 'establish', 'ting', true],
  ['On the first day, the teacher asked about my homework.', 'the classroom', ['narrator', 'teacher'], 'teacher', 'medium', 'The teacher leans over the narrator’s desk to ask about homework.', 'action'],
  ['“I did it,” I said.', 'the classroom', ['narrator', 'teacher'], 'narrator', 'face', 'The narrator answers with a nervous smile.', 'action', null, true],
  ['DING! My notebook was completely blank.', 'the classroom', ['narrator', 'teacher'], 'narrator', 'low', 'The bell rings above the blank notebook.', 'reveal', 'ting', true],
  ['“Math is super easy,” I said.', 'the classroom', ['narrator', 'teacher'], 'narrator', 'medium', 'The narrator points at an unfinished math page.', 'action', null, true],
  ['DING! The principal appeared in the doorway.', 'the classroom', ['narrator', 'principal'], 'principal', 'low', 'The principal appears in the doorway as the bell rings.', 'reveal', 'ting', true],
  ['“I’m not scared of him at all.”', 'the classroom', ['narrator', 'principal'], 'narrator', 'face', 'The narrator stares up at the principal and tries to look brave.', 'action', null, true],
  ['DING DING! The whole class turned to look at me.', 'the classroom', ['narrator', 'teacher', 'principal'], 'narrator', 'medium', 'The class turns toward the narrator as the bell rings twice.', 'reaction', 'ting', true],
  ['I sank behind my desk.', 'the classroom', ['narrator'], 'narrator', 'low', 'The narrator ducks behind the desk.', 'reaction'],
  ['The principal brought a ladder to take down the bell.', 'the classroom', ['principal', 'teacher'], 'principal', 'wide', 'The principal sets a ladder under the bell.', 'action', null, true],
  ['“I’ll test it myself first,” he said.', 'the classroom', ['principal', 'teacher'], 'principal', 'medium', 'The principal steps up and examines the bell.', 'action', null, true],
  ['“This sound doesn’t bother me at all.”', 'the classroom', ['principal', 'teacher'], 'principal', 'face', 'The principal covers one ear while insisting the sound is fine.', 'action', null, true],
  ['DING! The principal covered his ears.', 'the classroom', ['principal', 'teacher'], 'principal', 'face', 'The bell rings and the principal clamps both hands over his ears.', 'reaction', 'ting', true],
  ['“Okay, it does.” Silence.', 'the classroom', ['principal', 'teacher'], 'principal', 'medium', 'The principal lowers his hands and admits the truth.', 'reaction', null, true],
  ['“I hate this bell,” he said.', 'the classroom', ['principal', 'teacher'], 'principal', 'face', 'The principal scowls at the bell.', 'action', null, true],
  ['DING! “Actually, I kind of like it.”', 'the classroom', ['principal', 'teacher'], 'principal', 'medium', 'The bell rings, then the principal softens and admits he likes it a little.', 'reaction', 'ting', true],
  ['At lunch, the class started testing it.', 'the cafeteria', ['narrator', 'teacher', 'friend'], 'friend', 'wide', 'Students gather around the lunch table for a test.', 'establish', null, true],
  ['“This soup is amazing,” I said.', 'the cafeteria', ['narrator', 'friend'], 'narrator', 'medium', 'The narrator lifts a spoonful of soup with a doubtful face.', 'action', null, true],
  ['DING! Every spoon froze in midair.', 'the cafeteria', ['narrator', 'friend'], 'friend', 'face', 'The bell rings as the students freeze with spoons in midair.', 'result', 'ting', true],
  ['“I didn’t take your fries,” my friend said.', 'the cafeteria', ['friend', 'narrator'], 'friend', 'medium', 'The friend hides a french fry behind their back.', 'action', null, true],
  ['DING! A french fry fell out of their pocket.', 'the cafeteria', ['friend', 'narrator'], 'friend', 'low', 'A french fry drops from the friend’s pocket as the bell rings.', 'result', 'ting', true],
  ['“My backpack is light,” said the biggest kid.', 'the cafeteria', ['friend', 'narrator'], 'friend', 'two', 'A big student strains to lift a stuffed backpack.', 'action', null, true],
  ['THREE DINGS! Their knees buckled.', 'the cafeteria', ['friend', 'narrator'], 'friend', 'medium', 'Three bell rings make the student sink under the heavy bag.', 'result', 'ting', true],
  ['“I’m going to bed early tonight!” someone shouted.', 'the cafeteria', ['narrator', 'friend'], 'friend', 'medium', 'A student shouts across the cafeteria while friends look on.', 'action', null, true],
  ['DING! Everyone burst out laughing.', 'the cafeteria', ['narrator', 'friend', 'teacher'], 'friend', 'wide', 'The bell rings and the lunch table erupts in laughter.', 'reaction', 'ting', true],
  ['The bell started ringing like a siren in the hallway.', 'the hallway', ['narrator', 'teacher', 'principal', 'friend'], 'teacher', 'wide', 'Students stream through the school corridor as the bell keeps ringing.', 'establish', 'whoosh', true],
  ['The principal tried to cover the bell with his hands.', 'the hallway', ['principal'], 'principal', 'medium', 'The principal cups both hands around the bell to muffle it.', 'action', 'click', true],
  ['It rang again. It ran on honesty.', 'the hallway', ['principal', 'narrator'], 'principal', 'low', 'The bell rings again while the unplugged cord dangles.', 'reveal', 'ting', true],
  ['“Everyone, tell the truth from now on,” the teacher said.', 'the hallway', ['teacher', 'narrator', 'friend'], 'teacher', 'two', 'The teacher addresses the whole class.', 'action', null, true],
  ['“We’re hungry. We’re scared of the test. We didn’t do our homework.”', 'the hallway', ['narrator', 'teacher', 'friend'], 'narrator', 'wide', 'Students admit the truth together and lower their shoulders.', 'whole', null, true],
  ['For the first time, the whole school went quiet.', 'the hallway', ['narrator', 'teacher', 'principal', 'friend'], 'narrator', 'wide', 'The whole school stands quietly beneath the silent bell.', 'empty', null, true],
  ['The principal smiled: “I haven’t heard a single lie today.”', 'the hallway', ['principal', 'narrator'], 'principal', 'medium', 'The principal smiles and addresses the quiet students.', 'action', null, true],
  ['DING! Everyone turned toward him.', 'the hallway', ['principal', 'narrator', 'teacher', 'friend'], 'principal', 'medium', 'The bell rings and every student turns toward the principal.', 'reaction', 'ting', true],
  ['The principal shrugged. “I guess I missed that bell.”', 'the hallway', ['principal', 'narrator'], 'principal', 'face', 'The principal shrugs and admits he missed the bell.', 'payoff', null, true],
  ['Silence. This time, it was true.', 'the hallway', ['principal', 'narrator'], 'principal', 'face', 'The bell stays quiet as the principal gives a small honest smile.', 'reaction'],
]

const places = [
  { name: 'the classroom', lines: ['1-16'], build: 'room:classroom' },
  { name: 'the cafeteria', lines: ['17-25'], build: 'room:diner' },
  { name: 'the hallway', lines: ['26-35'], build: 'room:hallway' },
]
const faces = {
  1: { teacher: 'happy', friend: 'smirk' }, 3: { narrator: 'smirk' }, 4: { narrator: 'scared' },
  6: { principal: 'mad' }, 7: { narrator: 'scared' }, 8: { narrator: 'shock' }, 9: { narrator: 'scared' },
  12: { principal: 'smirk' }, 13: { principal: 'shock' }, 14: { principal: 'happy' }, 15: { principal: 'angry' },
  16: { principal: 'happy' }, 18: { narrator: 'worried' }, 19: { friend: 'shock' }, 21: { friend: 'scared' },
  23: { friend: 'worried' }, 25: { friend: 'happy' }, 31: { principal: 'happy' }, 34: { principal: 'smirk' },
  35: { principal: 'happy' },
}
const makeShot = (row, i) => {
  const [line, place, who, subject, frame, does, how, sfx, hasBell] = row
  const owner = subject
  const visible = [...new Set(who ?? [])]
  const shot = { on: 0, frame, who: visible, subject, face: faces[i + 1], does,
    ...(hasBell ? { has: [{ thing: 'bell', owner, hold: true, size: 0.85 }] } : {}), ...(sfx ? { sfx } : {}) }
  const principalHere = visible.includes('principal')
  return { line, place, scene: 'story', style: 'town', see: does, how: [how],
    ...(principalHere ? { blocking: { principal: { at: [0, 0], facing: 'camera' } } } : {}), shots: [shot] }
}
const story = {
  title: 'Our School Bell Catches Every LIE',
  kind: 'school', genre: 'comedy', format: 'vertical', fps: 30,
  seed: 7319, taste: 'mice-reference',
  voice: { provider: 'vaaya', id: 'am_adam' },
  music: 'audio/bg.mp3', musicVolume: 0.12,
  sound: { bed: 'none', music: -14 },
  keys: ['bell', 'lie', 'DING', 'homework', 'principal', 'soup', 'fries', 'three', 'test', 'silence'],
  cast: [
    { name: 'narrator', preset: 'kid', role: 'kid', why: 'the student whose little lies keep ringing the bell' },
    { name: 'teacher', preset: 'teacher', role: 'worker', why: 'the teacher who tests the strange school bell' },
    { name: 'principal', preset: 'bald principal', role: 'boss', why: 'the principal who secretly likes the school bell' },
    { name: 'friend', preset: 'kid', role: 'kid', why: 'the classmate whose lunch lies ring the bell too' },
  ],
  places,
  make: {
    bell: [
      { shape: 'cone', color: '#e7b94f', size: 0.85, at: [0, 0.25, 0], turn: [180, 0, 0] },
      { shape: 'stick', color: '#8c6a34', size: 0.45, at: [0, 0.8, 0] },
      { shape: 'ball', color: '#fff1ad', size: 0.14, at: [0, -0.1, 0.15] },
    ],
  },
  beats: rows.map((row, i) => ({ ...makeShot(row, i), style: 'town' })),
}
fs.writeFileSync(new URL('./story.json', import.meta.url), JSON.stringify(story, null, 2) + '\n', 'utf8')
console.log(`Wrote ${story.beats.length} beats, ${story.beats.reduce((n, b) => n + b.line.split(/\s+/).length, 0)} words.`)
