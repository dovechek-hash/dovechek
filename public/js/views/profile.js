// Profile view: own profile, edit, sign out; links to messages, live and admin.
import { api, COUNTRIES, esc, timeAgo } from '../api.js?v=20261218';
import { currentUser, isAuthed, isModPlus, isAdmin, logout, refreshMe, friendlyError } from '../auth.js?v=20261218';
import { toast } from '../app.js?v=20261218';
import { navigate } from '../router.js?v=20261218';

export async function renderProfile(el) {
  if (!isAuthed()) {
    el.innerHTML = `<div class="card auth-card"><h1>Profile</h1><p class="muted">Sign in to see your profile, your reports and your messages.</p><a class="btn btn-primary btn-block" href="#/auth">Sign in or create an account</a></div>`;
    return;
  }
  // Refresh so the own-user fields (real name, username) are current, not stale localStorage.
  await refreshMe();
  const u = currentUser() || {};
  el.innerHTML = `
    <div class="page-head"><h1>Profile</h1></div>
    <div class="grid grid-2" style="align-items:start">
      <div class="card">
        <div style="display:flex;gap:14px;align-items:center;margin-bottom:8px">
          <div class="incoming-avatar" style="margin:0">${esc(String(u.name || u.email || '?').charAt(0).toUpperCase())}</div>
          <div><h2 style="margin:0">${esc(u.name || 'DOVECHEK user')}</h2>
          <p class="small muted" style="margin:2px 0 0">Private — only you and admins can see this</p>
          <p style="margin:4px 0 0"><strong id="profile-username">@${esc(u.username || '')}</strong></p>
          <p class="muted small" style="margin:0">${esc(u.email || '')}</p>
          <p style="margin:4px 0 0"><span class="pill pill-${esc(u.role || 'user')}">${esc(u.role || 'user')}</span>${u.restricted ? ' <span class="pill pill-restricted">restricted</span>' : ''}</p></div>
        </div>
        <dl class="kv">
          <dt>Country</dt><dd>${esc(u.country || '—')}</dd>
          <dt>City</dt><dd>${esc(u.city || '—')}</dd>
          <dt>Bio</dt><dd>${esc(u.bio || '—')}</dd>
          <dt>Member since</dt><dd>${u.createdAt ? timeAgo(u.createdAt) : '—'}</dd>
        </dl>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
          <a class="btn btn-outline btn-sm" href="#/messages">Messages</a>
          <a class="btn btn-outline btn-sm" href="#/live">Live incidents</a>
          ${isModPlus(u) ? '<a class="btn btn-outline btn-sm" href="#/admin">Moderation &amp; admin</a>' : ''}
          <button class="btn btn-outline btn-sm" type="button" id="signout-btn">Sign out</button>
        </div>
      </div>
      <form class="card" id="profile-form">
        <h2>Edit profile</h2>
        <div id="pf-error" class="error-box hidden"></div>
        <div class="field"><label>Real name</label><p style="margin:0"><strong>${esc(u.name || '—')}</strong></p><p class="hint">Private — only you and admins can see this. Your real name cannot be changed here.</p></div>
        <div class="field"><label for="pf-bio">Bio</label><textarea id="pf-bio" maxlength="300" style="min-height:80px">${esc(u.bio || '')}</textarea></div>
        <div class="field-row">
          <div class="field"><label for="pf-country">Country</label>
            <select id="pf-country"><option value="">—</option>${Object.keys(COUNTRIES).map(c => `<option value="${esc(c)}" ${u.country === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <div class="field"><label for="pf-city">City</label><input id="pf-city" value="${esc(u.city || '')}" maxlength="80" placeholder="Your city"></div>
        </div>
        <button class="btn btn-primary btn-block" type="submit">Save profile</button>
      </form>
      <form class="card" id="username-form" style="margin-top:14px">
        <h2>Username</h2>
        <p class="muted small" style="margin-top:0">This is what everyone sees. Pick one that doesn't identify you if you're reporting something sensitive.</p>
        <div id="un-error" class="error-box hidden"></div>
        <div id="un-success" class="success-box hidden"></div>
        <div class="field"><label for="pf-username">Username (public)</label><input id="pf-username" value="${esc(u.username || '')}" maxlength="30" autocomplete="username" placeholder="e.g. nightwatcher"></div>
        <button class="btn btn-primary btn-block" type="submit">Save username</button>
      </form>
    </div>
    <section class="section"><h2>Your reports</h2><div id="my-reports"><p class="muted">Loading…</p></div></section>`;

  el.querySelector('#signout-btn').addEventListener('click', async () => { await logout(); toast('Signed out.'); navigate('#/home'); });

  el.querySelector('#profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = el.querySelector('#pf-error');
    errBox.classList.add('hidden');
    try {
      const data = await api('/api/users/me', { method: 'PATCH', body: {
        bio: el.querySelector('#pf-bio').value.trim(),
        country: el.querySelector('#pf-country').value,
        city: el.querySelector('#pf-city').value.trim(),
      } });
      const updated = data.user || data;
      if (updated?.id) { const cur = currentUser() || {}; localStorage.setItem('dovechek_user', JSON.stringify({ ...cur, ...updated })); }
      await refreshMe();
      toast('Profile saved.');
      renderProfile(el);
    } catch (err) { errBox.textContent = friendlyError(err); errBox.classList.remove('hidden'); }
  });

  el.querySelector('#username-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = el.querySelector('#un-error');
    const okBox = el.querySelector('#un-success');
    errBox.classList.add('hidden'); okBox.classList.add('hidden');
    const username = el.querySelector('#pf-username').value.trim();
    if (!username) { errBox.textContent = 'Choose a username.'; errBox.classList.remove('hidden'); return; }
    if (username.toLowerCase() === String(u.name || '').toLowerCase()) { errBox.textContent = 'Your username must be different from your real name.'; errBox.classList.remove('hidden'); return; }
    try {
      const data = await api('/api/me/username', { method: 'POST', body: { username } });
      const updated = data.user || data;
      if (updated?.id) { const cur = currentUser() || {}; localStorage.setItem('dovechek_user', JSON.stringify({ ...cur, ...updated })); }
      await refreshMe();
      const newName = (updated?.username || username);
      const shown = el.querySelector('#profile-username');
      if (shown) shown.textContent = '@' + newName;
      okBox.textContent = 'Username updated to @' + newName + '.';
      okBox.classList.remove('hidden');
      toast('Username updated.');
    } catch (err) {
      const code = err.body?.error;
      errBox.textContent = code === 'username_in_use' ? 'That username is already taken. Try another one.'
        : code === 'username_same_as_name' ? 'Your username must be different from your real name.'
        : code === 'invalid_username' ? 'That username is not allowed. Try another one using letters, numbers, dots, underscores or hyphens.'
        : friendlyError(err);
      errBox.classList.remove('hidden');
    }
  });

  const box = el.querySelector('#my-reports');
  try {
    const data = await api('/api/reports?limit=20', { auth: true });
    const mine = (data.reports || []).filter(r => r.authorId === u.id || r.author?.id === u.id);
    box.innerHTML = mine.length
      ? mine.map(r => `<article class="report-card" style="cursor:pointer" onclick="location.hash='#/report/${esc(r.id)}'"><h3><a href="#/report/${esc(r.id)}">${esc(r.title)}</a></h3><div class="report-meta">${esc([r.city, r.country].filter(Boolean).join(', '))} · ${timeAgo(r.createdAt)}</div><div><span class="tag tag-cat">${esc(r.category)}</span><span class="tag ${r.verification === 'verified' ? 'tag-verified' : r.verification === 'rejected' ? 'tag-rejected' : 'tag-pending'}">${esc(r.verification || 'pending')}</span></div><div class="report-meta"><a href="#/report/${esc(r.id)}">View report &rarr;</a></div></article>`).join('')
      : `<div class="empty"><strong>You have not submitted any reports yet</strong><p>Your reports will appear here once you submit one.</p><a class="btn btn-primary" href="#/report">Report something</a></div>`;
  } catch {
    box.innerHTML = '<p class="muted">Your reports could not be loaded right now.</p>';
  }
}
