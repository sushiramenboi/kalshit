import { minuteHistory } from './kalshi.js'
import { marketStructure, minute } from './structure.js'

const bucket = time => Math.floor(time / minute) * minute

// Exchange candles arrive newest first, with prices in dollars and volume
// in BTC. Keep integer cents and satoshis, just like the live trade stream.
export function readCandle(row) {
  if (!Array.isArray(row)) return
  const time = Number(row[0]) * 1000
  if (!Number.isSafeInteger(time) || time <= 0 || time % minute) return
  const [low, high, open, close] = row.slice(1, 5).map(p => Math.round(p * 100))
  if (![low, high, open, close].every(p => Number.isSafeInteger(p) && p > 0) ||
      low > Math.min(open, close) || high < Math.max(open, close)) return
  const volume = Math.round(row[5] * 1e8)
  return { time, low, high, open, close,
    volume: Number.isSafeInteger(volume) && volume > 0 ? volume : null }
}

// The display samples prices. Structure instead receives every raw trade,
// and only commits a candle once a trade enters the next UTC minute.
export function trackStructure(signal, refresh, load = minuteHistory) {
  const closed = new Map()
  let model = marketStructure()
  let open, lastTime, lastPreview, loading = false, retry, count = 0

  function rebuild() {
    if (!open) return
    const consecutive = []
    for (let t = open.time - minute; closed.has(t); t -= minute) {
      consecutive.push(closed.get(t))
    }
    model = marketStructure()
    for (const candle of consecutive.reverse()) model.close(candle)
    count = consecutive.length
    lastPreview = model.preview(open)
  }

  function prune(time) {
    for (const t of closed.keys()) {
      if (t < time - 300 * minute || t >= time) closed.delete(t)
    }
  }

  async function sync() {
    if (signal.aborted || loading) return
    clearTimeout(retry)
    retry = undefined
    loading = true
    const until = open?.time ?? bucket(Date.now())
    let rows
    try {
      rows = await load(signal, until)
    } catch {
      rows = []
    }
    if (signal.aborted) return []
    loading = false
    for (const row of rows) {
      const candle = readCandle(row)
      // A delayed response cannot replace a minute completed on the socket.
      if (candle && candle.time < until && !closed.has(candle.time)) closed.set(candle.time, candle)
    }
    prune(open?.time ?? until)
    rebuild()
    if (open && count < 100) retry = setTimeout(sync, count === 0 ? 5000 : 30000)
    refresh()
    return rows
  }

  const history = sync()
  signal.addEventListener('abort', () => clearTimeout(retry), { once: true })

  function updateCandle(tick) {
    const time = bucket(tick.time)
    const interrupted = Boolean(tick.gap || tick.snapshot)
    if (open?.time === time) {
      open.high = Math.max(open.high, tick.cents)
      open.low = Math.min(open.low, tick.cents)
      open.close = tick.cents
      open.volume = open.volume == null || tick.volume == null ? null : open.volume + tick.volume
      if (interrupted) open.partial = true
      return
    }

    const previous = open
    lastPreview = undefined
    const adjacent = previous && previous.time + minute === time && !interrupted
    open = { time, open: tick.cents, high: tick.cents, low: tick.cents, close: tick.cents,
      volume: tick.volume, partial: !adjacent }
    // The startup minute and any minute affected by a gap need authoritative
    // OHLCV after close. Never merge snapshot volume with historical volume.
    if (adjacent && !previous.partial) {
      closed.set(previous.time, previous)
      model.close(previous)
      count++
    } else {
      rebuild()
    }
    prune(time)
    if (count < 100 && !loading && (!retry || count === 0)) {
      sync()
    }
  }

  function trade(tick) {
    if (tick.time < lastTime) return
    lastTime = tick.time
    updateCandle(tick)
    // Even a cross and reversal between two repaints leaves a visible trace.
    lastPreview = model.preview(open) ?? lastPreview
  }

  function view(stale, now = Date.now()) {
    const closing = open && now >= open.time + minute
    const state = model.view(stale || closing ? undefined : open)
    if (closing) state.closing = true
    else if (!stale && !state.live) state.reverted = lastPreview
    if (!open) state.message = 'Waiting for Coinbase trades…'
    else if (!count) state.message = loading ? 'Syncing minute candles…' : 'History gap · retrying…'
    else if (state.needed) state.message = 'Warming up · ' + state.needed + ' more closes needed'
    return state
  }
  return { history, trade, view }
}
