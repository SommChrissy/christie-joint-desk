/* ════════════════════════════════════════════════════════════════
   합동 비서실 · Joint Desk — app.js
   Firebase Realtime Database v10 (modular) + local demo fallback
   ════════════════════════════════════════════════════════════════ */

import { defaultFirebaseConfig } from './firebase-config.js';

/* ── 상수 ─────────────────────────────────────────────────── */
const SDK_VERSION = '10.14.1';
const SDK_BASE = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;

const LS = {
  identity: 'jso.identity.v1',
  room: 'jso.room.v1',
  recent: 'jso.recent.v1',
  firebase: 'jso.firebase.v1',
  client: 'jso.client.v1',
  demo: (room) => `jso.demo.${room}.v1`
};

const ROLES = { principal: '대표', executive: '실무', assistant: '비서', guest: '게스트' };
const KINDS = ['meta', 'members', 'messages', 'tasks', 'notes', 'events'];

const state = {
  roomId: null,
  identity: null,
  config: null,
  api: null,
  mode: 'demo',          // demo | connecting | firebase | error
  connected: false,
  tab: 'hall',
  data: { meta: {}, members: {}, messages: {}, tasks: {}, notes: {}, events: {} },
  replyTo: null,
  taskFilter: 'all'
};

const el = {};

/* ── 작은 도구들 ───────────────────────────────────────────── */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function normalizeRoom(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-_]/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 48);
}

function truncate(text, max) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

function initials(name) {
  const s = String(name || '?').trim();
  return s ? s.slice(0, 1).toUpperCase() : '?';
}

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    return fallback;
  }
}

function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (err) { /* storage full / private mode */ }
}

/* 고정 클라이언트 ID — 새로고침해도 같은 멤버로 인식됩니다. */
const CLIENT_ID = (() => {
  let id = '';
  try { id = localStorage.getItem(LS.client) || ''; } catch (err) { id = ''; }
  if (!id) {
    id = 'c-' + uid();
    try { localStorage.setItem(LS.client, id); } catch (err) { /* ignore */ }
  }
  return id;
})();

/* ── 날짜 · 시간 ──────────────────────────────────────────── */
const pad2 = (n) => String(n).padStart(2, '0');

