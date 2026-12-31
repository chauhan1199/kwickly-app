/**
 * Shared pieces for every map in the app (all run as Leaflet inside a WebView, no API key).
 *
 * Base map: OpenFreeMap vector tiles (free, commercial use allowed), drawn by MapLibre GL.
 * If that cannot start (no WebGL, blocked, slow network) the map falls back to
 * OpenStreetMap raster tiles, so the user always gets a map.
 */
import { LEAFLET_CSS, LEAFLET_JS } from './leafletVendor';

const MAPLIBRE = 'https://unpkg.com/maplibre-gl@5.24.0/dist/maplibre-gl';
const MAPLIBRE_LEAFLET = 'https://unpkg.com/@maplibre/maplibre-gl-leaflet@0.1.4/leaflet-maplibre-gl.js';
const STYLE_URL = 'https://tiles.openfreemap.org/styles/';

export const MAP_BASE_URL = 'https://kwickly.app/';
export const MAP_DARK_BG = '#1B2438';

// Night colours. The ready-made dark style is almost pure black, so roads and names disappear.
const NIGHT = {
  land: MAP_DARK_BG, built: '#202B42', building: '#2A3652', water: '#17395C', park: '#1D3B3A',
  minor: '#3A4867', major: '#53648C', motorway: '#7084BC', rail: '#33405C', border: '#6B7BA3',
  road: '#B4C0DA', place: '#E3E9F6', halo: '#141B2C',
};

// Values are embedded in an inline <script>, so "<" must never appear literally.
export const toJs = (value) => JSON.stringify(value ?? null).replace(/</g, '\\u003c');

/** <head> content: viewport, Leaflet, and window.kwBaseMap(map, dark). */
export const mapHead = `
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="preconnect" href="https://unpkg.com" crossorigin />
  <link rel="preconnect" href="https://tiles.openfreemap.org" crossorigin />
  <style>${LEAFLET_CSS}</style>
  <style>
    html, body, #map { height: 100%; width: 100%; margin: 0; padding: 0; overflow: hidden; }
    body, .leaflet-container { background: #e9ecf3; }
    body.dark, body.dark .leaflet-container { background: ${MAP_DARK_BG}; }
    body.dark .leaflet-tile { filter: invert(1) hue-rotate(180deg) brightness(.92) contrast(.88); }
    * { -webkit-tap-highlight-color: transparent; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
    .leaflet-control-attribution { font-size: 8px; padding: 1px 5px; border-radius: 6px 0 0 0; transition: opacity .6s ease; }
    .kw-credit-off .leaflet-control-attribution { opacity: 0; pointer-events: none; }
    .leaflet-control-attribution a { color: #475569; text-decoration: none; }
    body.dark .leaflet-control-attribution { background: rgba(20,27,44,.6); color: #8b98b5; }
    body.dark .leaflet-control-attribution a { color: #a9b5cf; }
    .leaflet-popup-content-wrapper { border-radius: 12px; box-shadow: 0 6px 18px rgba(15,23,42,.18); }
    .leaflet-popup-content { margin: 9px 14px; font-size: 12px; }
    body.dark .leaflet-popup-content-wrapper, body.dark .leaflet-popup-tip { background: #26314D; color: #E3E9F6; }
  </style>
  <script>${LEAFLET_JS}</script>
  <script>
    window.kwBaseMap = function (map, dark) {
      if (dark) document.body.className += ' dark';
      if (map.attributionControl) map.attributionControl.setPrefix(false);
      var settled = false, layer = null;

      // The map data licence asks for a credit that is shown first and may then fade: after five
      // seconds, or as soon as the map is touched. It stays available under "Map data licences".
      function credit(html) {
        if (!map.attributionControl) return;
        map.attributionControl.addAttribution(html);
        function hide() { map.getContainer().classList.add('kw-credit-off'); }
        setTimeout(hide, 5000);
        map.getContainer().addEventListener('touchstart', hide, { passive: true, once: true });
      }

      // One name per place, in the script the app uses, and readable night colours
      function restyle(style) {
        var c = ${toJs(NIGHT)};
        style.layers.forEach(function (l) {
          var from = l['source-layer'] || '', id = l.id, p = l.paint = l.paint || {};
          if (l.type === 'symbol' && from === 'place' && l.layout && l.layout['text-field']) {
            l.layout['text-field'] = ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
          }
          if (!dark) return;
          if (l.type === 'background') p['background-color'] = c.land;
          else if (l.type === 'fill') {
            delete p['fill-pattern'];
            p['fill-color'] = from === 'water' ? c.water : from === 'building' ? c.building
              : from === 'park' || /wood|park|grass/.test(id) ? c.park : from === 'landuse' ? c.built : c.land;
            if (from !== 'water') p['fill-opacity'] = from === 'building' ? 0.7 : 0.6;
          } else if (l.type === 'line') {
            p['line-color'] = /casing/.test(id) ? c.land : /motorway/.test(id) ? c.motorway : /major/.test(id) ? c.major
              : /rail/.test(id) ? c.rail : from === 'waterway' ? c.water : from === 'boundary' ? c.border
              : from === 'park' ? c.park : /pier/.test(id) ? c.land : c.minor;
            p['line-opacity'] = from === 'boundary' ? 0.5 : 1;
          } else if (l.type === 'symbol') {
            p['text-color'] = from === 'place' ? c.place : c.road;
            p['text-halo-color'] = c.halo; p['text-halo-width'] = 1.4; p['text-halo-blur'] = 0.4;
          }
        });
        return style;
      }

      function raster() {
        if (settled) return;
        settled = true;
        if (layer) { try { map.removeLayer(layer); } catch (e) {} }
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19
        }).addTo(map);
        credit('&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors');
      }
      function load(src, next) {
        var s = document.createElement('script');
        s.src = src; s.onload = next; s.onerror = raster;
        document.head.appendChild(s);
      }
      function hasWebGL() {
        try { return !!document.createElement('canvas').getContext('webgl2'); } catch (e) { return false; }
      }
      if (!hasWebGL()) { raster(); return; }
      var timer = setTimeout(raster, 7000);
      var css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = '${MAPLIBRE}.css';
      document.head.appendChild(css);
      var ready = fetch('${STYLE_URL}' + (dark ? 'fiord' : 'liberty')).then(function (r) { return r.json(); }).then(restyle);
      ready.catch(raster);
      load('${MAPLIBRE}.js', function () {
        load('${MAPLIBRE_LEAFLET}', function () { ready.then(function (style) {
          if (settled) return;
          try {
            layer = L.maplibreGL({ style: style, attributionControl: false }).addTo(map);
            var gl = layer.getMaplibreMap(), box = gl.getContainer();
            // Fade the finished map in instead of letting it pop up tile by tile
            box.style.opacity = 0; box.style.transition = 'opacity .5s ease';
            function show() { box.style.opacity = 1; }
            gl.once('load', show); setTimeout(show, 2500);
            gl.once('style.load', function () {
              if (settled) return;
              settled = true; clearTimeout(timer);
              credit('<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
            });
            gl.on('error', raster); // no-op once the style is up, so one bad tile cannot remove the map
          } catch (e) { clearTimeout(timer); raster(); }
        }, raster); });
      });
    };
  </script>
`;

