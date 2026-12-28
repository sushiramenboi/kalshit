import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { marketStructure, minute } from '../src/structure.js'
import { trackStructure, readCandle } from '../src/structure-feed.js'
import { minuteHistory, priceHistory } from '../src/kalshi.js'
import { marketFrame } from '../src/price-chart.js'

const start = Date.parse('2026-12-27T10:00:00Z')
const time = i => start + i * minute
const strip = s => s.replace(/\x1b\[[\d;]*m/g, '')

// A single outside bar creates two unambiguous pivots at minute 92.
function bar(i, close = 10000, overrides) {
  return {
    time: time(i), open: 10000, high: Math.max(i === 92 ? 10100 : 10050, close),
    low: Math.min(i === 92 ? 9900 : 9950, close), close, volume: i + 1, ...overrides,
  }
}
const history = Array.from({ length: 100 }, (_, i) => bar(i))
history[98].open = 9990
history[99].open = 10010
const row = b => [b.time / 1000, b.low / 100, b.high / 100, b.open / 100, b.close / 100, b.volume / 1e8]
const rows = history.map(row).reverse()
const tick = (i, cents, extra) => ({ time: time(i) + 100, cents, volume: 10, ...extra })

function seeded(bars = history) {
  const model = marketStructure()
  bars.forEach(model.close)
  return model
}

test('a pivot needs seven complete bars to its right and the most recent tie wins', () => {
  const model = seeded(history.slice(0, 99))
  assert.equal(model.view().high, undefined)
  model.close(history[99])
  assert.equal(model.view().high.price, 10100)
  assert.equal(model.view().low.price, 9900)
  assert.equal(model.view().high.time, time(92))
  const tied = seeded(history.slice(0, 99))
  tied.close(bar(99, 10000, { high: 10100 }))
  assert.equal(tied.view().high, undefined)
  for (let i = 100; i <= 106; i++) tied.close(bar(i))
  assert.equal(tied.view().high.time, time(99))
})

test('live previews reverse without consuming the swing, wicks and touches do not confirm', () => {
  const model = seeded()
  const up = model.view(bar(100, 10101)).live
  assert.equal(up.direction, 1)
  assert.equal(up.level, 10100)
  assert.equal(up.z, 7)
  assert.equal(model.view(bar(100, 9899)).live.direction, -1)
  assert.equal(model.view(bar(100, 10100)).live, undefined)
  assert.equal(model.view().events.length, 0)
  model.close(bar(100, 10000, { high: 10200, low: 9800 }))
  assert.equal(model.view().events.length, 0)
  model.close(bar(101, 10101))
  const { events, high } = model.view()
  assert.equal(events[0].time, time(102))
  assert.equal(events[0].from, time(92))
  assert.equal(high.broken, true)
  model.close(bar(102))
  model.close(bar(103, 10200))
  assert.equal(model.view().events.length, 1)
})

test('a weak cross or a later move starting beyond the level is insufficient', () => {
  const model = seeded(history.map((b, i) => i < 80 && i % 2 ? bar(i, 11000) : b))
  assert.equal(model.view(bar(100, 10101)).live, undefined)
  model.close(bar(100, 10101))
  model.close(bar(101, 12000))
  assert.equal(model.view().events.length, 0)
  model.close(bar(102))
  model.close(bar(103, 12000))
  assert.equal(model.view().events[0].level, 10100)
})

test('the score uses 50 price changes and the previous 100 volumes including ties', () => {
  const model = seeded(history.map((b, i) => i % 2 ? b : { ...b, close: 10050 }))
  model.close(bar(100, 10101, { volume: 40 }))
  const latest = model.view().events[0]
  const mean = (101 - 50) / 50
  const z = (101 - mean) / Math.sqrt((49 * 50 ** 2 + 101 ** 2) / 50 - mean ** 2)
  assert.ok(Math.abs(latest.z - z) < 1e-10)
  assert.ok(Math.abs(latest.block.score - (20 * z + 20)) < 1e-10)
  assert.equal(latest.block.start, time(99))
  const missing = seeded()
  missing.close(bar(100, 10101, { volume: null }))
  assert.equal(missing.view().events[0].block.score, null)
})

test('bullish and bearish blocks use the last opposite candle and retire on strict wick breaks', () => {
  for (const direction of [1, -1]) {
    const model = seeded()
    model.close(bar(100, 10000 + direction * 150))
    const { block } = model.view().active[0]
    assert.equal(block.start, time(direction > 0 ? 99 : 98))
    assert.equal(block.score, 100)
    assert.equal(block.high, 10050)
    assert.equal(block.low, 9950)
    model.close(bar(101))
    assert.equal(model.view().active.length, 1)
    const beyond = bar(102, 10000, direction > 0 ? { low: 9949 } : { high: 10051 })
    assert.equal(model.view(beyond).active.length, 0)
    model.close(beyond)
    assert.equal(model.view().active.length, 0)
    assert.equal(model.view().events[0].block.end, time(103))
  }
})

test('Coinbase history is minute-aligned, validated, shared, and excludes the open bar', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: time(100) + 5000 })
  const signal = new AbortController().signal
  let requests = 0
  const request = async url => {
    if (url.includes('trades')) return []
    requests++
    assert.equal(+new URL(url).searchParams.get('end'), time(100) / 1000 - 1)
    return [row(bar(100, 10500)), ...rows]
  }
  const candles = minuteHistory(signal, Date.now(), request)
  const chart = await priceHistory('1h', signal, request, candles)
  assert.equal(requests, 1)
  assert.equal(chart.at(-1).cents, 10000)
  assert.equal((await candles).length, 100)
  assert.deepEqual(readCandle(rows[0]), history[99])
  for (const invalid of [null, [], [time(0) / 1000, 3, 2, 0, 1], [123, 1, 3, 2, 2]]) {
    assert.equal(readCandle(invalid), undefined)
  }
})

