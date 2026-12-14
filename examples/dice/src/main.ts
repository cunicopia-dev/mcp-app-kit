/// <reference path="../../../types/mcp-app.d.ts" />
import './style.css'

type Roll = { sides: number; rolls: number[]; total: number }

const root = document.getElementById('app')!
let roll: Roll | null = null

function draw(note = '') {
  if (!roll) {
    root.replaceChildren(McpApp.el('p', { class: 'mute', text: note || 'Waiting for a roll…' }))
    return
  }
  const r = roll
  root.replaceChildren(
    McpApp.el('p', { class: 'total', text: String(r.total) }),
    McpApp.el('div', { class: 'dice' }, r.rolls.map((n) => McpApp.el('span', { class: 'die', text: String(n), title: `d${r.sides}` }))),
    McpApp.el('div', { class: 'row' }, [
      McpApp.el('button', { class: 'primary', text: 'Roll again', onclick: reroll }),
      McpApp.el('button', { text: 'Tell Claude', onclick: () => McpApp.tell(`The user is looking at a roll of ${r.total} (${r.rolls.join(", ")}).`) }),
      McpApp.el('span', { class: 'mute', text: note }),
    ]),
  )
}

async function reroll() {
  if (!roll) return
  try {
    roll = await McpApp.json<Roll>('reroll', { sides: roll.sides, count: roll.rolls.length }, { timeoutMs: 10000 })
    draw()
  } catch (e: any) {
    draw(`Couldn't roll (${e.code}): ${e.message}`)
  }
}

McpApp.init('dice', {
  // The host sends the result of the roll_dice call that opened this app.
  result: (r) => { roll = McpApp.data<Roll>(r); draw() },
}).then(() => draw())
