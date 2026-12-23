// Messaging UI: conversation list + thread, WS realtime with REST polling fallback.
import { api, esc, timeAgo, getToken } from '../api.js?v=20261223k';
import { currentUser, isAuthed, friendlyError } from '../auth.js?v=20261223k';
import { onWsMessage } from '../ws.js?v=20261223k';
import { toast } from '../app.js?v=20261223k';
import { openImageViewer } from '../imageViewer.js?v=20261223k';

export async function renderMessages(el, initialTab) {
  if (!isAuthed()) {
    el.innerHTML = `<div class="card auth-card"><h1>Messages</h1><p class="muted">Sign in to message other DOVECHEK members.</p><a class="btn btn-primary btn-block" href="#/auth">Sign in</a></div>`;
    return;
  }
  el.innerHTML = `<div class="page-head"><h1>Messages</h1><p>Private messages with other community members.</p></div>
    <div class="msg-tabs" role="tablist" aria-label="Messages sections">
      <button type="button" role="tab" id="tab-conversations" class="msg-tab">Conversations</button>
      <button type="button" role="tab" id="tab-calls" class="msg-tab">Call history <span id="calls-tab-badge" class="badge hidden">0</span></button>
    </div>
    <div id="conv-pane"><div id="conv-list"><p class="muted">Loading conversations…</p></div></div>
    <div id="call-history" class="hidden"><p class="muted">Loading calls…</p></div>`;
  let historyLoaded = false;
  const showTab = (tab) => {
    const calls = tab === 'calls';
    el.querySelector('#conv-pane')?.classList.toggle('hidden', calls);
    el.querySelector('#call-history')?.classList.toggle('hidden', !calls);
    el.querySelector('#tab-conversations')?.classList.toggle('active', !calls);
    el.querySelector('#tab-calls')?.classList.toggle('active', calls);
    el.querySelector('#tab-conversations')?.setAttribute('aria-selected', String(!calls));
    el.querySelector('#tab-calls')?.setAttribute('aria-selected', String(calls));
    if (calls && !historyLoaded) { historyLoaded = true; loadCallHistory(el); }
  };
  el.querySelector('#tab-conversations')?.addEventListener('click', () => showTab('conversations'));
  el.querySelector('#tab-calls')?.addEventListener('click', () => showTab('calls'));
  showTab(initialTab === 'calls' ? 'calls' : 'conversations');
  // Prefetch missed count for the tab badge WITHOUT marking seen.
  api('/api/calls/history?limit=1').then(d => {
    const n = d.missedUnseen || 0, b = el.querySelector('#calls-tab-badge');
    if (b && n > 0) { b.textContent = n; b.classList.remove('hidden'); }
  }).catch(() => {});
  const box = el.querySelector('#conv-list');
  try {
    const data = await api('/api/conversations');
    const list = data.conversations || [];
    if (!list.length) {
      box.innerHTML = `<div class="empty"><strong>No conversations yet</strong><p>Open any report on the Safety Map and tap Message to reach the person who posted it. Messages are private between you and the other person.</p></div>`;
      return;
    }
    const meId = currentUser()?.id;
    box.innerHTML = list.map(c => {
      const other = c.otherUser || {};
      const unread = c.unreadCount || 0;
      const mineLast = c.lastMessage && meId && c.lastMessage.senderId === meId;
      const tick = mineLast
        ? ` <span class="msg-tick${c.lastMessage.readAt ? ' read' : ''}" title="${c.lastMessage.readAt ? 'Read' : 'Sent'}">${c.lastMessage.readAt ? '✓✓' : '✓'}</span>` : '';
      return `<a href="#/messages/${esc(c.id)}" style="text-decoration:none;color:inherit"><article class="report-card">
        <h3>${esc(other.username ? '@' + other.username : 'DOVECHEK user')}${unread ? ` <span class="conv-unread-badge" aria-label="${unread} unread">${unread}</span>` : ''}</h3>
        <p class="report-desc${unread ? ' conv-unread' : ''}">${esc(c.lastMessage?.text || c.lastMessage || 'No messages yet')}${tick}</p>
        <div class="report-meta">${timeAgo(c.updatedAt || c.lastMessage?.createdAt)}</div>
      </article></a>`;
    }).join('');
  } catch (err) {
    box.innerHTML = `<div class="empty"><strong>Conversations could not be loaded</strong><p>${esc(friendlyError(err))}</p></div>`;
  }
}

