import { auth, db } from './firebase.js';
import * as E from './crypto.js';
import { isBad } from './filter.js';
import { FEED_TOPICS } from './feedTopics.js';
import { LANGUAGES, DEFAULT_LOCALE, isSupportedLocale } from './locales/languages.js';
import { COUNTRIES, countryName, countryLabel } from './locales/countries.js';
import { registrationText, registrationTopic, applyDocumentLocale } from './locales/registration.js';
import { interfaceText } from './locales/interface.js';
import * as Chat from './chat.js';
import { onAuthStateChanged, signOut, updatePassword, reauthenticateWithCredential, EmailAuthProvider } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { collection, query, where, orderBy, limit, startAt, endAt, documentId, onSnapshot, doc, getDoc, getDocs, getCountFromServer, addDoc, setDoc, updateDoc, deleteDoc, writeBatch, arrayUnion, arrayRemove, increment, runTransaction, Timestamp, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const $ = id => document.getElementById(id);
const t = key => interfaceText(document.documentElement.lang || DEFAULT_LOCALE, key);
function applyAppLocale(locale) {
  applyDocumentLocale(locale);
  document.querySelectorAll('[data-ui]').forEach(el => { el.textContent = t(el.dataset.ui); });
  document.querySelectorAll('[data-ui-title]').forEach(el => { el.title = t(el.dataset.uiTitle); });
  const rail = $('railtog'); if (rail) rail.setAttribute('aria-label', t('menu'));
  const fab = $('fab'); if (fab) fab.title = t('newPost');
}
try { const locale = localStorage.getItem('app-locale'); applyAppLocale(isSupportedLocale(locale) ? locale : DEFAULT_LOCALE); } catch (e) { console.error('Unable to read saved interface language', e); applyAppLocale(DEFAULT_LOCALE); }
// every piece of user text goes through textContent => no XSS. innerHTML is used ONLY for the static icons below.
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const dt = v => v && v.toDate ? v.toDate() : v ? new Date(v) : new Date();
function ago(d) {
  const seconds = (Date.now() - d.getTime()) / 1000, locale = document.documentElement.lang || DEFAULT_LOCALE;
  try {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
    if (seconds < 60) return rtf.format(0, 'second');
    if (seconds < 3600) return rtf.format(-Math.floor(seconds / 60), 'minute');
    if (seconds < 86400) return rtf.format(-Math.floor(seconds / 3600), 'hour');
  } catch (e) { console.error('Unable to format relative date for interface language', e); }
  return d.toLocaleDateString(locale);
}
const ICON = {
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  comment: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.2A8.4 8.4 0 0 1 12 3a8.5 8.5 0 0 1 9 8.5z"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8.1 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
  video: '<path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10a7 7 0 0 1-14 0M12 17v5M8 22h8"/>',
  send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>',
  reply: '<path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  pause: '<path d="M7 4h4v16H7zM13 4h4v16h-4z" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  fwd: '<path d="M15 5l6 6-6 6"/><path d="M21 11H9a6 6 0 0 0-6 6v2"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v8"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11h14V8M10 12h4"/>',
  bellOff: '<path d="M18 8a6 6 0 0 0-9.3-5M6 8c0 7-3 9-3 9h13M13.7 21a2 2 0 0 1-3.4 0M3 3l18 18"/>',
  flip: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  clip: '<path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.3A5.5 5.5 0 0 1 21.5 20"/>',
  camera: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
};
const ico = n => { const s = h('span', 'ic'); s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`; return s; };

let me, uid, guest = false, following = new Set(), feedTopics = [], subs = [], hooks = [], cards = new Map(), storiesRow = null, stories = [], routeTok = 0, ftab = 'foryou', lim = 20, rankIds = null, fileCb = null;
const FEED_TOPIC_IDS = new Set(FEED_TOPICS.map(topic => topic.id));
function normalizeFeedTopics(value) {
  return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string' && FEED_TOPIC_IDS.has(id)))] : [];
}
function readLocalFeedTopics(userId) {
  try { return normalizeFeedTopics(JSON.parse(localStorage.getItem('feed-topics:' + userId) || '[]')); }
  catch (e) { console.error('Unable to read local feed preferences', e); return []; }
}
function saveLocalFeedTopics(userId, topics) {
  try { localStorage.setItem('feed-topics:' + userId, JSON.stringify(normalizeFeedTopics(topics))); return true; }
  catch (e) { console.error('Unable to save local feed preferences', e); return false; }
}
const users = {};
let followsRes; const followsReady = new Promise(r => followsRes = r);
let np = { like: 1, comment: 1, follow: 1, sound: 1 };
try { np = { ...np, ...JSON.parse(localStorage.getItem('np')) }; } catch {}
const staff = () => me && ['admin', 'teacher'].includes(me.role);
const canMod = () => staff();
const BADGE = { admin: ' 🛡' };
// Keep the deployed Firestore scope value while using this as the app-wide public feed.
const PUBLIC_SCOPE = 'school';
const nameOf = u => u ? (u.name || '') + (u.verified ? ' ✔' : '') + (BADGE[u.role] || '') : '';
const empty = t => h('div', 'empty', t);

// ---------- helpers ----------
function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), 2800); }
function ask(title, { input, ph = '', ok = 'OK', danger, val = '', type = 'text' } = {}) {
  return new Promise(res => {
    const i = $('di'), done = v => { $('ov').classList.add('hidden'); res(v); };
    $('dt').textContent = title; i.classList.toggle('hidden', !input); i.type = type; i.placeholder = ph; i.value = val;
    $('dok').textContent = ok; $('dok').className = danger ? 'dng' : 'pri';
    $('ov').classList.remove('hidden'); input && i.focus();
    $('dok').onclick = () => done(input ? i.value.trim() : true);
    $('dc').onclick = () => done(null);
    $('ov').onclick = e => { if (e.target === $('ov')) done(null); };
    i.onkeydown = e => { if (e.key === 'Enter') $('dok').click(); if (e.key === 'Escape') done(null); };
  });
}
let ac;
function beep() { try { ac = ac || new AudioContext(); const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 660; g.gain.setValueAtTime(.07, ac.currentTime); g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + .25); o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + .25); } catch {} }
function avatar(b, name, url) {
  b.textContent = ''; b.style.background = '';
  if (url && /^(https:\/\/|data:image\/jpeg;base64,)/.test(url)) { const i = h('img'); i.src = url; i.alt = ''; i.loading = 'lazy'; b.append(i); return; }
  const x = [...(name || '?')].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360;
  b.style.background = `linear-gradient(135deg,hsl(${x} 70% 58%),hsl(${(x + 40) % 360} 65% 45%))`; b.textContent = (name || '?')[0].toUpperCase();
}
async function loadUser(id, force) {
  if (!force && users[id]) return users[id];
  try { const s = await getDoc(doc(db, 'users', id)); if (s.exists()) users[id] = { uid: id, ...s.data() }; } catch {}
  return users[id];
}
// photo -> JPEG data URL under maxLen characters (images live inside Firestore: no paid Storage needed)
async function imgToData(file, side, maxLen) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  for (const sc of [1, .85, .7, .55, .4]) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height)) * sc, c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [.8, .65, .5, .4]) { const u = c.toDataURL('image/jpeg', q); if (u.length <= maxLen) return u; }
  }
  throw new Error('too big');
}
async function openPhotoEditor(src) {
  const image = new Image(); image.src = src; await image.decode();
  const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = h('canvas', 'photo-editor-canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Photo editor is unavailable');
  const actions = []; let mode = 'draw', sticker = '❤️', drawing = null, finish;
  const tools = h('div', 'photo-editor-tools'), stickers = h('div', 'photo-editor-stickers');
  const drawButton = h('button', null, '✍️ ' + t('drawPhoto')), stickerButton = h('button', null, '😊 ' + t('stickers'));
  const undoButton = h('button', null, '↩️ ' + t('undo')), clearButton = h('button', null, '🗑️ ' + t('clearEdits'));
  const color = h('input'), size = h('input');
  drawButton.type = stickerButton.type = undoButton.type = clearButton.type = 'button';
  color.type = 'color'; color.value = '#ff3b70'; color.setAttribute('aria-label', 'Цвет рисования');
  size.type = 'range'; size.min = '2'; size.max = '24'; size.value = '8'; size.setAttribute('aria-label', 'Толщина линии');
  const setMode = next => {
    mode = next;
    drawButton.classList.toggle('on', mode === 'draw');
    stickerButton.classList.toggle('on', mode === 'sticker');
  };
  setMode('draw');
  const redraw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    actions.forEach(action => {
      if (action.type === 'line') {
        ctx.beginPath(); ctx.strokeStyle = action.color; ctx.lineWidth = action.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        action.points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
        if (action.points.length === 1) { ctx.lineTo(action.points[0].x + .1, action.points[0].y + .1); }
        ctx.stroke();
      } else {
        ctx.font = `${action.size}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(action.text, action.x, action.y);
      }
    });
  };
  drawButton.onclick = () => setMode('draw');
  stickerButton.onclick = () => setMode('sticker');
  undoButton.onclick = () => { actions.pop(); redraw(); };
  clearButton.onclick = () => { actions.length = 0; redraw(); };
  ['❤️', '✨', '🔥', '😍', '🎉', '⭐'].forEach(value => {
    const b = h('button', null, value); b.type = 'button'; b.setAttribute('aria-label', value);
    b.onclick = () => { sticker = value; setMode('sticker'); [...stickers.children].forEach(x => x.classList.toggle('on', x === b)); };
    stickers.append(b);
  });
  const pointFrom = event => {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * canvas.width / rect.width, y: (event.clientY - rect.top) * canvas.height / rect.height };
  };
  canvas.onpointerdown = event => {
    event.preventDefault(); const point = pointFrom(event);
    if (mode === 'sticker') { actions.push({ type: 'text', text: sticker, x: point.x, y: point.y, size: Math.max(36, canvas.width * .1) }); redraw(); return; }
    drawing = { type: 'line', color: color.value, size: Math.max(2, Number(size.value) * canvas.width / 360), points: [point] };
    actions.push(drawing); canvas.setPointerCapture(event.pointerId); redraw();
  };
  canvas.onpointermove = event => {
    if (!drawing) return;
    drawing.points.push(pointFrom(event)); redraw();
  };
  const endDrawing = () => { drawing = null; };
  canvas.onpointerup = canvas.onpointercancel = endDrawing;
  redraw();
  const wrap = h('div'), row = h('div', 'crow'), cancel = h('button', 'go ghost', t('cancel')), save = h('button', 'go', t('save'));
  cancel.type = save.type = 'button';
  cancel.onclick = () => { closeModal(); finish(null); };
  save.onclick = () => {
    try {
      for (const factor of [1, .85, .7, .55, .4]) {
        const out = document.createElement('canvas');
        out.width = Math.max(1, Math.round(canvas.width * factor)); out.height = Math.max(1, Math.round(canvas.height * factor));
        out.getContext('2d').drawImage(canvas, 0, 0, out.width, out.height);
        for (const quality of [.8, .65, .5, .4]) {
          const result = out.toDataURL('image/jpeg', quality);
          if (result.length <= 78000) { closeModal(); finish(result); return; }
        }
      }
      throw new Error('Photo is too large');
    } catch (e) { toast('Foto saxlanmadı: ' + e.message); }
  };
  tools.append(drawButton, stickerButton, undoButton, clearButton, color, size);
  row.append(cancel, save); wrap.append(h('h3', null, t('editPhoto')), tools, stickers, canvas, row);
  return new Promise(resolve => {
    let done = false;
    finish = value => { if (done) return; done = true; $('modal').removeEventListener('click', onBackdrop); resolve(value); };
    const onBackdrop = event => { if (event.target === $('modal')) finish(null); };
    $('modal').addEventListener('click', onBackdrop);
    openModal(wrap);
  });
}
async function squareAvatar(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }), s = Math.min(bmp.width, bmp.height), c = document.createElement('canvas');
  c.width = c.height = 160; c.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 160, 160);
  let q = .85, u = c.toDataURL('image/jpeg', q); while (u.length > 20000 && q > .3) { q -= .1; u = c.toDataURL('image/jpeg', q); } return u;
}
function richText(p, text) {
  p.textContent = '';
  const re = /(https?:\/\/[^\s<]+|#[\p{L}\p{N}_]{2,30}|(?<![\p{L}\p{N}_.])@[\p{L}\p{N}_]{4,20})/gu; let i = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > i) p.append(text.slice(i, m.index));
    if (m[0][0] === '#') { const t = h('span', 'tag', m[0]), tg = m[0].slice(1).toLowerCase(); t.onclick = e => { e.stopPropagation(); location.hash = '#/tag/' + encodeURIComponent(tg); }; p.append(t); }
    else if (m[0][0] === '@') { const t = h('span', 'tag', m[0]); t.onclick = e => { e.stopPropagation(); location.hash = '#/chat/@' + m[0].slice(1); }; p.append(t); }
    else { const a = h('a', 'inl', m[0]); a.href = m[0]; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; a.onclick = e => e.stopPropagation(); p.append(a); }
    i = m.index + m[0].length;
  }
  if (i < text.length) p.append(text.slice(i));
}
const tagsOf = t => [...new Set((t.match(/#[\p{L}\p{N}_]{2,30}/gu) || []).map(x => x.slice(1).toLowerCase()))].slice(0, 5);
async function castVote(postId, optionId) {
  try {
    await runTransaction(db, async tx => {
      const ref = doc(db, 'posts', postId), snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Paylaşım tapılmadı');
      const poll = snap.data().poll;
      if (!poll || !poll.options.some(o => o.id === optionId)) throw new Error('Sorğu artıq mövcud deyil');
      const votes = poll.votes || {};
      if (Object.prototype.hasOwnProperty.call(votes, uid)) return;
      tx.update(ref, { 'poll.votes': { ...votes, [uid]: optionId } });
    });
  } catch (e) {
    toast(e.code === 'permission-denied' ? 'Səs qəbul edilmədi (server icazəsi yoxdur)' : 'Səs qəbul edilmədi: ' + e.message);
  }
}
function editPost(p) {
  const w = h('div'), ta = h('textarea'), row = h('div', 'crow'), cancel = h('button', 'go ghost', 'Ləğv et'), save = h('button', 'go', 'Yadda saxla');
  ta.value = p.text || ''; ta.maxLength = 500; ta.placeholder = 'Mətn yazın';
  cancel.onclick = closeModal;
  save.onclick = async () => {
    const text = ta.value.trim();
    if (!text && !p.img && !(p.images || []).length && !p.poll) return toast('Paylaşım boş ola bilməz');
    if (isBad(text)) return toast('Mətndə qadağan olunmuş söz var');
    save.disabled = true;
    try {
      const tags = tagsOf(text), old = new Set(p.tags || []), next = new Set(tags), batch = writeBatch(db);
      batch.update(doc(db, 'posts', p.id), { text, tags });
      tags.forEach(t => { if (!old.has(t)) batch.set(doc(db, 'tags', t), { count: increment(1), last: serverTimestamp() }, { merge: true }); });
      [...old].forEach(t => { if (!next.has(t)) batch.set(doc(db, 'tags', t), { count: increment(-1), last: serverTimestamp() }, { merge: true }); });
      await batch.commit(); closeModal(); toast('✔️ Paylaşım yeniləndi');
    } catch (e) { save.disabled = false; toast('Dəyişiklik saxlanmadı: ' + e.message); }
  };
  row.append(cancel, save); w.append(h('h3', null, 'Paylaşımı redaktə et'), ta, row); openModal(w); ta.focus();
}
function pick(cb) { fileCb = cb; $('file').click(); }
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (!f || !fileCb) return; if (!/^image\//.test(f.type)) return toast('Şəkil seçin'); fileCb(f); };
function openModal(el) { $('mbox').replaceChildren(el); $('modal').classList.remove('hidden'); }
const closeModal = () => $('modal').classList.add('hidden');
$('modal').onclick = e => { if (e.target === $('modal')) closeModal(); };
function actionSheet(title, items) {
  const w = h('div'); if (title) w.append(h('h3', null, title));
  items.filter(Boolean).forEach(([t, fn, red]) => { const b = h('button', 'mbtn' + (red ? ' red' : ''), t); b.onclick = () => { closeModal(); fn(); }; w.append(b); });
  openModal(w);
}
async function report(kind, refId, t, text) {
  const reason = await ask('Şikayət səbəbi', { input: true, ph: 'Qısa izah edin', ok: 'Göndər', danger: true }); if (!reason) return;
  const d = { reporter: uid, reporterName: me.name, target: t.uid || 'anonymous', targetName: t.name || 'Anonim', targetUsername: t.username || '', reason: reason.slice(0, 300), kind, refId, createdAt: serverTimestamp() };
  if (text) d.msgText = String(text).slice(0, 300);
  try { await addDoc(collection(db, 'reports'), d); toast('✔️ Şikayət göndərildi'); } catch { toast('Göndərilə bilmədi'); }
}

// ---------- notifications + follows (the actor's client writes them; Firestore rules verify each one) ----------
async function notify(to, type, extra = {}) {
  const { id, ...rest } = extra, d = { to, from: uid, fromName: me.name, type, snippet: '', read: false, createdAt: serverTimestamp(), ...rest };
  try { if (id) await setDoc(doc(db, 'notifs', id), d); else await addDoc(collection(db, 'notifs'), d); } catch {}
}
async function follow(t) { try { await setDoc(doc(db, 'follows', uid + '__' + t), { follower: uid, target: t, createdAt: serverTimestamp() }); notify(t, 'follow', { id: 'follow_' + uid + '_' + t }); } catch { toast('Alınmadı'); } }
async function unfollow(t) { try { await deleteDoc(doc(db, 'follows', uid + '__' + t)); } catch { toast('Alınmadı'); } }
function startFollows() {
  onSnapshot(query(collection(db, 'follows'), where('follower', '==', uid)), s => { following = new Set(s.docs.map(d => d.data().target)); followsRes(); hooks.forEach(f => f()); }, () => followsRes());
}
function startNotifBadge() {
  let first = true;
  onSnapshot(query(collection(db, 'notifs'), where('to', '==', uid), where('read', '==', false)), s => {
    $('nb').textContent = s.size > 9 ? '9+' : s.size; $('nb').classList.toggle('hidden', !s.size);
    if (!first && np.sound) s.docChanges().forEach(c => c.type === 'added' && beep());
    first = false;
  }, () => {});
}
async function toggleLike(p) {
  const liked = (p.likedBy || []).includes(uid);
  try { await updateDoc(doc(db, 'posts', p.id), { likedBy: liked ? arrayRemove(uid) : arrayUnion(uid) }); if (!liked && p.uid !== uid) notify(p.uid, 'like', { postId: p.id, id: 'like_' + p.id + '_' + uid }); }
  catch { toast('Alınmadı'); }
}

// ---------- start + router ----------
onAuthStateChanged(auth, async u => {
  if (!u) {
    const routeName = location.hash.replace(/^#\/?/, '').split('/')[0];
    if (['feed', 'post', 'tag'].includes(routeName)) {
      guest = true; uid = null; me = null; document.body.classList.add('guest');
      $('tabbar').classList.add('hidden'); $('fab').classList.add('hidden');
      addEventListener('hashchange', route); route(); return;
    }
    return location.replace('start.html');
  }
  guest = false; document.body.classList.remove('guest'); $('tabbar').classList.remove('hidden');
  try { await u.reload(); } catch {}
  if (!u.emailVerified) return location.replace('start.html');
  try { await u.getIdToken(true); } catch {}
  uid = u.uid;
  feedTopics = readLocalFeedTopics(uid);
  try { const locale = localStorage.getItem('app-locale:' + uid); if (isSupportedLocale(locale)) applyAppLocale(locale); }
  catch (e) { console.error('Unable to read account language preference', e); }
  const s = await getDoc(doc(db, 'users', uid)).catch(() => null);
  if (!s || !s.exists()) { await signOut(auth).catch(() => {}); return location.replace('start.html'); }
  me = { uid, ...s.data() }; users[uid] = me;
  try {
    const pending = JSON.parse(localStorage.getItem('pending-feed-prefs') || 'null');
    if (pending && pending.email === (u.email || '').toLowerCase()) {
      feedTopics = normalizeFeedTopics(pending.feedTopics);
      saveLocalFeedTopics(uid, feedTopics);
      if (isSupportedLocale(pending.locale)) {
        try { localStorage.setItem('app-locale', pending.locale); localStorage.setItem('app-locale:' + uid, pending.locale); }
        catch (e) { console.error('Unable to save selected language locally', e); }
        applyAppLocale(pending.locale);
      }
      await setDoc(doc(db, 'prefs', uid), { locale: pending.locale, feedTopics }, { merge: true });
      localStorage.removeItem('pending-feed-prefs');
    }
  } catch (e) {
    console.error('Unable to save registration preferences', e);
    toast(e.code === 'permission-denied' ? t('prefsSyncDenied') : t('prefsSyncFailed'));
  }
  const pref = await getDoc(doc(db, 'prefs', uid)).catch(() => null);
  if (pref && pref.exists()) {
    const data = pref.data();
    if (Array.isArray(data.feedTopics)) { feedTopics = normalizeFeedTopics(data.feedTopics); saveLocalFeedTopics(uid, feedTopics); }
    if (isSupportedLocale(data.locale)) {
      try { localStorage.setItem('app-locale', data.locale); localStorage.setItem('app-locale:' + uid, data.locale); }
      catch (e) { console.error('Unable to save selected language locally', e); }
      applyAppLocale(data.locale);
    }
  }
  try {
    const pendingCountry = JSON.parse(localStorage.getItem('pending-profile-country') || 'null');
    if (pendingCountry && pendingCountry.email === (u.email || '').toLowerCase()) {
      if (pendingCountry.country && COUNTRIES.some(([code]) => code === pendingCountry.country)) {
        await updateDoc(doc(db, 'users', uid), { country: pendingCountry.country });
        me.country = pendingCountry.country; users[uid] = me;
      }
      localStorage.removeItem('pending-profile-country');
    }
  } catch (e) {
    console.error('Unable to sync profile country', e);
    if (e.code === 'permission-denied') toast(t('countrySyncHint'));
    else toast(t('countrySyncFailed'));
  }
  if (me.banned) { toast('Hesabınız bloklanıb'); return; }
  getDoc(doc(db, 'usernames', me.username)).then(x => { const n = (me.name || '').toLowerCase(); if (x.exists() && x.data().uid === uid && x.data().n !== n) updateDoc(x.ref, { n }); }).catch(() => {}); // keeps people-search up to date
  startFollows(); startNotifBadge(); startStories(); cleanStories();
  getDoc(doc(db, 'private', uid)).then(async p => { me.phone = p.exists() ? (p.data().phone || '') : ''; if (me.phone) { const f = await getDoc(doc(db, 'phones', me.phone)).catch(() => null); me.phoneFind = !!(f && f.exists() && f.data().uid === uid); } }).catch(() => {});
  Chat.init({ auth, db, uid, me, users, h, ico, ask, toast, avatar, loadUser, beep, report, mount, pick, squareAvatar, openModal, closeModal, imgToData, t, setBadge: n => { $('cb').textContent = n > 9 ? '9+' : n; $('cb').classList.toggle('hidden', !n); } });
  addEventListener('hashchange', route); route();
});
function route() {
  if (!guest) railTog(false);
  const parts = (location.hash.replace(/^#\/?/, '') || 'chat').split('/'), name = parts[0], arg = decodeURIComponent(parts.slice(1).join('/') || '');
  if (guest && !['feed', 'post', 'tag'].includes(name)) return location.replace('start.html');
  if (!guest && name === 'chat' && Chat.mounted()) { Chat.open(arg); return; }   // switching chats does not rebuild the list
  if (!guest && Chat.mounted()) Chat.leave();
  document.body.classList.remove('chatmode', 'convopen'); if (!guest && name === 'chat') document.body.classList.add('chatmode');
  subs.forEach(f => { try { f(); } catch {} }); subs = []; hooks = []; cards.clear(); storiesRow = null; closeModal(); routeTok++;
  const fn = { chat: viewChat, feed: viewFeed, search: viewSearch, notifs: viewNotifs, me: () => viewProfile(uid), u: viewProfile, post: viewPost, tag: viewTag }[name] || (guest ? viewFeed : viewChat);
  $('fab').classList.toggle('hidden', guest || name !== 'feed');
  document.querySelectorAll('#tabbar a').forEach(a => a.classList.toggle('on', a.dataset.r === (name === 'u' && arg === uid ? 'me' : name)));
  fn(arg); scrollTo(0, 0);
}
const mount = (...els) => $('view').replaceChildren(...els);
function viewChat(arg) { Chat.view(arg); }
// collapsible rail (desktop): opens over the content, closes by itself on navigation / outside click / Esc
const railTog = open => { document.body.classList.toggle('railopen', open); $('railtog').setAttribute('aria-expanded', String(open)); };
$('railtog').onclick = () => railTog(!document.body.classList.contains('railopen'));
$('railscrim').onclick = () => railTog(false);
document.querySelectorAll('#tabbar a').forEach(a => a.addEventListener('click', () => railTog(false)));
function top(title, right) {
  const t = h('div', 'top'), b = h('button', 'icb'); b.append(ico('back')); b.onclick = () => guest ? (location.hash = '#/feed') : history.length > 1 ? history.back() : (location.hash = '#/chat');
  t.append(b, h('b', null, title)); if (right) t.append(h('span', 'grow'), right); return t;
}
const errBox = err => { const b = h('div', 'empty'); b.textContent = 'Xəta: ' + err.message + '\n(İlk dəfədirsə, konsoldakı linkə klikləyib indeks yaradın.)'; return b; };

// ---------- feed ----------
function viewFeed() {
  if (guest) {
    ftab = 'foryou';
    const head = h('div', 'top'), login = h('button', 'go', t('signIn')), hint = h('div', 'guest-feed-hint', t('guestFeedHint'));
    const list = h('div'), more = h('button', 'more hidden', t('more'));
    login.type = 'button'; login.onclick = () => { location.href = 'start.html'; };
    more.onclick = () => { lim += 20; route(); };
    head.append(h('b', 'logo', 'DeLoY Messenger'), login);
    mount(head, hint, list, more);
    subscribeFeed(list, more);
    return;
  }
  const head = h('div', 'top'), topicsButton = h('button', 'go ghost', t('interests')), reviewsButton = h('button', 'go ghost', t('myPostReviews'));
  topicsButton.type = 'button'; topicsButton.onclick = editFeedTopics;
  reviewsButton.type = 'button'; reviewsButton.textContent = '📋'; reviewsButton.title = t('myPostReviews'); reviewsButton.setAttribute('aria-label', t('myPostReviews')); reviewsButton.onclick = showMyPostReviews;
  head.append(h('b', 'logo', 'DeLoY Messenger'), topicsButton, reviewsButton);
  const st = h('div', 'stories'); storiesRow = st; renderStories();
  const seg = h('div', 'seg'), list = h('div'), more = h('button', 'more hidden', t('more'));
  [['foryou', t('allPosts')], ['follow', t('following')]].forEach(([k, label]) => { const b = h('button', k === ftab ? 'on' : '', label); b.onclick = () => { ftab = k; lim = 20; route(); }; seg.append(b); });
  more.onclick = () => { lim += 20; route(); };
  const interestPrompt = !feedTopics.length ? h('div', 'card interest-prompt') : null;
  if (interestPrompt) { const txt = h('div', 'grow'); txt.append(h('b', null, t('customizedFeed')), h('div', 's', t('feedHint'))); const btn = h('button', 'go ghost', t('chooseInterests')); btn.onclick = editFeedTopics; interestPrompt.append(txt, btn); }
  mount(head, st, interestPrompt, seg, list, more);
  subscribeFeed(list, more);
}
async function showMyPostReviews() {
  const w = h('div'), box = h('div', 'post-reviews');
  w.append(h('h3', null, t('myPostReviews')), box);
  openModal(w);
  box.replaceChildren(empty(t('loading')));
  try {
    const [postSnap, storySnap, commentSnap] = await Promise.all([
      getDocs(query(collection(db, 'postSubmissions'), where('uid', '==', uid))),
      getDocs(query(collection(db, 'storySubmissions'), where('uid', '==', uid))),
      getDocs(query(collection(db, 'commentSubmissions'), where('uid', '==', uid)))
    ]);
    const labels = { pending: t('reviewPending'), approved: t('reviewApproved'), rejected: t('reviewRejected') };
    const submissions = [...postSnap.docs, ...storySnap.docs, ...commentSnap.docs].sort((a, b) => dt(b.data().createdAt) - dt(a.data().createdAt)).slice(0, 30);
    const rows = submissions.map(d => {
      const submission = d.data(), row = h('div', 'row');
      row.append(h('span', 'grow', (submission.text || submission.cap || t('commentLabel')).slice(0, 100)), h('b', 'tag ' + (submission.status === 'approved' ? 'ok' : submission.status === 'rejected' ? 'red' : 'warn'), labels[submission.status] || t('reviewPending')));
      return row;
    });
    box.replaceChildren(...(rows.length ? rows : [empty(t('noPostReviews'))]));
  } catch (e) {
    box.replaceChildren(errBox(e));
  }
}
function editFeedTopics() {
  const selected = new Set(feedTopics), w = h('div'), choices = h('div', 'topic-grid'), save = h('button', 'go', t('save'));
  const draw = () => choices.replaceChildren(...FEED_TOPICS.map(topic => {
    const b = h('button', 'topic' + (selected.has(topic.id) ? ' on' : ''), registrationTopic(document.documentElement.lang, topic.id, topic.label));
    b.type = 'button'; b.setAttribute('aria-pressed', String(selected.has(topic.id)));
    b.onclick = () => { selected.has(topic.id) ? selected.delete(topic.id) : selected.add(topic.id); draw(); };
    return b;
  }));
  draw();
  save.onclick = async () => {
    const next = [...selected];
    save.disabled = true;
    const localSaved = saveLocalFeedTopics(uid, next);
    feedTopics = next; rankIds = null; closeModal(); route();
    try {
      await setDoc(doc(db, 'prefs', uid), { feedTopics: next }, { merge: true });
      toast('✔️ ' + t('interestsSaved'));
    } catch (e) {
      toast(localSaved ? t('interestsLocalSaved') : t('interestsSaveFailed'));
    }
  };
  w.append(h('h3', null, t('feedInterests')), h('p', 's', t('feedInterestsHint')), choices, save);
  openModal(w);
}
async function subscribeFeed(list, more) {
  const tok = routeTok; let cons = [where('scope', '==', PUBLIC_SCOPE), where('approved', '==', true)];
  if (ftab === 'follow') {
    await followsReady; if (tok !== routeTok) return;
    const ids = [...following].slice(0, 30);
    if (!ids.length) return list.replaceChildren(empty(t('noFollowing')));
    cons = [where('scope', '==', PUBLIC_SCOPE), where('approved', '==', true), where('uid', 'in', ids)];
  }
  rankIds = null;
  subs.push(onSnapshot(query(collection(db, 'posts'), ...cons, orderBy('createdAt', 'desc'), limit(lim)), snap => {
    let docs = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
    docs = ftab === 'foryou' ? ranked(docs) : docs.sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0));
    renderCards(list, docs, t('firstPost')); more.classList.toggle('hidden', snap.size < lim);
  }, err => list.replaceChildren(errBox(err))));
}
// "For you": popular posts rise, new posts appear on top; order stays stable while you read
function ranked(docs) {
  const now = Date.now(), score = p => {
    const interest = (p.tags || []).some(tag => FEED_TOPICS.some(topic => feedTopics.includes(topic.id) && topic.tags.includes(tag.toLowerCase()))) ? 2 : 0;
    return (interest + (p.likedBy || []).length * 2 + 1) / Math.pow((now - dt(p.createdAt)) / 36e5 + 2, 1.3);
  };
  if (!rankIds) rankIds = docs.slice().sort((a, b) => score(b) - score(a)).map(p => p.id);
  const by = new Map(docs.map(p => [p.id, p])), known = new Set(rankIds);
  rankIds = [...docs.filter(p => !known.has(p.id)).map(p => p.id), ...rankIds.filter(i => by.has(i))];
  return rankIds.map(i => by.get(i));
}
function renderCards(list, docs, emptyMsg) {
  const els = docs.map(p => { let c = cards.get(p.id); if (!c) { c = makeCard(p); cards.set(p.id, c); } c.update(p); return c.el; });
  list.replaceChildren(...(els.length ? els : [empty(emptyMsg || 'Boşdur')]));
}
function makeCard(p0, full) {
  let p = p0;
  const el = h('article', 'card'), head = h('div', 'ph'), avw = h('div', 'avw'), av = h('div', 'av sm'), plus = h('button', 'plus', '+');
  const who = h('div', 'grow'), nm = h('b'), tm = h('div', 's'), mb = h('button', 'icb'); mb.append(ico('more'));
  avw.append(av, plus); who.append(nm, tm); head.append(avw, who, mb);
  const pinEl = h('div', 'pin hidden', '📌 Sabitlənib'), body = h('div', 'pbody'), gallery = h('div', 'pgallery'), pollEl = h('div', 'post-poll hidden'), chips = h('div', 'chips'), act = h('div', 'pact');
  const like = h('button', 'act'), cmt = h('button', 'act'), likeN = h('span'), cmtN = h('span', null, '0');
  like.append(ico('heart'), likeN); cmt.append(ico('comment'), cmtN); act.append(like, cmt);
  el.append(head, pinEl, body, gallery, pollEl, chips, act);
  const open = () => { if (!full) location.hash = '#/post/' + p.id; };
  avw.onclick = nm.onclick = e => { if (guest || e.target === plus) return; location.hash = '#/u/' + p.uid; };
  plus.onclick = e => { e.stopPropagation(); if (!guest) follow(p.uid); };
  body.onclick = open; cmt.onclick = open;
  like.onclick = () => guest ? (location.href = 'start.html') : toggleLike(p);
  const paintGallery = () => {
    const images = Array.isArray(p.images) && p.images.length ? p.images : p.img ? [p.img] : [];
    gallery.classList.toggle('hidden', !images.length);
    gallery.replaceChildren(...images.map(src => {
      const img = h('img', 'pimg'); img.src = src; img.alt = 'Foto'; img.loading = 'lazy'; img.onclick = open; return img;
    }));
  };
  const paintPoll = () => {
    if (!p.poll || !p.poll.question || !Array.isArray(p.poll.options)) { pollEl.classList.add('hidden'); pollEl.replaceChildren(); return; }
    const votes = p.poll.votes || {}, voted = Object.prototype.hasOwnProperty.call(votes, uid), total = Object.keys(votes).length;
    const opts = p.poll.options.map(option => {
      const count = Object.values(votes).filter(v => v === option.id).length, selected = votes[uid] === option.id;
      const b = h('button', 'poll-option' + (selected ? ' selected' : '')); b.type = 'button'; b.disabled = voted;
      const label = h('span', 'poll-label', option.text), tally = h('span', 'poll-count', voted ? String(count) : '');
      b.append(label, tally);
      if (voted && total) { const bar = h('i', 'poll-bar'); bar.style.width = Math.round(count / total * 100) + '%'; b.prepend(bar); }
      b.onclick = () => guest ? (location.href = 'start.html') : castVote(p.id, option.id); return b;
    });
    pollEl.classList.remove('hidden'); pollEl.replaceChildren(h('b', null, p.poll.question), ...opts, h('span', 's', total + (total === 1 ? ' səs' : ' səs')));
  };
  mb.onclick = () => actionSheet('', [
    ['🔗 Linki kopyala', () => navigator.clipboard && navigator.clipboard.writeText(location.href.split('#')[0] + '#/post/' + p.id).then(() => toast('Link kopyalandı'))],
    p.uid === uid && ['✏️ Redaktə et', () => editPost(p)],
    !guest && p.uid !== uid && ['🚩 Şikayət et', () => report('post', p.id, p, p.text || '[şəkil]'), true],
    !guest && (p.uid === uid || canMod(p)) && ['🗑 Sil', async () => { if (await ask('Paylaşım silinsin?', { ok: 'Sil', danger: true })) deleteDoc(doc(db, 'posts', p.id)).then(() => { toast('Silindi'); if (full) history.back(); }).catch(() => toast('Silmək mümkün olmadı')); }, true],
    staff() && p.uid !== uid && ['🚫 İstifadəçini blokla', async () => { if (await ask(p.name + ' bloklansın?', { ok: 'Blokla', danger: true })) updateDoc(doc(db, 'users', p.uid), { banned: true }).then(() => toast('Bloklandı')).catch(() => toast('Alınmadı')); }, true]
  ]);
  function refresh() { plus.classList.toggle('hidden', guest || p.uid === uid || following.has(p.uid)); }
  hooks.push(refresh);
  function update(np2) {
    p = np2; nm.textContent = p.name; tm.textContent = `@${p.username} • ${ago(dt(p.createdAt))}`;
    if (guest) avatar(av, p.name);
    else loadUser(p.uid).then(u => { avatar(av, p.name, u && u.photoURL); if (u) nm.textContent = nameOf(u); });
    body.classList.toggle('hidden', !p.text); richText(body, p.text || '');
    paintGallery(); paintPoll();
    chips.replaceChildren(...(p.tags || []).map(t => { const c = h('button', 'chip', '#' + t); c.onclick = () => { location.hash = '#/tag/' + encodeURIComponent(t); }; return c; }));
    const liked = (p.likedBy || []).includes(uid); like.classList.toggle('liked', liked); likeN.textContent = (p.likedBy || []).length;
    pinEl.classList.toggle('hidden', !p.pin); refresh();
  }
  const cons = [where('pid', '==', p0.id), where('scope', '==', p0.scope)];
  if (guest) cons.push(where('public', '==', true));
  cons.push(where('approved', '==', true));
  getCountFromServer(query(collection(db, 'comments'), ...cons)).then(r => { cmtN.textContent = r.data().count; }).catch(() => {});
  return { el, update, setCount: n => { cmtN.textContent = n; }, focusComment: () => {} };
}

// ---------- new post ----------
$('fab').onclick = () => openComposer();
function openComposer() {
  const images = [], w = h('div'), ta = h('textarea'), preview = h('div', 'post-previews'), tagsEl = h('div', 'chips'), row = h('div', 'crow');
  const imageInput = h('input'); imageInput.type = 'file'; imageInput.accept = 'image/*'; imageInput.multiple = true; imageInput.className = 'hidden';
  const pollToggle = h('button', 'go ghost', '📊 Sorğu əlavə et'), pollEditor = h('div', 'poll-editor hidden'), pollQuestion = h('input'), pollOptions = h('div', 'poll-options'), addOption = h('button', 'go ghost', 'Variant əlavə et'); let pollEnabled = false;
  const optionFields = [h('input'), h('input')]; optionFields.forEach((f, i) => { f.placeholder = 'Variant ' + (i + 1); f.maxLength = 80; });
  const drawOptions = () => pollOptions.replaceChildren(...optionFields.map(f => f));
  drawOptions();
  pollQuestion.placeholder = 'Sorğunun sualı'; pollQuestion.maxLength = 120;
  addOption.onclick = () => { if (optionFields.length >= 6) return toast('Ən çox 6 variant əlavə etmək olar'); const f = h('input'); f.placeholder = 'Variant ' + (optionFields.length + 1); f.maxLength = 80; optionFields.push(f); drawOptions(); };
  pollToggle.onclick = () => { pollEnabled = !pollEnabled; pollEditor.classList.toggle('hidden', !pollEnabled); pollToggle.classList.toggle('on', pollEnabled); };
  ta.maxLength = 500; ta.placeholder = 'Nə var nə yox? #hashtag əlavə edin';
  ta.oninput = () => tagsEl.replaceChildren(...tagsOf(ta.value).map(t => h('span', 'chip', '#' + t)));
  const paintImages = () => preview.replaceChildren(...images.map((src, index) => {
    const box = h('div', 'post-preview'), img = h('img'), edit = h('button', 'edit-photo', '✏️'), remove = h('button', 'remove-photo', '×');
    img.src = src; img.alt = 'Foto'; edit.type = remove.type = 'button';
    edit.setAttribute('aria-label', t('editPhoto')); edit.title = t('editPhoto');
    remove.setAttribute('aria-label', t('remove')); remove.title = t('remove');
    edit.onclick = async () => {
      try { const result = await openPhotoEditor(images[index]); if (result) { images[index] = result; paintImages(); } }
      catch (e) { toast('Foto redaktə edilmədi: ' + e.message); }
    };
    remove.onclick = () => { images.splice(index, 1); paintImages(); };
    box.append(img, edit, remove); return box;
  }));
  const ib = h('button', 'go ghost', '📷 Foto'), pb = h('button', 'go', 'Paylaş'); pb.style.marginLeft = 'auto';
  ib.onclick = () => imageInput.click();
  imageInput.onchange = async () => {
    const files = [...imageInput.files]; imageInput.value = '';
    if (images.length + files.length > 6) return toast('Bir paylaşımda ən çox 6 foto əlavə etmək olar');
    const countBefore = images.length;
    try {
      for (const file of files) {
        if (!/^image\//.test(file.type)) throw new Error('Yalnız foto seçin');
        images.push(await imgToData(file, 720, 78000));
      }
      if (images.reduce((sum, image) => sum + image.length, 0) > 600000) throw new Error('Fotoların ümumi ölçüsü çox böyükdür');
      paintImages();
    } catch (e) { images.splice(countBefore); paintImages(); toast('Foto əlavə edilmədi: ' + e.message); }
  };
  pb.onclick = async () => {
    const text = ta.value.trim(), question = pollQuestion.value.trim(), options = optionFields.map(f => f.value.trim()).filter(Boolean);
    if (!text && !images.length && !pollEnabled) return toast('Mətn, foto və ya sorğu əlavə edin');
    if (pollEnabled && (question.length < 3 || options.length < 2)) return toast('Sorğu üçün sual və ən azı 2 variant yazın');
    if (isBad(text) || isBad(question) || options.some(isBad)) return toast('Mətndə qadağan olunmuş söz var. Nəzakətli olun 🙂');
    pb.disabled = true;
    try {
      const tags = tagsOf(text), b = writeBatch(db);
      const submission = { uid, name: me.name, username: me.username, cls: '', scope: PUBLIC_SCOPE, img: images.length === 1 ? images[0] : '', text, tags, status: 'pending', createdAt: serverTimestamp() };
      if (images.length > 1) submission.images = images.slice();
      if (pollEnabled) submission.poll = { question, options: options.map((label, index) => ({ id: 'o' + index, text: label })), votes: {} };
      b.set(doc(collection(db, 'postSubmissions')), submission);
      await b.commit(); closeModal(); toast(t('postSubmitted'));
    } catch (e) { pb.disabled = false; toast('Paylaşılmadı' + (e.code === 'permission-denied' ? ' (icazə yoxdur)' : '')); }
  };
  row.append(ib, pollToggle, pb);
  pollEditor.append(pollQuestion, pollOptions, addOption);
  w.append(h('h3', null, 'Yeni paylaşım'), ta, preview, tagsEl, pollEditor, imageInput, row); openModal(w); ta.focus();
}

// ---------- post page + threaded comments ----------
function viewPost(id) {
  const holder = h('div'), commentsPanel = h('section', 'comments-panel'), cl = h('div', 'comment-list'),
    form = h('form', 'comment-form'), inp = h('textarea', 'comment-input'), sb = h('button', 'comment-send', t('sendComment')),
    rc = h('div', 'rchip hidden'), counter = h('span', 'comment-counter', '0 / 300'), status = h('div', 'comment-status hidden');
  inp.placeholder = t('commentPlaceholder'); inp.maxLength = 300; inp.rows = 1; sb.type = 'submit'; sb.setAttribute('aria-label', t('sendComment'));
  const toolbar = h('div', 'comment-toolbar'); toolbar.append(counter, sb); form.append(inp, toolbar);
  const heading = h('div', 'comment-heading'); heading.append(h('h3', null, t('comments')), h('span', 's', t('commentReviewHint')));
  commentsPanel.append(heading, cl);
  const composer = h('div', 'comment-composer'); composer.append(form, status);
  const updateComposer = () => {
    counter.textContent = `${inp.value.length} / 300`;
    inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 120) + 'px';
    sb.disabled = !inp.value.trim();
  };
  inp.addEventListener('input', updateComposer);
  updateComposer();
  const guestAction = h('button', 'go', t('signInToInteract')); guestAction.type = 'button'; guestAction.onclick = () => { location.href = 'start.html'; };
  let c = null, p = null, par = null;
  mount(top('Paylaşım'), holder, rc, guest ? guestAction : composer, commentsPanel);
  subs.push(onSnapshot(doc(db, 'posts', id), s => {
    if (!s.exists()) return holder.replaceChildren(empty('Paylaşım tapılmadı'));
    p = { id, ...s.data({ serverTimestamps: 'estimate' }) };
    if (!c) { c = makeCard(p, true); holder.replaceChildren(c.el); listenComments(); }
    c.update(p);
  }, err => holder.replaceChildren(errBox(err))));
  function setPar(x) { par = x; rc.classList.toggle('hidden', !x); rc.textContent = x ? '↩ @' + x.name + ' · ' + t('cancelReply') : ''; if (x) inp.focus(); }
  rc.onclick = () => setPar(null);
  function listenComments() {
    const cons = [where('pid', '==', id), where('scope', '==', p.scope), where('approved', '==', true)];
    if (guest) cons.push(where('public', '==', true));
    subs.push(onSnapshot(query(collection(db, 'comments'), ...cons), snap => {
      const all = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })).sort((a, b) => dt(a.createdAt) - dt(b.createdAt));
      c.setCount(all.length);
      const out = []; all.filter(x => !x.parent).forEach(t => { out.push(crow(t, false)); all.filter(x => x.parent === t.id).forEach(r => out.push(crow(r, true))); });
      cl.replaceChildren(...(out.length ? out : [empty(t('noComments'))]));
    }, err => cl.replaceChildren(errBox(err))));
  }
  function crow(x, rep) {
    const r = h('div', 'cm' + (rep ? ' rep' : '')), av = h('div', 'av xs'), b = h('div', 'cb'), nm = h('b', null, x.name), tx = h('div'), acts = h('div', 'acts');
    avatar(av, x.name);
    if (!guest) loadUser(x.uid).then(u => u && avatar(av, u.name, u.photoURL));
    if (!guest) nm.onclick = av.onclick = () => { location.hash = '#/u/' + x.uid; };
    if (x.rname) { const t = h('span', 'tag', '@' + x.rname + ' '); tx.append(t); } const sp = h('span'); richText(sp, x.text); tx.append(sp);
    const rb = h('button', null, t('replyComment')); rb.onclick = () => guest ? (location.href = 'start.html') : setPar({ id: x.parent || x.id, uid: x.uid, name: x.name }); acts.append(h('span', 's', ago(dt(x.createdAt))), rb);
    if (!guest && x.uid !== uid) { const fb = h('button', null, '🚩'); fb.onclick = () => report('comment', x.id, x, x.text); acts.append(fb); }
    if (!guest && (x.uid === uid || canMod(x))) { const d = h('button', null, '🗑'); d.onclick = () => deleteDoc(doc(db, 'comments', x.id)).catch(() => toast('Silinmədi')); acts.append(d); }
    b.append(nm, tx, acts); r.append(av, b); return r;
  }
  form.onsubmit = async e => {
    e.preventDefault(); const text = inp.value.trim(); if (!text || !p) return;
    if (isBad(text)) { inp.value = ''; updateComposer(); toast(t('commentFiltered')); return; }
    const pp = par; sb.disabled = true;
    try {
      await addDoc(collection(db, 'commentSubmissions'), { pid: id, scope: p.scope, cls: '', uid, name: me.name, username: me.username, text, status: 'pending', createdAt: serverTimestamp(), ...(pp ? { parent: pp.id, rname: pp.name } : {}) });
      inp.value = ''; setPar(null); updateComposer(); status.textContent = t('sendCommentSuccess'); status.classList.remove('hidden');
    } catch (e) { sb.disabled = false; toast(t('commentSubmitFailed')); console.error('Comment submission failed', e); }
  };
}

// ---------- hashtag page ----------
function viewTag(tag) {
  const list = h('div'); mount(top('#' + tag), list);
  subs.push(onSnapshot(query(collection(db, 'posts'), where('scope', '==', PUBLIC_SCOPE), where('approved', '==', true), where('tags', 'array-contains', tag), orderBy('createdAt', 'desc'), limit(30)),
    s => renderCards(list, s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })), 'Bu hashtag ilə hələ paylaşım yoxdur.'), err => list.replaceChildren(errBox(err))));
}

