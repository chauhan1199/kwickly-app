import React from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

/**
 * Modal — generic modal overlay
 * @param {boolean}   open
 * @param {function}  onClose
 * @param {string}    title
 * @param {ReactNode} children
 * @param {string}    [width]  — max-width css value
 */
const Modal = ({ open, onClose, title, children, width = '520px', closeOnBackdrop = false }) => {
  if (!open) return null

  return createPortal(
    <div className="modal-overlay" onClick={closeOnBackdrop ? onClose : undefined}>
      <div
        className="modal-box"
        style={{ maxWidth: width }}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        <div className="modal-header">
          <h3 id="modal-title" className="modal-title">{title}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Close dialog">
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body
  )
}

export default Modal
