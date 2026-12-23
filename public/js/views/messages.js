// Messaging UI: conversation list + thread, WS realtime with REST polling fallback.
import { api, esc, timeAgo } from '../api.js?v=20261223c';
import { currentUser, isAuthed, friendlyError } from '../auth.js?v=20261223c';
import { onWsMessage } from '../ws.js?v=20261223c';
import { toast } from '../app.js?v=20261223c';

export async function renderMessages(el) {
  if (!isAuthed()) {
    el.innerHTML = `<div class="card auth-card"><h1>Messages</h1><p class="muted">Sign in to message other DOVECHEK members.</p><a class="btn btn-primary btn-block" href="#/auth">Sign in</a></div>`;
    return;
  }
  el.innerHTML = `<div class="page-head"><h1>Messages</h1><p>Private messages with other community members.</p></div>
    <h2 style="margin:6px 0 10px">Conversations</h2>
    <div id="conv-list"><p class="muted">Loading conversations…</p></div>
    <div id="call-history"><h2 style="margin:18px 0 10px">Call history</h2><p class="muted">Loading calls…</p></div>`;
  loadCallHistory(el);
  const box = el.querySelector('#conv-list');
  try {
    const data = await api('/api/conversations');
    const list = data.conversations || [];
    if (!list.length) {
      box.innerHTML = `<div class="empty"><strong>No conversations yet</strong><p>Open any report on the Safety Map and tap Message to reach the person who posted it. Messages are private between you and the other person.</p></div>`;
      return;
    }
    box.innerHTML = list.map(c => {
      const other = c.otherUser || {};
      return `<a href="#/messages/${esc(c.id)}" style="text-decoration:none;color:inherit"><article class="report-card">
        <h3>${esc(other.username ? '@' + other.username : 'DOVECHEK user')}</h3>
        <p class="report-desc">${esc(c.lastMessage?.text || c.lastMessage || 'No messages yet')}</p>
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
    document.getElementById('missed-calls-badge')?.classList.add('hidden');
    if (!list.length) {
      box.innerHTML = `<h2 style="margin:18px 0 10px">Call history</h2><div class="empty"><strong>No calls yet</strong><p>Calls you make, receive or miss will appear here with their duration.</p></div>`;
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
      box.innerHTML = `<h2 style="margin:18px 0 10px">Call history</h2>` + shown.map(rowHtml).join('') +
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
    render(false);
  } catch (err) {
    box.innerHTML = `<h2 style="margin:18px 0 10px">Call history</h2><p class="muted">Call history could not be loaded. ${esc(friendlyError(err))}</p>`;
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
      <form class="composer" id="msg-form">
        <input id="msg-input" placeholder="Write a message…" maxlength="2000" autocomplete="off">
        <button class="btn btn-primary" type="submit">Send</button>
      </form>
      <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-outline btn-sm" type="button" id="call-audio">Audio call</button>
        <button class="btn btn-outline btn-sm" type="button" id="call-video">Video call</button>
      </div>
    </div>`;
  const list = el.querySelector('#msg-list');
  let otherUserId = null;

  async function loadMessages() {
    try {
      const data = await api(`/api/conversations/${encodeURIComponent(convId)}/messages?limit=50`);
      const msgs = data.messages || [];
      const other = data.otherUser || data.conversation?.otherUser;
      if (other) {
        otherUserId = other.id;
        el.querySelector('#conv-title').textContent = other.username ? '@' + other.username : 'Conversation';
      }
      if (!msgs.length) { list.innerHTML = '<p class="muted">No messages yet — say hello.</p>'; return; }
      list.innerHTML = msgs.map(m => {
        const mine = m.senderId === me.id || m.sender?.id === me.id;
        return `<div class="msg-bubble ${mine ? 'me' : 'them'}">${esc(m.text)}<div class="msg-time">${timeAgo(m.createdAt)}</div></div>`;
      }).join('');
      list.scrollTop = list.scrollHeight;
    } catch (err) {
      list.innerHTML = `<p class="muted">Messages could not be loaded. ${esc(friendlyError(err))}</p>`;
    }
  }
  await loadMessages();

  // Realtime via WS; poll every 10s as a fallback.
  const off = onWsMessage((d) => {
    if ((d.type === 'message' || d.type === 'message.new') && (d.conversationId === convId || d.message?.conversationId === convId)) loadMessages();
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
