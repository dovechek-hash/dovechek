// Safety Map view: Leaflet markers from real /api/reports data, list toggle,
// country filter. Degrades gracefully to the list view if Leaflet or tiles fail.
import { api, COUNTRIES, esc, reportCard, emptyReports, severityTag, statusTag, timeAgo } from '../api.js?v=20261218';

const CENTERS = { Canada: [56.1, -106.3], Nigeria: [9.1, 8.7], UK: [54.5, -2.5], US: [39.8, -98.6] };
const ZOOMS = { Canada: 4, Nigeria: 6, UK: 6, US: 4 };

let map = null, markers = null, tileFailed = false;

function destroyMap() {
  if (map) { try { map.remove(); } catch { /* ignore */ } map = null; markers = null; tileFailed = false; }
}

export async function renderMap(el) {
  const hashQuery = (location.hash.split('?')[1] || '');
  const initialCountry = new URLSearchParams(hashQuery).get('country') || '';
  el.innerHTML = `
    <div class="page-head"><h1>Safety Map</h1><p>Verified and pending community reports, plotted where they happened.</p></div>
    <div class="toolbar">
      <div class="seg" role="tablist" aria-label="Map or list view">
        <button type="button" id="view-map" class="active">Map</button>
        <button type="button" id="view-list">List</button>
      </div>
      <select id="map-country" aria-label="Filter by country">
        <option value="">All countries</option>
        ${Object.keys(COUNTRIES).map(c => `<option value="${esc(c)}" ${c === initialCountry ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
      <select id="map-category" aria-label="Filter by category">
        <option value="">All categories</option>
        ${['crime', 'war', 'accident', 'flooding', 'fire', 'scam', 'road', 'health', 'other'].map(c => `<option value="${c}">${c}</option>`).join('')}
      </select>
    </div>
    <div id="map-pane">
      <div class="map-wrap"><div id="map" role="application" aria-label="Safety map"></div></div>
      <div id="map-note" class="map-note hidden">The map tiles could not be loaded (you may be offline). The list below shows the same reports.</div>
    </div>
    <div id="list-pane" class="hidden" style="margin-top:14px"></div>
    <div id="map-reports" style="margin-top:16px"><p class="muted">Loading reports…</p></div>`;

  const mapPane = el.querySelector('#map-pane');
  const listPane = el.querySelector('#list-pane');
  const reportsBox = el.querySelector('#map-reports');
  const countrySel = el.querySelector('#map-country');
  const catSel = el.querySelector('#map-category');
  let reports = [];

  function showView(which) {
    el.querySelector('#view-map').classList.toggle('active', which === 'map');
    el.querySelector('#view-list').classList.toggle('active', which === 'list');
    mapPane.classList.toggle('hidden', which !== 'map');
    listPane.classList.toggle('hidden', which !== 'list');
    if (which === 'map' && map) setTimeout(() => map.invalidateSize(), 50);
  }
  el.querySelector('#view-map').addEventListener('click', () => showView('map'));
  el.querySelector('#view-list').addEventListener('click', () => showView('list'));

  function renderList() {
    const html = reports.length ? reports.map(reportCard).join('') : emptyReports(countrySel.value);
    listPane.innerHTML = html;
    reportsBox.innerHTML = reports.length
      ? `<p class="muted">${reports.length} report${reports.length === 1 ? '' : 's'}${countrySel.value ? ' in ' + esc(countrySel.value) : ''}.</p>`
      : '';
  }

  function plotMarkers() {
    if (!map) return;
    if (markers) { markers.clearLayers(); }
    else { markers = L.layerGroup().addTo(map); }
    const withLoc = reports.filter(r => r.location && Number.isFinite(+r.location.lat) && Number.isFinite(+r.location.lng));
    withLoc.forEach(r => {
      const color = r.severity === 'critical' || r.severity === 'high' ? '#c0392b' : r.severity === 'medium' ? '#b7791f' : '#0d9488';
      const marker = L.circleMarker([+r.location.lat, +r.location.lng], { radius: 9, color: '#fff', weight: 2, fillColor: color, fillOpacity: 0.9 });
      marker.bindPopup(`<b>${esc(r.title)}</b><br>${esc([r.city, r.country].filter(Boolean).join(', '))} · ${timeAgo(r.createdAt)}<br>${esc(r.category)} · ${esc(r.severity)} · ${esc(r.verification || 'pending')}<br><a href="#/report/${esc(r.id)}">View report</a>`);
      markers.addLayer(marker);
    });
    if (withLoc.length) {
      map.fitBounds(L.latLngBounds(withLoc.map(r => [+r.location.lat, +r.location.lng])).pad(0.25));
    } else if (countrySel.value && CENTERS[countrySel.value]) {
      map.setView(CENTERS[countrySel.value], ZOOMS[countrySel.value]);
    }
    if (withLoc.length === 0 && reports.length > 0) {
      reportsBox.innerHTML = `<p class="muted">${reports.length} report(s) loaded, but none include a map location — see the list view.</p>`;
    }
  }

  function initMap() {
    if (typeof L === 'undefined') {
      el.querySelector('#map-note').textContent = 'The map library could not be loaded. The list view below shows the same reports.';
      el.querySelector('#map-note').classList.remove('hidden');
      showView('list');
      return;
    }
    destroyMap();
    const center = countrySel.value && CENTERS[countrySel.value] ? CENTERS[countrySel.value] : [20, 0];
    const zoom = countrySel.value && ZOOMS[countrySel.value] ? ZOOMS[countrySel.value] : 2;
    map = L.map('map', { scrollWheelZoom: true }).setView(center, zoom);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    });
    tiles.on('tileerror', () => {
      if (!tileFailed) {
        tileFailed = true;
        el.querySelector('#map-note').textContent = 'The map tiles could not be loaded (you may be offline). The list below shows the same reports.';
        el.querySelector('#map-note').classList.remove('hidden');
      }
    });
    tiles.addTo(map);
    plotMarkers();
  }

  async function load() {
    try {
      const q = new URLSearchParams({ limit: '100' });
      if (countrySel.value) q.set('country', countrySel.value);
      if (catSel.value) q.set('category', catSel.value);
      const data = await api('/api/reports?' + q.toString(), { auth: false });
      reports = data.reports || [];
      renderList();
      plotMarkers();
    } catch {
      reportsBox.innerHTML = `<div class="empty"><strong>Reports could not be loaded</strong><p>The server did not respond. Please try again in a moment.</p></div>`;
    }
  }

  countrySel.addEventListener('change', load);
  catSel.addEventListener('change', load);
  initMap();
  await load();
}