// Call history: missed (red) / outgoing / incoming, duration. Row tap opens
// the message conversation; ONLY the round phone button calls back.
async function loadCallHistory(el) {
  const box = el.querySelector('#call-history');
  if (!box) return;
  const fmtDur = (sec) => sec == null ? '' : ' · ' + String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  const label = (h) => h.direction === 'missed' ? 'Missed call'
    : h.outcome === 'declined' ? (h.direction === 'outgoing' ? 'Declined' : 'Declined call')
    : h.outcome === 'cancelled' ? 'Cancelled'
    : h.outcome === 'ongoing' || h.outcome === 'ringing' || h.outcome === 'active' ? 'In progress'
    : h.direction === 'outgoing' ? 'Outgoing call' : 'Incoming call';
  const arrow = (h) => h.direction === 'outgoing' ? '↗' : h.direction === 'missed' ? '↙' : '↙';
  try {
    const data = await api('/api/calls/history?limit=50&markSeen=1');
    const list = data.history || [];
    document.getElementById('missed-calls-badge')?.classList.add('hidden'); el.querySelector('#calls-tab-badge')?.classList.add('hidden');
    if (!list.length) {
      box.innerHTML = `<div class="empty"><strong>No calls yet</strong><p>Calls you make, receive or miss will appear here with their duration.</p></div>`;
      return;
    }
    const rowHtml = (h) => `
      <article class="report-card call-history-row" data-other="${esc(h.otherUserId)}" role="button" tabindex="0" title="Open conversation" style="cursor:pointer">
        <div class="call-history-avatar">${esc(String(h.otherUsername || '?').charAt(0).toUpperCase())}</div>
        <div style="flex:1;min-width:0">
          <h3 style="${h.direction === 'missed' ? 'color:var(--danger)' : ''}">${esc(h.otherUsername ? '@' + h.otherUsername : 'DOVECHEK user')}${h.kind === 'video' ? ' 🎥' : ''}</h3>
          <p class="report-desc" style="${h.direction === 'missed' ? 'color:var(--danger)' : ''}">${arrow(h)} ${label(h)}${fmtDur(h.durationSeconds)}</p>
          <div class="report-meta">${timeAgo(h.startedAt)} · Tap to message</div>
        </div>
        <button type="button" class="call-back-btn" data-other="${esc(h.otherUserId)}" data-kind="${esc(h.kind || 'audio')}" aria-label="Call ${esc(h.otherUsername ? '@' + h.otherUsername : 'user')} back" title="Call back">📞</button>
      </article>`;
    const render = (showAll) => {
      const shown = showAll ? list : list.slice(0, 5);
      box.innerHTML = shown.map(rowHtml).join('') +
        (list.length > 5 ? `<button type="button" class="btn btn-outline btn-block" id="call-history-toggle" style="margin-top:10px">${showAll ? 'Show fewer calls' : 'See all calls (' + list.length + ')'}</button>` : '');
      box.querySelector('#call-history-toggle')?.addEventListener('click', () => render(!showAll));
      box.querySelectorAll('.call-history-row').forEach(row => {
        const openConversation = async () => {
          try {
            const d = await api('/api/conversations', { method: 'POST', body: { userId: row.dataset.other } });
            const conv = d.conversation || {};
            if (conv.id) location.hash = '#/messages/' + conv.id;
            else toast('Could not open the conversation.');
          } catch (err) { toast(friendlyError(err)); }
        };
        row.addEventListener('click', openConversation);
        row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openConversation(); } });
      });
      // ONLY this explicit phone button calls back — never the row, never render.
      box.querySelectorAll('.call-back-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation(); e.preventDefault();
          if (btn.disabled) return; btn.disabled = true;
          try {
            const d = await api('/api/calls', { method: 'POST', body: { calleeId: btn.dataset.other, kind: btn.dataset.kind } });
            location.hash = '#/call/' + (d.call?.id || d.id);
          } catch (err) { toast(friendlyError(err)); btn.disabled = false; }
        });
        btn.addEventListener('keydown', (e) => e.stopPropagation());
      });
    };
    render(true);
  } catch (err) {
    box.innerHTML = `<p class="muted">Call history could not be loaded. ${esc(friendlyError(err))}</p>`;
  }
}

