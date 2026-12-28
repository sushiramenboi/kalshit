import { color, money, move, signed } from './display.js'
import { ranges, timeline, followMarket, priceHistory } from './kalshi.js'
import { trackStructure } from './structure-feed.js'
import { structureLines, structureMarks } from './structure-chart.js'

const clock = ms => new Date(ms).toISOString().slice(11, 19)
const windows = Object.keys(ranges)
const amber = text => color('38;5;214', text)
const dots = [[1, 2, 4, 64], [8, 16, 32, 128]]
const isStale = (latest, status, now) => !latest || Boolean(status) || now - latest.time >= 10000

function priceStep(span, height) {
  const needed = Math.max(1, span / (height - 3) / 100)
  const base = 10 ** Math.floor(Math.log10(needed))
  return 100 * base * [1, 2, 5, 10].find(n => n * base >= needed)
}

// Braille cells provide two horizontal and four vertical dots per character.
// The time axis always spans the selected interval, including unobserved time.
export function priceChart(points, range, now, target, width, height, structure) {
  const span = ranges[range]
  const start = now - span
  const data = points.filter(t => start <= t.time && t.time <= now)
  if (!data.length) return ['Waiting for current prices…']
  const values = data.map(t => t.cents)
  if (range !== 'live' && target) values.push(target)
  const high = Math.max(...values), low = Math.min(...values)
  const step = priceStep(high - low, height)
  const top = Math.round(((high + low) / step + height - 1) / 2) * step
  const cols = width - 13
  const grid = Array.from({ length: height }, () => new Uint8Array(cols))
  const dot = (x, y) => { grid[y >> 2][x >> 1] |= dots[x % 2][y % 4] }
  let x, y, last
  for (const point of data) {
    const nx = Math.round((point.time - start) / span * (cols * 2 - 1))
    const ny = Math.round((top - point.cents) / step * 4) + 2
    const maxGap = last?.candle ? 61000 : Math.max(8000, span / 250)
    if (last && !point.gap && point.time - last.time <= maxGap) {
      const count = Math.max(nx - x, Math.abs(ny - y))
      for (let i = 1; i < count; i++) {
        dot(Math.round(x + (nx - x) * i / count), Math.round(y + (ny - y) * i / count))
      }
    }
    dot(nx, ny)
    x = nx
    y = ny
    last = point
  }

  const targetRow = target ? Math.round((top - target) / step) : null
  const marks = structure && structureMarks(structure, grid, { start, now, top, step, targetRow })
  const lines = []
  for (let r = 0; r < height; r++) {
    const price = top - r * step
    const onTarget = r === targetRow
    const trace = range === 'live' ? amber : text => move(price - (target ?? price), text)
    let row = ''
    for (let c = 0; c < cols; c++) {
      const bits = grid[r][c]
      if (r === (y >> 2) && c === (x >> 1)) row += trace('●')
      else if (bits) row += trace(String.fromCodePoint(0x2800 + bits))
      else if (onTarget) row += color(96, '┄')
      else if (marks?.[r]?.[c]) row += marks[r][c]
      else if (r === (y >> 2) && c % 2 === 0) row += color(90, '·')
      else row += ' '
    }
    let label = money(price).padStart(12)
    if (onTarget) label = color(96, '      TARGET')
    if (target && r === 0 && targetRow < 0) label = color(96, '    ↑ TARGET')
    if (target && r === height - 1 && targetRow >= height) label = color(96, '    ↓ TARGET')
    lines.push(row + ' ' + label)
  }
  const mid = clock(now - span / 2)
  const left = clock(start) + mid.padStart(Math.floor(cols / 2) - 4)
  lines.push(color(90, left + clock(now).padStart(cols - left.length) + '          UTC'))
  return lines
}

