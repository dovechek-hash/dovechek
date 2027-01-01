// LGBT Safety section (Jan 1, 2027): latest verified updates concerning
// LGBT people, filterable by country/city. Public — no login needed, and
// reading it never requires declaring an identity. This route is excluded
// from analytics (see public/js/analytics.js: the Google tag is not loaded
// for this section and no page view is sent for it).
import { api, countryOptions, esc, reportCard } from '../api.js?v=20270101a';

export async function renderLgbtSafety(el) {
  const params = new URLSearchParams((location.hash.split('?')[1] || ''));
  let country = params.get('country') || '';
  let city = params.get('city') || '';

  el.innerHTML = `
    <section class="section">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
        <div>
          <h2 style="margin:0">LGBT Safety</h2>
          <p class="muted" style="max-width:620px">Verified updates concerning LGBT people — changing laws, raids and arrests, hate attacks, court decisions, travel warnings and event-safety notices — with dates, so you can judge for yourself before you go.</p>
        </div>
        <button type="button" class="btn btn-navy" id="lgbt-quick-exit" title="Leave this page immediately">Quick exit</button>
      </div>

      <div class="notice-box" role="note" style="margin:14px 0">
        <strong>Your privacy here:</strong> you do not need an account to read this section, and DOVECHEK does not measure visits to it with analytics.
        The <strong>Quick exit</strong> button takes you straight to the neutral Safety Check page.
        Please know DOVECHEK cannot erase your browser history or hide this visit from your network provider — if that is a risk, consider a private/incognito window.
      </div>

      <div class="card" aria-label="Filter by place" style="margin-bottom:14px">
        <div class="field-row">
          <div class="field"><label for="lgbt-country">Country</label>
            <select id="lgbt-country"><option value="">All countries</option>${countryOptions(country)}</select></div>
          <div class="field"><label for="lgbt-city">City (optional)</label>
            <input id="lgbt-city" maxlength="80" placeholder="Whole country — or type a city" autocomplete="off" value="${esc(city)}"></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-primary" id="lgbt-check">Check</button>
          <button type="button" class="btn btn-outline" id="lgbt-clear">Show all countries</button>
        </div>
      </div>

      <div class="check-note" role="note" style="border-left:4px solid #D93036;background:#fff;border-radius:10px;padding:14px 16px;margin:18px 0;box-shadow:var(--shadow)">
        <strong>How to read this page:</strong> DOVECHEK shows dated, verified evidence only — we never label a place simply “safe” or “unsafe”, and no update here does not mean a place is safe.
        This is general safety information, not personal legal advice. Laws change; check your position with a qualified local adviser or a trusted organisation, and call local emergency services in an emergency.
      </div>

      <h3 id="lgbt-heading">Latest verified updates</h3>
      <div id="lgbt-list" style="margin-top:10px"><p class="muted">Loading updates…</p></div>
      <div style="text-align:center;margin-top:16px">
        <button type="button" class="btn btn-navy hidden" id="lgbt-more">Load more</button>
      </div>

      <p class="footer-note">Reports are verified by moderators before they appear here. DOVECHEK does not publish names, photos or exact private locations that could identify or endanger private individuals.
      <a href="#/archive">Archive</a> · <a href="/check">Safety Check</a> · <a href="#/privacy">Privacy Policy</a></p>
    </section>`;

  // Quick exit: replace this history entry with a neutral page.
  el.querySelector('#lgbt-quick-exit').addEventListener('click', () => {
    document.title = 'Safety Check — DOVECHEK | Check Before You Go';
    location.replace('/check');
  });

  const listBox = el.querySelector('#lgbt-list');
  const heading = el.querySelector('#lgbt-heading');
  const moreBtn = el.querySelector('#lgbt-more');
  const countrySel = el.querySelector('#lgbt-country');
  const cityInput = el.querySelector('#lgbt-city');
  const PAGE = 20;
  let offset = 0, total = 0, loaded = 0;

  function placeLabel() {
    if (city && country) return city + ', ' + country;
    return country || 'all countries';
  }

  async function load(reset) {
    if (reset) { offset = 0; loaded = 0; listBox.innerHTML = '<p class="muted">Loading updates…</p>'; }
    heading.textContent = 'Latest verified updates — ' + placeLabel();
    moreBtn.disabled = true;
    try {
      const q = new URLSearchParams({ status: 'verified', lgbt: '1', limit: String(PAGE), offset: String(offset) });
      if (country) q.set('country', country);
      if (city) q.set('city', city);
      const data = await api('/api/reports?' + q.toString(), { auth: false });
      const list = data.reports || [];
      total = data.total || 0;
      offset += list.length;
      loaded += list.length;
      const html = list.map(reportCard).join('');
      if (reset) {
        listBox.innerHTML = html || `<div class="empty"><strong>No verified LGBT Safety updates here yet</strong>
          <p>Nothing verified has been filed for ${esc(placeLabel())} in this section yet. That does not mean a place is safe — check the <a href="/check">Safety Check</a> page and the <a href="#/archive">archive</a> for general updates, and use your own judgement.</p></div>`;
      } else if (html) {
        listBox.insertAdjacentHTML('beforeend', html);
      }
    } catch {
      if (reset) listBox.innerHTML = '<div class="empty"><strong>Updates could not be loaded</strong><p>The server did not respond. Please try again in a moment.</p></div>';
    } finally {
      moreBtn.disabled = false;
      moreBtn.classList.toggle('hidden', loaded >= total);
    }
  }

  function applyFilter() {
    country = countrySel.value;
    city = cityInput.value.trim();
    // Keep the place in the hash so the filtered view can be bookmarked
    // by the reader themselves; nothing is sent to analytics.
    const q = new URLSearchParams();
    if (country) q.set('country', country);
    if (city) q.set('city', city);
    const hash = '#/lgbt' + (q.toString() ? '?' + q.toString() : '');
    try { history.replaceState(null, '', hash); } catch { /* older browser */ }
    load(true);
  }

  el.querySelector('#lgbt-check').addEventListener('click', applyFilter);
  countrySel.addEventListener('change', applyFilter);
  cityInput.addEventListener('change', applyFilter);
  el.querySelector('#lgbt-clear').addEventListener('click', () => {
    countrySel.value = ''; cityInput.value = ''; applyFilter();
  });
  moreBtn.addEventListener('click', () => load(false));

  await load(true);
}