// ---------- search: people + hashtags ----------
function viewSearch() {
  let mode = 'people', timer;
  const box = h('div', 'sbox'), inp = h('input'), seg = h('div', 'seg'), out = h('div');
  inp.placeholder = t('searchPlaceholder'); inp.autocomplete = 'off'; box.append(inp);
  [['people', t('people')], ['tags', t('hashtags')]].forEach(([k, label]) => { const b = h('button', k === mode ? 'on' : '', label); b.dataset.k = k; b.onclick = () => { mode = k; [...seg.children].forEach(x => x.classList.toggle('on', x === b)); run(); }; seg.append(b); });
  mount(top(t('searchTitle')), box, seg, out);
  inp.oninput = () => { if (inp.value.trim().startsWith('#') && mode !== 'tags') seg.children[1].click(); clearTimeout(timer); timer = setTimeout(run, 300); };
  run();
  async function run() {
    const q = inp.value.trim().toLowerCase().replace(/^[@#]/, ''), tok = routeTok;
    try {
      if (mode === 'tags') {
        const snap = q ? await getDocs(query(collection(db, 'tags'), orderBy(documentId()), startAt(q), endAt(q + '\uf8ff'), limit(10)))
                       : await getDocs(query(collection(db, 'tags'), orderBy('count', 'desc'), limit(10)));
        if (tok !== routeTok) return;
        const rows = snap.docs.map(d => { const r = h('div', 'trow'); r.append(h('b', null, '#' + d.id), h('span', 's', (d.data().count || 0) + ' paylaşım')); r.onclick = () => { location.hash = '#/tag/' + encodeURIComponent(d.id); }; return r; });
        out.replaceChildren(h('div', 'h3', q ? t('results') : t('trending')), ...(rows.length ? rows : [empty(t('tagNotFound'))]));
      } else {
        if (!q) return out.replaceChildren(empty(t('searchPrompt')));
        const [a, b] = await Promise.all([
          getDocs(query(collection(db, 'usernames'), orderBy(documentId()), startAt(q), endAt(q + '\uf8ff'), limit(8))),
          getDocs(query(collection(db, 'usernames'), orderBy('n'), startAt(q), endAt(q + '\uf8ff'), limit(8))).catch(() => ({ docs: [] }))
        ]);
        const ids = [...new Set([...a.docs, ...b.docs].map(d => d.data().uid))].slice(0, 12);
        const found = (await Promise.all(ids.map(i => loadUser(i)))).filter(Boolean);
        if (tok !== routeTok) return;
        out.replaceChildren(...(found.length ? found.map(userRow) : [empty(t('noUsers'))]));
      }
    } catch (err) { out.replaceChildren(errBox(err)); }
  }
}
function userRow(u) {
  const r = h('div', 'urow'), av = h('div', 'av sm'), b = h('div', 'grow'); avatar(av, u.name, u.photoURL);
  b.append(h('b', null, nameOf(u)), h('div', 's', '@' + u.username));
  r.append(av, b); r.onclick = () => { closeModal(); location.hash = '#/u/' + u.uid; };
  if (u.uid !== uid) {
    const fb = h('button', 'go'); const set = () => { const f = following.has(u.uid); fb.textContent = f ? t('followingAction') : t('follow'); fb.classList.toggle('ghost', f); }; set(); hooks.push(set);
    fb.onclick = e => { e.stopPropagation(); following.has(u.uid) ? unfollow(u.uid) : follow(u.uid); }; r.append(fb);
  }
  return r;
}

// ---------- notifications ----------
function viewNotifs() {
  const list = h('div'), all = h('button', 'go ghost', t('markAllRead')); let items = [];
  const markAll = () => items.filter(n => !n.read).forEach(n => updateDoc(doc(db, 'notifs', n.id), { read: true }).catch(() => {}));
  all.onclick = markAll; mount(top(t('notifications'), all), list);
  subs.push(onSnapshot(query(collection(db, 'notifs'), where('to', '==', uid)), snap => {
    items = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })).sort((a, b) => dt(b.createdAt) - dt(a.createdAt)).slice(0, 60);
    const shown = items.filter(n => np[n.type === 'reply' ? 'comment' : n.type] !== 0);
    list.replaceChildren(...(shown.length ? shown.map(nrow) : [empty(t('noNotifications'))]));
  }, err => list.replaceChildren(errBox(err))));
  subs.push(markAll);   // leaving the page marks everything as read
}
function nrow(n) {
  const r = h('div', 'nrow' + (n.read ? '' : ' unread')), av = h('div', 'av sm'), b = h('div', 'grow'), line = h('div');
  avatar(av, n.fromName); loadUser(n.from).then(u => u && avatar(av, u.name, u.photoURL));
  const message = { like: t('likedPost'), comment: t('commentedPost'), reply: t('repliedComment'), follow: t('followedYou') }[n.type] || '';
  line.append(h('b', null, n.fromName), ' ' + message); b.append(line);
  if (n.snippet) b.append(h('div', 's', n.snippet)); b.append(h('div', 's', ago(dt(n.createdAt))));
  r.append(av, b);
  r.onclick = () => { if (!n.read) updateDoc(doc(db, 'notifs', n.id), { read: true }).catch(() => {}); location.hash = n.type === 'follow' ? '#/u/' + n.from : '#/post/' + n.postId; };
  return r;
}