/** Look and motion of the pin and rider markers. */
export const mapPinCss = `<style>
    .kw-pin { position: relative; width: 38px; height: 48px; animation: kwDrop .5s cubic-bezier(.22,1,.36,1) both; }
    .kw-pin svg { position: relative; filter: drop-shadow(0 4px 5px rgba(15,23,42,.28)); }
    .kw-ring { position: absolute; left: 19px; top: 46px; width: 64px; height: 64px; margin: -32px 0 0 -32px; border-radius: 50%; opacity: 0; animation: kwRing 2.400s ease-out infinite; }
    .kw-ring2 { animation-delay: 1.200s; }
    .kw-still .kw-ring { display: none; }
    .kw-rider { width: 46px; height: 46px; animation: kwPop .4s ease-out both; }
    .kw-rider-turn { width: 46px; height: 46px; transition: transform .6s ease-out; will-change: transform; }
    @keyframes kwDrop { from { transform: translateY(-14px); opacity: 0; } to { transform: none; opacity: 1; } }
    @keyframes kwPop { from { transform: scale(.4); opacity: 0; } to { transform: none; opacity: 1; } }
    @keyframes kwRing { 0% { transform: scale(.15); opacity: .45; } 100% { transform: scale(1); opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .kw-pin, .kw-rider, .kw-ring { animation: none !important; } }
  </style>`;

export const PIN = (color, glyph) =>
  `<div class="kw-pin"><span class="kw-ring" style="background:${color}"></span><span class="kw-ring kw-ring2" style="background:${color}"></span>` +
  `<svg width="38" height="48" viewBox="0 0 38 48"><path d="M19 47C19 47 36 30 36 18A17 17 0 1 0 2 18C2 30 19 47 19 47Z" fill="${color}" stroke="#fff" stroke-width="2.5"/><circle cx="19" cy="18" r="11" fill="#fff"/>${glyph}</svg></div>`;

