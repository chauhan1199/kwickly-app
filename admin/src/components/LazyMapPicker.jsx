import React, { Suspense, lazy } from 'react'

// Leaflet is ~50 kB gzipped and only needed inside add/edit forms, so load it on demand.
const MapPicker = lazy(() => import('./MapPicker'))

export default function LazyMapPicker(props) {
  return (
    <Suspense fallback={<div className="table-loading" style={{ minHeight: props.height || 300 }}><div className="spinner" />Loading map...</div>}>
      <MapPicker {...props} />
    </Suspense>
  )
}