// ---------- profile ----------
async function viewProfile(id) {
  const tok = routeTok; mount(top(t('profile')), empty(t('loading')));
  const u = await loadUser(id, true); if (tok !== routeTok) return;
  if (!u) return mount(top(t('profile')), empty(t('userNotFound')));
  const mine = id === uid, x = [...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const gear = mine ? h('button', 'icb') : null; if (gear) { gear.append(ico('gear')); gear.onclick = () => openSettings(); }
  const banner = h('div', 'banner'); banner.style.background = `linear-gradient(135deg,hsl(${x} 60% 40%),hsl(${(x + 70) % 360} 65% 28%))`;
  const av = h('div', 'av pav'); avatar(av, u.name, u.photoURL);
  const head = h('div', 'phead'), counts = h('div', 'counts'), fr = h('button', 'cnt'), fg = h('button', 'cnt'), btns = h('div', 'btns');
  head.append(av, h('h2', null, nameOf(u)), h('div', 's', '@' + u.username));
  if (u.country) head.append(h('div', 'country-badge', countryLabel(u.country, document.documentElement.lang || 'az')));
  if (u.bio) head.append(h('div', 'bio', u.bio));
  counts.append(fr, fg); head.append(counts, btns);
  async function counts_() {
    try {
      const [a, b] = await Promise.all([getCountFromServer(query(collection(db, 'follows'), where('target', '==', id))), getCountFromServer(query(collection(db, 'follows'), where('follower', '==', id)))]);
      fr.replaceChildren(h('b', null, String(a.data().count)), h('span', null, t('followers'))); fg.replaceChildren(h('b', null, String(b.data().count)), h('span', null, t('followingCount')));
    } catch {}
  }
  counts_(); fr.onclick = () => showUsers(t('followers'), 'target', 'follower', id); fg.onclick = () => showUsers(t('followingCount'), 'follower', 'target', id);
  if (!mine) {
    const fb = h('button', 'go'); const set = () => { const f = following.has(id); fb.textContent = f ? t('followingAction') : t('follow'); fb.classList.toggle('ghost', f); }; set(); hooks.push(set);
    fb.onclick = async () => { following.has(id) ? await unfollow(id) : await follow(id); setTimeout(counts_, 700); };
    const m = h('a', 'go ghost', t('message')); m.href = '#/chat/@' + u.username;
    btns.append(fb, m);
    if (u.askOpen !== false) { const q = h('button', 'go ghost', t('anonymousQuestion')); q.onclick = () => sendAsk(u); btns.append(q); }
    if (staff() && u.role !== 'admin') { const bb = h('button', 'go red', u.banned ? 'Blokdan çıxar' : '🚫 Blokla'); bb.onclick = async () => { if (await ask((u.banned ? 'Blokdan çıxarılsın: ' : 'Bloklansın: ') + u.name + '?', { ok: 'Bəli', danger: true })) updateDoc(doc(db, 'users', id), { banned: !u.banned }).then(() => { u.banned = !u.banned; bb.textContent = u.banned ? 'Blokdan çıxar' : '🚫 Blokla'; }).catch(() => toast('Alınmadı')); }; btns.append(bb); }
  }
  const seg = h('div', 'seg'), area = h('div');
  const tabs = [['posts', t('postsTab')], ['qa', mine ? t('questions') : t('answers')]]; let cur = 'posts', stop = null;
  const show = k => { cur = k; stop && stop(); stop = null; [...seg.children].forEach(b => b.classList.toggle('on', b.dataset.k === k)); k === 'posts' ? postsGrid(area, id) : qaPane(area, id, mine, f => { stop = f; }); };
  tabs.forEach(([k, t]) => { const b = h('button', k === cur ? 'on' : '', t); b.dataset.k = k; b.onclick = () => show(k); seg.append(b); });
  subs.push(() => stop && stop());
  mount(top(mine ? t('myProfile') : t('profile'), gear), banner, head, seg, area); show('posts');
}
function postsGrid(area, id) {
  area.replaceChildren(empty(t('loading')));
  getDocs(query(collection(db, 'posts'), where('uid', '==', id), where('scope', '==', PUBLIC_SCOPE), where('approved', '==', true), orderBy('createdAt', 'desc'), limit(24))).then(s => {
    if (s.empty) return area.replaceChildren(empty(t('noProfilePosts')));
    const g = h('div', 'grid');
    s.forEach(d => { const p = d.data(), c = h('div', 'cell'), img = (p.images || [])[0] || p.img; if (img) { const i = h('img'); i.src = img; i.alt = ''; c.append(i); } else c.append(h('span', null, p.text)); c.onclick = () => { location.hash = '#/post/' + d.id; }; g.append(c); });
    area.replaceChildren(g);
  }).catch(err => area.replaceChildren(errBox(err)));
}
async function showUsers(title, qField, uField, id) {
  const w = h('div'); w.append(h('h3', null, title), empty('Yüklənir...')); openModal(w);
  try {
    const s = await getDocs(query(collection(db, 'follows'), where(qField, '==', id), limit(50)));
    const list = (await Promise.all(s.docs.map(d => loadUser(d.data()[uField])))).filter(Boolean);
    w.replaceChildren(h('h3', null, title), ...(list.length ? list.map(userRow) : [empty('Hələ heç kim yoxdur.')]));
  } catch { w.replaceChildren(h('h3', null, title), empty('Yüklənmədi')); }
}

// ---------- anonymous questions ----------
async function sendAsk(to) {
  const t = await ask('Anonim sual (@' + to.username + ')', { input: true, ph: 'Sualınızı yazın', ok: 'Göndər' }); if (!t) return;
  if (t.length < 3 || t.length > 200) return toast('Sual 3–200 simvol olmalıdır');
  if (isBad(t)) return toast('Qadağan olunmuş söz var. Nəzakətli olun 🙂');
  const id = doc(collection(db, 'asks')).id, b = writeBatch(db);
  b.set(doc(db, 'asks', id), { to: to.uid, text: t, createdAt: serverTimestamp(), answered: false, answer: '' });
  b.set(doc(db, 'askAuthors', id), { uid, to: to.uid, createdAt: serverTimestamp() });   // admins can trace abuse; the receiver cannot see this
  try { await b.commit(); toast('✔️ Sual anonim göndərildi'); } catch { toast('Göndərilmədi (istifadəçi sualları bağlamış ola bilər)'); }
}
function qaPane(area, id, mine, setStop) {
  if (!mine) {
    area.replaceChildren(empty('Yüklənir...'));
    return getDocs(query(collection(db, 'asks'), where('to', '==', id), where('answered', '==', true))).then(s => {
      const list = s.docs.map(d => d.data()).sort((a, b) => dt(b.answeredAt) - dt(a.answeredAt));
      area.replaceChildren(...(list.length ? list.map(a => { const c = h('div', 'card qa'); c.append(h('div', 'q', '❓ ' + a.text), h('div', 'a', a.answer)); return c; }) : [empty('Hələ cavablanmış sual yoxdur.')]));
    }).catch(() => area.replaceChildren(empty('Suallar yüklənmədi.')));
  }
  setStop(onSnapshot(query(collection(db, 'asks'), where('to', '==', uid)), s => {
    const items = s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })).sort((a, b) => (a.answered - b.answered) || dt(b.createdAt) - dt(a.createdAt));
    const info = h('div', 'card s'); info.textContent = 'Sizə anonim suallar göndərilə bilər. Göndərən sizə görünmür, amma sui-istifadə halında adminlər onu müəyyən edə bilər. Cavab verdiyiniz suallar profilinizdə görünür.';
    const els = [info]; if (!items.length) els.push(empty('Hələ sual yoxdur.'));
    items.forEach(a => {
      const c = h('div', 'card qa'); c.append(h('div', 'q', '❓ ' + a.text));
      if (a.answered) c.append(h('div', 'a', a.answer));
      else {
        const inp = h('input'); inp.maxLength = 300; inp.placeholder = 'Cavabınız (hamıya görünəcək)';
        const b = h('button', 'go', 'Cavabla'); b.style.marginTop = '8px';
        b.onclick = async () => { const t = inp.value.trim(); if (!t) return; if (isBad(t)) return toast('Qadağan olunmuş söz var'); try { await updateDoc(doc(db, 'asks', a.id), { answer: t, answered: true, answeredAt: serverTimestamp() }); } catch { toast('Alınmadı'); } };
        c.append(inp, b);
      }
      const row = h('div', 'crow'), del = h('button', 'go ghost', '🗑 Sil'), rp = h('button', 'go ghost', '🚩 Şikayət');
      del.onclick = () => deleteDoc(doc(db, 'asks', a.id)).catch(() => toast('Silinmədi')); rp.onclick = () => report('ask', a.id, {}, a.text);
      row.append(del, rp); c.append(row); els.push(c);
    });
    area.replaceChildren(...els);
  }, err => area.replaceChildren(errBox(err))));
}

