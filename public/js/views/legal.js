// Legal pages rendered inside the SPA; the same full text is also saved as
// standalone files at public/legal/privacy.html and public/legal/terms.html.
import { PRIVACY_HTML, TERMS_HTML } from './legalText.js?v=20261223s';

export async function renderLegal(el, which) {
  const isPrivacy = which === 'privacy';
  el.innerHTML = `<div class="legal-body">
    <a href="#/home">&larr; Back to Home</a>
    <div class="card" style="margin-top:12px">${isPrivacy ? PRIVACY_HTML : TERMS_HTML}</div>
    <p class="footer-note"><a href="#/privacy">Privacy Policy</a> · <a href="#/terms">Terms of Service</a></p>
  </div>`;
}
