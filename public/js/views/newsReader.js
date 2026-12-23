// In-app news reader: shows the full story inside DOVECHEK, with the
// original source one tap away. Route: #/news/read?url=<encoded story URL>.
// The body HTML comes from the server already sanitized (allowlist), so it
// is inserted as-is. When the publisher does not allow in-app reading the
// server answers ok:false and this view falls back to the original link.
import { api, esc, timeAgo } from '../api.js?v=20261223g';
import { isAuthed, currentUser, isModPlus, friendlyError } from '../auth.js?v=20261223g';
import { toast } from '../app.js?v=20261223g';

function articleUrl() {
  const m = (location.hash || '').match(/[?&]url=([^&]+)/);
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch { return ''; }
}

export async function renderNewsReader(el) {
  const url = articleUrl();
  el.innerHTML = `<p style="margin-bottom:12px"><a href="#/home">&larr; Safety news</a></p>
    <div class="card" id="reader-box"><p class="muted">Loading the full story…</p></div>
    <div class="card" id="news-comments-box" style="margin-top:14px">
      <h3 style="margin-top:0">Comments <span class="muted" id="news-comment-count"></span></h3>
      <div id="news-comments-list"><p class="muted">Loading comments…</p></div>
      <div id="news-comment-composer" style="margin-top:12px"></div>
    </div>`;
  const box = el.querySelector('#reader-box');
  if (!url) {
    box.innerHTML = `<p class="muted">No story was selected.</p><p><a class="btn btn-navy" href="#/home">Back to news</a></p>`;
    return;
  }
  try {
    const data = await api('/api/news/read?url=' + encodeURIComponent(url), { auth: false });
    const a = data.article || {};
    const source = a.source || '';
    const date = a.publishedAt ? new Date(a.publishedAt).toLocaleDateString() : '';
    const meta = `${esc(source)}${date ? ' · ' + esc(date) : ''}`;
    const orig = `<a class="btn btn-navy" href="${esc(a.url || url)}" target="_blank" rel="noopener noreferrer">Read original at ${esc(source || 'the source')} ↗</a>`;
    if (data.ok && data.body) {
      const b = data.body;
      const originNote = data.fromRss ? `Full text from ${esc(source || 'the publisher')}’s news feed. ` : '';
      const hero = b.imageUrl ? `<img class="reader-hero" src="${esc(b.imageUrl)}" alt="">` : '';
      box.innerHTML = `
        <div class="news-source">${meta}</div>
        <h1 class="reader-title">${esc(b.title || a.title || 'News story')}</h1>
        ${b.byline ? `<p class="muted">${esc(b.byline)}</p>` : ''}
        ${hero}
        <div class="reader-actions">${orig}<a class="btn btn-ghost" href="#/home">Back to news</a></div>
        <div class="reader-body">${b.contentHtml}</div>
        <p class="muted" style="margin-top:18px">${originNote}Story from ${esc(source || 'the publisher')} — read here in DOVECHEK, or at the original site: <a href="${esc(a.url || url)}" target="_blank" rel="noopener noreferrer">open original ↗</a></p>`;
    } else {
      box.innerHTML = `
        <div class="news-source">${meta}</div>
        <h1 class="reader-title">${esc(a.title || 'News story')}</h1>
        <p class="muted">This publisher doesn't allow the full story to be read inside DOVECHEK, so please read it at the original site.</p>
        <div class="reader-actions">${orig}<a class="btn btn-ghost" href="#/home">Back to news</a></div>`;
    }
  } catch {
    box.innerHTML = `<p class="muted">The story could not be loaded right now. Please try again in a moment.</p>
      <p><a class="btn btn-navy" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Read original ↗</a> <a class="btn btn-ghost" href="#/home">Back to news</a></p>`;
  }
  await renderNewsComments(el, url);
}

