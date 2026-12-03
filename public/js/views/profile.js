// Profile view: own profile, edit, sign out; links to messages, live and admin.
import { api, COUNTRIES, esc, timeAgo } from '../api.js';
import { currentUser, isAuthed, isModPlus, isAdmin, logout, refreshMe, friendlyError } from '../auth.js';
import { toast } from '../app.js';
import { navigate } from '../router.js';

export async function renderProfile(el) {
  if (!isAuthed()) {
    el.innerHTML = `<div class="card auth-card"><h1>Profile</h1><p class="muted">Sign in to see your profile, your reports and your messages.</p><a class="btn btn-primary btn-block" href="#/auth">Sign in or create an account</a></div>`;
    return;
  }
  const u = currentUser() || {};
  el.innerHTML = `
    <div class="page-head"><h1>Profile</h1></div>
    <div class="grid grid-2" style="align-items:start">
      <div class="card">
        <div style="display:flex;gap:14px;align-items:center;margin-bottom:8px">
          <div class="incoming-avatar" style="margin:0">${esc(String(u.name || u.email || '?').charAt(0).toUpperCase())}</div>
          <div><h2 style="margin:0">${esc(u.name || 'DOVECHEK user')}</h2>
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
        <div class="field"><label for="pf-name">Name</label><input id="pf-name" value="${esc(u.name || '')}" maxlength="80"></div>
        <div class="field"><label for="pf-bio">Bio</label><textarea id="pf-bio" maxlength="300" style="min-height:80px">${esc(u.bio || '')}</textarea></div>
        <div class="field-row">
          <div class="field"><label for="pf-country">Country</label>
            <select id="pf-country"><option value="">—</option>${Object.keys(COUNTRIES).map(c => `<option value="${esc(c)}" ${u.country === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <div class="field"><label for="pf-city">City</label><input id="pf-city" value="${esc(u.city || '')}" maxlength="80" placeholder="Your city"></div>
        </div>
        <button class="btn btn-primary btn-block" type="submit">Save profile</button>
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
        name: el.querySelector('#pf-name').value.trim(),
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

  const box = el.querySelector('#my-reports');
  try {
    const data = await api('/api/reports?limit=20', { auth: true });
    const mine = (data.reports || []).filter(r => r.authorId === u.id || r.author?.id === u.id);
    box.innerHTML = mine.length
      ? mine.map(r => `<article class="report-card"><h3><a href="#/report/${esc(r.id)}">${esc(r.title)}</a></h3><div class="report-meta">${esc([r.city, r.country].filter(Boolean).join(', '))} · ${timeAgo(r.createdAt)}</div><div><span class="tag tag-cat">${esc(r.category)}</span><span class="tag ${r.verification === 'verified' ? 'tag-verified' : r.verification === 'rejected' ? 'tag-rejected' : 'tag-pending'}">${esc(r.verification || 'pending')}</span></div></article>`).join('')
      : `<div class="empty"><strong>You have not submitted any reports yet</strong><p>Your reports will appear here once you submit one.</p><a class="btn btn-primary" href="#/report">Report something</a></div>`;
  } catch {
    box.innerHTML = '<p class="muted">Your reports could not be loaded right now.</p>';
  }
}