test('a partial startup minute is repaired before confirmation, then ticks form full candles', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: time(100) + 5000 })
  const ac = new AbortController()
  t.after(() => ac.abort())
  const requests = []
  let resolveRepair
  const tracker = trackStructure(ac.signal, () => {}, async (_, until) => {
    requests.push(until)
    if (requests.length === 1) return rows
    return new Promise(resolve => { resolveRepair = resolve })
  })
  await tracker.history
  tracker.trade(tick(100, 10200, { snapshot: true }))
  assert.equal(tracker.view().live.direction, 1)
  assert.equal(tracker.view(true).live, undefined)
  tracker.trade(tick(101, 10000))
  assert.match(tracker.view().message, /Syncing/)
  assert.equal(tracker.view().events.length, 0)
  // The repaired minute's close disagrees with the startup snapshot.
  resolveRepair([row(bar(101, 9800)), row(bar(100)), ...rows])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(tracker.view().events.length, 0)
  tracker.trade(tick(101, 10300, { time: time(101) + 2000 }))
  tracker.trade(tick(101, 9899, { time: time(101) + 3000 }))
  tracker.trade(tick(100, 10300))
  assert.equal(tracker.view().live.direction, -1)
  tracker.trade(tick(102, 9898))
  const state = tracker.view()
  assert.equal(state.events[0].time, time(102))
  assert.equal(state.events[0].direction, -1)
  assert.equal(state.events[0].block.end, time(102)) // high wick survived the reversal
  assert.deepEqual(requests, [time(100), time(101)])
})

test('a reconnect or a gap in trade IDs cannot confirm an incomplete break', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: time(100) })
  for (const loss of [{ gap: 2 }, { snapshot: true }]) {
    const ac = new AbortController()
    let calls = 0
    const tracker = trackStructure(ac.signal, () => {}, async () => {
      calls++
      if (calls === 1) return rows
      if (calls === 2) return [row(bar(100))]
      if (calls === 3) throw new Error('temporary outage')
      return [row(bar(101, 9800))]
    })
    tracker.trade(tick(100, 10000))
    await tracker.history
    tracker.trade(tick(101, 10000))
    await Promise.resolve()
    tracker.trade(tick(101, 10200, { ...loss, time: time(101) + 5000 }))
    tracker.trade(tick(102, 10000))
    await Promise.resolve()
    assert.match(tracker.view().message, /gap/)
    assert.equal(tracker.view().events.length, 0)
    t.mock.timers.tick(5000)
    await Promise.resolve()
    assert.equal(tracker.view().events[0].direction, -1)
    assert.equal(tracker.view().events[0].time, time(102))
    assert.equal(calls, 4)
    ac.abort()
  }
})