export const HOME_GLYPH = '<path d="M12.5 18.2 19 12.6l6.5 5.600M14.4 17v7h9.200v-7" fill="none" stroke="#6C47FF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>';
const SHOP_GLYPH = '<path d="M13 16.500l1.3-3.700h9.400l1.3 3.700M14.2 16.800V24h9.600v-7.200M13 16.500h12" fill="none" stroke="#0E9AA7" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>';
const CHECK_GLYPH = '<path d="M13.5 18.300l3.8 3.9 7.2-7.8" fill="none" stroke="#10B981" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>';
const WORK_GLYPH = '<path d="M14.3 22.700l5.3-5.300m0 0a3.6 3.6 0 0 1 4.6-4.500l-2.1 2.1.3 1.8 1.8.3 2.1-2.100a3.6 3.6 0 0 1-4.5 4.600l-5.3 5.300a1.5 1.5 0 0 1-2.2-2.200z" fill="#6C47FF"/>';
const CROSS_GLYPH = '<path d="M14.8 13.800l8.4 8.400m0-8.400l-8.4 8.4" stroke="#EF4444" stroke-width="2.8" stroke-linecap="round"/>';

// Seen from above and pointing north, so it can be rotated to the direction of travel.
export const RIDER =
  '<div class="kw-rider"><div class="kw-rider-turn"><svg width="46" height="46" viewBox="0 0 46 46">' +
  '<ellipse cx="23" cy="24" rx="10" ry="18" fill="rgba(15,23,42,.18)"/>' +
  '<rect x="20.5" y="3" width="5" height="10" rx="2.5" fill="#1E293B"/><rect x="20.5" y="34" width="5" height="9" rx="2.5" fill="#1E293B"/>' +
  '<path d="M23 7c4 0 5.5 4 5.5 9v14c0 4-2 6-5.5 6s-5.5-2-5.5-6V16c0-5 1.5-9 5.5-9z" fill="#6C47FF" stroke="#fff" stroke-width="1.5"/>' +
  '<path d="M12.5 13.500c4-2.5 17-2.5 21 0" fill="none" stroke="#334155" stroke-width="2.6" stroke-linecap="round"/>' +
  '<path d="M15 15c1 5 3 7 8 7s7-2 8-7" fill="none" stroke="#4C1D95" stroke-width="4" stroke-linecap="round"/>' +
  '<rect x="15.5" y="25" width="15" height="12" rx="2.5" fill="#22C55E" stroke="#fff" stroke-width="1.5"/><path d="M23 25v12" stroke="#fff" stroke-opacity=".7"/>' +
  '<circle cx="23" cy="19" r="6" fill="#FACC15" stroke="#fff" stroke-width="1.5"/><path d="M19 16.500a5 5 0 0 1 8 0" stroke="#1E293B" stroke-width="2" fill="none" stroke-linecap="round"/>' +
  '</svg></div></div>';

/**
 * Live tracking map.
 *
 * dest   { lat, lng }        the customer's address
 * origin { lat, lng } | null a fixed start point (the shop). No rider is drawn for it.
 * mode   'route'     moving worker: call window.setWorker(lat, lng) on every real GPS update
 *        'onsite' | 'done' | 'cancelled'   a single pin at dest
 *
 * The route line is a guide between two real points, not turn-by-turn directions.
 */
