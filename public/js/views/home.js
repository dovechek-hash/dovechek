// Home view: hero, country browser, latest verified reports, news feed.
import { api, COUNTRIES, esc, reportCard, emptyReports } from '../api.js';
import { toast } from '../app.js';

export async function renderHome(el) {
  el.innerHTML = `
    <section class="hero">
      <div class="hero-mark" aria-hidden="true">
        <svg viewBox="0 0 64 64" width="52" height="52"><path d="M32 3 54 10v15c0 14-9 26-22 32C19 51 10 39 10 25V10L32 3z" fill="#ffffff" opacity="0.14"/><path d="M16 37c7-1.5 11-6.5 13-12 .8-2.4 3.2-4 5.7-3.2l7.5 2.4c1.7.6 1.9 2.9.3 3.8l-4.6 2.6c1.4 5-1.2 10-6 11.8-5 1.9-11.4.2-15.9-5.4z" fill="#fff"/><circle cx="36.5" cy="25.5" r="1.6" fill="#0a1f3c"/><path d="M24 44l5 4 5-4" fill="none" stroke="#0d9488" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </div>
      <h1>Check Before You Go</h1>
      <p>Real safety reports from real people in your area — crime, flooding, road hazards, scams and more — verified by the community, so you can plan your journey with confidence.</p>
      <a class="btn btn-primary" href="#/map">Open the Safety Map</a>
      <a class="btn btn-ghost" href="#/report">Report something</a>
    </section>

    <section class="section">
      <h2>Browse by country</h2>
      <p class="muted">Pick a country, then a city, to see its latest verified reports.</p>
      <div class="country-grid" id="country-grid"></div>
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
      <div id="latest-reports" style="margin-top:14px"><p class="muted">Loading reports…</p></div>
    </section>

    <section class="section">
      <h2>Safety news</h2>
      <p class="muted">Recent safety-related news from public sources.</p>
      <div class="card" id="news-feed"><p class="muted">Loading news…</p></div>
    </section>

    <section class="section">
      <div class="card">
        <h3>Live incidents happening now</h3>
        <p class="muted">Community members reporting incidents as they unfold — text updates and comments, in real time.</p>
        <a class="btn btn-navy" href="#/live">View live incidents</a>
      </div>
    </section>

    <p class="footer-note">DOVECHEK is a community safety platform. Reports are community-submitted and verified by moderators — always use your own judgement and call local emergency services in an emergency. <a href="#/privacy">Privacy Policy</a> · <a href="#/terms">Terms of Service</a></p>`;

  const flags = { Canada: '🇨🇦', Nigeria: '🇳🇬', UK: '🇬🇧', US: '🇺🇸' };
  const grid = el.querySelector('#country-grid');
  grid.innerHTML = Object.keys(COUNTRIES).map(c => `
    <button type="button" class="country-card" data-country="${esc(c)}">
      <span class="flag" aria-hidden="true">${flags[c] || '🌍'}</span>
      <strong>${esc(c)}</strong><span>${COUNTRIES[c].length} major cities</span>
    </button>`).join('');

  let selectedCountry = '';
  grid.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-country]');
    if (!btn) return;
    selectedCountry = btn.dataset.country;
    el.querySelector('#city-row').classList.remove('hidden');
    el.querySelector('#city-title').textContent = selectedCountry + ' — choose a city';
    el.querySelector('#city-chips').innerHTML = COUNTRIES[selectedCountry].map(city =>
      `<button type="button" class="chip" data-city="${esc(city)}">${esc(city)}</button>`).join('');
    await loadLatest(selectedCountry);
  });
  el.querySelector('#city-chips').addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-city]');
    if (!chip) return;
    el.querySelectorAll('#city-chips .chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    location.hash = '#/map?country=' + encodeURIComponent(selectedCountry);
    toast('Showing ' + chip.dataset.city + ' on the Safety Map');
  });

  async function loadLatest(country) {
    const box = el.querySelector('#latest-reports');
    try {
      const q = new URLSearchParams({ status: 'verified', limit: '6' });
      if (country) q.set('country', country);
      const data = await api('/api/reports?' + q.toString(), { auth: false });
      const list = data.reports || [];
      box.innerHTML = list.length ? list.map(reportCard).join('') : emptyReports(country);
    } catch {
      box.innerHTML = `<div class="empty"><strong>Reports could not be loaded</strong><p>The server did not respond. Please try again in a moment.</p></div>`;
    }
  }
  await loadLatest('');

  // News feed — real RSS-backed articles from the API; honest empty state on failure.
  const newsBox = el.querySelector('#news-feed');
  try {
    const data = await api('/api/news', { auth: false });
    const articles = data.articles || [];
    newsBox.innerHTML = articles.length
      ? articles.map(a => `<div class="news-item"><a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${esc(a.title)}</a><div class="news-source">${esc(a.source || '')}${a.publishedAt ? ' · ' + new Date(a.publishedAt).toLocaleDateString() : ''}</div></div>`).join('')
      : `<p class="muted" style="margin:0">No safety news available right now. Please check back later.</p>`;
  } catch {
    newsBox.innerHTML = `<p class="muted" style="margin:0">News could not be loaded right now. Please check back later.</p>`;
  }
}