export function marketFrame({ market, latest, points, range, brti, status, structure }, now, width, height) {
  const active = market && market.open <= now && now < market.close
  const remain = active ? Math.ceil((market.close - now) / 1000) : 0
  const countdown = active ? new Date(remain * 1000).toISOString().slice(14, 19) : '—'
  const target = active ? market.target : null
  const source = brti ? 'BRTI' : 'Coinbase'
  const stale = latest && isStale(latest, status, now)
  const priceLabel = (stale ? 'LAST' : 'NOW') + ' · ' + source
  const tight = structure && height < 21
  const header = [
    color(1, 'BTC 15 MIN') + '   Kalshi   ' + color(96, range.toUpperCase()) +
      (active ? ('Closes ' + clock(market.close) + ' UTC').padStart(width - 22 - range.length) : ''),
    ...(structure ? [] : ['']),
    color(90, 'TO BEAT'.padEnd(17) + priceLabel.padEnd(22) + 'TIME LEFT'),
    color(1, (target ? money(target) : 'Pending').padEnd(17)) +
      color(1, (latest ? money(latest.cents) : '—').padEnd(22)) + amber(countdown),
  ]
  if (target && latest) {
    const diff = latest.cents - target
    const pct = (100 * diff / target).toFixed(3)
    header.push(move(diff, `${signed(diff)} (${diff > 0 ? '+' : ''}${pct}%)`) + ' vs target')
  } else header.push(target ? 'Waiting for prices…' : 'Waiting for the next Kalshi target…')
  if (!tight) header.push('')
  const footer = tight ? [] : ['']
  if (structure) {
    footer.push(...structureLines(structure, now, stale))
    if (!tight) footer.push('')
  }
  if (status) footer.push(color(93, status))
  else if (latest) {
    const delay = latest.delay == null ? 'Snapshot' : latest.delay < 0 ? 'Clock skew' : latest.delay + ' ms delay'
    const freshness = stale ? Math.floor((now - latest.time) / 1000) + 's ago' : delay
    footer.push(source + '   ' + clock(latest.time) + ' UTC   ' + freshness)
  }
  footer.push(brti ? 'BRTI index   ·   Settlement uses the final 60s average' :
    'Coinbase spot   ·   Kalshi settles on the BRTI average')
  footer.push(windows.map((name, i) => color(name === range ? 96 : 90,
    `${i + 1} ${name.toUpperCase()}`)).join('   ') + (structure ? '   ·   O zone   Q quit' : '    ·    Ctrl+C quit'))
  // Reserve a row for the time axis and one to avoid terminal scrolling.
  const chartHeight = Math.min(24, height - header.length - footer.length - 2)
  return [...header, ...priceChart(points, range, now, target, width, chartHeight, structure), ...footer]
}

export function marketDashboard(out, { range, brti, structure }, input, quit) {
  const series = new Map(windows.map(name => [name, timeline(name)]))
  const state = { range, brti, status: 'Connecting…' }
  const controller = new AbortController()
  const { signal } = controller
  const tracker = structure ? trackStructure(signal, refresh) : null
  let selected
  let timer, painted = -Infinity
  function draw() {
    timer = undefined
    painted = performance.now()
    state.points = series.get(state.range).points
    const now = Date.now()
    if (tracker) {
      const view = tracker.view(isStale(state.latest, state.status, now), now)
      view.index = Math.max(0, view.active.findIndex(zone => zone.time === selected))
      state.structure = view
    }
    const frame = out.columns < 60 || out.rows < 18
      ? ['Resize to 60 × 18 to resume the chart']
      : marketFrame(state, now, Math.min(170, out.columns - 4), out.rows)
    out.write('\x1b[H  ' + frame.join('\x1b[K\n  ') + '\x1b[J')
  }
  function refresh() {
    if (timer || signal.aborted) return
    const wait = 17 - (performance.now() - painted)
    if (wait <= 0) draw()
    else timer = setTimeout(draw, Math.ceil(wait))
  }
  out.write('\x1b[?1049h\x1b[?25l')
  draw()
  const clockTimer = setInterval(refresh, 1000)
  out.on('resize', refresh)
  function keypress(data) {
    const key = data.toString()
    if (['\x03', '\x04', 'q', 'Q'].includes(key)) return quit()
    if (/^[1-4]$/.test(key)) {
      state.range = windows[Number(key) - 1]
      refresh()
    }
    if (key.toLowerCase() === 'o' && state.structure?.active.length) {
      const { active, index } = state.structure
      selected = active[(index + 1) % active.length].time
      refresh()
    }
  }
  if (input.isTTY) {
    input.setRawMode(true)
    input.on('data', keypress)
  }
  followMarket(market => { state.market = market; refresh() }, signal)
  if (!brti) {
    priceHistory('1h', signal, undefined, tracker?.history).then(history => {
      if (signal.aborted) return
      for (const chart of series.values()) chart.seed(history)
      refresh()
    })
  }
  return {
    trade(tick) {
      state.latest = tick
      state.status = ''
      tracker?.trade(tick)
      for (const chart of series.values()) chart.add(tick)
      refresh()
    },
    status(text) {
      state.status = text
      refresh()
    },
    heartbeat() {},
    close() {
      controller.abort()
      clearInterval(clockTimer)
      clearTimeout(timer)
      out.off('resize', refresh)
      if (input.isTTY) {
        input.off('data', keypress)
        input.setRawMode(false)
        input.pause()
      }
      out.write('\x1b[?25h\x1b[?1049l')
    },
  }
}
