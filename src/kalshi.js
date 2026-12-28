const markets = 'https://external-api-read.kalshi.com/trade-api/v2/markets?series_ticker=KXBTC15M&status=open'
const coinbase = 'https://api.exchange.coinbase.com/products/BTC-USD'
export const ranges = { live: 30_000, '5m': 300_000, '15m': 900_000, '1h': 3_600_000 }

export function currentMarket(data, now) {
  for (const m of data.markets ?? []) {
    const open = Date.parse(m.open_time)
    const close = Date.parse(m.close_time)
    const target = Math.round(m.floor_strike * 100)
    if (m.status === 'active' && m.event_ticker?.startsWith('KXBTC15M-') &&
        open <= now && now < close && Number.isSafeInteger(target) && target > 0) {
      return { open, close, target, ticker: m.event_ticker }
    }
  }
  return null
}

async function get(url, signal) {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

// Price updates keep arriving independently while the target loads or rolls over.
export function followMarket(update, signal, request = get) {
  let timer
  async function refresh() {
    let market = null
    try {
      market = currentMarket(await request(markets, signal), Date.now())
    } catch {
      // Brief gaps are possible between a close and the next published strike.
    }
    if (signal.aborted) return
    update(market)
    timer = setTimeout(refresh, market ? Math.max(100, market.close - Date.now()) : 5000)
  }
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  refresh()
}

// The unbounded candles endpoint can be cached for several minutes. Request
// an explicit window and exclude the bucket still trading at request time.
export async function minuteHistory(signal, until = Date.now(), request = get) {
  const end = Math.floor(until / 60000) * 60
  const rows = await request(coinbase + '/candles?granularity=60&start=' +
    (end - 299 * 60) + '&end=' + (end - 1), signal)
  return Array.isArray(rows) ? rows.filter(row => row?.[0] < end) : []
}

// Share the initial candle request with the optional one-minute indicator.
export async function priceHistory(range, signal, request = get, initialCandles) {
  const jobs = [request(coinbase + '/trades?limit=1000', signal)]
  if (range !== 'live') jobs.push(initialCandles ?? minuteHistory(signal, Date.now(), request))
  const [trades, candles] = await Promise.allSettled(jobs)
  const now = Date.now()
  const valid = t => t.time >= now - ranges[range] && t.time <= now &&
    Number.isSafeInteger(t.cents) && t.cents > 0
  const recent = (Array.isArray(trades.value) ? trades.value : []).map(t => ({
    time: Date.parse(t?.time), cents: Math.round(t?.price * 100),
  })).filter(valid).reverse()
  const older = (Array.isArray(candles?.value) ? candles.value : []).map(c => ({
    time: (Number(c?.[0]) + 60) * 1000 - 1, cents: Math.round(c?.[4] * 100), candle: true,
  })).filter(t => valid(t) && t.time < (recent[0]?.time ?? now)).reverse()
  return [...older, ...recent]
}

// The graph retains more samples than screen columns, with bounded memory
// even in heavy traffic. Latest price and feed timestamps are always exact.
export function timeline(range) {
  const duration = ranges[range]
  const interval = duration / 600
  const points = []
  function add(tick) {
    const prev = points.at(-1)
    if (prev && tick.time < prev.time) return
    if (prev && Math.floor(tick.time / interval) === Math.floor(prev.time / interval)) {
      points.pop()
      if (prev.gap) tick = { ...tick, gap: true }
    }
    points.push(tick)
    while (points[0].time < tick.time - duration) points.shift()
  }
  function seed(history) {
    const live = points.splice(0)
    for (const point of history) {
      if (!live.length || point.time < live[0].time) add(point)
    }
    for (const point of live) add(point)
  }
  return { points, add, seed }
}
