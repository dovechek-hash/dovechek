// Auth screens: sign up (email-code confirmation), sign in, forgot/reset.
import { register, confirm, login, forgot, resetPassword, friendlyError } from '../auth.js?v=20261229a';
import { navigate } from '../router.js?v=20261229a';
import { toast } from '../app.js?v=20261229a';
import { attachPasswordToggle } from '../passwordToggle.js?v=20261229a';

let mode = 'signin'; // signin | signup | confirm | forgot | reset
let pendingEmail = '';

export async function renderAuth(el) {
  mode = 'signin'; pendingEmail = '';
  el.innerHTML = `<div class="card auth-card">
    <h1 id="auth-title">Welcome back</h1>
    <p class="muted" id="auth-sub">Sign in to report, message and get alerts.</p>
    <div class="auth-tabs">
      <button type="button" id="tab-signin">Sign in</button>
      <button type="button" id="tab-signup">Create account</button>
    </div>
    <div id="auth-error" class="error-box hidden"></div>
    <div id="auth-success" class="success-box hidden"></div>
    <div id="auth-body"></div>
    <p class="small muted" id="auth-footer" style="margin-top:16px;text-align:center">By creating an account you agree to the <a href="#/terms">Terms of Service</a> and <a href="#/privacy">Privacy Policy</a>.</p>
  </div>`;

  const body = el.querySelector('#auth-body');
  const errBox = el.querySelector('#auth-error');
  const okBox = el.querySelector('#auth-success');
  function showError(m) { errBox.textContent = m; errBox.classList.remove('hidden'); okBox.classList.add('hidden'); }
  function showOk(m) { okBox.textContent = m; okBox.classList.remove('hidden'); errBox.classList.add('hidden'); }
  function clearMsg() { errBox.classList.add('hidden'); okBox.classList.add('hidden'); }

  function setTab(m) {
    mode = m;
    el.querySelector('#tab-signin').classList.toggle('active', m === 'signin');
    el.querySelector('#tab-signup').classList.toggle('active', m === 'signup' || m === 'confirm');
    clearMsg();
    el.querySelector('#auth-footer').classList.toggle('hidden', m === 'forgot' || m === 'reset');
    if (m === 'signin') {
      el.querySelector('#auth-title').textContent = 'Welcome back';
      el.querySelector('#auth-sub').textContent = 'Sign in to report, message and get alerts.';
      body.innerHTML = signinHtml();
      bindSignin();
    } else if (m === 'signup') {
      el.querySelector('#auth-title').textContent = 'Create your account';
      el.querySelector('#auth-sub').textContent = 'One account for reports, messages, calls and alerts. The first account created on a fresh DOVECHEK site becomes the administrator.';
      body.innerHTML = signupHtml();
      bindSignup();
    } else if (m === 'confirm') {
      el.querySelector('#auth-title').textContent = 'Confirm your email';
      el.querySelector('#auth-sub').textContent = 'We sent a 6-digit code to ' + pendingEmail + '. It expires in 30 minutes.';
      body.innerHTML = confirmHtml();
      bindConfirm();
    } else if (m === 'forgot') {
      el.querySelector('#auth-title').textContent = 'Reset your password';
      el.querySelector('#auth-sub').textContent = 'Enter your account email and we will send a reset code. It expires in 30 minutes.';
      body.innerHTML = forgotHtml();
      bindForgot();
    } else if (m === 'reset') {
      el.querySelector('#auth-title').textContent = 'Enter your reset code';
      el.querySelector('#auth-sub').textContent = 'Enter the code sent to ' + pendingEmail + ' and choose a new password. The code expires in 30 minutes — check your Spam or Junk folder if it does not arrive in a few minutes.';
      body.innerHTML = resetHtml();
      bindReset();
    }
  }

  function signinHtml() { return `
    <form id="f-signin">
      <div class="field"><label for="si-email">Email</label><input id="si-email" type="email" required autocomplete="email" placeholder="you@example.com"><p class="hint">Use your full email address — not your username.</p></div>
      <div class="field"><label for="si-pass">Password</label><input id="si-pass" type="password" required autocomplete="current-password" placeholder="Your password"></div>
      <button class="btn btn-primary btn-block" type="submit">Sign in</button>
    </form>
    <p style="text-align:center;margin-top:12px"><a href="#" id="link-forgot">Forgot your password?</a></p>
    <p style="text-align:center" class="small muted">Didn't confirm your email yet? <a href="#" id="link-confirm">Enter your code</a></p>`; }
  function signupHtml() { return `
    <form id="f-signup">
      <div class="field"><label for="su-name">Full name (real name)</label><input id="su-name" required maxlength="80" autocomplete="name" placeholder="Your name"><p class="hint">Private — only you and admins see it.</p></div>
      <div class="field"><label for="su-username">Username (public)</label><input id="su-username" required maxlength="30" autocomplete="username" placeholder="e.g. nightwatcher"><p class="hint">This is what everyone sees. Pick one that doesn't identify you if you're reporting something sensitive.</p></div>
      <div class="field"><label for="su-email">Email</label><input id="su-email" type="email" required autocomplete="email" placeholder="you@example.com"></div>
      <div class="field"><label for="su-pass">Password</label><input id="su-pass" type="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters"><p class="hint">At least 8 characters.</p></div>
      <button class="btn btn-primary btn-block" type="submit">Create account</button>
    </form>`; }
  function confirmHtml() { return `
    <form id="f-confirm">
      <div class="field"><label for="cf-code">6-digit code</label><input id="cf-code" class="code-input" inputmode="numeric" maxlength="6" required placeholder="••••••" autocomplete="one-time-code"></div>
      <button class="btn btn-primary btn-block" type="submit">Confirm and sign in</button>
    </form>
    <p style="text-align:center;margin-top:12px" class="small muted">No code yet? Check your spam folder, then <a href="#" id="link-resend">go back and create the account again</a> to receive a new code.</p>`; }
  function forgotHtml() { return `
    <form id="f-forgot">
      <div class="field"><label for="fo-email">Email</label><input id="fo-email" type="email" required autocomplete="email" placeholder="you@example.com"><p class="hint">Use the full email address you signed up with — not your username. If the code does not arrive in a few minutes, check your Spam or Junk folder.</p></div>
      <button class="btn btn-primary btn-block" type="submit">Send reset code</button>
    </form>
    <p style="text-align:center;margin-top:12px"><a href="#" id="link-back-signin">Back to sign in</a></p>`; }
  function resetHtml() { return `
    <form id="f-reset">
      <div class="field"><label for="rs-code">Reset code</label><input id="rs-code" class="code-input" inputmode="numeric" maxlength="6" required placeholder="••••••" autocomplete="one-time-code"></div>
      <div class="field"><label for="rs-pass">New password</label><input id="rs-pass" type="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters"></div>
      <button class="btn btn-primary btn-block" type="submit">Reset password and sign in</button>
    </form>
    <p style="text-align:center;margin-top:12px" class="small muted">No code yet? Check Spam/Junk, or <a href="#" id="link-resend-code">resend the code</a>.</p>
    <p style="text-align:center" class="small muted"><a href="#" id="link-back-signin2">Back to sign in</a></p>`; }

  function bindSignin() {
    attachPasswordToggle(el.querySelector('#si-pass'));
    el.querySelector('#f-signin').addEventListener('submit', async (e) => {
      e.preventDefault(); clearMsg();
      const email = el.querySelector('#si-email').value.trim();
      const password = el.querySelector('#si-pass').value;
      try {
        await login(email, password);
        toast('Welcome back.');
        navigate('#/home');
      } catch (err) {
        if (err.body?.requiresConfirmation || err.status === 403) {
          pendingEmail = email; showOk('Your email is not confirmed yet. Enter the 6-digit code we sent you.');
          setTab('confirm');
        } else showError(friendlyError(err));
      }
    });
    el.querySelector('#link-forgot').addEventListener('click', (e) => { e.preventDefault(); setTab('forgot'); });
    el.querySelector('#link-confirm').addEventListener('click', (e) => {
      e.preventDefault();
      pendingEmail = el.querySelector('#si-email').value.trim() || pendingEmail;
      if (!pendingEmail) { showError('Enter your email above first.'); return; }
      setTab('confirm');
    });
  }
  function usernameErrorMessage(err) {
    const code = err.body?.error || err.error;
    if (code === 'username_in_use') return 'That username is already taken. Try another one.';
    if (code === 'username_same_as_name') return 'Your username must be different from your real name.';
    if (code === 'invalid_username') return 'That username is not allowed. Try another one using letters, numbers, dots, underscores or hyphens.';
    return friendlyError(err);
  }
  function bindSignup() {
    attachPasswordToggle(el.querySelector('#su-pass'));
    el.querySelector('#f-signup').addEventListener('submit', async (e) => {
      e.preventDefault(); clearMsg();
      const name = el.querySelector('#su-name').value.trim();
      const username = el.querySelector('#su-username').value.trim();
      const email = el.querySelector('#su-email').value.trim();
      const password = el.querySelector('#su-pass').value;
      if (!username) { showError('Choose a username.'); return; }
      if (username.toLowerCase() === name.toLowerCase()) { showError('Your username must be different from your real name.'); return; }
      if (password.length < 8) { showError('Password must be at least 8 characters.'); return; }
      try {
        const data = await register(name, username, email, password);
        if (data.requiresConfirmation) {
          pendingEmail = email;
          showOk('Account created. Check your email for the 6-digit confirmation code.');
          setTab('confirm');
        } else {
          toast('Account created — welcome to DOVECHEK.');
          navigate('#/home');
        }
      } catch (err) { showError(usernameErrorMessage(err)); }
    });
  }
  function bindConfirm() {
    el.querySelector('#f-confirm').addEventListener('submit', async (e) => {
      e.preventDefault(); clearMsg();
      const code = el.querySelector('#cf-code').value.trim();
      try {
        await confirm(pendingEmail, code);
        toast('Email confirmed — welcome to DOVECHEK.');
        navigate('#/home');
      } catch (err) { showError(friendlyError(err)); }
    });
    el.querySelector('#link-resend').addEventListener('click', (e) => { e.preventDefault(); setTab('signup'); });
  }
  function bindForgot() {
    el.querySelector('#f-forgot').addEventListener('submit', async (e) => {
      e.preventDefault(); clearMsg();
      const email = el.querySelector('#fo-email').value.trim();
      try {
        await forgot(email);
        pendingEmail = email;
        setTab('reset');
        showOk('If an account exists for that email, a reset code has been sent. It expires in 30 minutes — check your Spam or Junk folder if it does not arrive in a few minutes.');
      } catch (err) { showError(friendlyError(err)); }
    });
    el.querySelector('#link-back-signin').addEventListener('click', (e) => { e.preventDefault(); setTab('signin'); });
  }
  function bindReset() {
    attachPasswordToggle(el.querySelector('#rs-pass'));
    el.querySelector('#f-reset').addEventListener('submit', async (e) => {
      e.preventDefault(); clearMsg();
      const code = el.querySelector('#rs-code').value.trim();
      const newPassword = el.querySelector('#rs-pass').value;
      if (newPassword.length < 8) { showError('Password must be at least 8 characters.'); return; }
      try {
        await resetPassword(pendingEmail, code, newPassword);
        toast('Password reset — you are signed in.');
        navigate('#/home');
      } catch (err) { showError(friendlyError(err)); }
    });
    el.querySelector('#link-back-signin2').addEventListener('click', (e) => { e.preventDefault(); setTab('signin'); });
    el.querySelector('#link-resend-code').addEventListener('click', async (e) => {
      e.preventDefault();
      const link = e.currentTarget;
      if (link.dataset.busy) return;
      link.dataset.busy = '1';
      const original = link.textContent;
      link.textContent = 'Sending…';
      try {
        await forgot(pendingEmail);
        showOk('A new reset code has been sent to ' + pendingEmail + '. It expires in 30 minutes — check your Spam or Junk folder if it does not arrive in a few minutes. Only the newest code works.');
      } catch (err) { showError(friendlyError(err)); }
      // Brief cooldown so the link cannot be tapped repeatedly.
      let secs = 30;
      link.textContent = 'Resend code (' + secs + 's)';
      const timer = setInterval(() => {
        secs -= 1;
        if (secs <= 0) { clearInterval(timer); delete link.dataset.busy; link.textContent = original; }
        else link.textContent = 'Resend code (' + secs + 's)';
      }, 1000);
    });
  }

  el.querySelector('#tab-signin').addEventListener('click', () => setTab('signin'));
  el.querySelector('#tab-signup').addEventListener('click', () => setTab('signup'));
  setTab(mode);
  // Arriving here after an inactivity auto-logout: explain what happened.
  try {
    const flag = sessionStorage.getItem('dovechek_inactivity_logout');
    if (flag) {
      sessionStorage.removeItem('dovechek_inactivity_logout');
      // Only explain a just-happened auto-logout; a stale flag (app closed
      // before this page rendered) must not greet a fresh sign-in.
      if (Date.now() - Number(flag) < 5 * 60 * 1000) {
        showOk('You were signed out after a period of inactivity. Please sign in again.');
      }
    }
  } catch { /* private mode */ }
}
