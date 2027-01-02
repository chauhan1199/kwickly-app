import React, { useState } from 'react'
import api from '../../services/api'
import { useServerPagination } from '../../hooks/useServerPagination'
import Pagination from '../../components/Pagination'
import EmptyState from '../../components/EmptyState'
import { showToast } from '../../components/Toast'
import { extractErrorMessage } from '../../utils/errorUtils'

const OS = { android: 'Android', ios: 'iPhone' }
const ROLES = { CUSTOMER: 'Customer', WORKER: 'Worker', SHOP: 'Shop' }

/** Crashes sent by the mobile app. The same crash on the same screen is one card with a count. */
export default function AppCrashes() {
  const { data, loading, error, page, setPage, total, totalPages, pageSize, refresh } = useServerPagination('/admin/crashes', 15)
  const [openId, setOpenId] = useState(null)
  const [savingId, setSavingId] = useState(null)

  const setResolved = async (crash) => {
    setSavingId(crash._id)
    try {
      await api.patch(`/admin/crashes/${crash._id}`, { resolved: !crash.resolved })
      await refresh()
      window.dispatchEvent(new Event('admin-action')) // the number in the menu
    } catch (e) {
      showToast(extractErrorMessage(e, 'Could not save. Try again.'), 'error')
    } finally {
      setSavingId(null)
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">App Crashes</div>
          <div className="page-subtitle">Problems that stopped the mobile app on a user's phone. Kept for 90 days.</div>
        </div>
        <button className="btn btn-outline" onClick={refresh} disabled={loading}>Refresh</button>
      </div>

      {!data.length && !loading && !error && (
        <EmptyState icon="✅" title="No crashes" description="When the app crashes on a phone, it appears here with the screen and the phone model." />
      )}
      {error && !data.length && <EmptyState icon="⚠️" title="Could not load the crashes" description={error} />}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {data.map(crash => (
          <div key={crash._id} className="card" style={{ padding: 18, opacity: crash.resolved ? 0.65 : 1 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ flex: '1 1 320px', minWidth: 0 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontWeight: 800, fontSize: 15 }} data-no-i18n>{crash.screen || 'Unknown screen'}</span>
                  {crash.resolved
                    ? <span className="badge badge-success">Fixed</span>
                    : <span className="badge badge-danger">{crash.count === 1 ? 'Once' : `${crash.count} times`}</span>}
                </div>
                <div data-no-i18n style={{ marginTop: 6, fontSize: 13.5, overflowWrap: 'anywhere' }}>{crash.message}</div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-outline" onClick={() => setOpenId(openId === crash._id ? null : crash._id)} aria-expanded={openId === crash._id}>
                  {openId === crash._id ? 'Hide details' : 'Show details'}
                </button>
                <button className="btn btn-primary" onClick={() => setResolved(crash)} disabled={savingId === crash._id}>
                  {crash.resolved ? 'Open again' : 'Mark as fixed'}
                </button>
              </div>
            </div>

            <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, margin: '14px 0 0' }}>
              {[
                ['Phone', crash.device || '—'],
                ['System', `${OS[crash.os] || crash.os} ${crash.osVersion || ''}`.trim()],
                ['App version', crash.appVersion || '—'],
                ['User type', ROLES[crash.role] || 'Not signed in'],
                ['First time', new Date(crash.firstAt).toLocaleString()],
                ['Last time', new Date(crash.lastAt).toLocaleString()],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt style={{ fontSize: 12, color: 'var(--mid)' }}>{label}</dt>
                  <dd style={{ margin: 0, fontWeight: 600, fontSize: 13.5, overflowWrap: 'anywhere' }}>{value}</dd>
                </div>
              ))}
            </dl>

            {openId === crash._id && (
              <pre data-no-i18n style={{ marginTop: 14, padding: 12, maxHeight: 320, overflow: 'auto', fontSize: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8 }}>
                {crash.stack || 'No details were sent.'}
              </pre>
            )}
          </div>
        ))}
      </div>

      <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} />
    </div>
  )
}
