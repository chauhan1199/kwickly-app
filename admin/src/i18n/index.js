/**
 * The admin panel in English, Hindi or Gujarati. Pages stay written in English: this file watches the screen and
 * changes only what is shown (never elements or values), so React works as usual and English comes back unchanged.
 * Our own words come from hi.json / gu.json. Names, addresses and typed text (also what arrives later) are done by
 * shown.js; the English original shows when the mouse is over them. Nothing is sent to a translation service.
 *
 * Mark anything that must stay exactly as it is (promo codes) with data-no-i18n, or put it in <code>.
 */
import { useSyncExternalStore } from 'react'
import { createTranslator } from './engine'
import { createNative } from './native'
import { createShown, westernDigits } from './shown'
import { canTranslate, stop as stopTranslator, translate as runTranslator } from './translator'

export const LANGUAGES = [
  { id: 'en', name: 'English', short: 'EN' },
  { id: 'hi', name: 'हिन्दी', short: 'हि' },
  { id: 'gu', name: 'ગુજરાતી', short: 'ગુ' },
]

const STORAGE_KEY = 'kwickly_admin_language'
const WORDS = { hi: () => import('./hi.json'), gu: () => import('./gu.json') }
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt']
const SKIP = 'script,style,textarea,code,[contenteditable="true"],[data-no-i18n]'

let current = 'en'
let shown = null // createShown() of the language in use, null = English
let native = null
const listeners = new Set()
// What each text said in English and what we put there, so our own change is never read as new text
const texts = new WeakMap()
const attrs = new WeakMap()
const tips = new WeakMap()

/** The text in the chosen language, for the few places that are not on the page (browser alerts). */
export const tr = (text) => (shown ? shown.text(text) : text)

const englishOf = (node) => {
  const kept = texts.get(node)
  return kept && kept.shown === node.nodeValue ? kept.from : node.nodeValue
}

const show = (node, from, to) => {
  if (to === from) texts.delete(node)
  else texts.set(node, { from, shown: to })
  if (node.nodeValue !== to) node.nodeValue = to
}

/** The original under the mouse for names and typed text, where the page has no hint of its own. */
const tipOn = (el, from) => {
  const mine = tips.get(el)
  if (from === null) {
    if (mine !== undefined && el.getAttribute('title') === mine) el.removeAttribute('title')
    tips.delete(el)
  } else if (mine !== from && (mine !== undefined || !el.hasAttribute('title')) && !el.closest('svg')) {
    tips.set(el, from)
    el.setAttribute('title', from)
  }
}

/** The text now; the same node is done again when the translator has answered. */
const translateLater = (text, node) => (shown ? shown.text(text, () => node.isConnected && doText(node)) : text)

/** React writes "{n} jobs" as two texts side by side: they are translated as one and shown in the first. */
const doText = (node) => {
  const parent = node.parentElement
  if (!parent || parent.closest(SKIP)) return
  // The value of an <option> without one is its text: keep the English value
  if (parent.tagName === 'OPTION' && !parent.hasAttribute('value')) parent.setAttribute('value', englishOf(node).trim())
  let first = node
  while (first.previousSibling?.nodeType === Node.TEXT_NODE) first = first.previousSibling
  const run = []
  for (let n = first; n?.nodeType === Node.TEXT_NODE; n = n.nextSibling) run.push(n)
  const from = run.map(englishOf)
  const whole = from.join('')
  const letter = native && (/^[A-Z]$/.test(whole.trim()) || (/^[A-Z]{2}$/.test(whole.trim()) && parent.closest('[class*="avatar"]')))
  const to = letter ? native.letter(whole.trim()) : translateLater(whole, node)
  run.forEach((n, i) => show(n, from[i], to === whole ? from[i] : i ? '' : to))
  tipOn(parent, !letter && shown?.isData(whole) ? whole.trim() : null)
}

const doAttrs = (el) => {
  for (const name of ATTRS) {
    const now = el.getAttribute(name)
    if (!now || (name === 'title' && tips.get(el) === now)) continue
    const all = attrs.get(el) || {}
    const from = all[name]?.shown === now ? all[name].from : now
    const to = tr(from)
    attrs.set(el, { ...all, [name]: { from, shown: to } })
    if (to !== now) el.setAttribute(name, to)
  }
}

const doTree = (root) => {
  if (root.nodeType === Node.TEXT_NODE) return doText(root)
  if (root.nodeType !== Node.ELEMENT_NODE || root.closest('[data-no-i18n]')) return undefined
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let n = root; n; n = walk.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) doText(n)
    else if (!n.closest('[data-no-i18n]')) doAttrs(n)
  }
  return undefined
}

const observer = new MutationObserver((changes) => {
  for (const c of changes) {
    if (c.type === 'attributes') {
      if (!c.target.closest('[data-no-i18n]')) doAttrs(c.target)
    } else if (c.type === 'characterData') doText(c.target)
    else {
      c.addedNodes.forEach((n) => n.isConnected && doTree(n))
      // A text that lost its neighbour ("item" + "s") is read again
      if (c.removedNodes.length) c.target.childNodes.forEach((n) => n.nodeType === Node.TEXT_NODE && doText(n))
    }
  }
  observer.takeRecords() // our own changes
})

const apply = async (lang) => {
  const [words, names] = WORDS[lang] ? (await Promise.all([WORDS[lang](), import('./words.json')])).map((x) => x.default) : []
  observer.disconnect()
  shown?.stop()
  stopTranslator() // the old language's translator: only one may be in memory
  native = words ? createNative(names, lang) : null
  shown = words ? createShown({
    lang, native, find: createTranslator(lang, words), run: canTranslate ? (list) => runTranslator(lang, list) : null,
  }) : null
  current = lang
  document.documentElement.lang = lang
  doTree(document.body)
  if (words) observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS })
  listeners.forEach((notify) => notify())
}

export const setLanguage = (lang) => {
  localStorage.setItem(STORAGE_KEY, lang)
  return apply(lang)
}

/** Brings back the language chosen last time, before the first screen is drawn. */
export const restoreLanguage = async () => {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved !== 'en' && LANGUAGES.some((l) => l.id === saved)) {
    try { await apply(saved) } catch { /* the list could not be loaded: English */ }
  }
}

// A copied phone number or amount has to work where it is pasted: the digits become 0-9 again
document.addEventListener('copy', (e) => {
  const text = String(document.getSelection())
  const plain = westernDigits(text)
  if (plain === text || e.target.closest?.('input,textarea')) return
  e.clipboardData.setData('text/plain', plain)
  e.preventDefault()
})

const subscribe = (notify) => {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

export const useLanguage = () => useSyncExternalStore(subscribe, () => current)