// ---------- settings (profile edit, theme, security, privacy, notifications) ----------
const srow = (title, desc, ctrl, onclick) => { const r = h('div', 'srow' + (onclick ? ' click' : '')), b = h('div', 'grow'); b.append(h('b', null, title)); if (desc) b.append(h('span', null, desc)); r.append(b); if (ctrl) r.append(ctrl); if (onclick) r.onclick = onclick; return r; };
const sw = (on, fn) => { const l = h('label', 'sw'), i = h('input'); i.type = 'checkbox'; i.checked = !!on; i.onchange = () => fn(i.checked); l.append(i, h('span')); return l; };
async function saveField(patch, ok) { try { await updateDoc(doc(db, 'users', uid), patch); Object.assign(me, patch); if (users[uid]) Object.assign(users[uid], patch); toast(ok || '✔️ Yeniləndi'); return true; } catch (e) { toast('Xəta: ' + (e.code === 'permission-denied' ? 'icazə yoxdur' : e.message)); return false; } }
const THEMES = { account: ['👤', 'account'], language: ['🌐', 'languageCountry'], look: ['🎨', 'appearance'], security: ['🔒', 'security'], privacy: ['🛡', 'privacy'], notif: ['🔔', 'notificationSettings'] };
const themeLabel = key => t(THEMES[key][1]);
function applyTheme(t) { try { localStorage.setItem('theme', t); } catch {} document.documentElement.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t; }
let setSec = null;   // section open on a small screen (null = the list)
function closeSettings() { const w = $('setwin'); if (w) w.remove(); document.body.classList.remove('noscroll'); setSec = null; }
// settings: a full window (WhatsApp style): list on the left and the page on the right; on a phone the list and the page replace each other
function openSettings(sec) {
  let win = $('setwin'); if (!win) { win = h('div', 'setwin'); win.id = 'setwin'; document.body.append(win); document.body.classList.add('noscroll'); setSec = null; }
  if (sec !== undefined) setSec = sec;
  const SEC = {
    account: () => {
      const regT = key => registrationText(document.documentElement.lang, key);
      const av = h('div', 'av'); avatar(av, me.name, me.photoURL);
      const pb = h('button', 'go ghost', t('changePhoto')), rb = h('button', 'go ghost', t('remove'));
      pb.onclick = () => pick(async f => { try { if (await saveField({ photoURL: await squareAvatar(f) }, '✔️ ' + t('saveChanges'))) openSettings('account'); } catch { toast(t('photoFailed')); } });
      rb.onclick = async () => { if (await ask(t('remove') + '?', { ok: t('remove'), danger: true })) { await saveField({ photoURL: '' }, t('photoRemoved')); openSettings('account'); } };
      const pr = h('div', 'crow'); pr.append(pb); if (me.photoURL) pr.append(rb);
      const top_ = h('div', 'srow'); top_.append(av, pr);
      const country = h('select', 'prefselect'); country.setAttribute('aria-label', regT('countryLabel'));
      const noCountry = h('option', null, regT('skip')); noCountry.value = ''; country.append(noCountry);
      COUNTRIES.forEach(([code, flag]) => { const o = h('option', null, flag + ' ' + countryName(code, document.documentElement.lang || 'az')); o.value = code; o.selected = code === (me.country || ''); country.append(o); });
      country.onchange = async () => { if (await saveField({ country: country.value }, '✔️ ' + regT('countrySaved'))) openSettings('account'); };
      return [top_,
        srow(t('name'), me.name, null, async () => { const v = await ask(t('fullName'), { input: true, val: me.name, ok: t('saveChanges') }); if (v === null) return; if (v.length < 2 || v.length > 40) return toast(t('nameLength')); if (await saveField({ name: v })) openSettings('account'); }),
        srow(regT('countryLabel'), me.country ? countryLabel(me.country, document.documentElement.lang || 'az') : regT('skip'), country),
        srow(t('username'), '@' + me.username, null, changeUsername),
        srow(t('about'), me.bio || t('aboutPlaceholder'), null, async () => { const v = await ask(t('about'), { input: true, val: me.bio || '', ok: t('saveChanges') }); if (v === null) return; if (v.length > 140) return toast(t('aboutLength')); if (await saveField({ bio: v })) openSettings('account'); }),
        srow(t('email'), auth.currentUser.email + ' ✓'),
        srow(t('phone'), me.phone || t('addOptional'), null, editPhone)];
    },
    look: () => {
      let cur = 'light'; try { cur = localStorage.getItem('theme') || 'light'; } catch {}
      const g = h('div', 'tgrid'); [['light', '☀️', t('light')], ['dark', '🌙', t('dark')], ['system', '🖥', t('system')]].forEach(([theme, ic, label]) => { const b = h('button', 'tcard' + (cur === theme ? ' on' : '')); b.append(h('span', null, ic), h('b', null, label)); b.onclick = () => { applyTheme(theme); openSettings('look'); }; g.append(b); });
      return [srow(t('theme'), t('chooseTheme')), g];
    },
    language: () => {
      const currentLocale = document.documentElement.lang || 'az';
      const regT = key => registrationText(currentLocale, key);
      const language = h('select', 'prefselect');
      LANGUAGES.forEach(([code, label]) => { const o = h('option', null, label); o.value = code; o.selected = code === currentLocale; language.append(o); });
      language.onchange = async () => {
        const locale = language.value;
        try { localStorage.setItem('app-locale', locale); localStorage.setItem('app-locale:' + uid, locale); }
        catch (e) { console.error('Unable to save selected language locally', e); toast('Language could not be saved in this browser.'); return openSettings('language'); }
        applyAppLocale(locale);
        try {
          await setDoc(doc(db, 'prefs', uid), { locale }, { merge: true });
          toast(t('languageSaved'));
        } catch (e) {
          toast(e.code === 'permission-denied' ? t('languageLocalOnly') : t('languageSyncFailed') + e.message);
        }
        Chat.leave(); route();
        openSettings('language');
      };
      return [
        srow(regT('languageTitle'), regT('languageSubtitle'), language),
        srow('🌍 ' + regT('countryTitle'), me.country ? countryLabel(me.country, currentLocale) : regT('countrySubtitle'))
      ];
    },
    security: () => [
      srow(t('changePassword'), t('passwordHint'), null, changePassword),
      srow(t('encryption'), t('encryptionHint')),
      srow(t('ageVerification'), t('ageVerificationHint')),
      srow(t('deleteKey'), t('deleteKeyHint'), null, async () => { try { await E.wipeKeys(); toast(t('keyRemoved')); } catch { toast(t('error')); } }),
      srow(t('rules'), t('readRules'), null, () => { location.href = 'rules.html'; }),
      ...(me.role === 'admin' ? [srow(t('adminPanel'), t('settings'), null, () => { location.href = 'admin.html'; })] : []),
      srow(t('signOut'), '', null, async () => { try { await E.wipeKeys(); } catch {} signOut(auth); })],
    privacy: () => [
      srow(t('onlineStatus'), t('onlineStatusHint'), sw(me.showOnline !== false, v => saveField({ showOnline: v }, '✔️ ' + t('save')))),
      srow(t('anonymousQuestions'), t('anonymousQuestionsHint'), sw(me.askOpen !== false, v => saveField({ askOpen: v }, '✔️ ' + t('save')))),
      srow(t('phoneSearch'), t('phoneSearchHint'), sw(!!me.phoneFind, setPhoneFind))],
    notif: () => { const sv = () => { try { localStorage.setItem('np', JSON.stringify(np)); } catch {} }; return [
      srow(t('likes'), t('likesHint'), sw(np.like, v => { np.like = v ? 1 : 0; sv(); })),
      srow(t('comments'), t('commentsHint'), sw(np.comment, v => { np.comment = v ? 1 : 0; sv(); })),
      srow(t('follows'), t('followsHint'), sw(np.follow, v => { np.follow = v ? 1 : 0; sv(); })),
      srow(t('sound'), t('soundHint'), sw(np.sound, v => { np.sound = v ? 1 : 0; sv(); }))]; }
  };
  const wide = matchMedia('(min-width:900px)').matches, cur = setSec || (wide ? 'account' : null);
  const top = h('div', 'sethd'), back = h('button', 'icb'); back.append(ico('back')); back.setAttribute('aria-label', 'Geri');
  back.onclick = () => { if (!wide && setSec) openSettings(null); else closeSettings(); };
  top.append(back, h('b', null, !wide && setSec ? themeLabel(setSec) : t('settings')));
  const nav = h('aside', 'setnav'), card = h('div', 'setcard'), av = h('div', 'av'); avatar(av, me.name, me.photoURL);
  const who = h('div', 'grow'); who.append(h('b', null, nameOf(me)), h('div', 's', me.bio || '@' + me.username)); card.append(av, who); nav.append(card);
  Object.entries(THEMES).forEach(([k, [ic]]) => { const r = h('button', 'setrow' + (k === cur ? ' on' : '')); r.append(h('span', 'sico', ic), h('b', 'grow', themeLabel(k)), h('span', 's', '›')); r.onclick = () => openSettings(k); nav.append(r); });
  const page = h('section', 'setpage'); if (cur) page.append(h('h2', null, themeLabel(cur)), ...SEC[cur]());
  win.classList.toggle('insec', !wide && !!setSec); win.replaceChildren(top, Object.assign(h('div', 'setbody'), {}));
  win.lastChild.append(nav, page); page.scrollTop = 0;
}
async function editPhone() {
  const v = await ask(t('phonePrompt'), { input: true, val: me.phone || '', ok: t('saveChanges'), type: 'tel' }); if (v === null) return;
  const p = v.replace(/[\s\-()]/g, ''); if (p && !/^\+[0-9]{9,15}$/.test(p)) return toast(t('phoneInvalid'));
  try {
    if (me.phone && me.phoneFind) await deleteDoc(doc(db, 'phones', me.phone)).catch(() => {});
    await setDoc(doc(db, 'private', uid), { email: (auth.currentUser.email || '').toLowerCase(), phone: p }, { merge: true });
    me.phone = p; if (!p) me.phoneFind = false; if (p && me.phoneFind) await setDoc(doc(db, 'phones', p), { uid });
    toast('✔️ Yeniləndi'); openSettings('account');
  } catch { toast('Alınmadı'); }
}
async function setPhoneFind(on) {
  if (on && !me.phone) { toast('Əvvəlcə telefon nömrəsi əlavə edin'); return openSettings('privacy'); }
  try { if (on) await setDoc(doc(db, 'phones', me.phone), { uid }); else await deleteDoc(doc(db, 'phones', me.phone)); me.phoneFind = on; toast('✔️ Yadda saxlandı'); } catch { toast('Alınmadı'); openSettings('privacy'); }
}
async function changeUsername() {
  const v = await ask(t('usernamePrompt'), { input: true, val: me.username, ok: t('saveChanges') }); if (v === null) return;
  const nu = v.toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_]{4,20}$/.test(nu)) return toast(t('usernameInvalid'));
  if (nu === me.username) return;
  try {
    if ((await getDoc(doc(db, 'usernames', nu))).exists()) return toast('❌ ' + t('usernameTaken'));
    const pw = await ask(t('confirmPassword'), { input: true, type: 'password', ok: t('next') }); if (!pw) return;
    await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, pw));
    const b = writeBatch(db);   // the SERVER refuses a taken name and releases the old one in the same atomic batch
    b.set(doc(db, 'usernames', nu), { uid, n: (me.name || '').toLowerCase() }); b.delete(doc(db, 'usernames', me.username)); b.update(doc(db, 'users', uid), { username: nu }); b.delete(doc(db, 'logins', 'u_' + me.username)); b.set(doc(db, 'logins', 'u_' + nu), { uid, un: nu, ...await E.sealText(auth.currentUser.email, pw) });
    await b.commit(); me.username = nu; toast('✔️ İstifadəçi adı dəyişdirildi'); openSettings('account');
  } catch { toast('❌ Dəyişmək alınmadı (ad məşğul ola bilər)'); }
}
async function changePassword() {
  const old = await ask('Köhnə şifrə', { input: true, type: 'password' }); if (!old) return;
  const nw = await ask('Yeni şifrə (min. 8 simvol, 1 böyük, 1 kiçik hərf, 1 rəqəm)', { input: true, type: 'password', ok: 'Yenilə' }); if (!nw) return;
  if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(nw)) return toast('❌ Şifrə tələblərə cavab vermir!');
  try {
    await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, old));
    const ks = await getDoc(doc(db, 'keys', uid)), raw = ks.exists() ? (await E.openIdentity(old, ks.data())).raw : null;
    await updatePassword(auth.currentUser, nw);
    if (raw) await setDoc(doc(db, 'keys', uid), await E.sealIdentity(raw, nw));
    toast('✔️ Şifrə yeniləndi!');
  } catch { toast('❌ Köhnə şifrə səhvdir.'); }
}

