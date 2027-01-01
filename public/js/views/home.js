// Home view: hero, Live-now, country browser, latest verified reports
// (category filters), safety news (source + country filters).
// Layout mirrors the in-Muse Space prototype: live first, then browse,
// then the feed.
import { api, PINNED_COUNTRIES, countryOptions, SUGGESTED_CITIES, CATEGORIES, esc, reportCard, emptyReports, timeAgo } from '../api.js?v=20270101a';
import { toast } from '../app.js?v=20270101a';

const NEWS_SOURCES_FALLBACK = [
  { name: 'CBC', country: 'Canada' }, { name: 'Global News', country: 'Canada' },
  { name: 'BBC', country: 'UK' }, { name: 'Premium Times', country: 'Nigeria' },
  { name: 'Vanguard', country: 'Nigeria' }, { name: 'Channels TV', country: 'Nigeria' },
  { name: 'NPR', country: 'US' },
];
const NEWS_COUNTRIES = ['Canada', 'Nigeria', 'UK', 'US'];

export async function renderHome(el) {
  el.innerHTML = `
    <section class="hero">
      <div class="hero-mark" aria-hidden="true">
        <svg viewBox="0 0 64 64" width="52" height="52"><path d="M32 3 54 10v15c0 14-9 26-22 32C19 51 10 39 10 25V10L32 3z" fill="#ffffff" opacity="0.14"/><path d="M16 37c7-1.5 11-6.5 13-12 .8-2.4 3.2-4 5.7-3.2l7.5 2.4c1.7.6 1.9 2.9.3 3.8l-4.6 2.6c1.4 5-1.2 10-6 11.8-5 1.9-11.4.2-15.9-5.4z" fill="#fff"/><circle cx="36.5" cy="25.5" r="1.6" fill="#0a1f3c"/><path d="M24 44l5 4 5-4" fill="none" stroke="#0d9488" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </div>
      <h1>Check Before You Go</h1>
      <p>Real safety reports from real people in your area — crime, flooding, road hazards, scams and more — verified by the community, so you can plan your journey with confidence.</p>
      <a class="btn btn-primary" href="#/map">Open the Safety Map</a>
      <a class="btn btn-ghost" href="/check">Safety Check a place</a>
      <a class="btn btn-ghost" href="#/report">Report something</a>
      <a class="btn btn-ghost" href="#/lgbt">LGBT Safety</a>
    </section>

    <section class="section">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap">
        <h2 style="margin:0">Live now</h2>
        <a href="#/live">Go live &rarr;</a>
      </div>
      <p class="muted">Members reporting incidents as they happen.</p>
      <div id="live-now-list" style="margin-top:14px"><p class="muted">Checking live incidents…</p></div>
    </section>

    <section class="section">
      <div class="card">
        <h2 style="margin-top:0">LGBT Safety</h2>
        <p class="muted">Verified updates concerning LGBT people — laws, raids, hate attacks, court decisions and travel warnings — by country and city. No account needed to read, and visits to that section are not measured with analytics.</p>
        <a class="btn btn-navy" href="#/lgbt">Open LGBT Safety</a>
      </div>
    </section>

    <section class="section">
      <h2>Browse by country</h2>
      <p class="muted">Pick a country, then a city, to see its latest verified reports.</p>
      <div class="country-grid" id="country-grid"></div>
      <div class="field" style="margin-top:14px;max-width:420px"><label for="browse-country">Or pick any country in the world</label>
        <select id="browse-country"><option value="">All countries</option>${countryOptions('')}</select></div>
      <div id="city-row" class="hidden" style="margin-top:14px">
        <h3 id="city-title"></h3>
        <div class="city-chips" id="city-chips"></div>
      </div>
    </section>

    <section class="section">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap">
        <h2 style="margin:0">Latest verified reports</h2>
        <a href="#/map">See all on the map &rarr;</a>
      </div>
      <div class="city-chips" id="report-filters" style="margin-top:12px"></div>
      <div id="latest-reports" style="margin-top:14px"><p class="muted">Loading reports…</p></div>
    </section>

    <section class="section">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap">
        <h2 style="margin:0">Safety news</h2>
        <a href="#/archive">Open the archive &rarr;</a>
      </div>
      <p class="muted">Recent safety-related news from CBC, Global News, BBC, Premium Times, Vanguard, Channels TV and NPR. Older stories stay in the archive — search them any time.</p>
      <div class="city-chips" id="news-source-chips" style="margin-top:12px"></div>
      <div class="city-chips" id="news-country-chips" style="margin-top:8px"></div>
      <div class="card" id="news-feed" style="margin-top:14px"><p class="muted">Loading news…</p></div>
      <p style="text-align:center;margin-top:14px"><a class="btn btn-navy" href="#/archive">Search the full archive</a></p>
    </section>

    <p class="footer-note">DOVECHEK is a community safety platform. Reports are community-submitted and verified by moderators — always use your own judgement and call local emergency services in an emergency. <a href="#/privacy">Privacy Policy</a> · <a href="#/terms">Terms of Service</a></p>`;

  // --- Live now (active threads; most recently ended one when none are live) ---
  const liveBox = el.querySelector('#live-now-list');
  async function loadLiveNow() {
    try {
      const data = await api('/api/live', { auth: false });
      const streams = data.streams || [];
      if (streams.length) {
        liveBox.innerHTML = streams.slice(0, 3).map(s => `
          <article class="card" style="margin-bottom:12px">
            <span class="live-badge">● Live</span>
            <h3 style="margin-top:8px"><a href="#/live">${esc(s.title)}</a></h3>
            <div class="report-meta">${esc([s.city, s.country].filter(Boolean).join(', '))} · started ${timeAgo(s.createdAt)}${s.authorUsername ? ' · by @' + esc(s.authorUsername) : ''}</div>
            <p class="report-desc">${esc(s.description || '')}</p>
          </article>`).join('') + `<a class="btn btn-navy" href="#/live">View live incidents</a>`;
        return;
      }
      const ended = await api('/api/live?status=ended', { auth: false });
      const last = (ended.streams || [])[0];
      liveBox.innerHTML = last
        ? `<div class="card"><span class="tag tag-pending">Ended</span>
            <h3 style="margin-top:8px">${esc(last.title)}</h3>
            <div class="report-meta">${esc([last.city, last.country].filter(Boolean).join(', '))} · ended ${timeAgo(last.updatedAt || last.createdAt)}</div>
            <a class="btn btn-navy" href="#/live">Go live</a></div>`
        : `<div class="card"><p class="muted" style="margin:0 0 12px">Nobody is reporting live right now. When someone goes live, their incident thread appears here.</p><a class="btn btn-navy" href="#/live">Go live</a></div>`;
    } catch {
      liveBox.innerHTML = `<p class="muted">Live incidents could not be loaded right now.</p>`;
    }
  }
  loadLiveNow();

  // --- Browse by country ---
  const flags = { Canada: '🇨🇦', Nigeria: '🇳🇬', UK: '🇬🇧', US: '🇺🇸' };
  const grid = el.querySelector('#country-grid');
  grid.innerHTML = PINNED_COUNTRIES.map(c => `
    <button type="button" class="country-card" data-country="${esc(c)}">
      <span class="flag" aria-hidden="true">${flags[c] || '🌍'}</span>
      <strong>${esc(c)}</strong><span>${(SUGGESTED_CITIES[c] || []).length} major cities</span>
    </button>`).join('');

  let selectedCountry = '';
  let selectedCategory = '';
  async function browseCountry(country) {
    selectedCountry = country;
    const cities = SUGGESTED_CITIES[selectedCountry] || [];
    el.querySelector('#city-row').classList.toggle('hidden', !selectedCountry || !cities.length);
    el.querySelector('#city-title').textContent = selectedCountry + ' — choose a city';
    el.querySelector('#city-chips').innerHTML = cities.map(city =>
      `<button type="button" class="chip" data-city="${esc(city)}">${esc(city)}</button>`).join('');
    await loadLatest(selectedCountry, selectedCategory);
  }
  grid.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-country]');
    if (!btn) return;
    el.querySelector('#browse-country').value = btn.dataset.country;
    await browseCountry(btn.dataset.country);
  });
  el.querySelector('#browse-country').addEventListener('change', async (e) => {
    await browseCountry(e.target.value);
  });
  el.querySelector('#city-chips').addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-city]');
    if (!chip) return;
    el.querySelectorAll('#city-chips .chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    location.hash = '#/map?country=' + encodeURIComponent(selectedCountry);
    toast('Showing ' + chip.dataset.city + ' on the Safety Map');
  });

  // --- Latest verified reports, with category filters ---
  const reportFilters = el.querySelector('#report-filters');
  const catLabel = c => c.charAt(0).toUpperCase() + c.slice(1);
  reportFilters.innerHTML = `<button type="button" class="chip active" data-category="">All updates</button>` +
    CATEGORIES.map(c => `<button type="button" class="chip" data-category="${esc(c)}">${esc(catLabel(c))}</button>`).join('');
  reportFilters.addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-category]');
    if (!chip) return;
    reportFilters.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    selectedCategory = chip.dataset.category;
    await loadLatest(selectedCountry, selectedCategory);
  });

  async function loadLatest(country, category) {
    const box = el.querySelector('#latest-reports');
    try {
      const q = new URLSearchParams({ status: 'verified', limit: '6' });
      if (country) q.set('country', country);
      if (category) q.set('category', category);
      const data = await api('/api/reports?' + q.toString(), { auth: false });
      const list = data.reports || [];
      box.innerHTML = list.length ? list.map(reportCard).join('') : emptyReports(country);
    } catch {
      box.innerHTML = `<div class="empty"><strong>Reports could not be loaded</strong><p>The server did not respond. Please try again in a moment.</p></div>`;
    }
  }
  await loadLatest('', '');

  // --- Safety news, with source + country filter chips ---
  const newsBox = el.querySelector('#news-feed');
  const sourceChips = el.querySelector('#news-source-chips');
  const countryChips = el.querySelector('#news-country-chips');
  let newsSource = '';
  let newsCountry = '';

  function renderNewsChips(sources) {
    const list = (sources && sources.length ? sources : NEWS_SOURCES_FALLBACK);
    sourceChips.innerHTML = `<button type="button" class="chip${newsSource ? '' : ' active'}" data-source="">All sources</button>` +
      list.map(s => `<button type="button" class="chip${newsSource === s.name ? ' active' : ''}" data-source="${esc(s.name)}">${esc(s.name)}</button>`).join('');
    countryChips.innerHTML = `<button type="button" class="chip${newsCountry ? '' : ' active'}" data-country="">All countries</button>` +
      NEWS_COUNTRIES.map(c => `<button type="button" class="chip${newsCountry === c ? ' active' : ''}" data-country="${esc(c)}">${esc(c)}</button>`).join('');
  }
  sourceChips.addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-source]');
    if (!chip) return;
    newsSource = chip.dataset.source;
    await loadNews();
  });
  countryChips.addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-country]');
    if (!chip) return;
    newsCountry = chip.dataset.country;
    await loadNews();
  });

  async function loadNews() {
    newsBox.innerHTML = `<p class="muted">Loading news…</p>`;
    try {
      const q = new URLSearchParams();
      if (newsSource) q.set('source', newsSource);
      if (newsCountry) q.set('country', newsCountry);
      const data = await api('/api/news?' + q.toString(), { auth: false });
      const articles = data.articles || [];
      newsBox.innerHTML = articles.length
        ? articles.map(a => {
            const readHref = '#/news/read?url=' + encodeURIComponent(a.url);
            const img = a.imageUrl ? `<a href="${readHref}"><img class="news-card-img" src="${esc(a.imageUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer"></a>` : '';
            return `<article class="news-card">${img}<div class="news-card-body"><a class="news-card-title" href="${readHref}">${esc(a.title)}</a><div class="news-source">${esc(a.source || '')}${a.publishedAt ? ' · ' + new Date(a.publishedAt).toLocaleDateString() : ''} · <a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Open original ↗</a> · <a href="${readHref}">${a.commentCount || 0} comments</a></div></div></article>`;
          }).join('')
        : `<p class="muted" style="margin:0">No safety news available right now. Please check back later.</p>`;
      renderNewsChips(data.sources);
    } catch {
      newsBox.innerHTML = `<p class="muted" style="margin:0">News could not be loaded right now. Please check back later.</p>`;
      renderNewsChips(null);
    }
  }
  await loadNews();
}