function ymd(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseDay(str) {
  if (!str) return null;
  const parts = String(str).split('-').map(Number);
  if (parts.length !== 3 || !parts[0]) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function dayDiff(date) {
  if (!date) return null;
  const today = new Date();
  const a = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const b = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((b - a) / 86400000);
}

function fmtClock(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function fmtRelative(ts) {
  if (!ts) return '—';
  const diff = Date.now() - ts;
  if (diff < 45000) return '방금 전';
  if (diff < 3600000) return `${Math.max(1, Math.floor(diff / 60000))}분 전`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}시간 전`;
  const d = new Date(ts);
  const now = new Date();
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}월 ${d.getDate()}일`;
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
}

function fmtDue(str) {
  const d = parseDay(str);
  if (!d) return null;
  const n = dayDiff(d);
  if (n === 0) return '오늘 마감';
  if (n === 1) return '내일 마감';
  if (n > 1) return `D-${n}`;
  if (n === -1) return '어제 마감';
  return `${-n}일 지남`;
}

function fmtDayLabel(ts) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return '오늘';
  const y = new Date(now.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return '어제';
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function fmtEventDate(str) {
  const d = parseDay(str);
  if (!d) return { day: '--', month: '--' };
  return { day: String(d.getDate()), month: `${d.getMonth() + 1}월` };
}

/* ── 텍스트 렌더 (링크 + @멘션) ────────────────────────────── */
function richText(raw) {
  const parts = String(raw || '').split(/(https?:\/\/[^\s<]+)/g);
  return parts.map((part) => {
    if (/^https?:\/\//.test(part)) {
      return `<a href="${esc(part)}" target="_blank" rel="noopener noreferrer">${esc(part)}</a>`;
    }
    return esc(part).replace(/@([^\s@<]{1,24})/g, '<span class="mention">@$1</span>');
  }).join('');
}

/* ── 토스트 ───────────────────────────────────────────────── */
let toastTimer = null;
function notify(message, ms = 2600) {
  if (!el.toast) return;
  el.toast.textContent = message;
  el.toast.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('is-on'), ms);
}

/* ── 복사 ─────────────────────────────────────────────────── */
async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (err) {
    return false;
  }
}

function inviteUrl(room) {
  try {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('room', room);
    return url.toString();
  } catch (err) {
    return `?room=${encodeURIComponent(room)}`;
  }
}

/* ══════════════════════════════════════════════════════════════
   저장소 — 로컬 데모
   ══════════════════════════════════════════════════════════════ */
function createDemoStore(roomId, identity) {
  const key = LS.demo(roomId);
  const listeners = new Map(KINDS.map((k) => [k, new Set()]));
  const selfKey = 'me';
  let joinedAt = Date.now();
  let me = { ...identity, client: CLIENT_ID, online: true, lastSeen: joinedAt, joinedAt };

  let data = load();

  function load() {
    const stored = readJSON(key, null);
    const base = { meta: {}, members: {}, messages: {}, tasks: {}, notes: {}, events: {} };
    if (!stored || typeof stored !== 'object') return base;
    return {
      meta: stored.meta && typeof stored.meta === 'object' ? stored.meta : {},
      members: {},
      messages: stored.messages && typeof stored.messages === 'object' ? stored.messages : {},
      tasks: stored.tasks && typeof stored.tasks === 'object' ? stored.tasks : {},
      notes: stored.notes && typeof stored.notes === 'object' ? stored.notes : {},
      events: stored.events && typeof stored.events === 'object' ? stored.events : {}
    };
  }

  function persist() {
    writeJSON(key, {
      meta: data.meta,
      messages: data.messages,
      tasks: data.tasks,
      notes: data.notes,
      events: data.events
    });
  }

  function clone(value) {
    return value ? JSON.parse(JSON.stringify(value)) : {};
  }

  function snapshot(kind) {
    if (kind === 'members') return { [selfKey]: { ...me, lastSeen: Date.now() } };
    return clone(data[kind]);
  }

  function emit(kind) {
    const set = listeners.get(kind);
    const payload = snapshot(kind);
    set.forEach((fn) => fn(payload));
  }

  function emitAll(except) {
    KINDS.forEach((kind) => { if (kind !== except) emit(kind); });
  }

  /* 다른 탭에서 쓴 내용을 이어받습니다. */
  function onStorage(event) {
    if (event.key !== key) return;
    data = load();
    emitAll('members');
    emit('meta');
  }
  window.addEventListener('storage', onStorage);

  return {
    mode: 'demo',
    watch(kind, cb) {
      listeners.get(kind).add(cb);
      cb(snapshot(kind));
      return () => listeners.get(kind).delete(cb);
    },
    create(kind, value) {
      const id = uid();
      data[kind][id] = value;
      persist();
      emit(kind);
      return id;
    },
    patch(kind, id, patch) {
      if (kind === 'meta') {
        data.meta = { ...data.meta, ...patch };
        persist();
        emit('meta');
        return;
      }
      if (!data[kind][id]) return;
      data[kind][id] = { ...data[kind][id], ...patch };
      persist();
      emit(kind);
    },
    remove(kind, id) {
      if (!data[kind][id]) return;
      delete data[kind][id];
      persist();
      emit(kind);
    },
    async ensureMeta(defaults) {
      if (data.meta.officeName) return;
      data.meta = { ...data.meta, ...defaults };
      persist();
      emit('meta');
    },
    heartbeat() {
      me = { ...me, lastSeen: Date.now(), online: true };
      emit('members');
    },
    async resetRoom() {
      data = { meta: {}, members: {}, messages: {}, tasks: {}, notes: {}, events: {} };
      persist();
      joinedAt = Date.now();
      me = { ...me, joinedAt, lastSeen: Date.now(), online: true };
      KINDS.forEach((kind) => emit(kind));
    },
    destroy() {
      window.removeEventListener('storage', onStorage);
      listeners.forEach((set) => set.clear());
    }
  };
}

/* ══════════════════════════════════════════════════════════════
   저장소 — Firebase Realtime Database
   ══════════════════════════════════════════════════════════════ */
async function loadFirebaseSdk(config) {
  const [appMod, dbMod] = await Promise.all([
    import(`${SDK_BASE}/firebase-app.js`),
    import(`${SDK_BASE}/firebase-database.js`)
  ]);
  const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(config);
  const db = dbMod.getDatabase(app);
  return { app, db, sdk: dbMod };
}

function createFirebaseStore(roomId, identity, fb) {
  const { db, sdk } = fb;
  const { ref, onValue, set, update, remove, push, onDisconnect, get } = sdk;

  const roomPath = `rooms/${roomId}`;
  const presencePath = `${roomPath}/presence`;
  const selfId = `p-${CLIENT_ID}`;
  const presenceRef = ref(db, `${presencePath}/${selfId}`);
  const joinedAt = Date.now();
  const stoppers = [];
  const modeListeners = new Set();
  let claimed = false;
  let pruned = false;
  let connected = false;
  let announced = false;

  function fail(err) {
    const message = err && err.message ? err.message : String(err);
    console.error('[joint-desk] firebase error', err);
    if (announced) return;
    announced = true;
    notify(`Firebase 오류: ${message}`, 4200);
  }

  function claimPresence() {
    if (claimed) return;
    claimed = true;
    const payload = {
      name: identity.name,
      assistant: identity.assistant || '',
      role: identity.role,
      emoji: identity.emoji || '👑',
      client: CLIENT_ID,
      online: true,
      joinedAt,
      lastSeen: Date.now()
    };
    set(presenceRef, payload).catch(fail);
    try {
      onDisconnect(presenceRef).update({ online: false, lastSeen: Date.now() }).catch(fail);
    } catch (err) { fail(err); }
  }

  function pruneStale(map) {
    if (pruned || !map) return;
    pruned = true;
    const cutoff = Date.now() - 24 * 3600 * 1000;
    Object.entries(map).forEach(([id, member]) => {
      if (!member || member.online === true) return;
      if ((member.lastSeen || 0) > cutoff) return;
      if (id === selfId) return;
      remove(ref(db, `${presencePath}/${id}`)).catch(() => {});
    });
  }

  const stopInfo = onValue(ref(db, '.info/connected'), (snap) => {
    connected = snap.val() === true;
    if (connected) claimPresence();
    modeListeners.forEach((fn) => fn({ connected, error: false }));
  }, (err) => {
    fail(err);
    modeListeners.forEach((fn) => fn({ connected: false, error: true }));
  });
  stoppers.push(stopInfo);

  const paths = {
    meta: `${roomPath}/meta`,
    members: presencePath,
    messages: `${roomPath}/messages`,
    tasks: `${roomPath}/tasks`,
    notes: `${roomPath}/notes`,
    events: `${roomPath}/events`
  };

  const watched = {};
  KINDS.forEach((kind) => { watched[kind] = new Set(); });

  const unsubscribeAll = [];

  return {
    mode: 'firebase',

    watch(kind, cb) {
      watched[kind].add(cb);
      if (!unsubscribeAll[kind]) {
        unsubscribeAll[kind] = onValue(ref(db, paths[kind]), (snap) => {
          const value = snap.val() || {};
          if (kind === 'members') pruneStale(value);
          watched[kind].forEach((fn) => fn(value));
        }, (err) => fail(err));
      }
      return () => watched[kind].delete(cb);
    },

    create(kind, value) {
      const child = push(ref(db, paths[kind]), value);
      const promise = child.then ? child.catch(fail) : null;
      if (promise) promise.catch(() => {});
      return child.key;
    },

    patch(kind, id, patch) {
      const target = id ? ref(db, `${paths[kind]}/${id}`) : ref(db, paths[kind]);
      update(target, patch).catch(fail);
    },

    remove(kind, id) {
      remove(ref(db, `${paths[kind]}/${id}`)).catch(fail);
    },

    async ensureMeta(defaults) {
      try {
        const snap = await get(ref(db, `${roomPath}/meta/officeName`));
        if (!snap.exists()) await update(ref(db, `${roomPath}/meta`), defaults);
      } catch (err) { fail(err); }
    },

    heartbeat() {
      if (!connected) return;
      update(presenceRef, { lastSeen: Date.now(), online: true }).catch(() => {});
    },

    async resetRoom() {
      try {
        await set(ref(db, roomPath), null);
        claimed = false;
        claimPresence();
      } catch (err) { fail(err); }
    },

    onMode(fn) {
      modeListeners.add(fn);
      fn({ connected, error: false });
      return () => modeListeners.delete(fn);
    },

    destroy() {
      modeListeners.clear();
      Object.values(unsubscribeAll).forEach((fn) => { try { fn(); } catch (err) { /* ignore */ } });
      try { onDisconnect(presenceRef).cancel(); } catch (err) { /* ignore */ }
      remove(presenceRef).catch(() => {});
    }
  };
}

/* ══════════════════════════════════════════════════════════════
   설정 · 모드
   ══════════════════════════════════════════════════════════════ */
function normalizeConfig(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const keys = ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];
  const cfg = {};
  keys.forEach((k) => { if (raw[k]) cfg[k] = String(raw[k]); });
  if (!cfg.apiKey) return null;
  if (!cfg.databaseURL) return null;
  return cfg;
}

