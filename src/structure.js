// One-minute adaptation of LuxAlgo's Market Structure Break & OB Probability
// Toolkit, © LuxAlgo, CC BY-NC-SA 4.0. See README for source and changes.
export const minute = 60_000
const radius = 7
const momentumLength = 50
const volumeLength = 100

// A swing needs seven bars on each side. The most recent equal extreme wins.
function pivot(bars, bar, side) {
  const i = bars.length - radius
  if (i < radius) return
  const key = side > 0 ? 'high' : 'low'
  const price = bars[i][key]
  if (side * (bar[key] - price) >= 0) return
  for (let j = i - radius; j < bars.length; j++) {
    const delta = side * (bars[j][key] - price)
    if (delta > 0 || (j > i && delta === 0)) return
  }
  return { price, time: bars[i].time }
}

// Include the developing close in the population of 50 close-to-close moves.
// Only run this calculation if price has actually crossed a swing.
function momentum(bars, close) {
  const change = close - bars.at(-1).close
  let sum = change, squares = change * change
  for (let i = bars.length - 1; i > bars.length - momentumLength; i--) {
    const delta = bars[i].close - bars[i - 1].close
    sum += delta
    squares += delta * delta
  }
  const mean = sum / momentumLength
  const variance = squares / momentumLength - mean * mean
  return variance > 0 ? (change - mean) / Math.sqrt(variance) : 0
}

function orderBlock(bars, bar, direction, z) {
  let origin = bar
  for (let i = bars.length - 1; i >= bars.length - 10; i--) {
    if (direction * (bars[i].close - bars[i].open) < 0) {
      origin = bars[i]
      break
    }
  }
  let score = null
  if (bars.length === volumeLength && bar.volume != null && bars.every(b => b.volume != null)) {
    const percentile = bars.filter(b => b.volume <= bar.volume).length * 100 / volumeLength
    score = Math.min(100, 20 * Math.abs(z) + percentile / 2)
  }
  return { start: origin.time, low: origin.low, high: origin.high, score }
}

export function marketStructure() {
  const bars = [], events = []
  let high, low

  function crossing(bar) {
    if (bars.length < momentumLength) return
    const previous = bars.at(-1).close
    const up = high && !high.broken && previous <= high.price && bar.close > high.price
    const down = low && !low.broken && previous >= low.price && bar.close < low.price
    if (!up && !down) return
    const direction = up ? 1 : -1
    const z = momentum(bars, bar.close)
    if (direction * z <= 0.5) return
    const level = up ? high : low
    return { direction, level: level.price, from: level.time, time: bar.time + minute, z }
  }

  // Only complete, consecutive candles enter the persistent state.
  function close(bar) {
    high = pivot(bars, bar, 1) ?? high
    low = pivot(bars, bar, -1) ?? low
    const event = crossing(bar)
    if (event) {
      const level = event.direction > 0 ? high : low
      level.broken = true
      event.block = orderBlock(bars, bar, event.direction, event.z)
      events.unshift(event)
      if (events.length > 10) events.pop()
    }
    for (const { direction, block } of events) {
      if (!block.end && (direction > 0 ? bar.low < block.low : bar.high > block.high)) {
        block.end = bar.time + minute
      }
    }
    bars.push(bar)
    if (bars.length > volumeLength) bars.shift()
  }

  function preview(open) {
    const event = crossing(open)
    // A pivot due on this bar could supersede the crossed level at close.
    if (event && !pivot(bars, open, event.direction)) return event
  }

  function view(open) {
    const live = open && preview(open)
    const active = events.filter(({ direction, block }) =>
      !block.end && (!open || (direction > 0 ? open.low >= block.low : open.high <= block.high)))
    return { high, low, live, events, active, needed: Math.max(0, momentumLength - bars.length) }
  }

  return { close, preview, view }
}