// Comments on this safety-news story. Shown whether or not the publisher
// allows in-app reading, so the conversation stays in DOVECHEK either way.
async function renderNewsComments(el, url) {
  const list = el.querySelector('#news-comments-list');
  const composer = el.querySelector('#news-comment-composer');
  const countEl = el.querySelector('#news-comment-count');
  if (!list || !composer) return;
  const me = currentUser();
  function commentHtml(c) {
    const author = c.authorUsername ? '@' + esc(c.authorUsername) : 'Someone';
    const canDelete = me && (c.authorId === me.id || isModPlus(me));
    return `<div style="padding:8px 0;border-top:1px solid var(--line-2)"><strong>${author}</strong> <span class="muted small">${timeAgo(c.createdAt)}</span>${canDelete ? ` <button class="btn btn-outline btn-sm" type="button" data-delete-news-comment="${esc(c.id)}">Delete</button>` : ''}${isAuthed() ? ` <button class="btn btn-outline btn-sm" type="button" data-flag-news-comment="${esc(c.id)}">Flag</button>` : ''}<br>${esc(c.text)}</div>`;
  }
  async function load() {
    try {
      const data = await api('/api/news/comments?url=' + encodeURIComponent(url), { auth: false });
      const comments = data.comments || [];
      if (countEl) countEl.textContent = comments.length ? `(${comments.length})` : '';
      list.innerHTML = comments.length ? comments.map(commentHtml).join('')
        : '<p class="muted">No comments yet — be the first to share what you think.</p>';
    } catch {
      list.innerHTML = '<p class="muted">Comments are not available for this story.</p>';
      composer.innerHTML = '';
    }
  }
  await load();
  list.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('[data-delete-news-comment]');
    const flagBtn = e.target.closest('[data-flag-news-comment]');
    if (delBtn) {
      if (!window.confirm('Delete this comment?')) return;
      delBtn.disabled = true;
      try {
        await api(`/api/news/comments/${encodeURIComponent(delBtn.dataset.deleteNewsComment)}`, { method: 'DELETE' });
        toast('Comment deleted.'); await load();
      } catch (err) { toast(friendlyError(err)); delBtn.disabled = false; }
      return;
    }
    if (flagBtn) {
      const reason = prompt('Why are you flagging this comment?');
      if (reason === null) return;
      flagBtn.disabled = true;
      try {
        await api(`/api/news/comments/${encodeURIComponent(flagBtn.dataset.flagNewsComment)}/flag`,
          { method: 'POST', body: { reason: reason.trim() || 'Flagged by a community member' } });
        toast('Thanks — moderators will review this comment.');
      } catch (err) { toast(friendlyError(err)); flagBtn.disabled = false; }
    }
  });
  if (isAuthed()) {
    composer.innerHTML = `
      <form id="news-comment-form">
        <div id="news-comment-error" class="error-box hidden"></div>
        <div class="field"><label for="news-comment-text">Add a comment</label>
          <textarea id="news-comment-text" maxlength="1000" style="min-height:70px" placeholder="Share what you saw or think (max 1000 characters)"></textarea></div>
        <button class="btn btn-primary btn-sm" type="submit">Post comment</button>
      </form>`;
    composer.querySelector('#news-comment-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = composer.querySelector('#news-comment-error');
      errBox.classList.add('hidden');
      const text = composer.querySelector('#news-comment-text').value.trim();
      if (!text) { errBox.textContent = 'Write a comment first.'; errBox.classList.remove('hidden'); return; }
      const btn = composer.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await api('/api/news/comments', { method: 'POST', body: { url, text } });
        composer.querySelector('#news-comment-text').value = '';
        await load();
      } catch (err) { errBox.textContent = friendlyError(err); errBox.classList.remove('hidden'); }
      finally { btn.disabled = false; }
    });
  } else {
    composer.innerHTML = '<p class="small muted"><a href="#/auth">Sign in</a> to add a comment.</p>';
  }
}
