import fs from 'node:fs'

const file = new URL('./story.json', import.meta.url)
const story = JSON.parse(fs.readFileSync(file, 'utf8'))

for (const [i, beat] of story.beats.entries()) {
  for (const shot of beat.shots ?? []) {
    for (const item of shot.has ?? []) {
      if (item.thing === 'flashlight') {
        delete item.hold
        item.size = 1.2
        item.at = 'front'
      }
      if (item.thing === 'fireflies') {
        item.hold = 'up'
        item.size = 1.4
      }
      if (item.thing === 'bus') item.at = [10, 12]
      if (item.thing === 'maze') { item.at = 'front'; item.hold = 'up'; item.size = 1.4 }
    }
    if (i === 31 && shot.frame !== 'wide') shot.frame = 'wide'
    if (i === 32 && shot.frame === 'wide') shot.frame = 'medium'
    if (i === 34 && shot.frame !== 'wide') shot.frame = 'wide'
    if (i === 35 && shot.frame !== 'wide') shot.frame = 'wide'
    if (i === 32 && shot.who?.includes('narrator')) shot.frame = 'medium'
  }
}

fs.writeFileSync(file, JSON.stringify(story, null, 2) + '\n', 'utf8')