// ---------- stories (24 hours) ----------
let queue = [], qi = 0, tmr;
function startStories() {
  onSnapshot(query(collection(db, 'stories'), where('exp', '>', Timestamp.now())), s => { stories = s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })).sort((a, b) => dt(a.createdAt) - dt(b.createdAt)); renderStories(); }, () => {});
  setInterval(renderStories, 60000);
}
function renderStories() {
  if (!storiesRow) return;
  const live = stories.filter(s => dt(s.exp) > new Date()), by = new Map(); live.forEach(s => by.set(s.uid, [...(by.get(s.uid) || []), s]));
  const add = h('div', 'st add'), ar = h('div', 'ring'); ar.append(h('div', 'av', '+')); add.append(ar, h('span', null, 'Hekayə')); add.onclick = addStory;
  const els = [add];
  [...by.keys()].sort((a, b) => (b === uid) - (a === uid)).forEach(id => {
    const first = by.get(id)[0], st = h('div', 'st'), ring = h('div', 'ring'), av = h('div', 'av'); avatar(av, first.name, users[id] && users[id].photoURL); loadUser(id).then(u => u && avatar(av, u.name, u.photoURL));
    ring.append(av); st.append(ring, h('span', null, id === uid ? 'Sizin' : first.name.split(' ')[0])); st.onclick = () => viewStories(id); els.push(st);
  });
  storiesRow.replaceChildren(...els);
}
function addStory() {
  pick(async f => {
    let img; try { img = await imgToData(f, 540, 70000); } catch { return toast('Şəkil işlənmədi'); }
    const cap = await ask('Başlıq (istəyə görə)', { input: true, ph: 'məs: Üçüncü dərs ləğv olundu! 🎉', ok: 'Paylaş' }); if (cap === null) return;
    if (isBad(cap)) return toast('Qadağan olunmuş söz var');
    try { await addDoc(collection(db, 'storySubmissions'), { uid, name: me.name, username: me.username, img, cap: cap.slice(0, 120), status: 'pending', createdAt: serverTimestamp() }); toast(t('postSubmitted')); } catch { toast(t('postSubmitFailed')); }
  });
}
async function cleanStories() { try { (await getDocs(query(collection(db, 'stories'), where('uid', '==', uid)))).forEach(d => { if (dt(d.data().exp) < new Date()) deleteDoc(d.ref).catch(() => {}); }); } catch {} }
function viewStories(startUid) {
  const live = stories.filter(s => dt(s.exp) > new Date()), order = [...new Set(live.map(s => s.uid))], i = order.indexOf(startUid);
  queue = [...order.slice(i), ...order.slice(0, i)].flatMap(id => live.filter(s => s.uid === id)); qi = 0; $('viewer').classList.remove('hidden'); showStory();
}
function showStory() {
  clearTimeout(tmr); if (qi >= queue.length || qi < 0) return closeViewer();
  const s = queue[qi]; $('simg').src = s.img; $('scap').textContent = s.cap || ''; $('snm').textContent = s.name; $('stm').textContent = ago(dt(s.createdAt)); avatar($('sav'), s.name, users[s.uid] && users[s.uid].photoURL);
  const bar = $('sbar'); bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = 'fill 5s linear forwards';
  $('sdel').classList.toggle('hidden', !(s.uid === uid || staff())); $('srep').classList.toggle('hidden', s.uid === uid);
  tmr = setTimeout(() => { qi++; showStory(); }, 5000);
}
function closeViewer() { clearTimeout(tmr); $('viewer').classList.add('hidden'); }
$('sx').onclick = closeViewer; $('snext').onclick = () => { qi++; showStory(); }; $('sprev').onclick = () => { qi = Math.max(0, qi - 1); showStory(); };
$('srep').onclick = () => { const s = queue[qi]; if (s) { clearTimeout(tmr); report('story', s.id, s, s.cap || '[hekayə]').then(showStory); } };
$('sdel').onclick = async () => { const s = queue[qi]; if (!s) return; clearTimeout(tmr); if (await ask('Hekayə silinsin?', { ok: 'Sil', danger: true })) { deleteDoc(doc(db, 'stories', s.id)).catch(() => toast('Silinmədi')); queue.splice(qi, 1); } showStory(); };
addEventListener('keydown', e => { if (e.key === 'Escape') { closeViewer(); closeModal(); railTog(false); if (!$('ov') || $('ov').classList.contains('hidden')) closeSettings(); } });



