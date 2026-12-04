// Admin / moderation UI: verify reports, flag queue, role grants, restrict
// accounts with a reason, moderation action log. Moderator+ only.
import { api, esc, timeAgo } from '../api.js';
import { currentUser, isAuthed, isModPlus, isAdmin, friendlyError } from '../auth.js';
import { toast } from '../app.js';

export async function renderAdmin(el) {
  const u = currentUser();
  if (!isAuthed() || !isModPlus(u)) {
    el.innerHTML = `<div class="card auth-card"><h1>Moderation</h1><p class="muted">This area is for DOVECHEK moderators and administrators only. If you believe you should have access, contact an administrator.</p><a class="btn btn-navy btn-block" href="#/home">Back to Home</a></div>`;
    return;
  }
  el.innerHTML = `
    <div class="page-head"><h1>Moderation &amp; admin</h1><p>Review reports, handle flags, manage roles and restrictions. Every action is logged with a reason.</p></div>
    <div class="toolbar">
      <div class="seg">
        <button type="button" data-panel="review" class="active">Review queue</button>
        <button type="button" data-panel="flags">Flag queue</button>
        ${isAdmin(u) ? '<button type="button" data-panel="users">Users</button>' : ''}
        <button type="button" data-panel="log">Action log</button>
      </div>
    </div>
    <div id="admin-panel"><p class="muted">Loading…</p></div>`;

  const panel = el.querySelector('#admin-panel');
  let currentPanel = 'review';

  el.querySelectorAll('[data-panel]').forEach(btn => btn.addEventListener('click', () => {
    el.querySelectorAll('[data-panel]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentPanel = btn.dataset.panel;
    loadPanel();
  }));

  async function loadPanel() {
    if (currentPanel === 'review') return renderReview();
    if (currentPanel === 'flags') return renderFlags();
    if (currentPanel === 'users') return renderUsers();
    if (currentPanel === 'log') return renderLog();
  }

  async function renderReview() {
    panel.innerHTML = '<p class="muted">Loading pending reports…</p>';
    try {
      const data = await api('/api/reports?status=pending&limit=50');
      const list = data.reports || [];
      if (!list.length) { panel.innerHTML = `<div class="empty"><strong>Review queue is clear</strong><p>No reports are waiting for verification right now.</p></div>`; return; }
      panel.innerHTML = list.map(r => `
        <article class="report-card" data-report="${esc(r.id)}">
          <h3><a href="#/report/${esc(r.id)}">${esc(r.title)}</a></h3>
          <div class="report-meta">${esc([r.city, r.country].filter(Boolean).join(', '))} · ${timeAgo(r.createdAt)}${r.author?.username || r.authorUsername ? ' · by @' + esc(r.author?.username || r.authorUsername) : ''}</div>
          <div style="margin-bottom:6px"><span class="tag tag-cat">${esc(r.category)}</span><span class="tag tag-sev-${esc(r.severity)}">${esc(r.severity)}</span></div>
          <p class="report-desc">${esc(r.description || '')}</p>
          ${Array.isArray(r.photos) && r.photos.length ? `<img src="${esc(r.photos[0])}" alt="Report photo" style="max-height:160px;border-radius:10px">` : ''}
          <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
            <button class="btn btn-primary btn-sm" type="button" data-verify="verified" data-id="${esc(r.id)}">Verify</button>
            <button class="btn btn-danger btn-sm" type="button" data-verify="rejected" data-id="${esc(r.id)}">Reject</button>
          </div>
        </article>`).join('');
    } catch (err) { panel.innerHTML = `<div class="empty"><strong>Could not load the review queue</strong><p>${esc(friendlyError(err))}</p></div>`; }
  }

  panel.addEventListener('click', async (e) => {
    const vBtn = e.target.closest('[data-verify]');
    if (vBtn) {
      const note = prompt(vBtn.dataset.verify === 'verified' ? 'Verification note (optional):' : 'Reason for rejection (shown to the author):');
      if (note === null) return;
      vBtn.disabled = true;
      try {
        await api(`/api/reports/${encodeURIComponent(vBtn.dataset.id)}/verify`, { method: 'POST', body: { status: vBtn.dataset.verify, note: note.trim() } });
        toast(vBtn.dataset.verify === 'verified' ? 'Report verified.' : 'Report rejected.');
        loadPanel();
      } catch (err) { toast(friendlyError(err)); vBtn.disabled = false; }
      return;
    }
    const msgBtn = e.target.closest('[data-message-user]');
    if (msgBtn) {
      msgBtn.disabled = true;
      try {
        const data = await api('/api/conversations', { method: 'POST', body: { userId: msgBtn.dataset.messageUser } });
        location.hash = '#/messages/' + (data.conversation?.id || data.id);
      } catch (err) { toast(friendlyError(err)); msgBtn.disabled = false; }
      return;
    }
    const flagBtn = e.target.closest('[data-flag-resolve]');
    if (flagBtn) {
      const reason = prompt('Resolution note (recorded in the moderation log):');
      if (reason === null) return;
      try {
        await api(`/api/admin/flags/${encodeURIComponent(flagBtn.dataset.flagResolve)}/resolve`, { method: 'POST', body: { reason: reason.trim() || 'Reviewed by moderator' } });
        toast('Flag resolved.');
        loadPanel();
      } catch (err) { toast(friendlyError(err) + ' — the flag may need to be handled from the report page.'); }
      return;
    }
    const roleBtn = e.target.closest('[data-role]');
    if (roleBtn) {
      const reason = prompt(`Change this user's role to "${roleBtn.dataset.role}"? A reason is recorded in the moderation log.`);
      if (reason === null) return;
      try {
        await api(`/api/admin/users/${encodeURIComponent(roleBtn.dataset.user)}/role`, { method: 'POST', body: { role: roleBtn.dataset.role, reason: reason.trim() } });
        toast('Role updated.');
        loadPanel();
      } catch (err) { toast(friendlyError(err)); }
      return;
    }
    const restrictBtn = e.target.closest('[data-restrict]');
    if (restrictBtn) {
      const restricted = restrictBtn.dataset.restrict === 'true';
      const reason = prompt(restricted ? 'Reason for restricting this account (they will not be able to post reports or messages):' : 'Reason for lifting the restriction:');
      if (reason === null || !reason.trim()) { toast('A reason is required.'); return; }
      try {
        await api(`/api/admin/users/${encodeURIComponent(restrictBtn.dataset.user)}/restrict`, { method: 'POST', body: { restricted, reason: reason.trim() } });
        toast(restricted ? 'Account restricted.' : 'Restriction lifted.');
        loadPanel();
      } catch (err) { toast(friendlyError(err)); }
    }
  });

  async function renderFlags() {
    panel.innerHTML = '<p class="muted">Loading flags…</p>';
    try {
      const data = await api('/api/admin/flags');
      const flags = data.flags || [];
      if (!flags.length) { panel.innerHTML = `<div class="empty"><strong>No flags waiting</strong><p>When a member flags a report, it appears here for review.</p></div>`; return; }
      panel.innerHTML = `<div class="card">${flags.map(f => `
        <div class="log-item"><p><strong>Flagged report:</strong> <a href="#/report/${esc(f.reportId || f.targetId || '')}">${esc(f.reportTitle || f.reportId || f.targetId || 'Report')}</a></p>
        <p>Reason: ${esc(f.reason || 'No reason given')}</p>
        <div class="meta">Flagged ${timeAgo(f.createdAt)}${f.flaggedBy?.username || f.flaggedByUsername ? ' by @' + esc(f.flaggedBy?.username || f.flaggedByUsername) : ''}</div>
        <button class="btn btn-outline btn-sm" type="button" data-flag-resolve="${esc(f.id)}" style="margin-top:8px">Resolve flag</button></div>`).join('')}</div>`;
    } catch (err) { panel.innerHTML = `<div class="empty"><strong>Could not load flags</strong><p>${esc(friendlyError(err))}</p></div>`; }
  }

  async function renderUsers() {
    panel.innerHTML = '<p class="muted">Loading users…</p>';
    try {
      const data = await api('/api/admin/users');
      const users = data.users || [];
      panel.innerHTML = `<div class="card"><div class="table-wrap"><table class="admin-table">
        <thead><tr><th>User</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        ${users.map(x => `<tr>
          <td><strong>${esc(x.name || '—')}</strong>${x.username ? `<br><span class="small">@${esc(x.username)}</span>` : ''}<br><span class="small muted">${esc(x.email || '')}</span><br><span class="small muted">Joined ${timeAgo(x.createdAt)}</span></td>
          <td><span class="pill pill-${esc(x.role)}">${esc(x.role)}</span></td>
          <td>${x.restricted ? '<span class="pill pill-restricted">restricted</span>' : 'active'}${x.restrictedReason ? `<br><span class="small muted">${esc(x.restrictedReason)}</span>` : ''}</td>
          <td>
            ${x.id !== u.id ? `<button class="btn btn-outline btn-sm" type="button" data-message-user="${esc(x.id)}">Message</button> ` : ''}
            ${x.role !== 'moderator' ? `<button class="btn btn-outline btn-sm" type="button" data-role="moderator" data-user="${esc(x.id)}">Make moderator</button> ` : ''}
            ${x.role !== 'user' ? `<button class="btn btn-outline btn-sm" type="button" data-role="user" data-user="${esc(x.id)}">Make user</button> ` : ''}
            ${x.role !== 'admin' ? `<button class="btn btn-outline btn-sm" type="button" data-role="admin" data-user="${esc(x.id)}">Make admin</button> ` : ''}
            <button class="btn btn-outline btn-sm" type="button" data-restrict="${x.restricted ? 'false' : 'true'}" data-user="${esc(x.id)}">${x.restricted ? 'Lift restriction' : 'Restrict'}</button>
          </td></tr>`).join('')}
        </tbody></table></div></div>`;
    } catch (err) { panel.innerHTML = `<div class="empty"><strong>Could not load users</strong><p>${esc(friendlyError(err))}</p></div>`; }
  }

  async function renderLog() {
    panel.innerHTML = '<p class="muted">Loading action log…</p>';
    try {
      const data = await api('/api/admin/log');
      const entries = data.log || data.entries || [];
      if (!entries.length) { panel.innerHTML = `<div class="empty"><strong>No moderation actions yet</strong><p>Every moderation action — verifications, rejections, role changes and restrictions — is recorded here with a reason.</p></div>`; return; }
      panel.innerHTML = `<div class="card">${entries.map(l => `
        <div class="log-item"><p><strong>${esc(l.action || '')}</strong> — ${esc(l.targetType || '')} ${esc(l.targetId || '')}</p>
        <p class="muted small">${esc(l.reason || 'No reason recorded')}</p>
        <div class="meta">${timeAgo(l.createdAt)}${l.actor?.username || l.actorUsername ? ' · by @' + esc(l.actor?.username || l.actorUsername) : ''}${l.actorId ? ' · actor ' + esc(l.actorId) : ''}</div></div>`).join('')}</div>`;
    } catch (err) { panel.innerHTML = `<div class="empty"><strong>Could not load the action log</strong><p>${esc(friendlyError(err))}</p></div>`; }
  }

  await loadPanel();
}