function parseConfigText(text) {
  let body = String(text || '').trim();
  if (!body) throw new Error('설정 값이 비어 있습니다.');
  body = body
    .replace(/^export\s+default\s*/, '')
    .replace(/^(?:const|let|var)\s+[A-Za-z0-9_$]+\s*=\s*/, '')
    .replace(/;+\s*$/, '')
    .trim();

  let obj = null;
  try {
    obj = JSON.parse(body);
  } catch (err) {
    try {
      // firebaseConfig 스니펫(작은따옴표·주석)을 그대로 받아들이기 위한 지역 평가
      obj = (new Function(`"use strict"; return (${body});`))();
    } catch (err2) {
      throw new Error('설정을 해석할 수 없습니다. firebaseConfig 객체를 그대로 붙여넣어 주세요.');
    }
  }
  if (!obj || typeof obj !== 'object') throw new Error('firebaseConfig 객체를 찾지 못했습니다.');
  if (!obj.apiKey) throw new Error('apiKey 값이 없습니다. Firebase 콘솔의 웹 앱 설정을 확인하세요.');
  if (!obj.databaseURL) {
    throw new Error('databaseURL 값이 없습니다. Realtime Database를 먼저 만들고, 그 주소(https://….firebaseio.com 또는 ….firebasedatabase.app)를 포함해 주세요.');
  }
  return normalizeConfig(obj);
}

function loadStoredConfig() {
  return normalizeConfig(readJSON(LS.firebase, null));
}

function setMode(mode, detail) {
  state.mode = mode;
  const dot = el.modeDot;
  if (!dot) return;

  dot.className = 'dot';
  if (mode === 'firebase' && state.connected) {
    dot.classList.add('dot--green');
    el.modeText.textContent = '실시간 연결됨';
    el.modeHint.textContent = 'Firebase Realtime Database에 연결되어 모두와 실시간으로 동기화됩니다.';
  } else if (mode === 'firebase') {
    dot.classList.add('dot--amber');
    el.modeText.textContent = '연결 대기';
    el.modeHint.textContent = 'Firebase에 연결하는 중입니다…';
  } else if (mode === 'connecting') {
    dot.classList.add('dot--grey');
    el.modeText.textContent = '연결 중…';
    el.modeHint.textContent = 'Firebase에 연결하는 중입니다…';
  } else if (mode === 'error') {
    dot.classList.add('dot--red');
    el.modeText.textContent = '연결 오류';
    el.modeHint.textContent = detail || 'Firebase에 연결하지 못해 이 브라우저에만 저장하고 있습니다.';
  } else {
    dot.classList.add('dot--amber');
    el.modeText.textContent = 'Firebase 연결';
    el.modeHint.textContent = '로컬 데모 모드 — 이 브라우저에만 저장됩니다. Firebase를 연결하면 실시간으로 동기화됩니다.';
  }
}

/* ══════════════════════════════════════════════════════════════
   화면 — 헤더 · 탭 · 멤버
   ══════════════════════════════════════════════════════════════ */
function defaultOffice() {
  const name = state.identity ? state.identity.name : '나의';
  const assistant = state.identity && state.identity.assistant ? state.identity.assistant : '비서';
  return { officeName: `${name} 합동 비서실`, subtitle: `${assistant} 지휘 데스크` };
}

function renderOffice() {
  const fallback = defaultOffice();
  const meta = state.data.meta || {};
  el.officeTitle.textContent = meta.officeName || fallback.officeName;
  el.officeSub.textContent = meta.subtitle || fallback.subtitle;
}

function renderMe() {
  if (!state.identity) return;
  el.userEmoji.textContent = state.identity.emoji || '👑';
  el.userName.textContent = state.identity.name;
}

function setTab(tab) {
  state.tab = tab;
  $$('.tab', el.tabbar).forEach((btn) => {
    const on = btn.dataset.tab === tab;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-selected', String(on));
  });
  ['hall', 'command', 'lounge'].forEach((name) => {
    const view = $(`#view-${name}`);
    if (view) view.classList.toggle('is-hidden', name !== tab);
  });
  if (tab === 'hall') scrollChatToBottom(true);
}

function memberList() {
  const map = state.data.members || {};
  return Object.entries(map)
    .map(([id, m]) => ({ id, ...m }))
    .filter((m) => m && m.name)
    .sort((a, b) => {
      const ao = a.online === true ? 0 : 1;
      const bo = b.online === true ? 0 : 1;
      if (ao !== bo) return ao - bo;
      return (a.joinedAt || 0) - (b.joinedAt || 0);
    });
}

function renderMembers() {
  const members = memberList();
  const online = members.filter((m) => m.online === true).length;

  el.onlineCount.textContent = String(online);
  el.memberTotal.textContent = String(members.length);
  el.membersEmpty.hidden = members.length > 0;

  el.memberList.innerHTML = members.map((m) => {
    const on = m.online === true;
    const role = ROLES[m.role] || '멤버';
    const sub = [role, m.assistant].filter(Boolean).join(' · ');
    const isMe = m.client === CLIENT_ID || m.id === 'me';
    return `
      <li class="member ${on ? 'is-online' : ''}">
        <span class="member__avatar" aria-hidden="true">${esc(m.emoji || '🙂')}</span>
        <span class="member__body">
          <strong>${esc(m.name)}${isMe ? '<em class="me-tag">나</em>' : ''}</strong>
          <small>${esc(sub)}</small>
        </span>
        <span class="member__state">
          <span class="dot ${on ? 'dot--green' : 'dot--grey'}"></span>
          <small>${on ? '온라인' : fmtRelative(m.lastSeen)}</small>
        </span>
      </li>`;
  }).join('');

  // 접속 안내 모달의 멤버 목록
  el.guideMemberList.innerHTML = members.length
    ? members.map((m) => {
        const on = m.online === true;
        return `<li class="guide-member">
          <span class="member__avatar member__avatar--sm" aria-hidden="true">${esc(m.emoji || '🙂')}</span>
          <span>${esc(m.name)}<small>${esc(ROLES[m.role] || '멤버')}${m.assistant ? ' · ' + esc(m.assistant) : ''}</small></span>
          <span class="dot ${on ? 'dot--green' : 'dot--grey'}"></span>
        </li>`;
      }).join('')
    : '<li class="empty">아직 아무도 없습니다.</li>';
}

/* ══════════════════════════════════════════════════════════════
   화면 — 대회의실 (메시지)
   ══════════════════════════════════════════════════════════════ */
