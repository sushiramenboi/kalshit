import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { watch } from '../src/feed.js'
import { dashboard, formatLine } from '../src/display.js'
import pkg from '../package.json' with { type: 'json' }

const time = '2026-01-01T12:00:00.001234Z'
const match = (trade_id, price, type = 'match') => ({
  type, trade_id, price, time, product_id: 'BTC-USD',
})

function setup(t) {
  const sockets = [], trades = [], warnings = [], errors = []
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse(time) + 49 })
  class Socket {
    constructor(url) {
      this.url = url
      sockets.push(this)
    }
    send(data) { this.subscription = JSON.parse(data) }
    receive(message) { this.onmessage({ data: JSON.stringify(message) }) }
    close() { this.onclose() }
  }
  const stop = watch({
    trade: tick => trades.push(tick),
    status: message => warnings.push(message),
    fatal: message => errors.push(message),
    heartbeat() {},
  }, Socket)
  t.after(stop)
  const ws = sockets[0]
  ws.onopen()
  return { ws, sockets, trades, warnings, errors, stop }
}

test('subscribes to individual trades and uses the snapshot only as a baseline', t => {
  const { ws, trades } = setup(t)
  assert.equal(ws.url, 'wss://ws-feed.exchange.coinbase.com')
  assert.deepEqual(ws.subscription, {
    type: 'subscribe', product_ids: ['BTC-USD'], channels: ['matches', 'heartbeat'],
  })
  ws.receive(match(10, '100.00', 'last_match'))
  ws.receive(match(11, '99.99'))
  ws.receive(match(12, '99.99'))
  ws.receive(match(13, '100.02'))
  assert.deepEqual(trades.map(tick => tick.change), [null, -1, 0, 3])
  assert.deepEqual(trades.map(tick => tick.delay), [null, 49, 49, 49])
  assert.equal(trades[0].snapshot, true)
  const line = JSON.parse(formatLine(trades[1], true))
  assert.equal(line.time, time)
  assert.equal(line.trade_id, 11)
  assert.equal(line.delay_ms, 49)
  assert.equal(line.price, 99.99)
  assert.equal(line.change_usd, -0.01)
  assert.match(formatLine(trades[1], false), /BTC\/USD.*\$99\.99.*-\$0\.01.*49 ms/)
})

test('ignores stale, duplicate and invalid ticks and flags a jump in trade IDs', t => {
  const { ws, trades } = setup(t)
  ws.receive(match(9, '50'))
  ws.receive(match(9, '51'))
  ws.receive(match(8, '49'))
  ws.receive(match(10, 'invalid'))
  ws.receive({ ...match(10, '52'), product_id: 'ETH-USD' })
  ws.receive({ ...match(10, '52'), time: 'invalid' })
  ws.receive(match(12, '54'))
  assert.deepEqual(trades.map(tick => tick.id), [9, 12])
  assert.equal(trades[1].gap, 2)
  assert.equal(trades[1].change, null)
})

test('trade sizes reach the dashboard as integer satoshis without changing JSON output', t => {
  const { ws, trades } = setup(t)
  ws.receive({ ...match(1, '20'), size: '0.00000007' })
  ws.receive({ ...match(2, '20'), size: '1.00000001' })
  ws.receive(match(3, '20'))
  assert.deepEqual(trades.map(trade => trade.volume), [7, 100000001, null])
  assert.ok(!('volume' in JSON.parse(formatLine(trades[0], true))))
})

test('reconnects once on silence and ignores messages from the previous socket', t => {
  const { ws, trades, sockets, warnings, stop } = setup(t)
  t.mock.timers.tick(8000)
  assert.match(warnings[0], /silent/)
  t.mock.timers.tick(1000)
  assert.equal(sockets.length, 2)
  ws.receive(match(1, '50'))
  sockets[1].receive(match(2, '51'))
  assert.deepEqual(trades.map(tick => tick.id), [2])
  sockets[1].onerror()
  sockets[1].onclose()
  assert.equal(warnings.length, 2)
  stop()
  t.mock.timers.tick(31000)
  assert.equal(sockets.length, 2)
})

test('a heartbeat tolerates in-flight trades and detects a stalled matches channel', t => {
  const { ws, warnings } = setup(t)
  const beat = id => ws.receive({ type: 'heartbeat', product_id: 'BTC-USD', last_trade_id: id })
  beat(10)
  ws.receive(match(10, '1'))
  beat(11)
  assert.equal(warnings.length, 0)
  beat(11)
  assert.match(warnings[0], /behind/)
})

test('a rejected subscription exits without retrying', t => {
  const { ws, errors, sockets } = setup(t)
  ws.receive({ type: 'error', message: 'Unsupported channel' })
  t.mock.timers.tick(60000)
  assert.match(errors[0], /Unsupported channel/)
  assert.equal(sockets.length, 1)
})

