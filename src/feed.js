const endpoint = 'wss://ws-feed.exchange.coinbase.com'
const product = 'BTC-USD'
const subscription = JSON.stringify({
  type: 'subscribe',
  product_ids: [product],
  channels: ['matches', 'heartbeat'],
})

function readTrade(message, previous, received) {
  const snapshot = message.type === 'last_match'
  const id = message.trade_id
  if (!Number.isSafeInteger(id) || id <= 0 || (previous && id <= previous.id)) return
  if (typeof message.price !== 'string' || typeof message.time !== 'string') return
  const cents = Math.round(Number(message.price) * 100)
  const time = Date.parse(message.time)
  if (!Number.isSafeInteger(cents) || cents <= 0 || !Number.isFinite(time)) return

  // IDs are per product. Only compare consecutive trades, never across a gap.
  const gap = previous ? id - previous.id - 1 : 0
  const volume = Math.round(Number(message.size) * 1e8)
  return {
    id, cents, snapshot, gap, received, time, timestamp: message.time,
    volume: Number.isSafeInteger(volume) && volume > 0 ? volume : null,
    change: previous && !gap && !snapshot ? cents - previous.cents : null,
    delay: snapshot ? null : received - time,
  }
}

export function watch({ trade, status, heartbeat, fatal }, Socket = WebSocket) {
  let socket, watchdog, retryTimer, previous
  let backoff = 1000

  function stop() {
    clearTimeout(watchdog)
    clearTimeout(retryTimer)
    const old = socket
    socket = undefined
    old?.close()
  }

  function retry(reason) {
    stop()
    status(`${reason}. Reconnecting in ${backoff / 1000}s`)
    retryTimer = setTimeout(connect, backoff)
    backoff = Math.min(30000, backoff * 2)
  }

  function connect() {
    const ws = new Socket(endpoint)
    socket = ws
    let lastHeartbeatId
    watchdog = setTimeout(() => retry('Feed silent for 8s'), 8000)

    ws.onopen = () => {
      if (ws === socket) ws.send(subscription)
    }
    ws.onerror = () => {
      if (ws === socket) retry('Cannot reach Coinbase')
    }
    ws.onclose = () => {
      if (ws === socket) retry('Connection closed')
    }

    ws.onmessage = event => {
      const received = Date.now()
      if (ws !== socket) return
      let message
      try {
        message = JSON.parse(event.data)
      } catch {
        return retry('Invalid response from Coinbase')
      }

      if (message?.type === 'error') {
        stop()
        fatal(`Coinbase rejected the subscription (${message.message})`)
        return
      }
      if (message?.product_id !== product) return

      if (message.type === 'heartbeat') {
        watchdog.refresh()
        // Allow one heartbeat for a match in flight before resubscribing.
        if (lastHeartbeatId > (previous?.id ?? 0)) {
          return retry('Feed behind Coinbase trade IDs')
        }
        lastHeartbeatId = message.last_trade_id
        heartbeat(received)
        return
      }

      if (message.type !== 'match' && message.type !== 'last_match') return
      const tick = readTrade(message, previous, received)
      if (!tick) return
      watchdog.refresh()
      previous = tick
      if (!tick.snapshot) backoff = 1000
      trade(tick)
    }
  }

  connect()
  return stop
}
