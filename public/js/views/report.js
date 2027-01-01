// Report view: submit a report (up to 4 photos as base64), route safety checker,
// nearby emergency services, and the single-report detail page.
import { api, countryOptions, SUGGESTED_CITIES, CATEGORIES, SEVERITIES, EMERGENCY_FALLBACK, esc, fmtDate, severityTag, statusTag, timeAgo, resizeImageDataUrl, makeThumbnail } from '../api.js?v=20270101a';
import { isAuthed, currentUser, isModPlus, friendlyError } from '../auth.js?v=20261226b';
import { toast } from '../app.js?v=20270101a';
import { openImageViewer } from '../imageViewer.js?v=20261226b';

const MAX_PHOTO_BYTES = 12 * 1024 * 1024; // originals are shrunk to ~1600px before upload; server cap stays ~2 MB each
let picker = null, pickerMarker = null;

function destroyPicker() { if (picker) { try { picker.remove(); } catch { /* ignore */ } picker = null; pickerMarker = null; } }

function citySuggestions(country) {
  return (SUGGESTED_CITIES[country] || []).map(c => `<option value="${esc(c)}"></option>`).join('');
}

export async function renderReport(el) {
  destroyPicker();
  el.innerHTML = `
    <div class="page-head"><h1>Report something</h1><p>Share what you saw so others can check before they go. Reports start as <strong>pending</strong> and are reviewed by moderators.</p></div>
    ${isAuthed() ? '' : `<div class="notice-box">You need an account to submit a report. <a href="#/auth">Sign in or create an account</a> — it takes a minute.</div>`}
    <div class="grid grid-2" style="align-items:start">
      <form class="card" id="report-form" novalidate>
        <h2>New report</h2>
        <div id="form-error" class="error-box hidden"></div>
        <div class="field"><label for="r-title">Title *</label>
          <input id="r-title" required maxlength="120" placeholder="e.g. Flooding on Allen Avenue after heavy rain"></div>
        <div class="field-row">
          <div class="field"><label for="r-category">Category *</label>
            <select id="r-category">${CATEGORIES.map(c => `<option value="${c}">${c[0].toUpperCase() + c.slice(1)}</option>`).join('')}</select></div>
          <div class="field"><label for="r-severity">Severity *</label>
            <select id="r-severity">${SEVERITIES.map(s => `<option value="${s}">${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select></div>
        </div>
        <div class="field"><label for="r-desc">Description *</label>
          <textarea id="r-desc" required maxlength="2000" placeholder="What happened, when, and what should people watch out for?"></textarea></div>
        <div class="field-row">
          <div class="field"><label for="r-country">Country *</label>
            <select id="r-country"><option value="">Select a country</option>${countryOptions('')}</select></div>
          <div class="field"><label for="r-city">City *</label>
            <input id="r-city" list="r-city-suggestions" maxlength="80" placeholder="Type the city or town" autocomplete="off">
            <datalist id="r-city-suggestions"></datalist></div>
        </div>
        <div class="field"><label>Location on the map</label>
          <div class="map-wrap"><div id="map-picker"></div></div>
          <p class="hint">Tap the map to drop a pin where it happened. You can also type an address below.</p></div>
        <div class="field"><label for="r-address">Address / landmark</label>
          <input id="r-address" maxlength="200" placeholder="e.g. Allen Avenue, Ikeja"></div>
        <div class="field-row">
          <div class="field"><label for="r-lat">Latitude</label><input id="r-lat" inputmode="decimal" placeholder="e.g. 6.6018"></div>
          <div class="field"><label for="r-lng">Longitude</label><input id="r-lng" inputmode="decimal" placeholder="e.g. 3.3515"></div>
        </div>
        <div class="field"><label for="r-photos">Photos (up to 4 — large photos are shrunk automatically)</label>
          <input id="r-photos" type="file" accept="image/*" multiple>
          <p class="hint">Photos help moderators verify your report. Only share photos you have the right to share — do not include faces of people who have not consented, or graphic content.</p>
          <div class="photo-grid" id="photo-preview"></div></div>
        ${isModPlus() ? `<div class="field"><label style="display:flex;gap:8px;align-items:flex-start;font-weight:normal">
          <input type="checkbox" id="r-lgbt" style="margin-top:3px">
          <span><strong>Moderator: add to LGBT Safety</strong><br>
          <span class="hint">Tick only when the LGBT angle is central and verified by a named source. The report keeps its category above. Never include names, photos or exact private locations that could identify or endanger private individuals.</span></span>
        </label></div>` : ''}
        <button class="btn btn-primary btn-block" type="submit" id="submit-btn">Submit report</button>
      </form>

      <div>
        <section class="card" style="margin-bottom:14px">
          <h2>Route safety checker</h2>
          <p class="muted small">Enter a start and destination. We check for reports along the route.</p>
          <div class="field"><label for="rs-from">From (lat, lng)</label><input id="rs-from" placeholder="e.g. 6.5244, 3.3792"></div>
          <div class="field"><label for="rs-to">To (lat, lng)</label><input id="rs-to" placeholder="e.g. 6.6018, 3.3515"></div>
          <button class="btn btn-navy btn-block" type="button" id="rs-check">Check route safety</button>
          <div id="rs-results" style="margin-top:14px"></div>
        </section>
        <section class="card">
          <h2>Nearby emergency services</h2>
          <p class="muted small">Official emergency numbers for the country you select above.</p>
          <div id="services-box"><p class="muted">Select a country in the report form to see its emergency numbers.</p></div>
        </section>
      </div>
    </div>`;

  const form = el.querySelector('#report-form');
  const countrySel = el.querySelector('#r-country');
  const citySel = el.querySelector('#r-city');
  const cityList = el.querySelector('#r-city-suggestions');
  const latInput = el.querySelector('#r-lat');
  const lngInput = el.querySelector('#r-lng');
  const addressInput = el.querySelector('#r-address');
  const servicesBox = el.querySelector('#services-box');
  let photos = []; // base64 data URLs

  countrySel.addEventListener('change', async () => {
    cityList.innerHTML = citySuggestions(countrySel.value);
    if (!countrySel.value) { servicesBox.innerHTML = '<p class="muted">Select a country in the report form to see its emergency numbers.</p>'; return; }
    servicesBox.innerHTML = '<p class="muted">Loading emergency numbers…</p>';
    try {
      const data = await api('/api/services/nearby?country=' + encodeURIComponent(countrySel.value), { auth: false });
      renderServices(data, countrySel.value);
    } catch {
      renderServices({ emergencyNumbers: EMERGENCY_FALLBACK[countrySel.value] || [] }, countrySel.value, true);
    }
  });

  function renderServices(data, country, fallback = false) {
    const nums = data.emergencyNumbers || [];
    const resources = data.resources || [];
    servicesBox.innerHTML = `
      ${fallback ? '<p class="small muted">Live service lookup was unavailable — showing official emergency numbers.</p>' : ''}
      ${nums.length ? `<dl class="kv">${nums.map(n => `<dt>${esc(n.label || 'Emergency')}</dt><dd><a href="tel:${esc(String(n.number).replace(/[^0-9+]/g, ''))}">${esc(n.number)}</a></dd>`).join('')}</dl>` : '<p class="muted">No emergency numbers listed for ' + esc(country) + '.</p>'}
      ${resources.length ? '<h3 style="margin-top:14px">Resources</h3><ul>' + resources.map(r => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.label || r.url)}</a></li>`).join('') + '</ul>' : ''}`;
  }

  // Map picker
  function initPicker() {
    if (typeof L === 'undefined') {
      el.querySelector('#map-picker').innerHTML = '<p style="padding:20px" class="muted">Map picker unavailable — you can still enter latitude and longitude manually.</p>';
      return;
    }
    destroyPicker();
    picker = L.map('map-picker').setView([20, 0], 2);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(picker);
    picker.on('click', (e) => {
      latInput.value = e.latlng.lat.toFixed(5);
      lngInput.value = e.latlng.lng.toFixed(5);
      if (pickerMarker) pickerMarker.setLatLng(e.latlng);
      else pickerMarker = L.marker(e.latlng).addTo(picker);
    });
    setTimeout(() => picker && picker.invalidateSize(), 80);
  }
  initPicker();

  // Photos: preview, shrink to ~1600px before upload (feed speed), stored
  // as base64 data URLs. A 480px thumbnail of the first photo is sent too.
  const photoInput = el.querySelector('#r-photos');
  const preview = el.querySelector('#photo-preview');
  photoInput.addEventListener('change', async () => {
    const files = [...photoInput.files].slice(0, 4);
    if (photoInput.files.length > 4) toast('Only the first 4 photos will be used.');
    photos = [];
    preview.innerHTML = '';
    for (const file of files) {
      if (file.size > MAX_PHOTO_BYTES) { toast(`"${file.name}" is too large and was skipped.`); continue; }
      if (!file.type.startsWith('image/')) { toast(`"${file.name}" is not an image and was skipped.`); continue; }
      const original = await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      if (!original) continue;
      let shrunk = await resizeImageDataUrl(original, 1600, 0.82);
      if (shrunk.length > 2700000) shrunk = await resizeImageDataUrl(original, 1200, 0.7);
      if (shrunk.length > 2700000) { toast(`"${file.name}" could not be shrunk enough and was skipped.`); continue; }
      photos.push(shrunk);
      const div = document.createElement('div');
      div.className = 'photo-thumb';
      div.innerHTML = `<img src="${esc(shrunk)}" alt="Photo ${photos.length}"><button type="button" aria-label="Remove photo">&times;</button>`;
      div.querySelector('button').addEventListener('click', () => { photos.splice(photos.indexOf(shrunk), 1); div.remove(); });
      preview.appendChild(div);
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = el.querySelector('#form-error');
    errBox.classList.add('hidden');
    if (!isAuthed()) { errBox.textContent = 'Please sign in first to submit a report.'; errBox.classList.remove('hidden'); location.hash = '#/auth'; return; }
    const title = el.querySelector('#r-title').value.trim();
    const description = el.querySelector('#r-desc').value.trim();
    const country = countrySel.value, city = citySel.value.trim();
    if (!title || !description || !country || !city) {
      errBox.textContent = 'Please fill in the title, description, country and city.'; errBox.classList.remove('hidden'); return;
    }
    const lat = parseFloat(latInput.value), lng = parseFloat(lngInput.value);
    const btn = el.querySelector('#submit-btn');
    btn.disabled = true; btn.textContent = 'Submitting…';
    try {
      const data = await api('/api/reports', { method: 'POST', body: {
        title, category: el.querySelector('#r-category').value,
        description, country, city,
        location: { lat: Number.isFinite(lat) ? lat : null, lng: Number.isFinite(lng) ? lng : null, address: addressInput.value.trim() },
        severity: el.querySelector('#r-severity').value,
        lgbt: !!(el.querySelector('#r-lgbt') && el.querySelector('#r-lgbt').checked),
        photos,
        thumbnail: photos.length ? await makeThumbnail(photos[0]) : '',
      } });
      toast('Report submitted — it is pending moderator review.');
      location.hash = '#/report/' + (data.report?.id || '');
    } catch (err) {
      errBox.textContent = friendlyError(err); errBox.classList.remove('hidden');
    } finally { btn.disabled = false; btn.textContent = 'Submit report'; }
  });

  // Route safety checker
  el.querySelector('#rs-check').addEventListener('click', async () => {
    const box = el.querySelector('#rs-results');
    const parse = (s) => { const [a, b] = String(s || '').split(',').map(x => parseFloat(x.trim())); return [a, b]; };
    const [fromLat, fromLng] = parse(el.querySelector('#rs-from').value);
    const [toLat, toLng] = parse(el.querySelector('#rs-to').value);
    if (![fromLat, fromLng, toLat, toLng].every(Number.isFinite)) {
      box.innerHTML = '<p class="error-box" style="margin:0">Enter both points as "latitude, longitude".</p>'; return;
    }
    box.innerHTML = '<p class="muted">Checking reports along your route…</p>';
    try {
      const data = await api(`/api/route-safety?fromLat=${fromLat}&fromLng=${fromLng}&toLat=${toLat}&toLng=${toLng}`, { auth: false });
      const list = data.reports || [];
      const summary = data.summary || {};
      box.innerHTML = `
        <p><strong>${esc(summary.message || (list.length ? list.length + ' report(s) found along this route.' : 'No reports found along this route.'))}</strong></p>
        ${list.length ? list.map(r => `<div style="padding:8px 0;border-top:1px solid var(--line-2)"><a href="#/report/${esc(r.id)}">${esc(r.title)}</a> <span class="small muted">· ${esc(r.category)} · ${esc(r.severity)}</span></div>`).join('') : '<p class="muted small">No reports were found along this route. Conditions can change — stay alert.</p>'}`;
    } catch {
      box.innerHTML = '<p class="error-box" style="margin:0">Route check failed — the server did not respond. Try again in a moment.</p>';
    }
  });
}

export async function renderReportDetail(el, id) {
  el.innerHTML = '<p class="muted">Loading report…</p>';
  let r;
  try {
    const data = await api('/api/reports/' + encodeURIComponent(id), { auth: false });
    r = data.report;
  } catch {
    el.innerHTML = `<div class="card"><h1>Report not found</h1><p class="muted">This report may have been removed, or the link is wrong.</p><a class="btn btn-navy" href="#/map">Back to the Safety Map</a></div>`;
    return;
  }
  const loc = [r.city, r.country].filter(Boolean).join(', ');
  el.innerHTML = `
    <a href="#/home" id="report-back-link">&larr; Back</a>
    <div class="card" style="margin-top:12px">
      <h1>${esc(r.title)}</h1>
      <div class="report-meta">${loc ? esc(loc) + ' · ' : ''}${fmtDate(r.createdAt)}</div>
      <div style="margin:10px 0"><span class="tag tag-cat" id="report-category-tag">${esc(r.category)}</span><span class="tag tag-cat ${r.lgbt ? '' : 'hidden'}" id="report-lgbt-tag">LGBT Safety</span>${severityTag(r.severity)}${statusTag(r.verification)}</div>
      <p class="report-desc">${esc(r.description || '')}</p>
      ${r.location?.address ? `<p class="small muted">Location: ${esc(r.location.address)}${r.location.lat != null ? ` (${r.location.lat}, ${r.location.lng})` : ''}</p>` : ''}
      ${Array.isArray(r.photos) && r.photos.length ? `<div class="photo-grid">${r.photos.map((p, i) => `<div class="photo-thumb"><img class="report-photo" data-photo="${i}" src="${esc(p)}" alt="Report photo ${i + 1}"></div>`).join('')}</div>` : ''}
      ${Array.isArray(r.verificationHistory) && r.verificationHistory.length ? `<h3 style="margin-top:18px">Verification history</h3><ul>${r.verificationHistory.map(h => `<li class="small">${esc(h.status || h.action || '')} — ${esc(h.note || '')} <span class="muted">(${timeAgo(h.createdAt)})</span></li>`).join('')}</ul>` : ''}
      <div id="flag-box" style="margin-top:18px">
        ${isAuthed() ? `<button class="btn btn-outline btn-sm" type="button" id="flag-btn">Flag this report</button>
        <span class="small muted"> Flag it if the information looks wrong or harmful — moderators will review it.</span>` : '<p class="small muted"><a href="#/auth">Sign in</a> to flag this report.</p>'}
      </div>
      ${isModPlus() ? `<div id="mod-category-box" style="margin-top:18px">
        <label for="mod-category-select"><strong>Moderator: change category</strong></label>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px">
          <select id="mod-category-select">${CATEGORIES.map(c => `<option value="${c}"${c === r.category ? ' selected' : ''}>${c[0].toUpperCase() + c.slice(1)}</option>`).join('')}</select>
          <button class="btn btn-outline btn-sm" type="button" id="mod-category-btn">Change category</button>
          <span class="small muted" id="mod-category-status"></span>
        </div>
      </div>` : ''}
      ${isModPlus() ? `<div id="mod-lgbt-box" style="margin-top:18px">
        <label for="mod-lgbt-select"><strong>Moderator: LGBT Safety section</strong></label>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px">
          <select id="mod-lgbt-select">
            <option value="false"${r.lgbt ? '' : ' selected'}>Not in LGBT Safety</option>
            <option value="true"${r.lgbt ? ' selected' : ''}>In LGBT Safety</option>
          </select>
          <button class="btn btn-outline btn-sm" type="button" id="mod-lgbt-btn">Save LGBT Safety setting</button>
          <span class="small muted" id="mod-lgbt-status"></span>
        </div>
        <p class="hint">Tag only when the LGBT angle is central and verified. This is also how older reports are added — one by one, after review.</p>
      </div>` : ''}
      ${isModPlus() ? `<div id="mod-location-box" style="margin-top:18px">
        <label for="mod-country-select"><strong>Moderator: correct location</strong></label>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px">
          <select id="mod-country-select">${countryOptions(r.country || '')}</select>
          <input id="mod-city-input" maxlength="80" placeholder="City (blank = whole country)" value="${esc(r.city || '')}" style="max-width:220px">
          <button class="btn btn-outline btn-sm" type="button" id="mod-location-btn">Change location</button>
          <span class="small muted" id="mod-location-status"></span>
        </div>
      </div>` : ''}
      <div id="msg-box" style="margin-top:12px"></div>
      <div id="confirm-box" style="margin-top:18px"></div>
      <section id="comments-section" style="margin-top:18px">
        <h3>Comments</h3>
        <div id="comments-list"><p class="muted">Loading comments…</p></div>
        <div id="comment-composer" style="margin-top:12px"></div>
      </section>
    </div>`;
  el.querySelectorAll('.report-photo').forEach((node) => {
    node.style.cursor = 'pointer';
    node.addEventListener('click', () => openImageViewer(r.photos[Number(node.dataset.photo)], node.alt));
  });
  const backLink = el.querySelector('#report-back-link');
  if (backLink) backLink.addEventListener('click', (e) => {
    // Return to wherever the reader came from (home feed, map, archive);
    // only fall back to home when there is no in-app history.
    if (window.history.length > 1) { e.preventDefault(); window.history.back(); }
  });
  const flagBtn = el.querySelector('#flag-btn');
  if (flagBtn) {
    flagBtn.addEventListener('click', async () => {
      const reason = prompt('Why are you flagging this report?');
      if (reason === null) return;
      try {
        await api(`/api/reports/${encodeURIComponent(id)}/flag`, { method: 'POST', body: { reason: reason.trim() || 'Flagged by a community member' } });
        toast('Thanks — moderators will review this report.');
        flagBtn.disabled = true;
      } catch (err) { toast(friendlyError(err)); }
    });
  }
  // Moderator/admin only: re-file this report under a different category.
  const modCatBtn = el.querySelector('#mod-category-btn');
  if (modCatBtn) {
    modCatBtn.addEventListener('click', async () => {
      const sel = el.querySelector('#mod-category-select');
      const status = el.querySelector('#mod-category-status');
      const category = sel.value;
      if (category === r.category) { status.textContent = 'Already filed under ' + category + '.'; return; }
      modCatBtn.disabled = true;
      status.textContent = 'Changing…';
      try {
        const data = await api(`/api/reports/${encodeURIComponent(id)}/category`, { method: 'PATCH', body: { category } });
        r.category = data.report?.category || category;
        const tag = el.querySelector('#report-category-tag');
        if (tag) tag.textContent = r.category;
        status.textContent = 'Category changed to ' + r.category + '.';
        toast('Category changed to ' + r.category + '.');
      } catch (err) {
        status.textContent = friendlyError(err);
        toast(friendlyError(err));
      } finally { modCatBtn.disabled = false; }
    });
  }
  // Moderator/admin only: add/remove this report from LGBT Safety.
  const modLgbtBtn = el.querySelector('#mod-lgbt-btn');
  if (modLgbtBtn) {
    modLgbtBtn.addEventListener('click', async () => {
      const sel = el.querySelector('#mod-lgbt-select');
      const status = el.querySelector('#mod-lgbt-status');
      const lgbt = sel.value === 'true';
      if (lgbt === !!r.lgbt) { status.textContent = lgbt ? 'Already in LGBT Safety.' : 'Already not in LGBT Safety.'; return; }
      modLgbtBtn.disabled = true;
      status.textContent = 'Saving…';
      try {
        const data = await api(`/api/reports/${encodeURIComponent(id)}/lgbt`, { method: 'PATCH', body: { lgbt } });
        r.lgbt = !!(data.report && data.report.lgbt);
        const tag = el.querySelector('#report-lgbt-tag');
        if (tag) tag.classList.toggle('hidden', !r.lgbt);
        status.textContent = r.lgbt ? 'Added to LGBT Safety.' : 'Removed from LGBT Safety.';
        toast(status.textContent);
      } catch (err) {
        status.textContent = friendlyError(err);
        toast(friendlyError(err));
      } finally { modLgbtBtn.disabled = false; }
    });
  }
  // Moderator/admin only: correct this report's country/city.
  const modLocBtn = el.querySelector('#mod-location-btn');
  if (modLocBtn) {
    modLocBtn.addEventListener('click', async () => {
      const country = el.querySelector('#mod-country-select').value;
      const city = el.querySelector('#mod-city-input').value.trim();
      const status = el.querySelector('#mod-location-status');
      if (country === r.country && city === (r.city || '')) { status.textContent = 'Already filed there.'; return; }
      modLocBtn.disabled = true; status.textContent = 'Changing…';
      try {
        const data = await api(`/api/reports/${encodeURIComponent(id)}/location`, { method: 'PATCH', body: { country, city } });
        r.country = data.report?.country || country; r.city = data.report?.city ?? city;
        status.textContent = 'Location changed to ' + [r.city, r.country].filter(Boolean).join(', ') + '. Refresh to see it on the report.';
        toast('Location corrected.');
      } catch (err) { status.textContent = friendlyError(err); toast(friendlyError(err)); }
      finally { modLocBtn.disabled = false; }
    });
  }
  // Message the author: the way to find and reach other members.
  const msgBox = el.querySelector('#msg-box');
  const me = currentUser();
  if (msgBox && isAuthed() && r.authorId && me && r.authorId !== me.id) {
    let authorName = 'the author';
    try {
      const u = await api('/api/users/' + encodeURIComponent(r.authorId));
      if (u && u.username) authorName = '@' + u.username;
    } catch { /* fall back to the generic label */ }
    msgBox.innerHTML = `<button class="btn btn-primary btn-sm" type="button" id="msg-author-btn">Message ${esc(authorName)}</button>
      <span class="small muted"> Ask ${esc(authorName)} for more details about this report.</span>`;
    const msgBtn = el.querySelector('#msg-author-btn');
    msgBtn.addEventListener('click', async () => {
      msgBtn.disabled = true;
      try {
        const data = await api('/api/conversations', { method: 'POST', body: { userId: r.authorId } });
        const conv = data.conversation || {};
        if (conv.id) location.hash = '#/messages/' + conv.id;
        else toast('Could not open the conversation.');
      } catch (err) { toast(friendlyError(err)); msgBtn.disabled = false; }
    });
  }

  // "Confirm — I saw this too" (toggle, not a like): confirms the report is real.
  const confirmBox = el.querySelector('#confirm-box');
  let confirmed = !!r.confirmedByMe;
  let confirmCount = typeof r.confirmCount === 'number' ? r.confirmCount : 0;
  function renderConfirmBtn() {
    confirmBox.innerHTML = `<button class="btn ${confirmed ? 'btn-primary' : 'btn-outline'}" type="button" id="confirm-btn" aria-pressed="${confirmed ? 'true' : 'false'}">${confirmed ? 'Confirmed — I saw this too' : 'Confirm — I saw this too'} (${confirmCount})</button>
      <span class="small muted"> ${confirmCount === 1 ? '1 person confirmed this report.' : confirmCount + ' people confirmed this report.'}</span>`;
    const btn = el.querySelector('#confirm-btn');
    btn.addEventListener('click', async () => {
      if (!isAuthed()) { toast('Sign in to confirm this report.'); return; }
      btn.disabled = true;
      try {
        const data = await api(`/api/reports/${encodeURIComponent(id)}/confirm`, { method: 'POST' });
        confirmed = !!data.confirmed;
        if (typeof data.confirmCount === 'number') confirmCount = data.confirmCount;
        renderConfirmBtn();
      } catch (err) { toast(friendlyError(err)); btn.disabled = false; }
    });
  }
  renderConfirmBtn();

  // Comments on this report.
  const commentsList = el.querySelector('#comments-list');
  const composerBox = el.querySelector('#comment-composer');
  function commentHtml(c) {
    const author = c.authorUsername || c.author?.username ? '@' + esc(c.authorUsername || c.author.username) : 'Someone';
    const canDelete = me && (c.authorId === me.id || isModPlus(me));
    return `<div style="padding:8px 0;border-top:1px solid var(--line-2)"><strong>${author}</strong> <span class="muted small">${timeAgo(c.createdAt)}</span>${canDelete ? ` <button class="btn btn-outline btn-sm" type="button" data-delete-comment="${esc(c.id)}">Delete</button>` : ''}<br>${esc(c.text)}</div>`;
  }
  async function loadComments() {
    try {
      const data = await api(`/api/reports/${encodeURIComponent(id)}/comments`);
      const comments = data.comments || [];
      commentsList.innerHTML = comments.length
        ? comments.map(commentHtml).join('')
        : '<p class="muted">No comments yet — be the first to share what you saw.</p>';
    } catch {
      commentsList.innerHTML = '<p class="muted">Comments could not be loaded.</p>';
    }
  }
  await loadComments();

  commentsList.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('[data-delete-comment]');
    if (!delBtn) return;
    if (!window.confirm('Delete this comment?')) return;
    delBtn.disabled = true;
    try {
      await api(`/api/reports/${encodeURIComponent(id)}/comments/${encodeURIComponent(delBtn.dataset.deleteComment)}`, { method: 'DELETE' });
      toast('Comment deleted.');
      await loadComments();
    } catch (err) { toast(friendlyError(err)); delBtn.disabled = false; }
  });

  if (isAuthed()) {
    composerBox.innerHTML = `
      <form id="comment-form">
        <div id="comment-error" class="error-box hidden"></div>
        <div class="field"><label for="comment-text">Add a comment</label>
          <textarea id="comment-text" maxlength="1000" style="min-height:70px" placeholder="What did you see? (max 1000 characters)"></textarea></div>
        <button class="btn btn-primary btn-sm" type="submit">Post comment</button>
      </form>`;
    el.querySelector('#comment-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = el.querySelector('#comment-error');
      errBox.classList.add('hidden');
      const text = el.querySelector('#comment-text').value.trim();
      if (!text) { errBox.textContent = 'Write a comment first.'; errBox.classList.remove('hidden'); return; }
      if (text.length > 1000) { errBox.textContent = 'Comments are limited to 1000 characters.'; errBox.classList.remove('hidden'); return; }
      const btn = el.querySelector('#comment-form button[type="submit"]');
      btn.disabled = true;
      try {
        await api(`/api/reports/${encodeURIComponent(id)}/comments`, { method: 'POST', body: { text } });
        el.querySelector('#comment-text').value = '';
        await loadComments();
      } catch (err) { errBox.textContent = friendlyError(err); errBox.classList.remove('hidden'); }
      finally { btn.disabled = false; }
    });
  } else {
    composerBox.innerHTML = '<p class="small muted"><a href="#/auth">Sign in</a> to add a comment.</p>';
  }
}