function messageList() {
  const map = state.data.messages || {};
  return Object.entries(map)
    .map(([id, m]) => ({ id, ...m }))
    .filter((m) => m && m.text)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

function scrollChatToBottom(force) {
  const box = el.chatScroll;
  if (!box) return;
  if (!force) return;
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
}

function renderMessages(forceBottom = false) {
  const box = el.chatScroll;
  const nearBottom = box ? box.scrollHeight - box.scrollTop - box.clientHeight < 160 : true;

  const items = messageList();
  el.hallBadge.textContent = String(items.length);
  el.hallMeta.textContent = `${items.length}개 메시지`;
  el.messageEmpty.hidden = items.length > 0;

  let previous = null;
  el.messageList.innerHTML = items.map((m) => {
    const mine = m.client === CLIENT_ID;
    const role = ROLES[m.role] || '';
    const grouped = previous
      && previous.author === m.author
      && previous.client === m.client
      && Math.abs((m.createdAt || 0) - (previous.createdAt || 0)) < 5 * 60000;
    previous = m;

    const quote = m.replyTo && m.replyTo.text
      ? `<button type="button" class="quote" data-act="jump" data-target="${esc(m.replyTo.id || '')}">
           <strong>${esc(m.replyTo.author || '이전 메시지')}</strong>
           <span>${esc(truncate(m.replyTo.text, 90))}</span>
         </button>`
      : '';

    return `
      <article class="msg ${mine ? 'msg--mine' : ''} ${grouped ? 'msg--cont' : ''}" data-id="${esc(m.id)}">
        <span class="msg__avatar" aria-hidden="true">${esc(m.emoji || (mine ? state.identity.emoji : '🙂') || '🙂')}</span>
        <div class="msg__col">
          <div class="msg__head">
            <strong>${esc(m.author || '이름 없음')}</strong>
            ${m.assistant ? `<span class="msg__assistant">${esc(m.assistant)}</span>` : ''}
            ${role ? `<em class="role-tag">${esc(role)}</em>` : ''}
          </div>
          <div class="msg__bubble">
            ${quote}
            <p class="msg__text">${richText(m.text)}</p>
          </div>
          <div class="msg__foot">
            <time>${fmtClock(m.createdAt)}</time>
            <button type="button" class="msg__act" data-act="reply">답장</button>
            ${mine ? '<button type="button" class="msg__act msg__act--del" data-act="delete">삭제</button>' : ''}
          </div>
        </div>
      </article>`;
  }).join('');

  const dayLabel = items.length ? fmtDayLabel(items[items.length - 1].createdAt) : '오늘';
  el.chatDay.textContent = dayLabel;

  if (forceBottom || nearBottom) scrollChatToBottom(true);
}

function setReply(message) {
  state.replyTo = message
    ? { id: message.id, author: message.author || '이름 없음', text: truncate(message.text, 300), assistant: message.assistant || '' }
    : null;

  if (!state.replyTo) {
    el.replyPreview.classList.add('is-hidden');
    return;
  }
  el.replyName.textContent = state.replyTo.author + (state.replyTo.assistant ? ` · ${state.replyTo.assistant}` : '');
  el.replySnippet.textContent = state.replyTo.text;
  el.replyPreview.classList.remove('is-hidden');
  el.msgInput.focus();
}

function jumpToMessage(id) {
  if (!id) return;
  const safe = (window.CSS && window.CSS.escape) ? window.CSS.escape(id) : String(id).replace(/["]/g, '\\"');
  const target = el.messageList.querySelector(`[data-id="${safe}"]`);
  if (!target) {
    notify('원본 메시지를 찾을 수 없습니다.');
    return;
  }
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.classList.add('is-flash');
  setTimeout(() => target.classList.remove('is-flash'), 1400);
}

function autosize() {
  const t = el.msgInput;
  if (!t) return;
  t.style.height = 'auto';
  const next = t.value.trim() ? Math.min(t.scrollHeight, 132) : 36;
  t.style.height = `${next}px`;
}

function toggleMentionMenu(open) {
  const shouldOpen = open == null ? el.mentionMenu.classList.contains('is-hidden') : open;
  if (!shouldOpen) {
    el.mentionMenu.classList.add('is-hidden');
    return;
  }

  const members = memberList();
  const names = [];
  const seen = new Set();
  members.forEach((m) => {
    if (m.name && !seen.has(m.name)) { seen.add(m.name); names.push({ name: m.name, emoji: m.emoji || '🙂', hint: ROLES[m.role] || '멤버' }); }
    if (m.assistant && !seen.has(m.assistant)) { seen.add(m.assistant); names.push({ name: m.assistant, emoji: '🤖', hint: '비서' }); }
  });
  names.unshift({ name: '전체', emoji: '📣', hint: '모두에게' });

  el.mentionMenu.innerHTML = names.map((n) => `
    <button type="button" class="mention-item" role="option" data-name="${esc(n.name)}">
      <span aria-hidden="true">${esc(n.emoji)}</span>
      <strong>${esc(n.name)}</strong>
      <small>${esc(n.hint)}</small>
    </button>`).join('');
  el.mentionMenu.classList.remove('is-hidden');
}

function insertMention(name) {
  const t = el.msgInput;
  const start = typeof t.selectionStart === 'number' ? t.selectionStart : t.value.length;
  const end = typeof t.selectionEnd === 'number' ? t.selectionEnd : start;
  const before = t.value.slice(0, start);
  const after = t.value.slice(end);
  const pad = before && !/\s$/.test(before) ? ' ' : '';
  const token = `${pad}@${name} `;
  t.value = before + token + after;
  const caret = (before + token).length;
  t.focus();
  try { t.setSelectionRange(caret, caret); } catch (err) { /* ignore */ }
  autosize();
  toggleMentionMenu(false);
}

async function sendMessage() {
  const text = el.msgInput.value.trim();
  if (!text) { el.msgInput.focus(); return; }
  if (!state.api) { notify('아직 연결되지 않았습니다.'); return; }

  const payload = {
    text,
    author: state.identity.name,
    assistant: state.identity.assistant || '',
    role: state.identity.role,
    emoji: state.identity.emoji || '👑',
    client: CLIENT_ID,
    createdAt: Date.now()
  };
  if (state.replyTo) payload.replyTo = { ...state.replyTo };

  try {
    state.api.create('messages', payload);
  } catch (err) {
    notify('메시지를 보내지 못했습니다.');
    return;
  }

  el.msgInput.value = '';
  setReply(null);
  autosize();
  toggleMentionMenu(false);
  scrollChatToBottom(true);
  el.msgInput.focus();
}

/* ══════════════════════════════════════════════════════════════
   화면 — 지휘실 (할 일 · 일정)
   ══════════════════════════════════════════════════════════════ */
const STATUS_LABEL = { todo: '할 일', doing: '진행 중', done: '완료' };
const STATUS_NEXT = { todo: 'doing', doing: 'done', done: 'todo' };

function taskList() {
  const map = state.data.tasks || {};
  const weight = { todo: 0, doing: 1, done: 2 };
  return Object.entries(map)
    .map(([id, t]) => ({ id, ...t }))
    .filter((t) => t && t.title)
    .sort((a, b) => {
      const wa = weight[a.status || 'todo'] ?? 0;
      const wb = weight[b.status || 'todo'] ?? 0;
      if (wa !== wb) return wa - wb;
      const da = a.due || '9999-99-99';
      const db = b.due || '9999-99-99';
      if (da !== db) return da < db ? -1 : 1;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
}

function renderTasks() {
  const all = taskList();
  const filter = state.taskFilter;
  const shown = all.filter((t) => {
    const status = t.status || 'todo';
    if (filter === 'done') return status === 'done';
    if (filter === 'active') return status !== 'done';
    return true;
  });

  el.taskCount.textContent = String(all.filter((t) => (t.status || 'todo') !== 'done').length);
  el.taskEmpty.hidden = shown.length > 0;
  if (!shown.length) {
    el.taskEmpty.textContent = all.length
      ? '이 필터에 해당하는 할 일이 없습니다.'
      : '아직 할 일이 없습니다. 첫 업무를 올려 보세요.';
  }

  el.taskList.innerHTML = shown.map((t) => {
    const status = t.status || 'todo';
    const due = t.due ? fmtDue(t.due) : null;
    const n = t.due ? dayDiff(parseDay(t.due)) : null;
    const dueClass = n == null ? '' : (n < 0 ? 'meta--overdue' : (n <= 2 ? 'meta--soon' : 'meta--due'));
    return `
      <li class="task task--${esc(status)}" data-id="${esc(t.id)}">
        <button type="button" class="task__status" data-act="cycle" aria-label="상태 바꾸기 (현재 ${esc(STATUS_LABEL[status] || '할 일')})" title="눌러서 상태 변경">
          <span aria-hidden="true"></span>
        </button>
        <div class="task__body">
          <p class="task__title">${esc(t.title)}</p>
          <div class="task__meta">
            ${t.assignee ? `<span class="meta">${esc(t.assignee)}</span>` : ''}
            ${t.priority === 'urgent' ? '<span class="meta meta--urgent">긴급</span>' : ''}
            ${due ? `<span class="meta ${dueClass}">${esc(due)}</span>` : ''}
            ${status !== 'todo' ? `<span class="meta meta--status-${esc(status)}">${esc(STATUS_LABEL[status])}</span>` : ''}
          </div>
        </div>
        <div class="task__actions">
          <button type="button" class="icon-btn icon-btn--del" data-act="delete" aria-label="할 일 삭제" title="삭제">✕</button>
        </div>
      </li>`;
  }).join('');
}

function addTask(event) {
  event.preventDefault();
  const title = el.taskTitle.value.trim();
  if (!title) { el.taskTitle.focus(); return; }
  if (!state.api) return;

  state.api.create('tasks', {
    title,
    assignee: el.taskAssignee.value.trim() || state.identity.name,
    priority: el.taskPriority.value === 'urgent' ? 'urgent' : 'normal',
    due: el.taskDue.value || '',
    status: 'todo',
    createdAt: Date.now(),
    createdBy: state.identity.name,
    client: CLIENT_ID
  });

  el.taskTitle.value = '';
  el.taskPriority.value = 'normal';
  el.taskDue.value = '';
  el.taskAssignee.value = '';
  el.taskTitle.focus();
}

function cycleTask(id) {
  const task = (state.data.tasks || {})[id];
  if (!task || !state.api) return;
  const next = STATUS_NEXT[task.status || 'todo'] || 'todo';
  state.api.patch('tasks', id, { status: next, updatedAt: Date.now() });
}

function eventList() {
  const map = state.data.events || {};
  const items = Object.entries(map)
    .map(([id, e]) => ({ id, ...e }))
    .filter((e) => e && e.title && e.date)
    .map((e) => ({
      ...e,
      at: new Date(`${e.date}T${e.time || '23:59'}:00`).getTime() || 0
    }));
  const today = parseDay(ymd(new Date())).getTime();
  const upcoming = items.filter((e) => (parseDay(e.date)?.getTime() || 0) >= today).sort((a, b) => a.at - b.at);
  const past = items.filter((e) => (parseDay(e.date)?.getTime() || 0) < today).sort((a, b) => b.at - a.at);
  return { upcoming, past };
}

function eventRow(e, isPast) {
  const { day, month } = fmtEventDate(e.date);
  const isToday = parseDay(e.date)?.toDateString() === new Date().toDateString();
  return `
    <li class="event ${isPast ? 'event--past' : ''} ${isToday ? 'event--today' : ''}" data-id="${esc(e.id)}">
      <div class="event__date"><span class="event__day">${esc(day)}</span><span class="event__month">${esc(month)}</span></div>
      <div class="event__body">
        <p class="event__title">${esc(e.title)}</p>
        <div class="event__meta">
          ${e.time ? `<span class="meta">${esc(e.time)}</span>` : ''}
          ${isToday ? '<span class="meta meta--soon">오늘</span>' : ''}
          ${e.owner ? `<span class="meta">${esc(e.owner)}</span>` : ''}
        </div>
        ${e.note ? `<p class="event__note">${richText(e.note)}</p>` : ''}
      </div>
      <div class="event__actions">
        <button type="button" class="icon-btn icon-btn--del" data-act="delete" aria-label="일정 삭제" title="삭제">✕</button>
      </div>
    </li>`;
}

function renderEvents() {
  const { upcoming, past } = eventList();
  const total = upcoming.length + past.length;
  el.eventCount.textContent = String(upcoming.length);
  el.eventEmpty.hidden = total > 0;
  el.eventEmpty.textContent = '예정된 일정이 없습니다. 마감과 미팅을 등록해 두세요.';

  el.eventList.innerHTML = [
    upcoming.map((e) => eventRow(e, false)).join(''),
    past.length
      ? `<details class="past-toggle" ${upcoming.length ? '' : 'open'}>
           <summary>지난 일정 ${past.length}건 보기</summary>
           <ul class="list list--schedule">${past.map((e) => eventRow(e, true)).join('')}</ul>
         </details>`
      : ''
  ].join('');
}

function addEvent(event) {
  event.preventDefault();
  const title = el.eventTitle.value.trim();
  const date = el.eventDate.value;
  if (!title || !date) {
    notify('일정 이름과 날짜를 입력해 주세요.');
    return;
  }
  if (!state.api) return;

  state.api.create('events', {
    title,
    date,
    time: el.eventTime.value || '',
    owner: el.eventOwner.value.trim() || state.identity.name,
    note: el.eventNote.value.trim(),
    createdAt: Date.now(),
    client: CLIENT_ID
  });

  el.eventTitle.value = '';
  el.eventTime.value = '';
  el.eventNote.value = '';
  el.eventOwner.value = '';
  el.eventTitle.focus();
}

/* ══════════════════════════════════════════════════════════════
   화면 — 라운지 (메모)
   ══════════════════════════════════════════════════════════════ */
function noteList() {
  const map = state.data.notes || {};
  return Object.entries(map)
    .map(([id, n]) => ({ id, ...n }))
    .filter((n) => n && n.text)
    .sort((a, b) => {
      const pa = a.pinned ? 1 : 0;
      const pb = b.pinned ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
}

function renderNotes() {
  const items = noteList();
  el.noteCount.textContent = `${items.length}개 메모`;
  el.noteEmpty.hidden = items.length > 0;

  el.noteList.innerHTML = items.map((n) => {
    const mine = n.client === CLIENT_ID;
    const role = ROLES[n.role] || '';
    return `
      <article class="note ${n.pinned ? 'note--pinned' : ''}" data-id="${esc(n.id)}">
        <header class="note__head">
          <span class="member__avatar member__avatar--sm" aria-hidden="true">${esc(n.emoji || '🙂')}</span>
          <span class="note__who">
            <strong>${esc(n.author || '이름 없음')}</strong>
            <small>${esc([role, n.assistant].filter(Boolean).join(' · '))}</small>
          </span>
          <span class="note__time">${n.pinned ? '<span class="pin-glyph" title="고정됨">📌</span> ' : ''}${fmtRelative(n.createdAt)}</span>
        </header>
        <div class="note__body">${richText(n.text)}</div>
        <div class="note__actions">
          <button type="button" class="icon-btn" data-act="pin" title="${n.pinned ? '고정 해제' : '상단에 고정'}">${n.pinned ? '고정 해제' : '고정'}</button>
          ${mine ? '<button type="button" class="icon-btn icon-btn--del" data-act="delete" aria-label="메모 삭제" title="삭제">✕</button>' : ''}
        </div>
      </article>`;
  }).join('');
}

function addNote(event) {
  event.preventDefault();
  const text = el.noteBody.value.trim();
  if (!text) { el.noteBody.focus(); return; }
  if (!state.api) return;

  state.api.create('notes', {
    text,
    author: state.identity.name,
    assistant: state.identity.assistant || '',
    role: state.identity.role,
    emoji: state.identity.emoji || '👑',
    client: CLIENT_ID,
    pinned: false,
    createdAt: Date.now()
  });

  el.noteBody.value = '';
  el.noteBody.focus();
}

/* ══════════════════════════════════════════════════════════════
   방 · 모달 · 입장
   ══════════════════════════════════════════════════════════════ */
function applyRoomChrome() {
  if (!state.roomId) return;
  el.guideRoomCode.value = state.roomId;
  el.guideInviteUrl.value = inviteUrl(state.roomId);
}

function openModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.remove('is-hidden');
  document.body.style.overflow = 'hidden';
  const focusable = modal.querySelector('input, textarea, button');
  if (focusable) setTimeout(() => { try { focusable.focus(); } catch (err) { /* ignore */ } }, 60);
}

function closeModal(modal) {
  if (!modal) return;
  modal.classList.add('is-hidden');
  document.body.style.overflow = '';
}

function closeAllModals() {
  $$('.modal').forEach(closeModal);
}

function openGuide() {
  applyRoomChrome();
  openModal('guideModal');
}

function openConfig() {
  el.configError.hidden = true;
  el.configInput.value = state.config ? JSON.stringify(state.config, null, 2) : '';
  openModal('configModal');
}

function openOffice() {
  el.officeNameInput.value = el.officeTitle.textContent || '';
  el.officeSubInput.value = el.officeSub.textContent || '';
  openModal('officeModal');
}

async function copyInvite() {
  if (!state.roomId) return;
  const url = inviteUrl(state.roomId);
  const ok = await copyText(url);
  notify(ok ? '초대 링크를 복사했습니다.' : `복사가 막혀 있습니다. 길게 눌러 복사하세요: ${url}`, ok ? 2400 : 6000);
}

function saveIdentity(identity) {
  state.identity = identity;
  writeJSON(LS.identity, identity);
}

function addRecent(roomId) {
  const list = readJSON(LS.recent, []);
  const next = [{ room: roomId, at: Date.now() }, ...(Array.isArray(list) ? list : []).filter((r) => r && r.room !== roomId)].slice(0, 6);
  writeJSON(LS.recent, next);
  renderRecent();
}

function renderRecent() {
  const list = readJSON(LS.recent, []);
  const items = (Array.isArray(list) ? list : []).filter((r) => r && r.room);
  if (!items.length) { el.recentRooms.hidden = true; return; }
  el.recentRooms.hidden = false;
  el.recentList.innerHTML = items.map((r) => `<button type="button" class="recent__item" data-room="${esc(r.room)}">${esc(r.room)}</button>`).join('');
}

function prefillGateway(room, identity) {
  if (room) el.roomInput.value = room;
  if (identity) {
    el.nameInput.value = identity.name || '';
    el.assistantInput.value = identity.assistant || '';
    el.roleSelect.value = identity.role || 'principal';
    setEmoji(identity.emoji || '👑');
  }
}

function setEmoji(emoji) {
  $$('.emoji-opt').forEach((btn) => {
    const on = btn.dataset.emoji === emoji;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-checked', String(on));
  });
}

function currentEmoji() {
  const active = $('.emoji-opt.is-active');
  return active ? active.dataset.emoji : '👑';
}

function renderAll() {
  renderOffice();
  renderMe();
  renderMembers();
  renderMessages(false);
  renderTasks();
  renderNotes();
  renderEvents();
}

function showGateway(options = {}) {
  const { room = '', identity = null } = options;
  document.body.classList.add('is-gateway');
  el.desk.classList.add('is-hidden');
  el.gateway.classList.remove('is-hidden');
  prefillGateway(room, identity);
  setTab('hall');
  el.nameInput.focus();
}

async function teardown() {
  clearTimeout(state.connectTimer);
  if (state.api && state.api.destroy) {
    try { state.api.destroy(); } catch (err) { /* ignore */ }
  }
  state.api = null;
  state.connected = false;
  state.data = { meta: {}, members: {}, messages: {}, tasks: {}, notes: {}, events: {} };
  state.replyTo = null;
}

async function enterRoom(roomId, identity) {
  state.roomId = roomId;
  saveIdentity(identity);
  writeJSON(LS.room, roomId);
  addRecent(roomId);

  // URL에 방을 남겨 새로고침·공유에 대비
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomId);
    window.history.replaceState({}, '', url.toString());
  } catch (err) { /* ignore */ }

  el.gateway.classList.add('is-hidden');
  el.desk.classList.remove('is-hidden');
  document.body.classList.remove('is-gateway');
  try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch (err) { window.scrollTo(0, 0); }
  renderMe();
  renderOffice();
  applyRoomChrome();
  setTab('hall');
  renderMessages(true);

  await connect();
}

async function connect() {
  await teardown();

  const config = state.config;
  let store = null;

  if (config && config.apiKey && config.databaseURL) {
    setMode('connecting');
    try {
      const fb = await loadFirebaseSdk(config);
      store = createFirebaseStore(state.roomId, state.identity, fb);
      state.connected = false;
      setMode('firebase');
      if (store.onMode) {
        store.onMode(({ connected, error }) => {
          state.connected = connected;
          if (connected) clearTimeout(state.connectTimer);
          if (error) setMode('error', 'Firebase에 연결하지 못했습니다. 설정과 보안 규칙을 확인하세요.');
          else setMode('firebase');
        });
      }
      state.connectTimer = setTimeout(() => {
        if (state.api === store && !state.connected) {
          setMode('error', 'Firebase에 연결되지 않았습니다. databaseURL, 보안 규칙, 네트워크를 확인하세요.');
          notify('Firebase 실시간 연결이 지연되고 있습니다. 오른쪽 위 배지를 확인하세요.', 4200);
        }
      }, 9000);
    } catch (err) {
      console.error(err);
      setMode('error', 'Firebase SDK를 불러오지 못했습니다. 네트워크를 확인하세요.');
      notify('Firebase 연결에 실패해 로컬 데모로 시작합니다.', 4000);
      store = createDemoStore(state.roomId, state.identity);
      setMode('demo');
    }
  } else {
    store = createDemoStore(state.roomId, state.identity);
    setMode('demo');
  }

  state.api = store;
  renderAll();

  store.watch('meta', (value) => {
    state.data.meta = value || {};
    renderOffice();
  });
  store.watch('members', (value) => {
    state.data.members = value || {};
    renderMembers();
  });
  store.watch('messages', (value) => {
    state.data.messages = value || {};
    renderMessages(state.tab === 'hall');
  });
  store.watch('tasks', (value) => {
    state.data.tasks = value || {};
    renderTasks();
  });
  store.watch('notes', (value) => {
    state.data.notes = value || {};
    renderNotes();
  });
  store.watch('events', (value) => {
    state.data.events = value || {};
    renderEvents();
  });

  if (store.ensureMeta) store.ensureMeta(defaultOffice());

  clearInterval(state.heartbeat);
  state.heartbeat = setInterval(() => {
    if (state.api && state.api.heartbeat) state.api.heartbeat();
  }, 45000);

  const demo = store.mode === 'demo';
  el.modeHint.textContent = demo
    ? '로컬 데모 모드 — 이 브라우저에만 저장됩니다. Firebase를 연결하면 실시간으로 동기화됩니다.'
    : 'Firebase Realtime Database 실시간 동기화';
  setMode(demo ? 'demo' : 'firebase');
}

async function leaveRoom(keepRoom) {
  const currentRoom = state.roomId;
  const ok = window.confirm(keepRoom ? '내 정보를 바꾸려면 방에서 나갔다가 다시 들어옵니다. 계속할까요?' : '이 방에서 나갈까요? 방의 내용은 그대로 남습니다.');
  if (!ok) return;

  closeAllModals();
  await teardown();
  clearInterval(state.heartbeat);
  state.roomId = null;

  try {
    localStorage.removeItem(LS.room);
  } catch (err) { /* ignore */ }

  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  } catch (err) { /* ignore */ }

  showGateway({ room: keepRoom ? currentRoom : '', identity: state.identity });
  notify(keepRoom ? '정보를 고친 뒤 다시 입장해 주세요.' : '방에서 나왔습니다.');
}

async function resetRoom() {
  if (!state.api) return;
  const ok = window.confirm('방을 초기화하면 이 방의 대화·할 일·메모·일정이 모두 삭제됩니다. 되돌릴 수 없습니다. 계속할까요?');
  if (!ok) return;
  try {
    await state.api.resetRoom();
    notify('방을 초기화했습니다.');
  } catch (err) {
    notify('초기화하지 못했습니다.');
  }
}

/* ══════════════════════════════════════════════════════════════
   이벤트 연결
   ══════════════════════════════════════════════════════════════ */
function cacheEls() {
  const ids = [
    'officeTitle', 'officeSub', 'editOfficeBtn', 'onlineBadge', 'onlineCount', 'onlineDot',
    'guideBtn', 'firebaseBtn', 'logoutBtn', 'modeDot', 'modeText',
    'gateway', 'joinForm', 'roomInput', 'nameInput', 'assistantInput', 'roleSelect', 'joinError',
    'emojiPicker', 'recentRooms', 'recentList', 'desk',
    'tab-hall', 'tab-command', 'tab-lounge', 'userPill', 'userEmoji', 'userName', 'hallBadge',
    'view-hall', 'view-command', 'view-lounge',
    'chatScroll', 'chatDay', 'messageList', 'messageEmpty', 'hallMeta',
    'msgForm', 'msgInput', 'replyPreview', 'replyName', 'replySnippet', 'replyCancel',
    'mentionBtn', 'mentionMenu', 'noteForm', 'noteBody', 'noteList', 'noteEmpty', 'noteCount',
    'taskForm', 'taskTitle', 'taskAssignee', 'taskPriority', 'taskDue', 'taskList', 'taskEmpty',
    'taskCount', 'taskFilters', 'eventForm', 'eventTitle', 'eventDate', 'eventTime', 'eventOwner',
    'eventNote', 'eventList', 'eventEmpty', 'eventCount',
    'memberList', 'memberTotal', 'membersEmpty', 'copyInviteMini', 'modeHint',
    'guideModal', 'guideRoomCode', 'guideInviteUrl', 'copyInviteBtn', 'copyCodeBtn',
    'editIdentityBtn', 'renameOfficeBtn', 'resetRoomBtn', 'leaveRoomBtn', 'guideMemberList', 'guideMembersBlock',
    'officeModal', 'officeForm', 'officeNameInput', 'officeSubInput',
    'configModal', 'configForm', 'configInput', 'configError', 'configClose', 'configDemo',
    'toast'
  ];
  ids.forEach((id) => { el[id] = document.getElementById(id); });
  el.tabbar = $('.tabbar');
  el.tabs = $$('.tab');
}

function bindEvents() {
  /* 입장 */
  el.joinForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const room = normalizeRoom(el.roomInput.value);
    const name = el.nameInput.value.trim();
    if (!room) {
      el.joinError.textContent = '방 코드를 입력해 주세요. (영문 소문자·숫자·하이픈)';
      el.joinError.hidden = false;
      el.roomInput.focus();
      return;
    }
    if (!name) {
      el.joinError.textContent = '내 이름을 입력해 주세요.';
      el.joinError.hidden = false;
      el.nameInput.focus();
      return;
    }
    el.joinError.hidden = true;
    el.roomInput.value = room;

    const identity = {
      name,
      assistant: el.assistantInput.value.trim(),
      role: el.roleSelect.value,
      emoji: currentEmoji()
    };
    await enterRoom(room, identity);
    notify(`${room} 방에 입장했습니다.`);
  });

  el.emojiPicker.addEventListener('click', (event) => {
    const btn = event.target.closest('.emoji-opt');
    if (!btn) return;
    setEmoji(btn.dataset.emoji);
  });

  el.recentList.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-room]');
    if (!btn) return;
    el.roomInput.value = btn.dataset.room;
    el.nameInput.focus();
  });

  /* 탭 */
  el.tabs.forEach((btn) => btn.addEventListener('click', () => setTab(btn.dataset.tab)));

  /* 헤더 */
  el.firebaseBtn.addEventListener('click', openConfig);
  el.guideBtn.addEventListener('click', openGuide);
  el.logoutBtn.addEventListener('click', () => leaveRoom(false));
  el.editOfficeBtn.addEventListener('click', openOffice);
  el.onlineBadge.addEventListener('click', openGuide);

  /* 모달 닫기 */
  $$('.modal').forEach((modal) => {
    modal.addEventListener('click', (event) => {
      if (event.target.dataset.close || event.target.classList.contains('modal__backdrop')) closeModal(modal);
    });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const open = $('.modal:not(.is-hidden)');
      if (open) closeModal(open);
      else if (!el.mentionMenu.classList.contains('is-hidden')) toggleMentionMenu(false);
    }
  });

  /* 초대 복사 */
  el.copyInviteBtn.addEventListener('click', copyInvite);
  el.copyInviteMini.addEventListener('click', copyInvite);
  el.copyCodeBtn.addEventListener('click', async () => {
    if (!state.roomId) return;
    const ok = await copyText(state.roomId);
    notify(ok ? '방 코드를 복사했습니다.' : '복사가 막혀 있습니다.');
  });

  /* 방 관리 */
  el.leaveRoomBtn.addEventListener('click', () => leaveRoom(false));
  el.editIdentityBtn.addEventListener('click', () => leaveRoom(true));
  el.resetRoomBtn.addEventListener('click', resetRoom);
  el.renameOfficeBtn.addEventListener('click', () => {
    closeModal(el.guideModal);
    openOffice();
  });

  /* 사무실 이름 */
  el.officeForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const officeName = el.officeNameInput.value.trim();
    const subtitle = el.officeSubInput.value.trim();
    if (!officeName) { el.officeNameInput.focus(); return; }
    if (state.api) state.api.patch('meta', null, { officeName, subtitle });
    closeModal(el.officeModal);
    notify('사무실 이름을 저장했습니다.');
  });

  /* Firebase 설정 */
  el.configForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    el.configError.hidden = true;
    let config;
    try {
      config = parseConfigText(el.configInput.value);
    } catch (err) {
      el.configError.textContent = err.message;
      el.configError.hidden = false;
      return;
    }
    state.config = config;
    writeJSON(LS.firebase, config);
    closeModal(el.configModal);
    notify('Firebase 설정을 저장했습니다. 연결을 시작합니다.');
    if (state.roomId) await connect();
    else setMode('demo');
  });

  el.configDemo.addEventListener('click', async () => {
    state.config = null;
    try { localStorage.removeItem(LS.firebase); } catch (err) { /* ignore */ }
    closeModal(el.configModal);
    notify('로컬 데모 모드로 전환했습니다.');
    if (state.roomId) await connect();
  });

  /* 대회의실 */
  el.msgForm.addEventListener('submit', (event) => {
    event.preventDefault();
    sendMessage();
  });
  el.msgInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendMessage();
    }
    if (event.key === 'Escape') toggleMentionMenu(false);
  });
  el.msgInput.addEventListener('input', () => {
    autosize();
    if (/@[^\s@]*$/.test(el.msgInput.value)) toggleMentionMenu(true);
    else toggleMentionMenu(false);
  });
  el.replyCancel.addEventListener('click', () => setReply(null));
  el.mentionBtn.addEventListener('click', () => toggleMentionMenu());
  el.mentionMenu.addEventListener('click', (event) => {
    const btn = event.target.closest('.mention-item');
    if (!btn) return;
    insertMention(btn.dataset.name);
  });
  el.messageList.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-act]');
    const box = event.target.closest('.msg');
    if (!box) return;
    const id = box.dataset.id;
    const message = (state.data.messages || {})[id];
    if (!message) return;

    if (btn) {
      const act = btn.dataset.act;
      if (act === 'reply') setReply({ ...message, id });
      else if (act === 'jump') jumpToMessage(btn.dataset.target);
      else if (act === 'delete') {
        if (!window.confirm('이 메시지를 삭제할까요?')) return;
        if (state.api) state.api.remove('messages', id);
      }
      return;
    }
    if (event.target.closest('.quote')) jumpToMessage(event.target.closest('.quote').dataset.target);
  });

  /* 지휘실 — 할 일 */
  el.taskForm.addEventListener('submit', addTask);
  el.taskFilters.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-filter]');
    if (!btn) return;
    state.taskFilter = btn.dataset.filter;
    $$('.pill', el.taskFilters).forEach((p) => {
      const on = p.dataset.filter === state.taskFilter;
      p.classList.toggle('is-active', on);
      p.setAttribute('aria-selected', String(on));
    });
    renderTasks();
  });
  el.taskList.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-act]');
    const box = event.target.closest('.task');
    if (!btn || !box) return;
    const id = box.dataset.id;
    if (btn.dataset.act === 'cycle') cycleTask(id);
    if (btn.dataset.act === 'delete') {
      if (!window.confirm('이 할 일을 삭제할까요?')) return;
      if (state.api) state.api.remove('tasks', id);
    }
  });

  /* 지휘실 — 일정 */
  el.eventForm.addEventListener('submit', addEvent);
  el.eventList.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-act]');
    const box = event.target.closest('.event');
    if (!btn || !box) return;
    if (btn.dataset.act === 'delete') {
      if (!window.confirm('이 일정을 삭제할까요?')) return;
      if (state.api) state.api.remove('events', box.dataset.id);
    }
  });

  /* 라운지 */
  el.noteForm.addEventListener('submit', addNote);
  el.noteBody.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      addNote(event);
    }
  });
  el.noteList.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-act]');
    const box = event.target.closest('.note');
    if (!btn || !box) return;
    const id = box.dataset.id;
    const note = (state.data.notes || {})[id];
    if (!note) return;
    if (btn.dataset.act === 'pin' && state.api) {
      state.api.patch('notes', id, { pinned: !note.pinned });
    }
    if (btn.dataset.act === 'delete') {
      if (!window.confirm('이 메모를 삭제할까요?')) return;
      if (state.api) state.api.remove('notes', id);
    }
  });

  /* 초대 링크 입력란 누르면 전체 선택 */
  [el.guideInviteUrl, el.guideRoomCode].forEach((input) => {
    if (!input) return;
    input.addEventListener('focus', () => input.select());
  });
}