export const buildTrackingMapHtml = ({ dest, origin = null, mode = 'route', dark = false }) => {
  const pins = {
    route: PIN('#6C47FF', HOME_GLYPH),
    onsite: PIN('#6C47FF', WORK_GLYPH),
    done: PIN('#10B981', CHECK_GLYPH),
    cancelled: PIN('#EF4444', CROSS_GLYPH),
  };
  return `<!DOCTYPE html>
<html>
<head>
  ${mapHead}
  ${mapPinCss}
  <style>
    .kw-flow { stroke-dasharray: 2 16; animation: kwFlow .9s linear infinite; }
    #recenter { position: absolute; right: 12px; top: 12px; z-index: 900; width: 36px; height: 36px; border: 0; border-radius: 11px; background: #fff; box-shadow: 0 2px 8px rgba(15,23,42,.25); display: none; align-items: center; justify-content: center; padding: 0; }
    body.dark #recenter { background: #1f2937; }
    @keyframes kwFlow { to { stroke-dashoffset: -18; } }
    @media (prefers-reduced-motion: reduce) { .kw-flow { animation: none !important; } }
  </style>
</head>
<body>
  <div id="map"></div>
  <button id="recenter" aria-label="Recenter"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6C47FF" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="#6C47FF"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg></button>
  <script>
    var dest = ${toJs([Number(dest.lat), Number(dest.lng)])};
    var origin = ${toJs(origin ? [Number(origin.lat), Number(origin.lng)] : null)};
    var mode = ${toJs(mode)};
    var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var map = L.map('map', { zoomControl: false }).setView(dest, mode === 'onsite' ? 17 : 15);
    kwBaseMap(map, ${dark ? 'true' : 'false'});
    setTimeout(function () { map.invalidateSize(); }, 200);

    function pinIcon(html, still) {
      return L.divIcon({ html: html, className: still ? 'kw-still' : '', iconSize: [38, 48], iconAnchor: [19, 47] });
    }
    L.marker(dest, { icon: pinIcon(${toJs(pins[mode] || pins.route)}, mode === 'done' || mode === 'cancelled'), keyboard: false }).addTo(map);

    var layers = null;
    function curve(a, b) {
      // A gentle arc from a to b, measured on screen-proportional axes so it looks the same everywhere
      var k = Math.cos(b[0] * Math.PI / 180) || 1, dy = b[0] - a[0], dx = (b[1] - a[1]) * k, side = dx >= 0 ? 1 : -1;
      var cy = (a[0] + b[0]) / 2 + dx * 0.180 * side, cx = (a[1] + b[1]) / 2 - (dy * 0.180 * side) / k, out = [];
      for (var i = 0; i <= 40; i++) {
        var t = i / 40, u = 1 - t;
        out.push([u * u * a[0] + 2 * u * t * cy + t * t * b[0], u * u * a[1] + 2 * u * t * cx + t * t * b[1]]);
      }
      return out;
    }
    function drawRoute(from) {
      var pts = curve(from, dest);
      if (layers) { layers.forEach(function (l) { l.setLatLngs(pts); }); return; }
      var common = { lineCap: 'round', lineJoin: 'round', interactive: false };
      layers = [
        L.polyline(pts, L.extend({ color: '#fff', weight: 9, opacity: .9 }, common)),
        L.polyline(pts, L.extend({ color: '#6C47FF', weight: 5, opacity: 1 }, common)),
        L.polyline(pts, L.extend({ color: '#fff', weight: 3, opacity: .95, className: 'kw-flow' }, common))
      ];
      layers.forEach(function (l) { l.addTo(map); });
    }

    // Camera: keep both ends in view until the user moves the map, then wait for "recenter"
    var following = true, btn = document.getElementById('recenter');
    function start() { return rider ? shown : origin; }
    function frame(animate) {
      var from = start();
      if (!from) return;
      map.fitBounds(L.latLngBounds([from, dest]), { paddingTopLeft: [46, 62], paddingBottomRight: [46, 60], maxZoom: 17, animate: animate !== false && !calm, duration: .8 });
    }
    function userMoved() { if (!start()) return; following = false; btn.style.display = 'flex'; }
    document.getElementById('map').addEventListener('touchmove', userMoved, { passive: true });
    map.on('dragstart', userMoved);
    btn.addEventListener('click', function () { following = true; btn.style.display = 'none'; frame(); });

    var rider = null, shown = null, target = null, raf = 0, lastAt = 0, angle = 0;
    function turn(a, b) {
      var k = Math.cos(b[0] * Math.PI / 180), dy = b[0] - a[0], dx = (b[1] - a[1]) * k;
      if (Math.sqrt(dx * dx + dy * dy) * 111320 < 4) return; // GPS jitter while standing still
      var next = Math.atan2(dx, dy) * 180 / Math.PI;
      angle += ((next - angle) % 360 + 540) % 360 - 180;     // shortest way round
      var el = rider.getElement() && rider.getElement().querySelector('.kw-rider-turn');
      if (el) el.style.transform = 'rotate(' + angle + 'deg)';
    }
    function place(p) { shown = p; rider.setLatLng(p); drawRoute(p); }

    if (mode === 'route') {
      // Called from React Native with each real GPS position. The rider glides from where it is
      // drawn now to the new position; it never moves further than the last reported point.
      window.setWorker = function (lat, lng) {
        var to = [Number(lat), Number(lng)];
        if (!isFinite(to[0]) || !isFinite(to[1])) return;
        if (target && target[0] === to[0] && target[1] === to[1]) return;
        var now = Date.now(), gap = lastAt ? now - lastAt : 0;
        lastAt = now; target = to;
        if (!rider) {
          rider = L.marker(to, { icon: L.divIcon({ html: ${toJs(RIDER)}, className: '', iconSize: [46, 46], iconAnchor: [23, 23] }), zIndexOffset: 1000, keyboard: false }).addTo(map);
          place(to); turn(to, curve(to, dest)[3]); frame(false);
          return;
        }
        cancelAnimationFrame(raf);
        var from = shown;
        turn(from, to);
        if (calm || document.hidden || map.distance(from, to) > 3000) { place(to); if (following) frame(false); return; }
        var ms = Math.min(6000, Math.max(900, gap)), t0 = performance.now();
        (function step(t) {
          var f = Math.min(1, Math.max(0, (t - t0) / ms));
          place([from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f]);
          if (f < 1) raf = requestAnimationFrame(step);
          else if (following) frame();
        })(t0);
      };
      if (origin) {
        L.marker(origin, { icon: pinIcon(${toJs(PIN('#0E9AA7', SHOP_GLYPH))}, true), keyboard: false }).addTo(map);
        drawRoute(origin); frame(false);
      }
    }
  </script>
</body>
</html>`;
};
