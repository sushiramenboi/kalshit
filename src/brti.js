import { constants, createPrivateKey, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'

const endpoint = 'wss://external-api-ws.kalshi.com/trade-api/ws/v2'
const channel = 'cfbenchmarks_value_5hz'

export function headers(keyId, key, timestamp) {
  const message = Buffer.from(timestamp + 'GET' + new URL(endpoint).pathname)
  let signature
  if (key.asymmetricKeyType === 'ed25519') {
    signature = sign(null, message, key)
  } else if (key.asymmetricKeyType === 'rsa') {
    signature = sign('sha256', message, {
      key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
    })
  } else throw new Error('Expected a Kalshi Ed25519 or RSA key')
  return {
    'KALSHI-ACCESS-KEY': keyId,
    'KALSHI-ACCESS-TIMESTAMP': String(timestamp),
    'KALSHI-ACCESS-SIGNATURE': signature.toString('base64'),
  }
}

export function indexPoint(event, received) {
  if (event?.type !== channel || event.msg?.index_id !== 'BRTI') return
  const time = event.msg.source_ts_ms
  const cents = Math.round(Number(event.msg.value_usd) * 100)
  if (!Number.isSafeInteger(time) || time <= 0 || !Number.isSafeInteger(cents) || cents <= 0) return
  return { time, cents, received, delay: received - time }
}

function credentials() {
  try {
    return {
      id: process.env.KALSHI_API_KEY_ID,
      key: createPrivateKey(readFileSync(process.env.KALSHI_PRIVATE_KEY_PATH)),
    }
  } catch {
    throw new Error('Could not load the Kalshi private key. Check KALSHI_PRIVATE_KEY_PATH.')
  }
}

// Only selected by --kalshi --brti. Never substitute another price source.
export function watchIndex({ trade, status, fatal }, Socket = WebSocket, { id, key } = credentials()) {
  let socket, watchdog, timer, previous
  let delay = 1000
  function stop() {
    clearTimeout(timer)
    clearTimeout(watchdog)
    const old = socket
    socket = undefined
    old?.close()
  }

  function reconnect() {
    stop()
    status(`BRTI offline. Retrying in ${delay / 1000}s`)
    timer = setTimeout(connect, delay)
    delay = Math.min(delay * 2, 30000)
  }

  function connect() {
    const ws = new Socket(endpoint, { headers: headers(id, key, Date.now()) })
    socket = ws
    let streaming = false
    function rejected() {
      stop()
      fatal('Kalshi BRTI unavailable. Check API key, index access, clock and connection.')
    }
    watchdog = setTimeout(() => streaming ? reconnect() : rejected(), 10000)
    ws.onopen = () => {
      if (socket === ws) ws.send(JSON.stringify({
        id: 1, cmd: 'subscribe', params: { channels: [channel], index_ids: ['BRTI'] },
      }))
    }
    ws.onmessage = event => {
      const received = Date.now()
      if (socket !== ws) return
      let message
      try { message = JSON.parse(event.data) } catch { return reconnect() }
      if (message?.type === 'error') return rejected()
      const point = indexPoint(message, received)
      if (!point || point.time <= previous) return
      watchdog.refresh()
      point.gap = !streaming || point.time - previous > 2000
      previous = point.time
      streaming = true
      delay = 1000
      trade(point)
    }
    ws.onclose = ws.onerror = () => {
      if (socket !== ws) return
      if (previous) reconnect()
      else rejected()
    }
  }
  connect()
  return stop
}
