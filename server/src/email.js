'use strict';
// Email via nodemailer SMTP when configured; otherwise dev mode (DEV_MODE=1):
// codes are logged to console and kept in an in-memory outbox exposed at
// GET /api/dev/outbox (only when DEV_MODE=1).
const nodemailer = require('nodemailer');

const outbox = []; // {to, subject, text, code, purpose, at} — dev only, in-memory
let transporter = null;
if (process.env.SMTP_HOST) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
}
const FROM = process.env.SMTP_FROM || 'DOVECHEK <noreply@dovechek.com>';

async function sendCode(email, code, purpose) {
  const subject = purpose === 'reset' ? 'DOVECHEK password reset code' : 'DOVECHEK confirmation code';
  const text = `Your DOVECHEK ${purpose === 'reset' ? 'password reset' : 'confirmation'} code is: ${code}\nIt expires in 30 minutes. If you did not request this, ignore this email.`;
  if (transporter) {
    try { await transporter.sendMail({ from: FROM, to: email, subject, text }); return; }
    catch (e) { console.error('[email] SMTP send failed:', e.message); if(process.env.DEV_MODE!=='1') return; }
  }
  if (process.env.DEV_MODE !== '1') { console.error('[email] SMTP not configured; code not sent'); return; }
  console.log(`[email][dev] code for ${email} (${purpose}): ${code}`);
  outbox.push({ to: email, subject, text, code, purpose, at: new Date().toISOString() });
  if (outbox.length > 200) outbox.splice(0, outbox.length - 200);
}
function getOutbox() { return outbox; }
module.exports = { sendCode, getOutbox, smtpConfigured: !!transporter };
