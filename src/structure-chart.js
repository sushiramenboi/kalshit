import { color, money, move } from './display.js'
import { minute } from './structure.js'

const arrow = direction => direction > 0 ? '↑' : '↓'
const label = text => color(90, text.padEnd(9))
const swing = point => point ? money(point.price) + (point.broken ? ' ×' : '') : '—'
const describe = event => move(event.direction, event.direction > 0 ? '↑ BULLISH' : '↓ BEARISH') +
  '  ' + money(event.level)

export function structureLines(state, now, stale) {
  if (state.message) return [label('1m MSB') + color(93, state.message), '', '', '']
  const { events, live, reverted, high, low, active, index = 0 } = state
  const last = events[0]
  const remaining = Math.ceil((minute - now % minute) / 1000)
  const confirmed = last ? describe(last) + '  CONFIRMED ' +
    new Date(last.time).toISOString().slice(11, 16) + ' UTC' : 'No confirmed break in history'
  let preview = 'Watching'
  if (live) preview = describe(live) + '  z ' + live.z.toFixed(2)
  else if (reverted) preview = 'Reverted ' + arrow(reverted.direction) + ' ' + money(reverted.level)
  preview += '  ·  ' + remaining + 's left'
  if (state.closing) preview = 'Waiting for next minute’s first trade…'
  if (stale) preview = 'Paused · waiting for fresh trades'
  const lines = [
    label('1m MSB') + confirmed,
    (live && !stale ? color(93, 'LIVE     ') : label('LIVE')) + preview,
    label('SWINGS') + 'High ' + swing(high) + '   Low ' + swing(low),
  ]
  const zone = active[index]
  if (!zone) lines.push(label('OB') + 'No active order blocks')
  else {
    const { direction, block } = zone
    const score = block.score == null ? '—' : Math.round(block.score) + '/100'
    lines.push(label('OB ' + (index + 1) + '/' + active.length) +
      move(direction, arrow(direction) + ' ' + money(block.low) + '–' + money(block.high)) +
      '  Score ' + (block.score > 80 ? color(1, score) : score))
  }
  return lines
}

// Draw only in blank cells. Preserve the price dots, target, and the user's
// viewport even if a confirmed level or the selected block is off screen.
export function structureMarks(state, grid, { start, now, top, step, targetRow }) {
  const marks = []
  if (state.message) return marks
  const cols = grid[0].length
  const x = time => Math.round(Math.max(0, Math.min(1, (time - start) / (now - start))) * (cols - 1))
  const y = price => Math.round((top - price) / step)
  const zone = state.active[state.index ?? 0]
  if (zone) {
    const { block, direction } = zone
    const left = x(block.start)
    const shade = color(direction > 0 ? '38;5;29' : '38;5;131', '░')
    for (let r = Math.max(0, y(block.high)); r <= Math.min(grid.length - 1, y(block.low)); r++) {
      marks[r] = []
      for (let c = left; c < cols; c += 2) marks[r][c] = shade
    }
  }
  function line(event, pending) {
    const r = y(event.level)
    if (!grid[r] || r === targetRow || event.time < start || event.from > now) return
    const left = x(event.from), right = x(event.time)
    const text = arrow(event.direction) + (pending ? 'LIVE' : 'MSB')
    const row = marks[r] ??= []
    let clear = 0, best, distance = Infinity
    for (let c = left; c <= right; c++) {
      row[c] = move(event.direction, pending ? '┈' : '─')
      clear = grid[r][c] ? 0 : clear + 1
      const d = Math.abs(2 * c - text.length + 1 - left - right)
      if (clear >= text.length && d < distance) {
        distance = d
        best = c - text.length + 1
      }
    }
    if (best != null) {
      for (let i = 0; i < text.length; i++) row[best + i] = move(event.direction, text[i])
    }
  }
  for (let i = state.events.length - 1; i >= 0; i--) line(state.events[i], false)
  if (state.live) line(state.live, true)
  return marks
}
