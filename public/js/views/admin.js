// Admin / moderation UI: verify reports, flag queue, role grants, restrict
// accounts with a reason, moderation action log. Moderator+ only.
import { api, esc, timeAgo, makeThumbnail } from '../api.js?v=20261223b';
import { currentUser, isAuthed, isModPlus, isAdmin, friendlyError } from '../auth.js?v=20261223b';
import { toast } from '../app.js?v=20261223b';

// In-page replacement for window.prompt(): native prompts are auto-dismissed
// by some browsers/automation, which silently cancelled moderation actions.
// Resolves with the typed text on Confirm, or null on Cancel/Escape — the
// same contract prompt() had, so handlers keep their existing checks.
function askNote(message) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'note-dialog-overlay';
    overlay.innerHTML = `
      <div class="note-dialog" role="dialog" aria-modal="true">
        <p class="note-dialog-msg"></p>
        <input class="note-dialog-input" type="text" autocomplete="off">
        <div class="note-dialog-actions">
          <button class="btn btn-outline btn-sm" type="button" data-note-cancel>Cancel</button>
          <button class="btn btn-primary btn-sm" type="button" data-note-confirm>Confirm</button>
        </div>
      </div>`;
    overlay.querySelector('.note-dialog-msg').textContent = message;
    const input = overlay.querySelector('.note-dialog-input');
    input.setAttribute('aria-label', message);
    document.body.appendChild(overlay);
    input.focus();
    const done = value => { overlay.remove(); resolve(value); };
    overlay.querySelector('[data-note-confirm]').addEventListener('click', () => done(input.value));
    overlay.querySelector('[data-note-cancel]').addEventListener('click', () => done(null));
    overlay.addEventListener('click', e => { if (e.target === overlay) done(null); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') done(input.value);
      if (e.key === 'Escape') done(null);
    });
  });
}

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
    <div class="card" style="margin-bottom:16px">
      <h3 style="margin-top:0">Fix DOVECHEK News locations</h3>
      <p class="muted small">Older DOVECHEK News updates were filed under desk cities (Toronto, London, Kano…) because the report form only offered four countries. One tap corrects each one to the story's real country and city. Community reports are never touched, and tapping again is safe — already-correct reports are skipped.</p>
      <button class="btn btn-navy btn-sm" type="button" id="location-backfill-btn">Correct news locations</button>
      <p class="small" id="location-backfill-result" style="margin:10px 0 0"></p>
    </div>
    <div class="card" style="margin-bottom:16px">
      <h3 style="margin-top:0">Speed up the home feed</h3>
      <p class="muted small">Older reports have no small thumbnail, so their feed cards show no photo and the feed stays heavy. One tap makes a small thumbnail for every older report, right here in your browser. Original photos are never changed, and tapping again is safe — reports that already have a thumbnail are skipped. Keep this page open until it says done.</p>
      <button class="btn btn-navy btn-sm" type="button" id="thumbnail-backfill-btn">Make feed thumbnails</button>
      <p class="small" id="thumbnail-backfill-result" style="margin:10px 0 0"></p>
    </div>
    <div id="admin-panel"><p class="muted">Loading…</p></div>`;

  const panel = el.querySelector('#admin-panel');
  el.querySelector('#location-backfill-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const out = el.querySelector('#location-backfill-result');
    btn.disabled = true; btn.textContent = 'Correcting…'; out.textContent = '';
    try {
      const data = await api('/api/admin/location-backfill', { method: 'POST', body: {} });
      out.textContent = data.corrected
        ? `Done — ${data.corrected} DOVECHEK News update(s) corrected to their real country/city. ${data.alreadyCorrect} were already correct.`
        : `Nothing to correct — all ${data.alreadyCorrect} listed updates already show their real country/city.`;
      toast('News locations checked.');
    } catch (err) {
      out.textContent = 'Could not run the correction: ' + friendlyError(err);
    } finally { btn.disabled = false; btn.textContent = 'Correct news locations'; }
  });
  el.querySelector('#thumbnail-backfill-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const out = el.querySelector('#thumbnail-backfill-result');
    btn.disabled = true; btn.textContent = 'Making thumbnails…';
    let done = 0;
    try {
      for (let round = 0; round < 300; round++) {
        const data = await api('/api/admin/thumbnail-backfill?limit=10');
        const items = data.items || [];
        if (!items.length) break;
        out.textContent = `Working… ${done} done, ${data.remaining} to go. Keep this page open.`;
        const made = [];
        for (const item of items) {
          const thumbnail = await makeThumbnail(item.photo);
          if (thumbnail && thumbnail.length <= 200000) made.push({ id: item.id, thumbnail });
        }
        if (!made.length) break;
        const res = await api('/api/admin/thumbnail-backfill', { method: 'POST', body: { items: made } });
        done += res.filled || 0;
        if (!res.remaining) break;
        if (!res.filled) break;
      }
      out.textContent = done
        ? `Done — ${done} thumbnail(s) made. The home feed is now light; reload it to see the photos on the cards.`
        : 'Nothing to do — every report with a photo already has a thumbnail.';
      toast('Feed thumbnails checked.');
    } catch (err) {
      out.textContent = 'Could not finish: ' + friendlyError(err) + ' Tapping the button again safely continues where it stopped.';
    } finally { btn.disabled = false; btn.textContent = 'Make feed thumbnails'; }
  });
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
          ${r.thumbnailUrl ? `<img src="${esc(r.thumbnailUrl)}" alt="Report photo" loading="lazy" style="max-height:160px;border-radius:10px">` : (r.photoCount ? '<p class="small muted">Photo attached — open the report to view it.</p>' : '')}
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
      const note = await askNote(vBtn.dataset.verify === 'verified' ? 'Verification note (optional):' : 'Reason for rejection (shown to the author):');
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
      const reason = await askNote('Resolution note (recorded in the moderation log):');
      if (reason === null) return;
      try {
        await api(`/api/admin/flags/${encodeURIComponent(flagBtn.dataset.flagResolve)}/resolve`, { method: 'POST', body: { reason: reason.trim() || 'Reviewed by moderator' } });
        toast('Flag resolved.');
        loadPanel();
      } catch (err) { toast(friendlyError(err) + ' — the flag may need to be handled from the report page.'); }
      return;
    }
    const newsFlagBtn = e.target.closest('[data-news-flag-resolve], [data-news-flag-resolve-delete]');
    if (newsFlagBtn) {
      const del = newsFlagBtn.hasAttribute('data-news-flag-resolve-delete');
      const id = newsFlagBtn.dataset.newsFlagResolve || newsFlagBtn.dataset.newsFlagResolveDelete;
      const reason = await askNote(del ? 'Resolution note (the comment will be deleted; recorded in the moderation log):' : 'Resolution note (recorded in the moderation log):');
      if (reason === null) return;
      try {
        await api(`/api/admin/news-flags/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: { reason: reason.trim() || 'Reviewed by moderator', deleteComment: del } });
        toast(del ? 'Flag resolved and comment deleted.' : 'Flag resolved.');
        loadPanel();
      } catch (err) { toast(friendlyError(err)); }
      return;
    }
    const liveFlagBtn = e.target.closest('[data-live-flag-resolve], [data-live-flag-resolve-delete]');
    if (liveFlagBtn) {
      const del = liveFlagBtn.hasAttribute('data-live-flag-resolve-delete');
      const id = liveFlagBtn.dataset.liveFlagResolve || liveFlagBtn.dataset.liveFlagResolveDelete;
      const reason = await askNote(del ? 'Resolution note (the comment will be deleted; recorded in the moderation log):' : 'Resolution note (recorded in the moderation log):');
      if (reason === null) return;
      try {
        await api(`/api/admin/live-flags/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: { reason: reason.trim() || 'Reviewed by moderator', deleteComment: del } });
        toast(del ? 'Flag resolved and comment deleted.' : 'Flag resolved.');
        loadPanel();
      } catch (err) { toast(friendlyError(err)); }
      return;
    }
    const roleBtn = e.target.closest('[data-role]');
    if (roleBtn) {
      const reason = await askNote(`Change this user's role to "${roleBtn.dataset.role}"? A reason is recorded in the moderation log.`);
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
      const reason = await askNote(restricted ? 'Reason for restricting this account (they will not be able to post reports or messages):' : 'Reason for lifting the restriction:');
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
      const [data, liveData, newsData] = await Promise.all([
        api('/api/admin/flags'),
        api('/api/admin/live-flags'),
        api('/api/admin/news-flags'),
      ]);
      const flags = data.flags || [];
      const liveFlags = (liveData.flags || []).filter(f => f.status === 'open');
      const newsFlags = (newsData.flags || []).filter(f => f.status === 'open');
      if (!flags.length && !liveFlags.length && !newsFlags.length) {
        panel.innerHTML = `<div class="empty"><strong>No flags waiting</strong><p>When a member flags a report, a live comment or a safety-news comment, it appears here for review.</p></div>`;
        return;
      }
      panel.innerHTML = `
        ${flags.length ? `<div class="card"><h3 style="margin-top:0">Report flags</h3>${flags.map(f => `
          <div class="log-item"><p><strong>Flagged report:</strong> <a href="#/report/${esc(f.reportId || f.targetId || '')}">${esc(f.reportTitle || f.reportId || f.targetId || 'Report')}</a></p>
          <p>Reason: ${esc(f.reason || 'No reason given')}</p>
          <div class="meta">Flagged ${timeAgo(f.createdAt)}${f.flaggedBy?.username || f.flaggedByUsername ? ' by @' + esc(f.flaggedBy?.username || f.flaggedByUsername) : ''}</div>
          <button class="btn btn-outline btn-sm" type="button" data-flag-resolve="${esc(f.id)}" style="margin-top:8px">Resolve flag</button></div>`).join('')}</div>` : ''}
        ${liveFlags.length ? `<div class="card" style="margin-top:16px"><h3 style="margin-top:0">Live comment flags</h3>${liveFlags.map(f => `
          <div class="log-item"><p><strong>Flagged comment</strong> in live thread: <a href="#/live">${esc(f.threadTitle || 'Live thread')}</a></p>
          <p>“${esc(f.commentText || '')}”</p>
          <p>Reason: ${esc(f.reason || 'No reason given')}</p>
          <div class="meta">Flagged ${timeAgo(f.createdAt)}${f.flaggedByUsername ? ' by @' + esc(f.flaggedByUsername) : ''}</div>
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
            <button class="btn btn-outline btn-sm" type="button" data-live-flag-resolve="${esc(f.id)}">Resolve flag</button>
            <button class="btn btn-danger btn-sm" type="button" data-live-flag-resolve-delete="${esc(f.id)}">Resolve &amp; delete comment</button>
          </div></div>`).join('')}</div>` : ''}
        ${newsFlags.length ? `<div class="card" style="margin-top:16px"><h3 style="margin-top:0">Safety-news comment flags</h3>${newsFlags.map(f => `
          <div class="log-item"><p><strong>Flagged comment</strong> on safety news: <a href="#/news/read?url=${encodeURIComponent(f.articleUrl || '')}">${esc(f.articleTitle || 'News story')}</a>${f.articleSource ? ' (' + esc(f.articleSource) + ')' : ''}</p>
          <p>“${esc(f.commentText || '')}”</p>
          <p>Reason: ${esc(f.reason || 'No reason given')}</p>
          <div class="meta">Flagged ${timeAgo(f.createdAt)}${f.flaggedByUsername ? ' by @' + esc(f.flaggedByUsername) : ''}</div>
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
            <button class="btn btn-outline btn-sm" type="button" data-news-flag-resolve="${esc(f.id)}">Resolve flag</button>
            <button class="btn btn-danger btn-sm" type="button" data-news-flag-resolve-delete="${esc(f.id)}">Resolve &amp; delete comment</button>
          </div></div>`).join('')}</div>` : ''}`;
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
