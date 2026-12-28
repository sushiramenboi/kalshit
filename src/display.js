const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const wholeDollars = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 0,
})
export const money = cents => dollars.format(cents / 100)
export const signed = cents => cents === null ? '—' : (cents > 0 ? '+' : '') + money(cents)
const iso = ms => new Date(ms).toISOString()
const time = ms => iso(ms).slice(11, 23)
const lag = ms => ms < 0 ? 'clock skew' : ms + ' ms'
export const color = (code, text) => process.env.NO_COLOR ? text : `\x1b[${code}m${text}\x1b[0m`
export const move = (cents, text) => color(cents > 0 ? 92 : cents < 0 ? 91 : 37, text)
const tradeCount = n => `${n} ${n === 1 ? 'trade' : 'trades'}`
const historySize = 160
const frameMs = 17

export function formatLine(tick, json) {
  if (json) {
    return JSON.stringify({
      exchange: 'coinbase', product: 'BTC-USD', trade_id: tick.id,
      time: tick.timestamp, received_at: iso(tick.received), delay_ms: tick.delay,
      price: tick.cents / 100, change_usd: tick.change === null ? null : tick.change / 100,
      gap: tick.gap,
    })
  }
  return [iso(tick.time), 'BTC/USD', money(tick.cents).padStart(12),
    signed(tick.change).padStart(10), lag(tick.delay).padStart(9)].join('  ')
}

// Keep one dollar per row. Center the newest consecutive trades that fit.
function dollarScale(ticks, height) {
  const prices = ticks.map(tick => Math.round(tick.cents / 100))
  let low = prices.at(-1), high = low
  for (let i = prices.length - 2; i >= 0; i--) {
    const price = prices[i]
    if (price - low >= height || high - price >= height) break
    low = Math.min(low, price)
    high = Math.max(high, price)
  }
  const top = Math.max(height - 1, Math.floor((low + high + height) / 2))
  return { top, rows: prices.map(price => top - price) }
}

function sparkline(ticks) {
  const { rows } = dollarScale(ticks, 8)
  return rows.map(r => r < 0 ? '↑' : r > 7 ? '↓' : '█▇▆▅▄▃▂▁'[r]).join('')
}

// Each column belongs to one trade. A vertical step joins consecutive prices.
function tickChart(ticks, width, height) {
  const plotWidth = width - 15  // dollar scale, axis and endpoint
  const visible = ticks.slice(-plotWidth)
  const { top, rows } = dollarScale(visible, height)

  const grid = Array.from({ length: height }, () => Array(plotWidth).fill(' '))
  for (let i = 0; i < rows.length; i++) {
    const x = plotWidth - rows.length + i
    const y = rows[i]
    const prev = rows[i - 1] ?? y
    const up = prev > y
    if (prev !== y && grid[prev]) grid[prev][x] = move(prev - y, up ? '╯' : '╮')
    // Clip large jumps to the terminal and flag prices outside the window.
    const start = Math.max(0, Math.min(prev, y) + 1)
    const end = Math.min(height, Math.max(prev, y))
    for (let r = start; r < end; r++) {
      grid[r][x] = move(prev - y, '│')
    }
    if (y < 0) grid[0][x] = color(93, '↑')
    else if (y >= height) grid[height - 1][x] = color(93, '↓')
    else grid[y][x] = prev === y ? '─' : move(prev - y, up ? '╭' : '╰')
  }

  const title = 'TICK CHART   ' + tradeCount(visible.length)
  const range = time(visible[0].time) + ' → ' + time(visible.at(-1).time) + ' UTC'
  const lines = [color(1, title) + range.padStart(width - title.length)]
  for (let r = 0; r < height; r++) {
    const label = wholeDollars.format(top - r).padStart(12) + ' ┤'
    lines.push(label + grid[r].join('') + (r === rows.at(-1) ? color(96, '●') : ''))
  }
  return lines
}

export function dashboard(out, { compact = false } = {}) {
  const changes = []
  const ticks = []
  let frame, lastPaint = -Infinity
  let latest, start
  let low = Infinity, high = -Infinity, trades = 0, skipped = 0
  let status = 'Connecting…'

  function draw() {
    clearTimeout(frame)
    frame = undefined
    lastPaint = performance.now()
    const width = Math.min(out.columns - 4, historySize + 15)
    const lines = [color(1, 'BTC/USD') + '   Coinbase   ' +
      (status ? color(93, status) : color(92, '● LIVE'))]

    if (latest) {
      const net = latest.cents - start
      const age = Math.floor((Date.now() - latest.received) / 1000)
      const delay = latest.snapshot ? 'snapshot' : 'Delay ' + lag(latest.delay)
      lines.push(
        color(1, money(latest.cents)) + '   ' + move(net, signed(net)) + ' since start',
        time(latest.time) + ' UTC   ' + delay + (age > 0 ? `   received ${age}s ago` : ''),
        `Low ${money(low)}   High ${money(high)}   ${tradeCount(trades)}`, '')
      if (ticks.length && !compact && out.rows >= 18 && width >= 56) {
        const height = Math.min(20, Math.floor((out.rows - 8) / 2))
        lines.push(...tickChart(ticks, width, height))
      } else if (ticks.length) {
        lines.push(color(96, sparkline(ticks.slice(-Math.min(width, 72)))))
      }
      lines.push('', color(90, 'CHANGES UTC          PRICE         MOVE      DELAY'))
      for (const tick of changes) {
        lines.push(time(tick.time) + money(tick.cents).padStart(14) +
          move(tick.change, signed(tick.change).padStart(13)) + lag(tick.delay).padStart(11))
      }
    }

    const footer = skipped ? color(93, `${skipped} skipped trade IDs   ·   Ctrl+C quit`) : 'Ctrl+C quit'
    lines.splice(Math.max(1, out.rows - 3))
    lines.push('', footer)
    out.write('\x1b[H  ' + lines.join('\x1b[K\n  ') + '\x1b[J')
  }

  // Paint immediately after idle periods. During a burst, only the screen
  // refresh is deferred. Every trade has already updated the graph and stats.
  function requestDraw() {
    if (frame) return
    const wait = frameMs - (performance.now() - lastPaint)
    if (wait <= 0) draw()
    else frame = setTimeout(draw, Math.ceil(wait))
  }

  out.write('\x1b[?1049h\x1b[?25l')
  out.on?.('resize', requestDraw)
  draw()
  return {
    close() {
      clearTimeout(frame)
      out.off?.('resize', requestDraw)
      out.write('\x1b[?25h\x1b[?1049l')
    },
    status(text) {
      status = text
      draw()
    },
    heartbeat(now) {
      if (status) status = 'Waiting for live trades'
      if (!latest || now - latest.received >= 1000) requestDraw()
    },
    trade(tick) {
      latest = tick
      status = tick.snapshot ? 'Waiting for live trades' : ''
      start ??= tick.cents
      low = Math.min(low, tick.cents)
      high = Math.max(high, tick.cents)
      skipped += tick.gap
      // Don't connect points across a missing trade or a fresh snapshot.
      if (tick.gap || tick.snapshot) ticks.length = 0
      if (!tick.snapshot) {
        trades++
        ticks.push(tick)
        if (ticks.length > historySize) ticks.shift()
      }
      if (tick.change) {
        changes.unshift(tick)
        if (changes.length > 8) changes.pop()
      }
      requestDraw()
    },
  }
}
