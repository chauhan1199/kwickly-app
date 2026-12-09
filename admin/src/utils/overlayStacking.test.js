import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

// Regression: confirm dialogs opened from a drawer (e.g. wallet Credit/Debit) rendered underneath the
// drawer overlay, so their buttons could not be clicked.
const read = (p) => fs.readFileSync(path.resolve(here, '..', p), 'utf8')

describe('overlay stacking', () => {
  it('modal overlay sits above the drawer and its overlay', () => {
    const drawer = read('components/common/Drawer.jsx')
    const drawerZ = Math.max(...[...drawer.matchAll(/zIndex:\s*(\d+)/g)].map((m) => Number(m[1])))
    const css = read('index.css')
    const modalZs = [...css.matchAll(/\.modal-overlay\s*\{[^}]*?z-index:\s*(\d+)/g)].map((m) => Number(m[1]))
    expect(modalZs.length).toBeGreaterThan(0)
    for (const z of modalZs) expect(z).toBeGreaterThan(drawerZ)
  })

  it('ConfirmModal and Modal render through a portal to document.body', () => {
    for (const f of ['components/ConfirmModal.jsx', 'components/Modal.jsx']) {
      const src = read(f)
      expect(src).toMatch(/createPortal\(/)
      expect(src).toMatch(/document\.body/)
    }
  })
})
