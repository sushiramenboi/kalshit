import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { constants, generateKeyPairSync, verify } from 'node:crypto'
import { currentMarket, followMarket, priceHistory, timeline } from '../src/kalshi.js'
import { marketFrame, priceChart } from '../src/price-chart.js'
import { headers, indexPoint, watchIndex } from '../src/brti.js'

const contract = {
  event_ticker: 'KXBTC15M-26DEC271815', status: 'active', floor_strike: 49544.61,
  open_time: '2026-12-27T23:00:00Z', close_time: '2026-12-27T23:15:00Z',
}
const now = Date.parse('2026-12-27T23:07:44Z')
const market = currentMarket({ markets: [contract] }, now)
const strip = text => text.replace(/\x1b\[[\d;]*m/g, '')

test('only selects a currently open 15-minute BTC market with a published target', () => {
  assert.equal(market.target, 4954461)
  assert.equal(market.ticker, contract.event_ticker)
  for (const invalid of [{ status: 'closed' }, { floor_strike: null }, { event_ticker: 'KXETH15M' }]) {
    assert.equal(currentMarket({ markets: [{ ...contract, ...invalid }] }, now), null)
  }
  assert.equal(currentMarket({ markets: [contract] }, market.close), null)
  assert.equal(currentMarket({ markets: [contract] }, market.open - 1), null)
})

test('target clears at expiration and retries until the next strike arrives', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: market.close - 3000 })
  const ac = new AbortController()
  const updates = []
  const next = { ...contract, event_ticker: 'KXBTC15M-26DEC271830', floor_strike: 49100,
    open_time: contract.close_time, close_time: '2026-12-27T23:30:00Z' }
  const responses = [[contract], [], [next]]
  followMarket(m => updates.push(m?.target), ac.signal, async () => ({ markets: responses.shift() }))
  await Promise.resolve()
  t.mock.timers.tick(3000)
  await Promise.resolve()
  t.mock.timers.tick(5000)
  await Promise.resolve()
  assert.deepEqual(updates, [4954461, undefined, 4910000])
  ac.abort()
})

test('price chart keeps relative time positions and leaves gaps unconnected', () => {
  const points = [{ time: now - 15000, cents: 4950099 }, { time: now, cents: 4950280, gap: 3 }]
  const lines = priceChart(points, 'live', now, market.target, 76, 10).map(strip)
  assert.match(lines[0], /↑ TARGET/)
  assert.match(lines.at(-1), /23:07:14.*23:07:29.*23:07:44.*UTC/)
  assert.equal(lines.join('').match(/[\u2800-\u28ff]/gu).length, 1)
  assert.equal(lines.find(row => /[\u2800-\u28ff]/u.test(row)).search(/[\u2800-\u28ff]/u), 31)
  assert.ok(lines.some(line => line[62] === '●'))
  assert.match(priceChart(points, '15m', now, market.target, 76, 10).join(''), /┄/)
})

test('displays the target, source, signed gap, countdown and handles expiration', () => {
  const latest = { time: now, cents: 4937424, delay: 45 }
  const state = { latest, market, range: 'live', points: [latest] }
  const frame = marketFrame(state, now, 76, 24).map(strip)
  const text = frame.join('\n')
  assert.match(text, /NOW · Coinbase/)
  assert.match(text, /\$49,544.61 +\$49,374.24 +07:16/)
  assert.match(text, /-\$170.37 \(-0.344%\)/)
  assert.ok(frame.every(s => s.length <= 76))
  const expired = marketFrame(state, market.close, 76, 24).join('\n')
  assert.doesNotMatch(expired, /49,544|vs target/)
  assert.match(marketFrame({ ...state, brti: true }, now, 76, 24).join(''), /NOW · BRTI/)
  const stale = marketFrame(state, now + 15000, 76, 24).join('\n')
  assert.match(stale, /LAST · Coinbase/)
  assert.match(stale, /15s ago/)
})

