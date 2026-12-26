'use strict';
// DOVECHEK public backend — Express + SQLite + WebSocket.
// Serves the frontend statically from ../public on the same port.
const path = require('path');
const express = require('express');
const http = require('http');
const { startNewsRefresh } = require('./src/news');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req,res,next)=>{
  res.setHeader('Strict-Transport-Security','max-age=31536000; includeSubDomains');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy','camera=(self), microphone=(self), geolocation=(self), payment=()');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: data:; connect-src 'self' wss://www.dovechek.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com; font-src 'self' data:; frame-src https://www.youtube.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  next();
});
// Route-sized JSON limits: only report creation carries photo data URLs.
app.use('/api/auth', express.json({ limit: '16kb' }));
app.use('/api/reports', express.json({ limit: '12mb' }));
app.use('/api/admin/thumbnail-backfill', express.json({ limit: '3mb' }));
app.use(express.json({ limit: '256kb' }));

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api', require('./src/routes/core'));
app.use('/api', require('./src/routes/admin'));
app.use('/api', require('./src/routes/messages'));
app.use('/api', require('./src/routes/calls'));
app.use('/api', require('./src/routes/push'));
app.use('/api', require('./src/routes/settings'));
app.use('/api', require('./src/routes/misc'));

// Static frontend (../public). A placeholder is created if the frontend
// agent has not built it yet, so the server still starts cleanly.
const publicDir = path.join(__dirname, '..', 'public');
// Safety Check: a real, shareable, indexable URL (not a hash route).
// Cache policy: HTML and app JS/CSS must always revalidate so phones and
// the Android WebView pick up updates immediately (ETag makes this a cheap
// 304 when unchanged). Versioned URLs (?v=...) in the HTML/imports also
// bust any cache that ignores revalidation. Vendor files and images may
// cache longer.
function cacheHeaders(res, filePath) {
  if (/\.html$/i.test(filePath)) {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  } else if (/\.(?:js|css)$/i.test(filePath) && !filePath.includes(`${path.sep}vendor${path.sep}`)) {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  } else if (/\.(?:png|jpe?g|gif|svg|webp|ico)$/i.test(filePath)) {
    res.setHeader('Cache-Control', 'public, max-age=86400');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=604800');
  }
}
app.get(['/check', '/check/'], (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  res.sendFile(path.join(publicDir, 'check.html'));
});
app.use(express.static(publicDir, { setHeaders: cacheHeaders }));
app.get(/.*/, (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  res.sendFile(path.join(publicDir, 'index.html'), (err) => { if (err) res.status(404).send('DOVECHEK API is running. Frontend not built yet.'); });
});

// JSON error handler
app.use((err, req, res, next) => {
  console.error('[error]', err);
  if (err && err.type === 'entity.too.large') return res.status(400).json({ error: 'payload_too_large' });
  res.status(500).json({ error: 'internal_error' });
});

const PORT = Number(process.env.PORT || 3000);
const server = http.createServer(app);
require('./src/ws').attach(server);
server.listen(PORT, () => {
  console.log(`DOVECHEK server listening on port ${PORT}`);
  console.log(`DEV_MODE=${process.env.DEV_MODE || '(unset)'} — dev outbox ${process.env.DEV_MODE === '1' ? 'ENABLED at /api/dev/outbox' : 'disabled'}`);
  console.log(`SMTP ${process.env.SMTP_HOST ? 'configured (' + process.env.SMTP_HOST + ')' : 'not configured — codes NOT sent (set SMTP; dev outbox only with DEV_MODE=1)'}`);
  // Safety news: first refresh shortly after boot, then every 30 minutes.
  startNewsRefresh();
});
