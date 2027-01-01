// Archive view: every verified DOVECHEK update and every stored agency
// story, searchable by word/place and filterable by category (DOVECHEK tab)
// or publisher (Agency tab). Public — no login needed.
import { api, CATEGORIES, esc, reportCard } from '../api.js?v=20270101a';

const PAGE = 20;
const NEWS_SOURCES_FALLBACK = ['CBC', 'Global News', 'BBC', 'Premium Times', 'Vanguard', 'Channels TV', 'NPR'];
const catLabel = c => c.charAt(0).toUpperCase() + c.slice(1);

export async function renderArchive(el) {
  const params = new URLSearchParams((location.hash.split('?')[1] || ''));
  let tab = params.get('tab') === 'agency' ? 'agency' : 'dovechek';
  const state = {
    dovechek: { q: '', filter: '', offset: 0, total: 0, loaded: 0 },
    agency: { q: '', filter: '', offset: 0, total: 0, loaded: 0 },
  };
  let sources = NEWS_SOURCES_FALLBACK.slice();

  el.innerHTML = `
    <section class="section">
      <h2>Archive</h2>
      <p class="muted">Every verified DOVECHEK update and agency story we have received — search by word or place, or filter by category and publisher. Nothing here is deleted. Looking for updates concerning LGBT people? Open the <a href="#/lgbt">LGBT Safety section</a> — no account needed, and visits there are not measured with analytics.</p>
      <div class="archive-tabs" role="tablist">
        <button type="button" class="archive-tab" data-tab="dovechek" role="tab">DOVECHEK News</button>
        <button type="button" class="archive-tab" data-tab="agency" role="tab">Agency News</button>
      </div>
      <div class="field archive-search">
        <input id="archive-q" type="search" placeholder="Search the archive — try a place or word, e.g. Lagos" aria-label="Search the archive" autocomplete="off">
      </div>
      <div class="city-chips" id="archive-chips" style="margin-top:4px"></div>
      <p class="muted" id="archive-count" style="margin-top:14px"></p>
      <div id="archive-list" style="margin-top:10px"><p class="muted">Loading archive…</p></div>
      <div style="text-align:center;margin-top:16px">
        <button type="button" class="btn btn-navy hidden" id="archive-more">Load more</button>
      </div>
    </section>`;

  const listBox = el.querySelector('#archive-list');
  const countBox = el.querySelector('#archive-count');
  const chipsBox = el.querySelector('#archive-chips');
  const moreBtn = el.querySelector('#archive-more');
  const searchInput = el.querySelector('#archive-q');

  function renderTabs() {
    el.querySelectorAll('.archive-tab').forEach(b => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  function renderChips() {
    const s = state[tab];
    const options = tab === 'dovechek'
      ? [{ value: '', label: 'All categories' }].concat(CATEGORIES.map(c => ({ value: c, label: catLabel(c) })))
      : [{ value: '', label: 'All publishers' }].concat(sources.map(n => ({ value: n, label: n })));
    chipsBox.innerHTML = options.map(o =>
      `<button type="button" class="chip${s.filter === o.value ? ' active' : ''}" data-filter="${esc(o.value)}">${esc(o.label)}</button>`).join('');
  }
  function agencyCard(a) {
    const readHref = '#/news/read?url=' + encodeURIComponent(a.url);
    const img = a.imageUrl ? `<a href="${readHref}"><img class="news-card-img" src="${esc(a.imageUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer"></a>` : '';
    const date = a.publishedAt ? new Date(a.publishedAt).toLocaleDateString() : '';
    return `<article class="news-card">${img}<div class="news-card-body"><a class="news-card-title" href="${readHref}">${esc(a.title)}</a><div class="news-source">${esc(a.source || '')}${date ? ' · ' + esc(date) : ''} · <a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Open original ↗</a> · <a href="${readHref}">${a.commentCount || 0} comments</a></div></div></article>`;
  }
  function updateChrome() {
    const s = state[tab];
    countBox.textContent = s.total
      ? `Showing ${s.loaded} of ${s.total} ${tab === 'dovechek' ? 'updates' : 'stories'}`
      : '';
    moreBtn.classList.toggle('hidden', s.loaded >= s.total);
  }

  async function load(reset) {
    const s = state[tab];
    if (reset) { s.offset = 0; s.loaded = 0; listBox.innerHTML = '<p class="muted">Loading archive…</p>'; }
    moreBtn.disabled = true;
    try {
      let html = '', count = 0;
      if (tab === 'dovechek') {
        const q = new URLSearchParams({ status: 'verified', limit: String(PAGE), offset: String(s.offset) });
        if (s.q) q.set('q', s.q);
        if (s.filter) q.set('category', s.filter);
        const data = await api('/api/reports?' + q.toString(), { auth: false });
        const list = data.reports || [];
        s.total = data.total || 0;
        count = list.length;
        html = list.map(reportCard).join('');
      } else {
        const q = new URLSearchParams({ limit: String(PAGE), offset: String(s.offset) });
        if (s.q) q.set('q', s.q);
        if (s.filter) q.set('source', s.filter);
        const data = await api('/api/news/archive?' + q.toString(), { auth: false });
        const list = data.articles || [];
        s.total = data.total || 0;
        if (Array.isArray(data.sources) && data.sources.length) {
          sources = data.sources.map(x => x.name).filter(Boolean);
          renderChips();
        }
        count = list.length;
        html = list.map(agencyCard).join('');
      }
      s.offset += count;
      s.loaded += count;
      if (reset) {
        listBox.innerHTML = html || `<div class="empty"><strong>Nothing found</strong><p>No ${tab === 'dovechek' ? 'updates' : 'stories'} match${s.q ? ' “' + esc(s.q) + '”' : ''} yet. Try another word, or clear the filter.</p></div>`;
      } else if (html) {
        listBox.insertAdjacentHTML('beforeend', html);
      }
    } catch {
      if (reset) listBox.innerHTML = '<div class="empty"><strong>Archive could not be loaded</strong><p>The server did not respond. Please try again in a moment.</p></div>';
    } finally {
      moreBtn.disabled = false;
      updateChrome();
    }
  }

  el.querySelector('.archive-tabs').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn || btn.dataset.tab === tab) return;
    tab = btn.dataset.tab;
    searchInput.value = state[tab].q;
    renderTabs(); renderChips();
    await load(true);
  });
  chipsBox.addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-filter]');
    if (!chip) return;
    state[tab].filter = chip.dataset.filter;
    renderChips();
    await load(true);
  });
  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      state[tab].q = searchInput.value.trim();
      await load(true);
    }, 300);
  });
  moreBtn.addEventListener('click', () => load(false));

  renderTabs(); renderChips();
  await load(true);
}
