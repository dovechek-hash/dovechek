// Alerts view: list from /api/alerts, mark read.
import { api, esc, timeAgo } from '../api.js?v=20261223h';
import { isAuthed, friendlyError } from '../auth.js?v=20261223h';
import { toast } from '../app.js?v=20261223h';

export async function renderAlerts(el) {
  if (!isAuthed()) {
    el.innerHTML = `<div class="card auth-card"><h1>Alerts</h1><p class="muted">Sign in to see alerts about your reports, verification outcomes and new verified reports near you.</p><a class="btn btn-primary btn-block" href="#/auth">Sign in</a></div>`;
    return;
  }
  el.innerHTML = `<div class="page-head"><h1>Alerts</h1><p>Verification outcomes on your reports, moderator notices, and new verified reports in your area.</p></div>
    <div id="alerts-list"><p class="muted">Loading alerts…</p></div>`;
  const box = el.querySelector('#alerts-list');
  try {
    const data = await api('/api/alerts');
    const alerts = data.alerts || [];
    if (!alerts.length) {
      box.innerHTML = `<div class="empty"><strong>No alerts yet</strong><p>When a report you submitted is verified, or a new verified report appears in your area, it will show up here.</p></div>`;
      return;
    }
    box.innerHTML = `<div class="card">${alerts.map(a => `
      <div class="alert-item" data-id="${esc(a.id)}">
        <span class="alert-dot ${a.read ? 'read' : ''}"></span>
        <div style="flex:1"><p>${esc(a.message || a.title || 'Alert')}</p><div class="meta">${timeAgo(a.createdAt)}</div></div>
        ${a.read ? '<span class="small muted">Read</span>' : `<button class="btn btn-outline btn-sm" type="button" data-read="${esc(a.id)}">Mark read</button>`}
      </div>`).join('')}</div>`;
    box.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-read]');
      if (!btn) return;
      btn.disabled = true;
      try {
        await api('/api/alerts/' + encodeURIComponent(btn.dataset.read) + '/read', { method: 'PATCH' });
        const item = btn.closest('.alert-item');
        item.querySelector('.alert-dot').classList.add('read');
        btn.outerHTML = '<span class="small muted">Read</span>';
        window.dispatchEvent(new Event('dovechek:alerts-read'));
      } catch (err) { toast(friendlyError(err)); btn.disabled = false; }
    });
  } catch (err) {
    box.innerHTML = `<div class="empty"><strong>Alerts could not be loaded</strong><p>${esc(friendlyError(err))}</p></div>`;
  }
}
