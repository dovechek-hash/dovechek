// DOVECHEK auth state — token + user in localStorage, Bearer on API calls.
import { api, getUser, setToken, setUser, ApiError } from './api.js?v=20261223f';

export function currentUser() { return getUser(); }
export function isAuthed() { return !!localStorage.getItem('dovechek_token'); }
export function isModPlus(u) { const r = (u || getUser() || {}).role; return r === 'moderator' || r === 'admin'; }
export function isAdmin(u) { return (u || getUser() || {}).role === 'admin'; }

export async function register(name, username, email, password) {
  const data = await api('/api/auth/register', { method: 'POST', auth: false, body: { name, username, email, password } });
  // While email confirmation is paused the server returns a token and the
  // new user is signed in immediately; when confirmation is required there
  // is no token and the caller shows the code screen.
  if (data.token) { setToken(data.token); setUser(data.user); window.dispatchEvent(new Event('dovechek:auth')); }
  return data; // {user, requiresConfirmation, token?}
}
export async function confirm(email, code) {
  const data = await api('/api/auth/confirm', { method: 'POST', auth: false, body: { email, code } });
  setToken(data.token); setUser(data.user);
  window.dispatchEvent(new Event('dovechek:auth'));
  return data;
}
export async function login(email, password) {
  const data = await api('/api/auth/login', { method: 'POST', auth: false, body: { email, password } });
  setToken(data.token); setUser(data.user);
  window.dispatchEvent(new Event('dovechek:auth'));
  return data;
}
export async function forgot(email) {
  return api('/api/auth/forgot', { method: 'POST', auth: false, body: { email } });
}
export async function resetPassword(email, code, newPassword) {
  const data = await api('/api/auth/reset', { method: 'POST', auth: false, body: { email, code, newPassword } });
  if (data.token) { setToken(data.token); setUser(data.user); window.dispatchEvent(new Event('dovechek:auth')); }
  return data;
}
export async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* token cleared locally regardless */ }
  setToken(null); setUser(null);
  window.dispatchEvent(new Event('dovechek:auth'));
}
export async function refreshMe() {
  try { const data = await api('/api/auth/me'); if (data.user) setUser(data.user); return data.user; }
  catch (e) { if (e instanceof ApiError && e.status === 401) { setToken(null); setUser(null); } return null; }
}
export function friendlyError(e) {
  if (e instanceof ApiError) {
    if (e.status === 0) return 'Could not reach the server. Check your connection and try again.';
    if (e.status === 401 && e.body?.error === 'invalid_credentials') return 'Email or password is incorrect. Check both and try again — or tap "Forgot your password?" below. If you have not created an account yet, tap "Create account".';
    if (e.status === 401) return 'Your session has expired. Please sign in again.';
    if (e.status === 403) return e.body?.error === 'restricted' ? 'This account is restricted. Contact a moderator.' : (e.body?.detail || e.body?.error || 'You do not have permission to do that.');
    if (e.status === 429) return 'Too many attempts. Please wait a minute and try again.';
    return e.body?.detail || e.body?.error || 'Something went wrong. Please try again.';
  }
  return (e && e.message) || 'Something went wrong. Please try again.';
}