if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js')
      .then(reg => console.log('Service Worker completed:', reg.scope))
      .catch(err => console.log('Service Worker error:', err));
  });
}


// Отключаем приближение колесиком мыши (Ctrl + Scroll) на компьютере
window.addEventListener('wheel', function(e) {
  if (e.ctrlKey) {
    e.preventDefault();
  }
}, { passive: false });

// Отключаем комбинации клавиш для зума (Ctrl + '+', Ctrl + '-', Ctrl + '0')
window.addEventListener('keydown', function(e) {
  if (e.ctrlKey && (e.key === '+' || e.key === '-' || e.key === '=' || e.key === '0')) {
    e.preventDefault();
  }
});






async function initAppPermissionsAndFolders() {
  const Capacitor = window.Capacitor;
  if (!Capacitor || !Capacitor.isNativePlatform()) {
    console.log('Браузерный режим — нативные разрешения пропущены');
    return;
  }

  const { Filesystem, LocalNotifications } = Capacitor.Plugins;

  // 1. Запрос разрешения на уведомления
  if (LocalNotifications) {
    try {
      const notifStatus = await LocalNotifications.checkPermissions();
      if (notifStatus.display !== 'granted') {
        await LocalNotifications.requestPermissions();
      }
    } catch (e) {
      console.warn('Ошибка запроса уведомлений:', e);
    }
  }

  // 2. Запрос разрешения на память и создание папок
  if (Filesystem) {
    try {
      const perm = await Filesystem.requestPermissions();
      // На Android 11+ Documents доступна без runtime-диалога, поэтому пробуем создавать даже если статус не 'granted'
      const baseFolder = 'DeLoYApp';
      const subFolders = ['media', 'video', 'music', 'doc', 'images', 'other'];

      for (const sub of subFolders) {
        await Filesystem.mkdir({
          path: `${baseFolder}/${sub}`,
          directory: 'DOCUMENTS',
          recursive: true
        });
      }
      console.log('Папки DeLoYApp созданы в Documents');
    } catch (err) {
      console.error('Ошибка создания папок:', err);
    }
  }
}

// Запускаем с небольшой паузой, чтобы Capacitor bridge гарантированно поднялся
window.addEventListener('load', () => {
  setTimeout(initAppPermissionsAndFolders, 800);
});