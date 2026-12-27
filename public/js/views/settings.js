// Settings view (Dec 26, 2026): account, change password, privacy
// (read receipts), notifications (message alerts), legal links, delete
// account, sign out. Every toggle is real — it saves to the server and
// the server honours it (messages.js). Call alerts always ring.
import { api, esc, timeAgo, setToken, setUser } from '../api.js?v=20261226b';
import { currentUser, isAuthed, logout, refreshMe, friendlyError } from '../auth.js?v=20261226b';
import { toast } from '../app.js?v=20261226b';
import { navigate } from '../router.js?v=20261226b';
import { attachPasswordToggle } from '../passwordToggle.js?v=20261226b';

export async function renderSettings(el) {
  if (!isAuthed()) {
    el.innerHTML = `<div class="card auth-card"><h1>Settings</h1><p class="muted">Sign in to see your settings.</p><a class="btn btn-primary btn-block" href="#/auth">Sign in or create an account</a></div>`;
    return;
  }
  await refreshMe();
  const u = currentUser() || {};
  const s = u.settings || { readReceipts: true, messageAlerts: true };
  el.innerHTML = `
    <div class="page-head"><h1>Settings</h1></div>
    <div class="grid grid-2" style="align-items:start">
      <section class="card" aria-labelledby="set-account">
        <h2 id="set-account">Account</h2>
        <dl class="kv">
          <dt>Username</dt><dd><strong>@${esc(u.username || '')}</strong></dd>
          <dt>Real name</dt><dd>${esc(u.name || '—')} <span class="muted small">(private — only you and admins)</span></dd>
          <dt>Email</dt><dd>${esc(u.email || '—')}</dd>
          <dt>Role</dt><dd><span class="pill pill-${esc(u.role || 'user')}">${esc(u.role || 'user')}</span></dd>
          <dt>Member since</dt><dd>${u.createdAt ? timeAgo(u.createdAt) : '—'}</dd>
        </dl>
        <a class="btn btn-outline btn-sm" href="#/profile">Edit profile</a>
      </section>

      <form class="card" id="set-password-form" aria-labelledby="set-password">
        <h2 id="set-password">Change password</h2>
        <div id="pw-error" class="error-box hidden" role="alert"></div>
        <div id="pw-success" class="success-box hidden" role="status"></div>
        <div class="field"><label for="pw-current">Current password</label>
          <input id="pw-current" type="password" required autocomplete="current-password" placeholder="Your current password"></div>
        <div class="field"><label for="pw-new">New password</label>
          <input id="pw-new" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="At least 8 characters">
          <p class="hint">At least 8 characters. Changing it signs you out on every other device; this device stays signed in.</p></div>
        <div class="field"><label for="pw-confirm">Confirm new password</label>
          <input id="pw-confirm" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="Type the new password again"></div>
        <button class="btn btn-primary btn-block" type="submit">Change password</button>
      </form>

      <section class="card" aria-labelledby="set-privacy">
        <h2 id="set-privacy">Privacy</h2>
        <div class="setting-row">
          <div><strong id="lbl-receipts">Read receipts</strong>
            <p class="muted small" style="margin:2px 0 0">When on, people you message see when you have read their messages. When off, they don't.</p></div>
          <label class="switch"><input type="checkbox" id="set-receipts" aria-labelledby="lbl-receipts" ${s.readReceipts ? 'checked' : ''}><span class="switch-track" aria-hidden="true"></span></label>
        </div>
      </section>

      <section class="card" aria-labelledby="set-notifications">
        <h2 id="set-notifications">Notifications</h2>
        <div class="setting-row">
          <div><strong id="lbl-alerts">Message alerts</strong>
            <p class="muted small" style="margin:2px 0 0">Push alerts for new messages in the Android app. Turn off and new messages arrive silently.</p></div>
          <label class="switch"><input type="checkbox" id="set-alerts" aria-labelledby="lbl-alerts" ${s.messageAlerts ? 'checked' : ''}><span class="switch-track" aria-hidden="true"></span></label>
        </div>
        <p class="muted small">Call alerts are always on — incoming audio and video calls ring, and missed calls are shown, so you never miss a safety call. On the website, alerts appear while DOVECHEK is open.</p>
      </section>

      <section class="card" aria-labelledby="set-legal">
        <h2 id="set-legal">Legal</h2>
        <p style="display:flex;gap:8px;flex-wrap:wrap;margin:0">
          <a class="btn btn-outline btn-sm" href="legal/privacy.html">Privacy Policy</a>
          <a class="btn btn-outline btn-sm" href="legal/terms.html">Terms</a>
          <a class="btn btn-outline btn-sm" href="legal/child-safety.html">Child safety</a>
          <a class="btn btn-outline btn-sm" href="legal/about.html">About</a>
          <a class="btn btn-outline btn-sm" href="legal/delete-account.html">Delete account page</a>
        </p>
      </section>

      <section class="card" aria-labelledby="set-session">
        <h2 id="set-session">Session</h2>
        <button class="btn btn-outline btn-block" type="button" id="set-signout">Sign out</button>
      </section>

      <form class="card" id="set-delete-form" aria-labelledby="set-delete">
        <h2 id="set-delete" style="color:var(--danger)">Delete account</h2>
        <p class="muted small">This permanently deletes your account: your profile, email, private messages, calls and alerts are removed, and your public reports are anonymised (your name is removed). This cannot be undone.</p>
        <div id="del-error" class="error-box hidden" role="alert"></div>
        <div class="field"><label for="del-password">Your password</label>
          <input id="del-password" type="password" required autocomplete="current-password" placeholder="Your password"></div>
        <div class="field"><label for="del-confirm">Type DELETE to confirm</label>
          <input id="del-confirm" type="text" required autocomplete="off" autocapitalize="characters" placeholder="DELETE"></div>
        <button class="btn btn-danger btn-block" type="submit">Delete my account permanently</button>
      </form>
    </div>`;

  for (const id of ['#pw-current', '#pw-new', '#pw-confirm', '#del-password']) {
    attachPasswordToggle(el.querySelector(id));
  }

  async function saveSetting(key, value, input) {
    try {
      const data = await api('/api/settings', { method: 'PATCH', body: { [key]: value } });
      if (data.user) setUser(data.user);
      toast('Setting saved.');
    } catch (err) {
      input.checked = !value; // revert — never show a state the server rejected
      toast(friendlyError(err));
    }
  }
  const receipts = el.querySelector('#set-receipts');
  receipts.addEventListener('change', () => saveSetting('readReceipts', receipts.checked, receipts));
  const alerts = el.querySelector('#set-alerts');
  alerts.addEventListener('change', () => saveSetting('messageAlerts', alerts.checked, alerts));

  el.querySelector('#set-password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = el.querySelector('#pw-error'), okBox = el.querySelector('#pw-success');
    errBox.classList.add('hidden'); okBox.classList.add('hidden');
    const currentPassword = el.querySelector('#pw-current').value;
    const newPassword = el.querySelector('#pw-new').value;
    const confirm = el.querySelector('#pw-confirm').value;
    if (newPassword.length < 8) { errBox.textContent = 'Password must be at least 8 characters.'; errBox.classList.remove('hidden'); return; }
    if (newPassword !== confirm) { errBox.textContent = 'The new passwords do not match. Type them again.'; errBox.classList.remove('hidden'); return; }
    try {
      const data = await api('/api/settings/password', { method: 'POST', body: { currentPassword, newPassword } });
      if (data.token) setToken(data.token); // fresh token; other devices signed out
      if (data.user) setUser(data.user);
      e.target.reset();
      okBox.textContent = 'Password changed. Other devices have been signed out.';
      okBox.classList.remove('hidden');
      toast('Password changed.');
    } catch (err) {
      errBox.textContent = friendlyError(err);
      errBox.classList.remove('hidden');
    }
  });

  el.querySelector('#set-signout').addEventListener('click', async () => {
    await logout(); toast('Signed out.'); navigate('#/home');
  });

  el.querySelector('#set-delete-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = el.querySelector('#del-error');
    errBox.classList.add('hidden');
    const password = el.querySelector('#del-password').value;
    const confirmation = el.querySelector('#del-confirm').value.trim();
    if (confirmation !== 'DELETE') {
      errBox.textContent = 'Type DELETE exactly to confirm.';
      errBox.classList.remove('hidden'); return;
    }
    if (!window.confirm('Delete your DOVECHEK account permanently? This cannot be undone.')) return;
    try {
      await api('/api/settings/delete-account', { method: 'POST', body: { password, confirmation } });
      setToken(null); setUser(null);
      window.dispatchEvent(new Event('dovechek:auth'));
      toast('Your account has been deleted.');
      navigate('#/home');
    } catch (err) {
      errBox.textContent = friendlyError(err);
      errBox.classList.remove('hidden');
    }
  });
}