/* ══════════════════════════════════════════════════════════════
   시작
   ══════════════════════════════════════════════════════════════ */
function readUrlRoom() {
  try {
    const url = new URL(window.location.href);
    const fromQuery = url.searchParams.get('room');
    if (fromQuery) return normalizeRoom(fromQuery);
    if (url.hash.startsWith('#room=')) return normalizeRoom(url.hash.slice(6));
  } catch (err) { /* ignore */ }
  return '';
}

function boot() {
  cacheEls();
  bindEvents();

  el.eventDate.value = ymd(new Date());
  renderRecent();
  autosize();

  state.config = loadStoredConfig() || normalizeConfig(defaultFirebaseConfig);
  if (!state.config && defaultFirebaseConfig) {
    // firebase-config.js에 값이 있지만 databaseURL 등이 빠진 경우
    console.warn('[joint-desk] firebase-config.js 값이 올바르지 않습니다.');
  }
  setMode('demo');

  const savedIdentity = readJSON(LS.identity, null);
  const savedRoom = (() => {
    try { return localStorage.getItem(LS.room) || ''; } catch (err) { return ''; }
  })();
  const urlRoom = readUrlRoom();

  if (savedIdentity && (savedRoom || urlRoom)) {
    // 초대 링크(?room=)가 있으면 그 방을 우선합니다.
    const room = normalizeRoom(urlRoom || savedRoom);
    prefillGateway(room, savedIdentity);
    enterRoom(room, savedIdentity);
  } else {
    showGateway({ room: urlRoom, identity: savedIdentity });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
