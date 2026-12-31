/**
 * The free Firefox translator for text people typed. It runs in this browser: the files (about 16 MB a language) come
 * from our own server the first time a typed sentence is on the screen, then the browser keeps them. No text is sent.
 */
import { SOCKET_URL } from '../config'

const TRANSLATOR_PATH = '/translator/'
const base = new URL(TRANSLATOR_PATH, new URL(SOCKET_URL || '/', window.location.href)).href

export const canTranslate = typeof Worker !== 'undefined' && typeof DecompressionStream !== 'undefined' && typeof WebAssembly !== 'undefined'

let worker = null
let next = 0
const waiting = new Map()

const stop = (message) => {
  worker?.terminate()
  worker = null
  waiting.forEach(({ reject }) => reject(new Error(message)))
  waiting.clear()
}

const start = () => {
  // The files are on the API's address; a worker has to begin on our own
  const file = URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(`${base}worker.js`)})`], { type: 'text/javascript' }))
  worker = new Worker(file)
  worker.onmessage = ({ data }) => {
    if (data.error) return stop(data.error)
    waiting.get(data.id)?.resolve(data.result)
    waiting.delete(data.id)
    return undefined
  }
  worker.onerror = (e) => stop(e.message)
}

export const translate = (lang, texts) => new Promise((resolve, reject) => {
  if (!worker) start()
  next += 1
  waiting.set(next, { resolve, reject })
  worker.postMessage({ id: next, base, lang, texts })
})
