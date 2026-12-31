import React from 'react'
import { LANGUAGES, setLanguage, useLanguage } from '../i18n'

/** Three buttons side by side: Settings and the sign-in page. */
export function LanguageSwitch() {
  const language = useLanguage()
  return (
    <div className="lang-switch" role="radiogroup" aria-label="Language" data-no-i18n>
      {LANGUAGES.map(l => (
        <button key={l.id} type="button" role="radio" aria-checked={language === l.id} lang={l.id} className={language === l.id ? 'active' : ''} onClick={() => setLanguage(l.id)}>
          {l.name}
        </button>
      ))}
    </div>
  )
}

/** One small button for the top bar; the browser's own list opens over it. */
export function LanguageButton() {
  const language = useLanguage()
  return (
    <label className="topbar-btn lang-btn" title="Language" data-no-i18n>
      <span aria-hidden="true">{LANGUAGES.find(l => l.id === language).short}</span>
      <select value={language} onChange={e => setLanguage(e.target.value)} aria-label="Language">
        {LANGUAGES.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
    </label>
  )
}