test('history never overwrites a newer streamed price and stays bounded', async t => {
  t.mock.timers.enable({ apis: ['Date'], now })
  const chart = timeline('15m')
  chart.add({ time: now, cents: 4923456 })
  const seed = await priceHistory('15m', new AbortController().signal, async url =>
    url.includes('candles') ? [[now / 1000 - 120, 1, 2, 3, 45000], [now / 1000, 1, 2, 3, 40000]]
      : [{ time: new Date(now).toISOString(), price: '48000' }])
  chart.seed(seed)
  assert.deepEqual(chart.points.map(p => p.cents), [4500000, 4923456])
  for (let i = 1; i < 10000; i++) chart.add({ time: now + i * 1000, cents: 5000000 })
  assert.ok(chart.points.length <= 601)
})

test('BRTI reads only the requested index and retains the source timestamp', () => {
  const event = { type: 'cfbenchmarks_value_5hz',
    msg: { index_id: 'BRTI', source_ts_ms: now, value_usd: '49374.24600000' } }
  assert.deepEqual(indexPoint(event, now + 45), { time: now, received: now + 45, cents: 4937425, delay: 45 })
  assert.equal(indexPoint({ type: 'subscribed' }, now), undefined)
  event.msg.index_id = 'ETHUSD_RTI'
  assert.equal(indexPoint(event, now), undefined)
})

test('test keys sign only the documented read-only WebSocket handshake', () => {
  for (const type of ['ed25519', 'rsa']) {
    const rsa = type === 'rsa'
    const { privateKey, publicKey } = generateKeyPairSync(type, rsa ? { modulusLength: 2048 } : {})
    const h = headers('test-id', privateKey, now)
    const signature = Buffer.from(h['KALSHI-ACCESS-SIGNATURE'], 'base64')
    const key = rsa ? { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 } : publicKey
    assert.ok(verify(rsa ? 'sha256' : null, Buffer.from(now + 'GET/trade-api/ws/v2'), key, signature))
    assert.equal(h['KALSHI-ACCESS-KEY'], 'test-id')
  }
})

test('BRTI subscribes, filters duplicates, reconnects after silence and stops on rejection', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now })
  const sockets = [], points = [], failures = []
  class Socket {
    constructor(url, options) {
      assert.equal(url, 'wss://external-api-ws.kalshi.com/trade-api/ws/v2')
      assert.equal(options.headers['KALSHI-ACCESS-KEY'], 'test')
      sockets.push(this)
    }
    send(data) { this.subscription = JSON.parse(data) }
    receive(event) { this.onmessage({ data: JSON.stringify(event) }) }
    close() { this.onclose() }
  }
  const stop = watchIndex({
    trade: t => points.push(t), fatal: msg => failures.push(msg), status() {},
  }, Socket, { id: 'test', key: generateKeyPairSync('ed25519').privateKey })
  t.after(stop)
  const first = sockets[0]
  first.onopen()
  assert.deepEqual(first.subscription.params, {
    channels: ['cfbenchmarks_value_5hz'], index_ids: ['BRTI'],
  })
  const update = { type: 'cfbenchmarks_value_5hz',
    msg: { index_id: 'BRTI', value_usd: '49100.12', source_ts_ms: now - 10 } }
  first.receive(update)
  first.receive(update)
  assert.equal(points.length, 1)
  assert.equal(points[0].delay, 10)
  t.mock.timers.tick(10000)
  t.mock.timers.tick(1000)
  assert.equal(sockets.length, 2)
  sockets[1].onopen()
  sockets[1].receive({ type: 'error', msg: { code: 9 } })
  t.mock.timers.tick(30000)
  assert.equal(sockets.length, 2)
  assert.match(failures[0], /BRTI unavailable/)
})

test('invalid chart options and missing BRTI credentials fail before connecting', () => {
  for (const flags of [['--range', 'bad'], ['--brti'], ['--json']]) {
    const result = spawnSync(process.execPath, ['btc', '--kalshi', ...flags], {
      cwd: new URL('..', import.meta.url), env: {}, encoding: 'utf8', timeout: 3000,
    })
    assert.equal(result.status, 2)
    assert.match(result.stderr, /--help/)
  }
})