test('a one-tick cross inside a frame leaves a reverted notice until the minute ends', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: time(100) + 500 })
  const ac = new AbortController()
  t.after(() => ac.abort())
  const tracker = trackStructure(ac.signal, () => {}, async () => rows)
  await tracker.history
  tracker.trade(tick(100, 10000))
  tracker.trade(tick(100, 10101, { time: time(100) + 101 }))
  tracker.trade(tick(100, 10000, { time: time(100) + 102 }))
  const frame = tracker.view()
  assert.equal(frame.reverted.level, 10100)
  assert.equal(frame.live, undefined)
  assert.equal(frame.events.length, 0)
  const rendered = marketFrame({ range: 'live', points: [], latest: tick(100, 10000),
    structure: frame }, Date.now(), 56, 18).map(strip)
  assert.match(rendered.join('\n'), /Reverted ↑ \$101\.00/)
  assert.equal(tracker.view(true).reverted, undefined)
  assert.equal(tracker.view(false, time(101)).closing, true)
  assert.equal(tracker.view(false, time(101)).reverted, undefined)
})

test('a delayed backfill cannot override a fully streamed minute or double count volume', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: time(100) })
  const ac = new AbortController()
  t.after(() => ac.abort())
  let finish
  const tracker = trackStructure(ac.signal, () => {}, async (_, until) => {
    if (until === time(100)) return history.map((b, i) => row(i % 2 ? b : { ...b, close: 10050 }))
    return new Promise(resolve => { finish = resolve })
  })
  await tracker.history
  tracker.trade(tick(100, 10000))
  tracker.trade(tick(101, 10000, { volume: 10 }))
  tracker.trade(tick(101, 10101, { volume: 30, time: time(101) + 501 }))
  tracker.trade(tick(102, 10102))
  finish([row(bar(100)), row(bar(101, 9800))])
  await new Promise(resolve => setImmediate(resolve))
  const [event] = tracker.view().events
  assert.equal(event.direction, 1)
  // Previous hundred volumes are 2..101. Exactly 39 are <= 40.
  assert.ok(Math.abs(event.block.score - (20 * event.z + 19.5)) < 1e-10)
})

test('history holes stop the warmup window and closing the dashboard cancels retries', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: time(100) })
  const ac = new AbortController()
  let calls = 0
  const tracker = trackStructure(ac.signal, () => {}, async () => {
    calls++
    return rows.filter(r => r[0] !== time(69) / 1000)
  })
  tracker.trade(tick(100, 10200))
  await tracker.history
  assert.match(tracker.view().message, /20 more closes/)
  assert.equal(tracker.view().live, undefined)
  ac.abort()
  t.mock.timers.tick(60000)
  assert.equal(calls, 1)
})

test('the chart preserves price and target, labels breaks, shades the active zone and fits 60×18', () => {
  const model = seeded()
  model.close(bar(100, 10120))
  const now = time(101) + 10000
  const latest = { time: now, cents: 10120, delay: 50 }
  const state = {
    range: '15m', market: { open: now - 100000, close: now + 800000, target: 10200 },
    latest, points: [{ time: now - 700000, cents: 9940, candle: true }, latest],
    structure: { ...model.view(), index: 0 },
  }
  const lines = marketFrame(state, now, 76, 30).map(strip).join('\n')
  assert.match(lines, /↑MSB/)
  assert.match(lines, /░/)
  assert.match(lines, /TARGET/)
  assert.match(lines, /●/)
  assert.match(lines, /↑ BULLISH +\$101\.00 +CONFIRMED 11:41 UTC/)
  assert.match(lines, /OB 1\/1.*Score 100\/100/)
  assert.doesNotMatch(marketFrame({ ...state, structure: null }, now, 76, 24).join(''), /MSB|░|O zone/)
  state.structure = { ...model.view(bar(101, 9800)), index: 0 }
  for (const height of [18, 20, 21, 24, 50]) {
    const frame = marketFrame(state, now, 56, height).map(strip)
    assert.ok(frame.every(line => line.length <= 56))
    assert.ok(frame.length < height)
    assert.match(frame.join('\n'), /LIVE +↓ BEARISH +\$99\.00/)
  }
  const stale = marketFrame({ ...state, status: 'Offline' }, now, 56, 18).map(strip)
  assert.match(stale.join('\n'), /LIVE +Paused/)
})

test('CLI advertises structure and rejects incompatible modes without making network requests', () => {
  const run = (...args) => spawnSync(process.execPath, ['btc', ...args], {
    cwd: new URL('..', import.meta.url), env: {}, encoding: 'utf8', timeout: 3000,
  })
  assert.match(run('--help').stdout, /--kalshi --structure/)
  for (const flags of [[], ['--kalshi', '--brti'], ['--kalshi', '--json']]) {
    const result = run('--structure', ...flags)
    assert.equal(result.status, 2)
    assert.match(result.stderr, /--kalshi|trade volume/)
  }
})
