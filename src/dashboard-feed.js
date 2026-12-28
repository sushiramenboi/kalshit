import { parentPort, workerData } from 'node:worker_threads'
import { watch } from './feed.js'
import { watchIndex } from './brti.js'

const forward = name => value => parentPort.postMessage([name, value])
const listen = workerData?.brti ? watchIndex : watch
const stop = listen({
  trade: forward('trade'),
  heartbeat: forward('heartbeat'),
  status: forward('status'),
  fatal: forward('fatal'),
})

parentPort.once('message', stop)
parentPort.unref()
