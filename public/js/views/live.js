// Live reporting UI: start a live incident thread, real-time comments.
// Live video streaming is out of scope (needs a media server) — this is
// real-time text updates + comments, and the UI says so plainly.
import { api, COUNTRIES, esc, timeAgo } from '../api.js?v=20261218';
import { isAuthed, currentUser, friendlyError } from '../auth.js?v=20261218';
import { onWsMessage } from '../ws.js?v=20261218';
import { toast } from '../app.js?v=20261218';

export async function renderLive(el) {
  el.innerHTML = `
    <div class="page-head"><h1>Live incidents</h1><p>Incidents being reported right now, with real-time text updates and comments. <span class="muted">Live video streaming is not supported — these are live text threads.</span></p></div>
    ${isAuthed() ? `<div class="card" style="margin-bottom:16px">
      <h2>Start a live incident thread</h2>
      <form id="live-form">
        <div id="live-error" class="error-box hidden"></div>
        <div class="field"><label for="lv-title">Title *</label><input id="lv-title" required maxlength="120" placeholder="e.g. Road blocked on Ikorodu Road right now"></div>
        <div class="field"><label for="lv-desc">What is happening? *</label><textarea id="lv-desc" required maxlength="1000" style="min-height:80px" placeholder="Describe what is happening, as it happens."></textarea></div>
        <div class="field-row">
          <div class="field"><label for="lv-country">Country</label><select id="lv-country"><option value="">—</option>${Object.keys(COUNTRIES).map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></div>
          <div class="field"><label for="lv-city">City</label><input id="lv-city" maxlength="80"></div>
        </div>
        <div class="field"><label for="lv-address">Location / address</label><input id="lv-address" maxlength="200" placeholder="Street, area or landmark"></div>
        <button class="btn btn-primary" type="submit">Go live</button>
      </form></div>` : `<div class="notice-box">Sign in to start a live incident thread or comment. <a href="#/auth">Sign in</a></div>`}
    <div id="live-list"><p class="muted">Loading live incidents…</p></div>`;

  const form = el.querySelector('#live-form');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = el.querySelector('#live-error');
      errBox.classList.add('hidden');
      const title = el.querySelector('#lv-title').value.trim();
      const description = el.querySelector('#lv-desc').value.trim();
      if (!title || !description) { errBox.textContent = 'Please add a title and a description.'; errBox.classList.remove('hidden'); return; }
      try {
        await api('/api/live', { method: 'POST', body: {
          title, description,
          country: el.querySelector('#lv-country').value,
          city: el.querySelector('#lv-city').value.trim(),
          location: { lat: null, lng: null, address: el.querySelector('#lv-address').value.trim() },
        } });
        toast('Your live thread is now active.');
        renderLive(el);
      } catch (err) { errBox.textContent = friendlyError(err); errBox.classList.remove('hidden'); }
    });
  }

  const box = el.querySelector('#live-list');
  const me = currentUser();
  const canMod = me && (me.role === 'moderator' || me.role === 'admin');
  async function load() {
    try {
      const data = await api('/api/live', { auth: false });
      const streams = data.streams || data.live || [];
      if (!streams.length) {
        box.innerHTML = `<div class="empty"><strong>No live incidents right now</strong><p>When someone starts a live incident thread, it will appear here with real-time updates.</p></div>`;
        return;
      }
      box.innerHTML = streams.map(s => `
        <article class="report-card" data-stream="${esc(s.id)}">
          <span class="live-badge">● Live</span>
          <h3 style="margin-top:8px">${esc(s.title)}</h3>
          <div class="report-meta">${esc([s.city, s.country].filter(Boolean).join(', '))} · started ${timeAgo(s.createdAt)}${s.authorUsername ? ' · by @' + esc(s.authorUsername) : ''}</div>
          <p class="report-desc">${esc(s.description || '')}</p>
          <div class="comments" data-comments="${esc(s.id)}"><p class="muted small">Loading comments…</p></div>
          ${isAuthed() ? `<form class="composer" data-comment-form="${esc(s.id)}"><input placeholder="Add a live update or comment…" maxlength="1000" required><button class="btn btn-primary btn-sm" type="submit">Post</button></form>` : ''}
          ${me && (s.authorId === me.id || me.role === 'admin') ? `<div style="margin-top:10px"><button class="btn btn-outline btn-sm" type="button" data-end-thread="${esc(s.id)}">End live thread</button></div>` : ''}
        </article>`).join('');
      // Load comments for each thread.
      for (const s of streams) {
        const cbox = box.querySelector(`[data-comments="${CSS.escape(s.id)}"]`);
        if (!cbox) continue;
        try {
          const cd = await api(`/api/live/${encodeURIComponent(s.id)}/comments`, { auth: false });
          const comments = cd.comments || [];
          cbox.innerHTML = comments.length
            ? comments.map(c => {
              const authorLabel = '@' + (c.authorUsername || 'someone');
              const canDelete = me && (c.authorId === me.id || s.authorId === me.id || canMod);
              return `<div style="padding:6px 0;border-top:1px solid var(--line-2)"><strong>${esc(authorLabel)}</strong> <span class="muted small">${timeAgo(c.createdAt)}</span><br>${esc(c.text)}
                <div class="muted small" style="margin-top:2px">${isAuthed() ? `<button type="button" class="linklike" data-flag-comment="${esc(c.id)}" data-thread="${esc(s.id)}">Flag</button>` : ''}${canDelete ? ` <button type="button" class="linklike" data-delete-comment="${esc(c.id)}" data-thread="${esc(s.id)}">Delete</button>` : ''}</div></div>`;
            }).join('')
            : '<p class="muted small">No updates yet.</p>';
        } catch { cbox.innerHTML = '<p class="muted small">Comments could not be loaded.</p>'; }
      }
    } catch {
      box.innerHTML = `<div class="empty"><strong>Live incidents could not be loaded</strong><p>The server did not respond. Please try again in a moment.</p></div>`;
    }
  }
  await load();

  box.addEventListener('click', async (e) => {
    const endBtn = e.target.closest('[data-end-thread]');
    if (endBtn) {
      if (!confirm('End this live thread? It will no longer appear as live.')) return;
      endBtn.disabled = true;
      try {
        await api(`/api/live/${encodeURIComponent(endBtn.dataset.endThread)}/end`, { method: 'POST', body: {} });
        toast('Live thread ended.');
        await load();
      } catch (err) { toast(friendlyError(err)); endBtn.disabled = false; }
      return;
    }
    const flagBtn = e.target.closest('[data-flag-comment]');
    if (flagBtn) {
      flagBtn.disabled = true;
      try {
        await api(`/api/live/${encodeURIComponent(flagBtn.dataset.thread)}/comments/${encodeURIComponent(flagBtn.dataset.flagComment)}/flag`, { method: 'POST', body: {} });
        flagBtn.textContent = 'Flagged';
        toast('Thanks — a moderator will review this comment.');
      } catch (err) { toast(friendlyError(err)); flagBtn.disabled = false; }
      return;
    }
    const delBtn = e.target.closest('[data-delete-comment]');
    if (delBtn) {
      if (!confirm('Delete this comment?')) return;
      delBtn.disabled = true;
      try {
        await api(`/api/live/${encodeURIComponent(delBtn.dataset.thread)}/comments/${encodeURIComponent(delBtn.dataset.deleteComment)}`, { method: 'DELETE' });
        toast('Comment deleted.');
        await load();
      } catch (err) { toast(friendlyError(err)); delBtn.disabled = false; }
      return;
    }
  });

  box.addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-comment-form]');
    if (!f) return;
    e.preventDefault();
    const input = f.querySelector('input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    try {
      await api(`/api/live/${encodeURIComponent(f.dataset.commentForm)}/comments`, { method: 'POST', body: { text } });
      await load();
    } catch (err) { toast(friendlyError(err)); input.value = text; }
  });

  const off = onWsMessage((d) => {
    // Backend emits live_created {stream}, live_comment {comment} and
    // live_comment_deleted {threadId, commentId}.
    if (d.type === 'live_comment' || d.type === 'live_created' || d.type === 'live_comment_deleted') load();
  });
  const poll = setInterval(() => { if (document.body.contains(box)) load(); else { clearInterval(poll); off(); } }, 15000);
}