test('dashboard distinguishes the snapshot, changes, and loss of connection', t => {
  const { ws, trades } = setup(t)
  ws.receive(match(1, '999.99', 'last_match'))
  ws.receive(match(2, '1000.01'))
  let frame
  const screen = dashboard({ columns: 80, rows: 24, write: s => { frame = s } })
  screen.trade(trades[0])
  t.mock.timers.tick(20)
  assert.match(frame, /snapshot/)
  assert.doesNotMatch(frame, /LIVE/)
  assert.doesNotMatch(frame, /TICK CHART/)
  screen.trade(trades[1])
  t.mock.timers.tick(20)
  assert.match(frame, /LIVE/)
  assert.match(frame, /\$1,000\.01/)
  assert.match(frame, /\+\$0\.02/)
  screen.status('Reconnecting')
  assert.doesNotMatch(frame, /LIVE/)
  screen.close()
  assert.match(frame, /\?25h/)
})

function graph(t, options) {
  const { ws, trades } = setup(t)
  t.mock.method(performance, 'now', Date.now)
  const frames = []
  const out = Object.assign(new EventEmitter(), {
    columns: 80, rows: 24,
    write(s) { frames.push(s.replace(/\x1b\[[\d;?]*[A-Za-z]/g, '')) },
  })
  const screen = dashboard(out, options)
  t.after(() => screen.close())
  function push(id, price) {
    ws.receive(match(id, String(price)))
    screen.trade(trades.at(-1))
  }
  return { out, frames, push }
}

test('a burst shares a frame without losing a one-trade spike or repeated prices', t => {
  const { frames, push, out } = graph(t)
  out.rows = 32
  const initial = frames.length
  push(1, 100)
  push(2, 100)
  push(3, 110)
  push(4, 100)
  t.mock.timers.tick(16)
  assert.equal(frames.length, initial)
  t.mock.timers.tick(1)
  assert.equal(frames.length, initial + 1)
  const frame = frames.at(-1)
  assert.match(frame, /TICK CHART +4 trades/)
  assert.match(frame, /\$110 ┤ +╭╮/)
  assert.match(frame, /\$100 ┤ +──╯╰●/)
  t.mock.timers.tick(1000)
  assert.equal(frames.length, initial + 1)
  push(5, 101)
  assert.match(frames.at(-1), /TICK CHART +5 trades/)
})

test('each chart row spans one dollar and the live prices keep their cents', t => {
  const { frames, push } = graph(t)
  push(1, 49999.49)
  push(2, 49999.50)
  t.mock.timers.tick(20)
  const frame = frames.at(-1)
  const labels = [...frame.matchAll(/\$([\d,]+) ┤/g)].map(m => Number(m[1].replaceAll(',', '')))
  assert.equal(labels.length, 8)
  assert.ok(labels.every((price, i) => i === 0 || price === labels[i - 1] - 1))
  assert.match(frame, /\$50,000 ┤ +╭●/)
  assert.match(frame, /\$49,999 ┤ +─╯/)
  assert.match(frame, /\$49,999\.50 +\+\$0\.01 since start/)
})

test('large price jumps keep the latest tick visible and mark off-screen trades', t => {
  const { frames, push } = graph(t)
  push(1, 51000)
  push(2, 48000)
  push(3, 50000)
  t.mock.timers.tick(20)
  const frame = frames.at(-1)
  assert.match(frame, /↑/)
  assert.match(frame, /↓/)
  assert.match(frame, /\$50,000 ┤ .*●/)
  assert.match(frame, /\$49,999 ┤/)
  assert.match(frame, /\$50,001 ┤/)
})

test('tick history fits the terminal, handles flat prices and resets on missing IDs', t => {
  const { frames, push, out } = graph(t)
  for (let i = 1; i <= 250; i++) push(i, 123)
  t.mock.timers.tick(20)
  const full = frames.at(-1)
  assert.match(full, /250 trades/)
  assert.match(full, /TICK CHART +61 trades/)
  assert.match(full, /─{61}●/)
  assert.ok(full.split('\n').every(line => line.length < out.columns))
  out.rows = 15
  out.emit('resize')
  t.mock.timers.tick(20)
  assert.doesNotMatch(frames.at(-1), /TICK CHART/)
  out.rows = 24
  push(253, 200)
  t.mock.timers.tick(20)
  assert.match(frames.at(-1), /TICK CHART +1 trade /)
  assert.match(frames.at(-1), /2 skipped trade IDs/)
})

test('compact mode also moves one step per dollar', t => {
  const { frames, push } = graph(t, { compact: true })
  push(1, 100)
  push(2, 101)
  t.mock.timers.tick(20)
  assert.match(frames.at(-1), /▄▅/)
  assert.doesNotMatch(frames.at(-1), /TICK CHART/)
})

test('version flags read the package version and exit before opening a feed', () => {
  for (const flag of ['-v', '--version']) {
    const result = spawnSync(process.execPath, ['btc', flag], {
      cwd: new URL('..', import.meta.url), encoding: 'utf8', timeout: 3000,
    })
    assert.equal(result.status, 0)
    assert.equal(result.stdout.trim(), 'btc v' + pkg.version)
    assert.equal(result.stderr, '')
  }
})

test('help and invalid flags work without a network connection', () => {
  const run = (...args) => spawnSync(process.execPath, ['btc', ...args], {
    cwd: new URL('..', import.meta.url), encoding: 'utf8', timeout: 3000,
  })
  assert.match(run('--help').stdout, /--changes-only/)
  for (const args of [['-n', '0'], ['--count', '1.5'], ['--unknown']]) {
    const result = run(...args)
    assert.equal(result.status, 2)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /--help/)
  }
})