export async function renderConversation(el, convId) {
  if (!isAuthed()) {
    el.innerHTML = `<div class="card auth-card"><h1>Messages</h1><p class="muted">Sign in to view this conversation.</p><a class="btn btn-primary btn-block" href="#/auth">Sign in</a></div>`;
    return;
  }
  const me = currentUser() || {};
  el.innerHTML = `
    <a href="#/messages">&larr; All messages</a>
    <div class="card" style="margin-top:12px">
      <h2 id="conv-title">Conversation</h2>
      <div class="msg-list" id="msg-list"><p class="muted">Loading messages…</p></div>
      <div id="upload-status" class="upload-status hidden"></div>
      <div id="voice-bar" class="voice-bar hidden">
        <span class="voice-dot"></span><span id="voice-timer">0:00</span>
        <span class="muted">Recording voice note…</span>
        <button class="btn btn-outline btn-sm" type="button" id="voice-cancel">Cancel</button>
        <button class="btn btn-primary btn-sm" type="button" id="voice-send">Send</button>
      </div>
      <form class="composer" id="msg-form">
        <button class="composer-icon" type="button" id="attach-btn" title="Attach photo, video, document or audio" aria-label="Attach file">📎</button>
        <input type="file" id="attach-input" class="hidden"
          accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime,video/3gpp,audio/*,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip">
        <input id="msg-input" placeholder="Write a message…" maxlength="2000" autocomplete="off">
        <button class="composer-icon" type="button" id="mic-btn" title="Record a voice note" aria-label="Record voice note">🎤</button>
        <button class="btn btn-primary" type="submit">Send</button>
      </form>
      <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-outline btn-sm" type="button" id="call-audio">Audio call</button>
        <button class="btn btn-outline btn-sm" type="button" id="call-video">Video call</button>
      </div>
    </div>`;
  const list = el.querySelector('#msg-list');
  let otherUserId = null;
  let lastSignature = '';
  let lastReadSignature = '';
  // Read receipts: ✓ sent, blue ✓✓ read, "Seen HH:MM" under the last of
  // my messages the other person has read. Attachments/voice included —
  // receipt lives on the message row, whatever it carries.
  const tickHtml = (m) => `<span class="msg-tick${m.readAt ? ' read' : ''}" data-tick="${esc(m.id)}" title="${m.readAt ? 'Read' : 'Sent'}">${m.readAt ? '✓✓' : '✓'}</span>`;
  const seenLabel = (iso) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const today = new Date().toDateString() === d.toDateString();
    return 'Seen ' + (today
      ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      : timeAgo(iso));
  };
  function updateTicksInPlace(msgs) {
    // Read-state changed but message set didn't: flip ticks + Seen line
    // without re-rendering, so playing audio/video is never interrupted.
    for (const m of msgs) {
      const t = list.querySelector(`[data-tick="${CSS.escape(m.id)}"]`);
      if (t) {
        t.textContent = m.readAt ? '✓✓' : '✓';
        t.classList.toggle('read', !!m.readAt);
        t.title = m.readAt ? 'Read' : 'Sent';
      }
    }
    list.querySelector('.msg-seen')?.remove();
    const lastMineRead = [...msgs].reverse().find(m => m.senderId === me.id && m.readAt);
    if (lastMineRead) {
      const bubble = list.querySelector(`[data-msg="${CSS.escape(lastMineRead.id)}"]`);
      if (bubble) bubble.insertAdjacentHTML('afterend',
        `<div class="msg-seen">${esc(seenLabel(lastMineRead.readAt))}</div>`);
    }
  }
  const blobUrls = new Map(); // attachmentId -> objectURL (auth-fetched)

  async function attachmentUrl(att) {
    if (blobUrls.has(att.id)) return blobUrls.get(att.id);
    const res = await fetch(att.url, { headers: { Authorization: 'Bearer ' + getToken() } });
    if (!res.ok) throw new Error('download failed');
    const url = URL.createObjectURL(await res.blob());
    blobUrls.set(att.id, url);
    return url;
  }
  const fmtSize = (n) => n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const fmtDur = (s) => s == null ? '' : ' ' + Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
  function attachmentHtml(att) {
    if (!att) return '';
    if (att.kind === 'photo') return `<img class="msg-photo" data-att="${esc(att.id)}" alt="Photo" loading="lazy">`;
    if (att.kind === 'video') return `<video class="msg-video" data-att="${esc(att.id)}" controls playsinline preload="metadata"></video>`;
    if (att.kind === 'audio' || att.kind === 'voice')
      return `<div class="msg-audio"><span>${att.kind === 'voice' ? '🎤 Voice note' : '🎵 ' + esc(att.name)}${fmtDur(att.durationSeconds)}</span><audio data-att="${esc(att.id)}" controls preload="metadata"></audio></div>`;
    return `<button type="button" class="msg-file" data-att="${esc(att.id)}">
      <span class="msg-file-icon">${att.mime === 'application/pdf' ? '📕' : '📄'}</span>
      <span class="msg-file-meta"><strong>${esc(att.name)}</strong><small>${fmtSize(att.size)} · Tap to open</small></span></button>`;
  }
  async function hydrateAttachments(msgs) {
    const byId = new Map(msgs.filter(m => m.attachment).map(m => [m.attachment.id, m.attachment]));
    for (const node of list.querySelectorAll('[data-att]')) {
      const att = byId.get(node.dataset.att);
      if (!att) continue;
      try {
        const url = await attachmentUrl(att);
        if (node.tagName === 'IMG' || node.tagName === 'VIDEO' || node.tagName === 'AUDIO') {
          if (node.src !== url) node.src = url;
          if (node.tagName === 'IMG') node.onclick = () => openImageViewer(url, 'Photo');
        } else {
          node.onclick = () => {
            const a = document.createElement('a');
            a.href = url; a.download = att.name; a.target = '_blank'; a.rel = 'noopener';
            document.body.appendChild(a); a.click(); a.remove();
          };
        }
      } catch { /* leave placeholder; next poll retries */ }
    }
  }

  // In-thread call cards (Dec 23, 2026): missed/declined/completed calls
  // interleaved with messages, WhatsApp-style, DOVECHEK colours. Only the
  // missed/declined card itself is tappable (call back, same kind) — no
  // other tap target in the thread starts a call.
  const fmtCallDur = (sec) => sec == null ? ''
    : ' · ' + String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  function callEventHtml(ev) {
    const mine = ev.callerId === me.id;
    const kindWord = ev.kind === 'video' ? 'video' : 'voice';
    let title, sub = '', cls = '';
    if (ev.outcome === 'missed') { title = `Missed ${kindWord} call`; sub = 'Tap to call back'; cls = ' missed'; }
    else if (ev.outcome === 'declined') { title = `Declined ${kindWord} call`; sub = 'Tap to call back'; cls = ' declined'; }
    else if (ev.outcome === 'cancelled') { title = `Cancelled ${kindWord} call`; }
    else if (ev.outcome === 'ongoing') { title = `${kindWord === 'video' ? 'Video' : 'Voice'} call in progress`; }
    else { title = `${mine ? 'Outgoing' : 'Incoming'} ${kindWord} call${fmtCallDur(ev.durationSeconds)}`; }
    const icon = ev.outcome === 'missed' ? '↙' : ev.kind === 'video' ? '🎥' : '📞';
    const inner = `<span class="call-event-icon">${icon}</span>
      <span class="call-event-meta"><strong>${esc(title)}</strong>
      ${sub ? `<small>${esc(sub)}</small>` : ''}
      <small class="call-event-time">${esc(timeAgo(ev.startedAt))}</small></span>`;
    const side = mine ? 'me' : 'them';
    if (ev.outcome === 'missed' || ev.outcome === 'declined') {
      return `<button type="button" class="call-event ${side}${cls}" data-callback="${esc(ev.kind || 'audio')}"
        aria-label="${esc(title)}. Tap to call back">${inner}</button>`;
    }
    return `<div class="call-event ${side}${cls}">${inner}</div>`;
  }

  async function loadMessages() {
    try {
      const data = await api(`/api/conversations/${encodeURIComponent(convId)}/messages?limit=50`);
      const msgs = data.messages || [];
      const callEvents = data.callEvents || [];
      const other = data.otherUser || data.conversation?.otherUser;
      if (other) {
        otherUserId = other.id;
        el.querySelector('#conv-title').textContent = other.username ? '@' + other.username : 'Conversation';
      }
      // Signature covers call cards too (id+outcome+duration): a call
      // ending while the thread is open changes it and the card appears;
      // unchanged polls never re-render, so playback is not interrupted.
      const signature = msgs.map(m => m.id).join(',') + '|' +
        callEvents.map(ev => ev.id + ':' + ev.outcome + ':' + (ev.durationSeconds ?? '')).join(',');
      const readSignature = msgs.map(m => m.readAt || '').join(',');
      if (signature === lastSignature) {
        // Same messages: only receipts may have changed (blue ticks).
        if (readSignature !== lastReadSignature) { lastReadSignature = readSignature; updateTicksInPlace(msgs); }
        return; // don't interrupt audio/video playback on poll
      }
      lastSignature = signature;
      lastReadSignature = readSignature;
      if (!msgs.length && !callEvents.length) { list.innerHTML = '<p class="muted">No messages yet — say hello.</p>'; return; }
      const lastMineRead = [...msgs].reverse().find(m => m.senderId === me.id && m.readAt);
      const timeline = [
        ...msgs.map(m => ({ at: m.createdAt, html: () => {
          const mine = m.senderId === me.id || m.sender?.id === me.id;
          const seen = lastMineRead && m.id === lastMineRead.id
            ? `<div class="msg-seen">${esc(seenLabel(m.readAt))}</div>` : '';
          return `<div class="msg-bubble ${mine ? 'me' : 'them'}" data-msg="${esc(m.id)}">${attachmentHtml(m.attachment)}${m.text ? `<div>${esc(m.text)}</div>` : ''}<div class="msg-time">${timeAgo(m.createdAt)}${mine ? ' ' + tickHtml(m) : ''}</div></div>${seen}`;
        } })),
        ...callEvents.map(ev => ({ at: ev.startedAt, html: () => callEventHtml(ev) })),
      ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
      list.innerHTML = timeline.map(t => t.html()).join('');
      list.querySelectorAll('[data-callback]').forEach(card => {
        card.addEventListener('click', async () => {
          if (card.disabled) return; card.disabled = true;
          try { await startCall(card.dataset.callback); }
          finally { card.disabled = false; }
        });
      });
      list.scrollTop = list.scrollHeight;
      hydrateAttachments(msgs);
    } catch (err) {
      if (!lastSignature) list.innerHTML = `<p class="muted">Messages could not be loaded. ${esc(friendlyError(err))}</p>`;
    }
  }
  await loadMessages();

  const off = onWsMessage((d) => {
    if ((d.type === 'message' || d.type === 'message.new') && (d.conversationId === convId || d.message?.conversationId === convId)) loadMessages();
    if (d.type === 'messages_read' && d.conversationId === convId) loadMessages();
    // Call ended/declined/missed while thread open: refresh so its card
    // appears (poll is fallback). Only calls with this person.
    if ((d.type === 'call_update' || d.type === 'call_incoming') && d.call &&
        ((d.call.callerId === me.id && d.call.calleeId === otherUserId) ||
         (d.call.calleeId === me.id && d.call.callerId === otherUserId))) loadMessages();
  });
  const poll = setInterval(() => { if (document.body.contains(list)) loadMessages(); else { clearInterval(poll); off(); } }, 10000);

  el.querySelector('#msg-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = el.querySelector('#msg-input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    try {
      await api(`/api/conversations/${encodeURIComponent(convId)}/messages`, { method: 'POST', body: { text } });
      await loadMessages();
    } catch (err) { toast(friendlyError(err)); input.value = text; }
  });

  // ---- Uploads (XHR for progress) ----
  const statusBox = el.querySelector('#upload-status');
  function uploadFile(blob, filename, { voice = false, duration = null, caption = '' } = {}) {
    return new Promise((resolve, reject) => {
      const q = new URLSearchParams({ filename });
      if (voice) q.set('voice', '1');
      if (duration != null) q.set('duration', String(duration));
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/conversations/${encodeURIComponent(convId)}/attachments?${q}`);
      xhr.setRequestHeader('Authorization', 'Bearer ' + getToken());
      xhr.setRequestHeader('Content-Type', blob.type || 'application/octet-stream');
      if (caption) xhr.setRequestHeader('X-Message-Text', encodeURIComponent(caption));
      statusBox.classList.remove('hidden');
      statusBox.innerHTML = `Sending ${esc(filename)}… <span id="up-pct">0%</span>
        <div class="upload-track"><div class="upload-fill" id="up-fill" style="width:0%"></div></div>`;
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        const pct = Math.round(e.loaded / e.total * 100);
        const p = statusBox.querySelector('#up-pct'), f = statusBox.querySelector('#up-fill');
        if (p) p.textContent = pct + '%'; if (f) f.style.width = pct + '%';
      };
      xhr.onload = () => {
        statusBox.classList.add('hidden');
        let data = null; try { data = JSON.parse(xhr.responseText); } catch {}
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(new Error(data?.detail || 'Upload failed. Please try again.'));
      };
      xhr.onerror = () => { statusBox.classList.add('hidden'); reject(new Error('Upload failed — check your connection and try again.')); };
      xhr.send(blob);
    });
  }
  async function shrinkPhoto(file) {
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      if (scale >= 1 && file.size <= 5 * 1024 * 1024) return file;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
      canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.82));
      return blob ? new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
    } catch { return file; }
  }
  const attachInput = el.querySelector('#attach-input');
  el.querySelector('#attach-btn').addEventListener('click', () => attachInput.click());
  attachInput.addEventListener('change', async () => {
    let file = attachInput.files?.[0];
    attachInput.value = '';
    if (!file) return;
    const caption = el.querySelector('#msg-input').value.trim();
    try {
      if (file.type.startsWith('image/')) file = await shrinkPhoto(file);
      const isPhoto = file.type.startsWith('image/');
      const cap = isPhoto ? 5 * 1024 * 1024 : 20 * 1024 * 1024;
      if (file.size > cap) { toast(isPhoto ? 'Photos must be under 5 MB.' : 'Files must be under 20 MB.'); return; }
      let duration = null;
      if (file.type.startsWith('audio/') || file.type.startsWith('video/')) {
        duration = await new Promise((resolve) => {
          const media = document.createElement(file.type.startsWith('video/') ? 'video' : 'audio');
          media.preload = 'metadata';
          media.onloadedmetadata = () => { URL.revokeObjectURL(media.src); resolve(isFinite(media.duration) ? media.duration : null); };
          media.onerror = () => resolve(null);
          media.src = URL.createObjectURL(file);
        });
      }
      await uploadFile(file, file.name, { duration, caption });
      el.querySelector('#msg-input').value = '';
      await loadMessages();
    } catch (err) { toast(err.message || 'Upload failed. Please try again.'); }
  });

  // ---- Voice notes ----
  let recorder = null, recChunks = [], recStart = 0, recTimer = null, recStream = null;
  const voiceBar = el.querySelector('#voice-bar');
  function stopRecording(send) {
    if (!recorder) return;
    const duration = Math.min(120, (Date.now() - recStart) / 1000);
    recorder.onstop = async () => {
      recStream?.getTracks().forEach(t => t.stop());
      clearInterval(recTimer); voiceBar.classList.add('hidden');
      const blob = new Blob(recChunks, { type: recorder.mimeType || 'audio/webm' });
      recorder = null;
      if (!send || !blob.size) return;
      const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
      try {
        await uploadFile(blob, 'voice-note.' + ext, { voice: true, duration });
        await loadMessages();
      } catch (err) { toast(err.message || 'Voice note failed to send.'); }
    };
    recorder.stop();
  }
  el.querySelector('#mic-btn').addEventListener('click', async () => {
    if (recorder) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast('Voice recording is not supported in this browser.'); return;
    }
    try {
      recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch { toast('Microphone permission was denied. Allow microphone access to send voice notes.'); return; }
    recChunks = [];
    recorder = new MediaRecorder(recStream);
    recorder.ondataavailable = (e) => { if (e.data.size) recChunks.push(e.data); };
    recStart = Date.now();
    recorder.start();
    voiceBar.classList.remove('hidden');
    const timerEl = el.querySelector('#voice-timer');
    timerEl.textContent = '0:00';
    recTimer = setInterval(() => {
      const sec = Math.floor((Date.now() - recStart) / 1000);
      timerEl.textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
      if (sec >= 120) stopRecording(true); // 2-minute cap
    }, 250);
  });
  el.querySelector('#voice-cancel').addEventListener('click', () => stopRecording(false));
  el.querySelector('#voice-send').addEventListener('click', () => stopRecording(true));

  async function startCall(kind) {
    if (!otherUserId) { toast('The other person could not be identified for a call.'); return; }
    try {
      const data = await api('/api/calls', { method: 'POST', body: { calleeId: otherUserId, kind } });
      location.hash = '#/call/' + (data.call?.id || data.id);
    } catch (err) { toast(friendlyError(err)); }
  }
  el.querySelector('#call-audio').addEventListener('click', () => startCall('audio'));
  el.querySelector('#call-video').addEventListener('click', () => startCall('video'));
}
