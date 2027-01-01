// Hash router for the DOVECHEK SPA.
import { renderHome } from './views/home.js?v=20270101a';
import { renderMap } from './views/map.js?v=20261229a';
import { renderReport, renderReportDetail } from './views/report.js?v=20270101a';
import { renderAlerts } from './views/alerts.js?v=20261229a';
import { renderProfile } from './views/profile.js?v=20261229a';
import { renderSettings } from './views/settings.js?v=20261229a';
import { renderMessages, renderConversation } from './views/messages.js?v=20261229a';
import { renderCall } from './views/calls.js?v=20261229a';
import { renderLive } from './views/live.js?v=20261229a';
import { renderNewsReader } from './views/newsReader.js?v=20261229a';
import { renderArchive } from './views/archive.js?v=20270101a';
import { renderLgbtSafety } from './views/lgbtSafety.js?v=20270101a';
import { renderAuth } from './views/authView.js?v=20261229a';
import { renderLegal } from './views/legal.js?v=20261229a';
import { renderAdmin } from './views/admin.js?v=20261229a';

const routes = [
  { re: /^#\/home\/?$/, fn: renderHome, tab: 'home' },
  { re: /^#\/?$/, fn: renderHome, tab: 'home' },
  { re: /^#\/map\/?$/, fn: renderMap, tab: 'map' },
  { re: /^#\/report\/([^/]+)$/, fn: (el, m) => renderReportDetail(el, m[1]), tab: 'report' },
  { re: /^#\/report\/?$/, fn: renderReport, tab: 'report' },
  { re: /^#\/alerts\/?$/, fn: renderAlerts, tab: 'alerts' },
  { re: /^#\/profile\/?$/, fn: renderProfile, tab: 'profile' },
  { re: /^#\/settings\/?$/, fn: renderSettings, tab: 'profile' },
  { re: /^#\/messages\/calls$/, fn: (el) => renderMessages(el, 'calls'), tab: 'messages' },
  { re: /^#\/messages\/([^/]+)$/, fn: (el, m) => renderConversation(el, m[1]), tab: 'messages' },
  { re: /^#\/messages\/?$/, fn: renderMessages, tab: 'messages' },
  { re: /^#\/call\/([^/]+)$/, fn: (el, m) => renderCall(el, m[1]), tab: null },
  { re: /^#\/live\/?$/, fn: renderLive, tab: null },
  { re: /^#\/news\/read$/, fn: (el) => renderNewsReader(el), tab: 'home' },
  { re: /^#\/archive\/?$/, fn: renderArchive, tab: 'home' },
  { re: /^#\/lgbt\/?$/, fn: renderLgbtSafety, tab: 'home' },
  { re: /^#\/lgbt-safety\/?$/, fn: renderLgbtSafety, tab: 'home' },
  { re: /^#\/auth\/?$/, fn: renderAuth, tab: null },
  { re: /^#\/privacy\/?$/, fn: (el) => renderLegal(el, 'privacy'), tab: null },
  { re: /^#\/terms\/?$/, fn: (el) => renderLegal(el, 'terms'), tab: null },
  { re: /^#\/admin\/?$/, fn: renderAdmin, tab: 'profile' },
];

export function currentHash() { return location.hash || '#/home'; }

export function navigate(hash) { location.hash = hash; }

export async function route() {
  const el = document.getElementById('app');
  // Strip any "?query" before matching; views that need it read location.hash themselves.
  const hash = currentHash().split('?')[0];
  for (const r of routes) {
    const m = hash.match(r.re);
    if (m) {
      document.querySelectorAll('.bottomnav .nav-item').forEach(a => {
        a.classList.toggle('active', r.tab && a.dataset.route === r.tab);
      });
      window.scrollTo({ top: 0 });
      try { await r.fn(el, m); } catch (e) {
        console.error(e);
        el.innerHTML = `<div class="card"><h1>Something went wrong</h1><p class="muted">We could not load this page. Please try again.</p><a class="btn btn-navy" href="#/home">Back to Home</a></div>`;
      }
      return;
    }
  }
  el.innerHTML = `<div class="card"><h1>Page not found</h1><p class="muted">That page does not exist.</p><a class="btn btn-navy" href="#/home">Back to Home</a></div>`;
}

export function initRouter() {
  window.addEventListener('hashchange', route);
  route();
}
