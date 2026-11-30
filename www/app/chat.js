import * as E from './crypto.js';
import * as G from './groups.js';
import * as EM from './emoji.js';
import { isBad } from './filter.js';
import { initCalls, startCall } from './calls.js';
import { reauthenticateWithCredential, EmailAuthProvider } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { collection, query, where, orderBy, limit, onSnapshot, doc, getDoc, getDocs, deleteDoc, setDoc, updateDoc, writeBatch, Timestamp, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const ROOMS = [
  { id: 'general', titleKey: 'publicRoom', subKey: 'publicRoomDesc', icon: '🌐' }
];
const COLORS = ['#3b82f6', '#e0a458', '#a855f7', '#ef4476', '#10b981', '#d4a017', '#f97316', '#0ea5e9'];
const colorOf = s => COLORS[[...(s || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const appLocale = () => document.documentElement.lang || 'az';
const hm = d => d.toLocaleTimeString(appLocale(), { hour: '2-digit', minute: '2-digit' });
const dt = v => v && v.toDate ? v.toDate() : v ? new Date(v) : new Date();
const fmt = ms => { const d = new Date(ms); return d.toDateString() === new Date().toDateString() ? hm(d) : d.toLocaleDateString(appLocale(), { day: '2-digit', month: '2-digit' }); };
const mmss = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const fmtBytes = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
const payloadPreview = p => p.type === 'voice' ? '🎤 Səsli mesaj'
  : p.type === 'img' ? '📷 Foto'
    : p.type === 'video' ? '🎬 Video'
      : p.type === 'doc' ? '📄 ' + (p.fileName || 'Sənəd')
        : p.type === 'music' ? '🎵 ' + (p.fileName || 'Audio')
        : p.type === 'checklist' ? '☑️ ' + (p.title || A.t('checklistTitle'))
          : p.type === 'date' ? '📅 ' + (p.title || A.t('attachDate'))
            : p.type === 'article' ? '📰 ' + (p.title || A.t('attachArticle'))
                : p.text || '';
const touch = matchMedia('(pointer:coarse)').matches;
const MAX_VOICE = 60;

const MEDIA_BASE = 'http://127.0.0.1:8080';
const UPLOAD_TOKEN = 'a171ec879ea8f66ae5fc409f4abb440cdb8664165516cfc3';
const MAX_VIDEO_MB = 50;
const MAX_FILE_MB = 50;

const b64FromBytes = arr => {
  const u = arr instanceof Uint8Array ? arr : new Uint8Array(arr);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  }
  return btoa(s);
};
const bytesFromB64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));

async function encryptBlobForVault(blob) {
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const plainBuf = await blob.arrayBuffer();
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, plainBuf);
  return {
    encBlob: new Blob([cipherBuf], { type: 'application/octet-stream' }),
    mk: b64FromBytes(rawKey),
    miv: b64FromBytes(iv)
  };
}

const mediaUrlCache = new Map();
async function decryptVaultMedia(pathOrUrl, mk, miv, mime) {
  const key = `${pathOrUrl}|${mk}|${miv}`;
  if (mediaUrlCache.has(key)) return mediaUrlCache.get(key);
  const fullUrl = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : `${MEDIA_BASE}${pathOrUrl}`;
  const res = await fetch(fullUrl);
  if (!res.ok) throw new Error('FETCH_FAILED_' + res.status);
  const encBuf = await res.arrayBuffer();
  const cryptoKey = await crypto.subtle.importKey('raw', bytesFromB64(mk), 'AES-GCM', false, ['decrypt']);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytesFromB64(miv) }, cryptoKey, encBuf);
  const objUrl = URL.createObjectURL(new Blob([plainBuf], { type: mime || 'application/octet-stream' }));
  mediaUrlCache.set(key, objUrl);
  return objUrl;
}




const pendingMedia = new Map(); // tempId -> { url, mime, progress, xhr, cancelled, kind }

function injectTelegramMediaStyles() {
  if (document.getElementById('dly-tg-media-css')) return;
  const st = document.createElement('style');
  st.id = 'dly-tg-media-css';
  st.textContent = `
    .tg-mbox {
      position: relative;
      display: inline-block;
      border-radius: 14px;
      overflow: hidden;
      background: #0d1015;
      max-width: min(320px, 72vw);
      vertical-align: bottom;
    }
    .tg-mbox img,
    .tg-mbox video {
      display: block;
      max-width: 100%;
      max-height: 320px;
      border-radius: 14px;
      object-fit: contain;
      transition: filter .25s ease, opacity .25s ease;
    }
    .tg-mbox.is-uploading img,
    .tg-mbox.is-uploading video {
      filter: brightness(.72);
    }
    .tg-ring {
      position: absolute;
      right: 10px;
      bottom: 10px;
      width: 38px;
      height: 38px;
      border-radius: 50%;
      background: rgba(15, 23, 42, .78);
      backdrop-filter: blur(6px);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      z-index: 4;
      box-shadow: 0 4px 14px rgba(0,0,0,.4);
      border: 1px solid rgba(255,255,255,.16);
      transition: transform .15s ease, opacity .2s ease;
    }
    .tg-ring:hover { transform: scale(1.06); }
    .tg-ring:active { transform: scale(.92); }
    .tg-ring svg {
      width: 34px;
      height: 34px;
      transform: rotate(-90deg);
    }
    .tg-ring circle.bg {
      fill: none;
      stroke: rgba(255,255,255,.22);
      stroke-width: 2.6;
    }
    .tg-ring circle.fg {
      fill: none;
      stroke: #38bdf8;
      stroke-width: 2.8;
      stroke-linecap: round;
      stroke-dasharray: 88;
      stroke-dashoffset: 88;
      transition: stroke-dashoffset .18s linear;
    }
    .tg-ring-x {
      position: absolute;
      font-size: 13px;
      font-weight: 700;
      color: #fff;
      line-height: 1;
      pointer-events: none;
    }
  `;
  document.head.appendChild(st);
}

function createProgressRing(tempId, onCancel) {
  const r = 14;
  const circ = 2 * Math.PI * r;
  const wrap = document.createElement('button');
  wrap.type = 'button';
  wrap.className = 'tg-ring';
  wrap.dataset.tid = tempId;
  wrap.title = 'Ləğv et';
  wrap.innerHTML = `
    <svg viewBox="0 0 36 36">
      <circle class="bg" cx="18" cy="18" r="${r}"></circle>
      <circle class="fg" cx="18" cy="18" r="${r}" style="stroke-dasharray:${circ.toFixed(1)};stroke-dashoffset:${circ.toFixed(1)}"></circle>
    </svg>
    <span class="tg-ring-x">✕</span>
  `;
  wrap.onclick = e => {
    e.stopPropagation();
    if (typeof onCancel === 'function') onCancel();
  };
  return wrap;
}

function setRingProgress(tempId, pct) {
  const circ = 2 * Math.PI * 14;
  document.querySelectorAll(`.tg-ring[data-tid="${CSS.escape(tempId)}"] circle.fg`).forEach(c => {
    const clamped = Math.max(0, Math.min(100, pct));
    c.style.strokeDashoffset = (circ * (1 - clamped / 100)).toFixed(1);
  });
}

function removeRingFor(tempId) {
  document.querySelectorAll(`.tg-ring[data-tid="${CSS.escape(tempId)}"]`).forEach(el => {
    const box = el.closest('.tg-mbox');
    if (box) box.classList.remove('is-uploading');
    el.remove();
  });
}





// ---------- Стили WhatsApp-скрепки (инжектируются один раз) ----------
function injectAttachmentStyles() {
  if (document.getElementById('dly-wa-attach-css')) return;
  const st = document.createElement('style');
  st.id = 'dly-wa-attach-css';
  st.textContent = `
    .wa-att-wrap {
      position: fixed;
      z-index: 9999;
      background: var(--sf, #16181d);
      border: 1px solid rgba(255,255,255,0.08);
      border-radius: 16px;
      padding: 8px;
      box-shadow: 0 16px 40px rgba(0,0,0,0.55);
      display: flex;
      flex-direction: column;
      gap: 2px;
      width: min(250px, calc(100vw - 20px));
      transform-origin: bottom left;
      animation: waPopIn .18s cubic-bezier(.2,.9,.3,1.15) forwards;
    }
    @keyframes waPopIn {
      from { opacity: 0; transform: scale(0.85) translateY(10px); }
      to   { opacity: 1; transform: scale(1) translateY(0); }
    }
    .wa-att-item {
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: 12px;
      background: transparent;
      border: none;
      color: var(--tx, #f3f4f6);
      cursor: pointer;
      padding: 9px 10px;
      border-radius: 10px;
      text-align: left;
      transition: transform .15s ease, background .15s ease;
    }
    .wa-att-item:hover { background: rgba(255,255,255,0.05); }
    .wa-att-item:active { transform: scale(0.92); }
    .wa-att-ico {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 34px;
      font-size: 19px;
      background: var(--sf2, #252832);
    }
    .wa-att-lbl {
      font-size: 14px;
      font-weight: 550;
      white-space: nowrap;
    }
    .dly-doc-card {
      display: flex;
      align-items: center;
      gap: 10px;
      background: rgba(0,0,0,0.22);
      border: 1px solid rgba(255,255,255,0.08);
      border-radius: 12px;
      padding: 9px 12px;
      min-width: 190px;
      max-width: 260px;
      cursor: pointer;
      transition: background .15s;
    }
    .dly-doc-card:hover { background: rgba(0,0,0,0.34); }
    .dly-doc-ico {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #0ea5e9;
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      flex-shrink: 0;
    }
    .dly-doc-info { overflow: hidden; flex: 1; }
    .dly-doc-name {
      font-size: 13px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dly-doc-meta { font-size: 11px; opacity: 0.7; margin-top: 2px; }
  `;
  document.head.appendChild(st);
}

let multiPhotoInput = null, docFileInput = null, musicFileInput = null;

function ensureMediaInputs() {
  if (!multiPhotoInput) {
    multiPhotoInput = document.createElement('input');
    multiPhotoInput.type = 'file';
    multiPhotoInput.accept = 'image/*,video/*';
    multiPhotoInput.multiple = true;
    multiPhotoInput.hidden = true;
    multiPhotoInput.onchange = async () => {
      let files = Array.from(multiPhotoInput.files || []);
      multiPhotoInput.value = '';
      if (!files.length) return;
      if (files.length > 10) {
        A.toast('Maksimum 10 fayl seçmək olar');
        files = files.slice(0, 10);
      }
      for (const f of files) {
        if (f.type.startsWith('video/')) await sendVideoFile(f);
        else if (f.type.startsWith('image/')) await sendImage(f);
      }
    };
    document.body.append(multiPhotoInput);
  }

  if (!docFileInput) {
    docFileInput = document.createElement('input');
    docFileInput.type = 'file';
    docFileInput.accept = '*/*';
    docFileInput.hidden = true;
    docFileInput.onchange = async () => {
      const file = docFileInput.files && docFileInput.files[0];
      docFileInput.value = '';
      if (!file) return;
      if (file.type.startsWith('image/')) return sendImage(file);
      if (file.type.startsWith('video/')) return sendVideoFile(file);
      await sendDocFile(file);
    };
    document.body.append(docFileInput);
  }

  if (!musicFileInput) {
    musicFileInput = document.createElement('input');
    musicFileInput.type = 'file';
    musicFileInput.accept = 'audio/*';
    musicFileInput.hidden = true;
    musicFileInput.onchange = async () => {
      const file = musicFileInput.files && musicFileInput.files[0];
      musicFileInput.value = '';
      if (file) await sendMusicFile(file);
    };
    document.body.append(musicFileInput);
  }
}

// ---------- Attachment menu ----------
function openMediaPicker(anchorEl) {
  if (!encRoom() || !room) return;
  if (curPeer && blocked.has(curPeer)) return A.toast('Bu istifadəçini blokladınız');

  const already = document.querySelector('.wa-att-wrap');
  if (already) {
    closeMsgMenu();
    return;
  }

  injectAttachmentStyles();
  ensureMediaInputs();
  closeMsgMenu();
  if (ui) ui.emo.classList.add('hidden');

  const back = h('div', 'pback');
  back.onclick = closeMsgMenu;
  document.body.append(back);

  const menu = h('div', 'wa-att-wrap');
  menu.onclick = e => e.stopPropagation();

  const items = [
    { emoji: '🖼️', label: A.t('attachMedia'), fn: () => multiPhotoInput.click() },
    { emoji: '📄', label: A.t('attachFile'), fn: () => docFileInput.click() },
    { emoji: '🎵', label: A.t('attachMusic'), fn: () => musicFileInput.click() },
    { emoji: '☑️', label: A.t('attachChecklist'), fn: openChecklistComposer },
    { emoji: '📅', label: A.t('attachDate'), fn: openDateComposer },
    { emoji: '📰', label: A.t('attachArticle'), fn: openArticleComposer }
  ];

  items.forEach(it => {
    const btn = h('button', 'wa-att-item');
    btn.type = 'button';
    const ico = h('div', 'wa-att-ico', it.emoji);
    const lbl = h('span', 'wa-att-lbl', it.label);
    btn.append(ico, lbl);
    btn.onclick = e => {
      e.stopPropagation();
      closeMsgMenu();
      it.fn();
    };
    menu.append(btn);
  });

  document.body.append(menu);

  const r = anchorEl ? anchorEl.getBoundingClientRect() : { left: 20, top: innerHeight - 80 };
  const mr = menu.getBoundingClientRect();
  const left = Math.max(10, Math.min(r.left - 12, innerWidth - mr.width - 10));
  const top = Math.max(10, r.top - mr.height - 12);
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
}

async function sendStructuredMessage(payload, preview, kind) {
  if (!encRoom() || !room) return;
  const rm = room, rep = replyTo;
  const base = { room: rm, uid, name: me.name, username: me.username, createdAt: serverTimestamp() };
  const encrypted = await seal({ ...payload, reply: rep });
  const peerPreview = curPeer
    ? await E.encrypt(await roomKey(rm), { text: preview }, rm)
    : undefined;
  if (rm !== room) return;
  await commit({ ...base, ...encrypted }, peerPreview, kind);
  if (replyTo === rep) setReply(null);
}

function openChecklistComposer() {
  const wrap = h('div', 'shw attach-compose'), title = h('div', 'shd');
  const name = h('input', 'attach-field'), items = h('textarea', 'attach-textarea');
  const actions = h('div', 'ibtns'), send = h('button', 'btn', A.t('send'));
  title.append(h('b', null, A.t('checklistTitle')));
  name.maxLength = 80;
  name.placeholder = A.t('checklistNamePlaceholder');
  items.maxLength = 2419;
  items.rows = 7;
  items.placeholder = A.t('checklistItemsPlaceholder');
  send.onclick = async () => {
    const list = items.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    if (list.length < 1 || list.length > 20 || list.some(x => x.length > 120)) {
      return A.toast(A.t('checklistValidation'));
    }
    send.disabled = true;
    try {
      const label = name.value.trim() || A.t('checklistTitle');
      await sendStructuredMessage({ type: 'checklist', title: label, items: list.map(text => ({ text })) }, '☑️ ' + label, 'checklist');
      A.closeModal();
    } catch (error) {
      send.disabled = false;
      A.toast(A.t('checklistSendFailed') + error.message);
    }
  };
  actions.append(send);
  wrap.append(title, name, items, actions);
  A.openModal(wrap);
}

function openDateComposer() {
  const wrap = h('div', 'shw attach-compose'), title = h('div', 'shd');
  const name = h('input', 'attach-field'), date = h('input', 'attach-field'), note = h('textarea', 'attach-textarea');
  const actions = h('div', 'ibtns'), send = h('button', 'btn', A.t('send'));
  title.append(h('b', null, A.t('dateComposerTitle')));
  name.maxLength = 80;
  name.placeholder = A.t('dateNamePlaceholder');
  date.type = 'datetime-local';
  note.maxLength = 300;
  note.rows = 3;
  note.placeholder = A.t('optionalNotePlaceholder');
  send.onclick = async () => {
    const timestamp = Date.parse(date.value);
    if (!name.value.trim() || !date.value || !Number.isFinite(timestamp)) return A.toast(A.t('dateRequired'));
    send.disabled = true;
    try {
      const label = name.value.trim();
      await sendStructuredMessage({ type: 'date', title: label, date: new Date(timestamp).toISOString(), note: note.value.trim() }, '📅 ' + label, 'date');
      A.closeModal();
    } catch (error) {
      send.disabled = false;
      A.toast(A.t('dateSendFailed') + error.message);
    }
  };
  actions.append(send);
  wrap.append(title, name, date, note, actions);
  A.openModal(wrap);
}

function openArticleComposer() {
  const wrap = h('div', 'shw attach-compose'), title = h('div', 'shd');
  const name = h('input', 'attach-field'), url = h('input', 'attach-field'), summary = h('textarea', 'attach-textarea');
  const actions = h('div', 'ibtns'), send = h('button', 'btn', A.t('send'));
  title.append(h('b', null, A.t('articleComposerTitle')));
  name.maxLength = 100;
  name.placeholder = A.t('articleTitlePlaceholder');
  url.type = 'url';
  url.maxLength = 2048;
  url.placeholder = 'https://...';
  summary.maxLength = 300;
  summary.rows = 3;
  summary.placeholder = A.t('articleSummaryPlaceholder');
  send.onclick = async () => {
    let safeUrl;
    try {
      safeUrl = new URL(url.value.trim());
      if (!['https:', 'http:'].includes(safeUrl.protocol)) throw new Error('Unsupported protocol');
    } catch {
      return A.toast(A.t('articleUrlInvalid'));
    }
    if (!name.value.trim()) return A.toast(A.t('articleTitleRequired'));
    send.disabled = true;
    try {
      const label = name.value.trim();
      await sendStructuredMessage({ type: 'article', title: label, url: safeUrl.href, summary: summary.value.trim() }, '📰 ' + label, 'article');
      A.closeModal();
    } catch (error) {
      send.disabled = false;
      A.toast(A.t('articleSendFailed') + error.message);
    }
  };
  actions.append(send);
  wrap.append(title, name, url, summary, actions);
  A.openModal(wrap);
}

async function openCameraCaptureModal() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return A.toast('Kamera dəstəklənmir');
  }
  let facing = 'user', stream = null, closed = false;
  const wrap = h('div', 'shw'), head = h('div', 'shd'), closeB = h('button', 'icb');
  closeB.append(A.ico('x'));
  head.append(closeB, h('b', null, 'Şəkil çək'));

  const vid = h('video');
  vid.autoplay = vid.playsInline = true;
  vid.muted = true;
  vid.style.cssText = 'width:100%;max-height:60vh;border-radius:12px;background:#000;object-fit:cover;transform:scaleX(-1);';

  const actRow = h('div', 'ibtns');
  const flipB = h('button', 'btn ghost', '🔄 Çevir');
  const snapB = h('button', 'btn', '📷 Çək və göndər');
  actRow.append(flipB, snapB);
  wrap.append(head, vid, actRow);
  A.openModal(wrap);

  const startCam = async () => {
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: facing } },
      audio: false
    });
    if (closed) { stream.getTracks().forEach(t => t.stop()); return; }
    vid.srcObject = stream;
    vid.style.transform = facing === 'user' ? 'scaleX(-1)' : 'none';
    await vid.play().catch(() => {});
  };

  const cleanup = () => {
    closed = true;
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
  };
  closeB.onclick = () => { cleanup(); A.closeModal(); };

  flipB.onclick = async () => {
    facing = facing === 'user' ? 'environment' : 'user';
    try { await startCam(); } catch { A.toast('Kamera dəstəklənmir'); }
  };

  snapB.onclick = async () => {
    if (!vid.videoWidth) return;
    snapB.disabled = true;
    const cv = document.createElement('canvas');
    cv.width = vid.videoWidth;
    cv.height = vid.videoHeight;
    const ctx = cv.getContext('2d');
    if (facing === 'user') {
      ctx.translate(cv.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(vid, 0, 0);
    cv.toBlob(async blob => {
      cleanup();
      A.closeModal();
      if (blob) await sendImage(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
    }, 'image/jpeg', 0.85);
  };

  try { await startCam(); } catch {
    cleanup();
    A.closeModal();
    A.toast('Kameraya icazə verilmədi');
  }
}







function uploadToVaultWithControl(encBlob, tempId, onProg) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const state = pendingMedia.get(tempId);
    if (state) state.xhr = xhr;

    xhr.open('POST', `${MEDIA_BASE}/upload`);
    xhr.setRequestHeader('X-Upload-Token', UPLOAD_TOKEN);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    xhr.upload.onprogress = e => {
      if (state && state.cancelled) return;
      if (e.lengthComputable) {
        const pct = Math.min(100, Math.round((e.loaded / e.total) * 100));
        if (state) {
          state.progress = pct;
          setRingProgress(tempId, pct);
        }
        if (typeof onProg === 'function') onProg(pct);
      }
    };
    xhr.onload = () => {
      if (state && state.cancelled) return reject(new Error('CANCELLED'));
      const raw = (xhr.responseText || '').trim();
      if (xhr.status >= 200 && xhr.status < 300) {
        let data = null;
        try { data = JSON.parse(raw); }
        catch { return reject(new Error('BAD_JSON')); }
        if (!data || typeof data.url !== 'string' || !data.url) {
          return reject(new Error('NO_URL'));
        }
        resolve(data);
      } else {
        reject(new Error(`HTTP_${xhr.status}`));
      }
    };
    xhr.onerror = () => reject(new Error('NETWORK_OR_CORS_ERROR'));
    xhr.onabort = () => reject(new Error('CANCELLED'));
    xhr.ontimeout = () => reject(new Error('UPLOAD_TIMEOUT'));
    xhr.send(encBlob);
  });
}

function uploadToVault(encBlob, onProg) {
  return uploadToVaultWithControl(encBlob, null, onProg);
}

function appendTempMediaBubble(tempId, kind, localUrl, mime) {
  if (!ui || !ui.msgs) return;
  ui.msgs.querySelector('#emptynote')?.remove();

  const b = h('div', 'msg out first new');
  b.id = 'm_temp_' + tempId;
  b.dataset.ts = String(Date.now());

  const box = h('div', 'tg-mbox is-uploading');
  if (kind === 'video') {
    const v = h('video');
    v.src = localUrl;
    v.muted = true;
    v.playsInline = true;
    v.preload = 'metadata';
    box.append(v);
  } else {
    const im = h('img');
    im.src = localUrl;
    im.alt = 'Foto';
    box.append(im);
  }

  const ring = createProgressRing(tempId, () => {
    const st = pendingMedia.get(tempId);
    if (st) {
      st.cancelled = true;
      try { st.xhr && st.xhr.abort(); } catch {}
      if (st.url && st.url.startsWith('blob:')) URL.revokeObjectURL(st.url);
      pendingMedia.delete(tempId);
    }
    b.remove();
  });
  box.append(ring);

  const meta = h('span', 'meta', hm(new Date()));
  const tk = h('span', 'tick p', '🕓');
  meta.append(tk);
  b.append(box, meta);

  ui.msgs.append(b);
  toBottom(true);
}

function removeTempMediaBubble(tempId) {
  const el = document.getElementById('m_temp_' + tempId);
  if (el) el.remove();
  const st = pendingMedia.get(tempId);
  if (st && st.url && st.url.startsWith('blob:')) {
    setTimeout(() => URL.revokeObjectURL(st.url), 4000);
  }
  pendingMedia.delete(tempId);
}

async function sendVideoFile(file) {
  if (!encRoom() || !room) return;
  if (curPeer && blocked.has(curPeer)) return;
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
    return A.toast(`Video maksimum ${MAX_VIDEO_MB} MB ola bilər`);
  }

  const rm = room;
  const rep = replyTo;
  const tempId = 'v_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const localUrl = URL.createObjectURL(file);
  const mime = file.type || 'video/mp4';

  pendingMedia.set(tempId, { url: localUrl, mime, progress: 0, xhr: null, cancelled: false, kind: 'video' });
  appendTempMediaBubble(tempId, 'video', localUrl, mime);
  if (replyTo === rep) setReply(null);

  try {
    const { encBlob, mk, miv } = await encryptBlobForVault(file);
    if (pendingMedia.get(tempId)?.cancelled) return;

    const up = await uploadToVaultWithControl(encBlob, tempId);
    if (pendingMedia.get(tempId)?.cancelled || rm !== room) {
      removeTempMediaBubble(tempId);
      return;
    }

    setRingProgress(tempId, 100);
    mediaUrlCache.set(`${up.url}|${mk}|${miv}`, localUrl);

    const base = { room: rm, uid, name: me.name, username: me.username, createdAt: serverTimestamp() };
    const enc = await seal({
      type: 'video',
      url: up.url,
      mk,
      miv,
      mime,
      reply: rep
    });
    const prev = curPeer ? await E.encrypt(await roomKey(rm), { text: '🎬 Video' }, rm) : undefined;
    await commit({ ...base, ...enc }, prev, 'video');
    removeTempMediaBubble(tempId);
  } catch (err) {
    removeTempMediaBubble(tempId);
    if (err && err.message !== 'CANCELLED') {
      console.error('sendVideoFile error:', err);
      A.toast('Video göndərilmədi');
    }
  }
}

async function sendImage(f) {
  if (!encRoom() || !room) return;
  if (curPeer && blocked.has(curPeer)) return;

  const rm = room;
  const rep = replyTo;
  const tempId = 'i_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const localUrl = URL.createObjectURL(f);

  pendingMedia.set(tempId, { url: localUrl, mime: f.type || 'image/jpeg', progress: 15, xhr: null, cancelled: false, kind: 'img' });
  appendTempMediaBubble(tempId, 'img', localUrl, f.type || 'image/jpeg');
  setRingProgress(tempId, 35);
  if (replyTo === rep) setReply(null);

  let url;
  try {
    url = await A.imgToData(f, 1280, 240000);
    if (pendingMedia.get(tempId)?.cancelled) return;
    setRingProgress(tempId, 75);
  } catch {
    removeTempMediaBubble(tempId);
    return A.toast('Şəkil işlənmədi');
  }

  try {
    const base = { room: rm, uid, name: me.name, username: me.username, createdAt: serverTimestamp() };
    const enc = await seal({ type: 'img', img: url, reply: rep });
    const prev = curPeer ? await E.encrypt(await roomKey(rm), { text: '📷 Foto' }, rm) : undefined;
    setRingProgress(tempId, 100);
    await commit({ ...base, ...enc }, prev, 'image');
    removeTempMediaBubble(tempId);
  } catch (err) {
    removeTempMediaBubble(tempId);
    sendErr(err);
  }
}







async function sendDocFile(file) {
  if (!encRoom() || !room) return;
  if (curPeer && blocked.has(curPeer)) return A.toast('Bu istifadəçini blokladınız');
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    return A.toast(`Fayl maksimum ${MAX_FILE_MB} MB ola bilər`);
  }
  const rm = room, rep = replyTo;
  try {
    A.toast('🔒 Fayl şifrələnir...');
    const { encBlob, mk, miv } = await encryptBlobForVault(file);
    let lastPct = -1;
    const up = await uploadToVault(encBlob, pct => {
      if (pct !== lastPct && (pct % 25 === 0 || pct === 100)) {
        lastPct = pct;
        A.toast(`⬆️ Yüklənir: ${pct}%`);
      }
    });
    if (rm !== room) return;
    const base = { room: rm, uid, name: me.name, username: me.username, createdAt: serverTimestamp() };
    const enc = await seal({
      type: 'doc',
      url: up.url,
      mk,
      miv,
      fileName: file.name || 'document',
      fileSize: file.size || 0,
      mime: file.type || 'application/octet-stream',
      reply: rep
    });
    const prev = curPeer ? await E.encrypt(await roomKey(rm), { text: '📄 ' + (file.name || 'Sənəd') }, rm) : undefined;
    if (replyTo === rep) setReply(null);
    await commit({ ...base, ...enc }, prev, 'doc');
    A.toast('✅ Fayl göndərildi');
  } catch (err) {
    console.error('sendDocFile error:', err);
    A.toast('❌ Fayl xətası: ' + (err && err.message ? err.message : 'naməlum'));
  }
}

async function sendMusicFile(file) {
  if (!encRoom() || !room) return;
  if (curPeer && blocked.has(curPeer)) return A.toast('Bu istifadəçini blokladınız');
  if (!file.type.startsWith('audio/')) return A.toast(A.t('audioFileRequired'));
  if (file.size > MAX_FILE_MB * 1024 * 1024) return A.toast(A.t('audioTooLarge') + ` (${MAX_FILE_MB} MB)`);

  const rm = room, rep = replyTo;
  try {
    A.toast('🔒 Audio şifrələnir...');
    const { encBlob, mk, miv } = await encryptBlobForVault(file);
    let lastPct = -1;
    const up = await uploadToVault(encBlob, pct => {
      if (pct !== lastPct && (pct % 25 === 0 || pct === 100)) {
        lastPct = pct;
        A.toast(`⬆️ Yüklənir: ${pct}%`);
      }
    });
    if (rm !== room) return;
    const fileName = file.name || 'audio';
    const base = { room: rm, uid, name: me.name, username: me.username, createdAt: serverTimestamp() };
    const encrypted = await seal({
      type: 'music',
      url: up.url,
      mk,
      miv,
      fileName,
      fileSize: file.size || 0,
      mime: file.type || 'audio/mpeg',
      reply: rep
    });
    const prev = curPeer ? await E.encrypt(await roomKey(rm), { text: '🎵 ' + fileName }, rm) : undefined;
    if (replyTo === rep) setReply(null);
    await commit({ ...base, ...encrypted }, prev, 'music');
    A.toast('✅ Audio göndərildi');
  } catch (error) {
    console.error('sendMusicFile error:', error);
    A.toast(A.t('audioSendFailed') + error.message);
  }
}

let A, auth, db, uid, me, h, users, ui = null;
let room = null, curPeer = null, curGroup = null, tab = 'all', unsubMsg, unsubT, unsubR, lim = 50, older = false, first = true, lastSend = 0, wd, rtm, dtok = 0;
let dialogRaw = {}, previews = {}, unread = {}, seen = {}, lastRead = {}, online = {}, typingMap = {}, peerReadAt = 0, blocked = new Set(), following = new Set(), gprev = {};
let replyTo = null, newCount = 0, ctx = {}, typingTimer, lastTypeWrite = 0, myKey = null, keyCache = {}, plain = new Map(), baseSub = '', infoUser = null, curAudio = null;
let pinned = [], archived = [], showArchive = false, curSaved = false, reactMap = new Map(), unsubRx = null, savedK = null;
let muted = new Set(), cleared = {}, sel = new Set(), msgInfo = new Map(), hits = [], hitI = -1;
let keyRes, keyReady = new Promise(r => { keyRes = r; });
let recorder = null, recStream = null, recChunks = [], recT0 = 0, recTick = null, recCancel = false, mascotOff = null;
const checklistUnsubs = new Map();

const dmId = p => 'dm_' + [uid, p].sort().join('_');
const nameOf = u => u ? (u.name || '') + (u.verified ? ' ✔' : '') : '';
const saveRead = () => { try { localStorage.setItem('lr_' + uid, JSON.stringify(lastRead)); } catch {} };
function setTitle() { const n = Object.entries(unread).filter(([k, v]) => v && !muted.has(k)).length; document.title = (n ? '(' + n + ') ' : '') + 'DeLoY Messenger'; A.setBadge(n); }
function markRead(id) { lastRead[id] = Date.now(); unread[id] = false; saveRead(); setTitle(); }
function linkify(p, text) {
  const re = /https?:\/\/[^\s<]+/g; let i = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > i) p.append(text.slice(i, m.index));
    const a = h('a', null, m[0]); a.href = m[0]; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; p.append(a); i = m.index + m[0].length;
  }
  if (i < text.length) p.append(text.slice(i));
}
const contacts = () => [...new Set([...Object.keys(dialogRaw), ...following])].filter(x => x !== uid && !blocked.has(x));

// ---------- start (once, after sign-in) ----------
export function init(api) {
  A = api; ({ auth, db, uid, me, h, users } = api);
  injectTelegramMediaStyles();
  injectAttachmentStyles();
  try { lastRead = JSON.parse(localStorage.getItem('lr_' + uid)) || {}; muted = new Set(JSON.parse(localStorage.getItem('mute_' + uid) || '[]')); cleared = JSON.parse(localStorage.getItem('clr_' + uid) || '{}'); } catch {}
  document.addEventListener('click', () => { closeMsgMenu(); if (ui) ui.hm.classList.add('hidden'); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && ui) { clearSel(); closeMsgMenu(); ui.hm.classList.add('hidden'); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && room) { markRead(room); if (curPeer) writeRead(); } });
  addEventListener('pagehide', stopTyping);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  G.init({ db, uid, me, h, ico: A.ico, avatar: A.avatar, toast: A.toast, loadUser: A.loadUser, pick: A.pick, squareAvatar: A.squareAvatar, t: A.t, myKey: () => myKey, contacts, openDm: id => { location.hash = '#/chat/' + dmId(id); } });
  initKeys(); startPrefs(); startSaved(); startRoomPreviews(); startDialogs(); startPresence(); startBlocks(); startFollows(); G.listen(onGroups);
  initCalls({ auth, db, uid, h, toast: A.toast, avatar: A.avatar, loadUser: A.loadUser, ico: A.ico, getKey: async p => { await A.loadUser(p); return roomKey(dmId(p)); }, onEnd: logCall });
}
export const mounted = () => !!ui && document.body.contains(ui.root);

function startRoomPreviews() {
  ROOMS.forEach(r => onSnapshot(query(collection(db, 'messages'), where('room', '==', r.id), orderBy('createdAt', 'desc'), limit(1)), s => {
    const d = s.docs[0], p0 = d ? d.data({ serverTimestamps: 'estimate' }) : null, p = p0 && p0.uid ? p0 : null;
    previews[r.id] = p; bump(r.id, p); renderList();
  }, () => {}));
}
function bump(id, p) {
  const t = p ? dt(p.createdAt).getTime() : 0, fresh = p && p.uid !== uid && t > (lastRead[id] || 0);
  if (id === room && !document.hidden) markRead(id); else { if (fresh && seen[id] && !unread[id] && !muted.has(id)) A.beep(); unread[id] = !!fresh; setTitle(); }
  seen[id] = true;
}
function startDialogs() {
  onSnapshot(query(collection(db, 'dialogs'), where('owner', '==', uid)), s => {
    dialogRaw = {}; s.forEach(d => { const x = d.data({ serverTimestamps: 'estimate' }); dialogRaw[x.peer] = { at: dt(x.at).getTime(), from: x.from, iv: x.iv, ct: x.ct }; });
    buildDialogs();
  }, () => {});
}
async function buildDialogs() {
  const tok = ++dtok, ids = Object.keys(dialogRaw);
  await Promise.all(ids.map(p => A.loadUser(p)));
  for (const p of ids) {
    const x = dialogRaw[p]; x.text = '🔒 Şifrələnmiş mesaj';
    if (myKey && users[p] && users[p].pub) { try { x.text = (await E.decrypt(await roomKey(dmId(p)), x, dmId(p))).text; } catch {} }
  }
  if (tok !== dtok) return;
  ids.forEach(p => {
    const id = dmId(p), x = dialogRaw[p], fresh = x.from !== uid && x.at > (lastRead[id] || 0);
    if (id === room && !document.hidden) { if (fresh) markRead(id); } else { if (fresh && seen[id] && !unread[id] && !muted.has(id)) A.beep(); unread[id] = fresh; }
    seen[id] = true;
  });
  setTitle(); renderList();
}
function startFollows() { onSnapshot(query(collection(db, 'follows'), where('follower', '==', uid)), s => { following = new Set(s.docs.map(d => d.data().target)); }, () => {}); }
function startPresence() {
  const beat = () => { if (!document.hidden && me.showOnline !== false) setDoc(doc(db, 'presence', uid), { at: serverTimestamp() }).catch(() => {}); };
  const poll = async () => {
    try {
      const s = await getDocs(query(collection(db, 'presence'), where('at', '>', Timestamp.fromMillis(Date.now() - 100000))));
      online = {}; s.forEach(d => online[d.id] = 1); online[uid] = 1;
      if (ui) ui.onl.textContent = Object.keys(online).length + ' onlayn';
      renderList(); statusLine();
    } catch {}
  };
  beat(); setTimeout(poll, 1200);
  setInterval(() => { beat(); poll(); }, 45000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { beat(); poll(); } });
  setInterval(statusLine, 1500);
}
function startBlocks() { onSnapshot(query(collection(db, 'blocks'), where('owner', '==', uid)), s => { blocked = new Set(s.docs.map(d => d.data().target)); updateComposer(); fillInfo(); }, () => {}); }

// ---------- groups ----------
function onGroups(groups) {
  Object.values(groups).forEach(g => {
    const id = 'grp_' + g.id; if (gprev[id]) return;
    gprev[id] = onSnapshot(query(collection(db, 'messages'), where('room', '==', id), orderBy('createdAt', 'desc'), limit(1)), async s => {
      const d = s.docs[0]; if (!d) { previews[id] = null; return renderList(); }
      const m = d.data({ serverTimestamps: 'estimate' }); let text = '🔒 Şifrələnmiş mesaj';
      await keyReady;
      try { const pl = await E.decrypt(await G.keyFor(g.id, m.kv || 1), m, id); text = payloadPreview(pl); } catch {}
      previews[id] = { uid: m.uid, name: m.name, text, createdAt: m.createdAt }; bump(id, previews[id]); renderList();
    }, () => {});
  });
  Object.keys(gprev).forEach(id => { if (!groups[id.slice(4)]) { gprev[id](); delete gprev[id]; delete previews[id]; } });
  if (curGroup) {
    const g = groups[curGroup];
    if (!g) { A.toast('Bu qrupdan çıxarılmısınız'); closeRoom(); location.replace('#/chat'); } else if (ui) { ui.title.textContent = g.name; baseSub = g.members.length + ' ' + A.t('member'); statusLine(); A.avatar(ui.hav, g.name, g.photoURL); fillInfo(); }
  }
  renderList(); G.rotateIfNeeded();
}

// ---------- layout ----------
export function view(arg) {
  const root = h('div', 'chat'), cl = h('aside', 'cl'), cv = h('section', 'cv');
  const top = h('div', 'clh'), onl = h('span', 'onl'); top.append(h('b', null, A.t('chatTitle')), h('span', 'grow'), onl);
  const sbx = h('div', 'sbx'), search = h('input'); search.placeholder = A.t('chatSearch'); search.oninput = renderList; sbx.append(search);
  const tabs = h('div', 'ctabs');
  [['all', A.t('chatAll')], ['dm', A.t('chatPrivate')], ['groups', A.t('chatGroups')]].forEach(([k, label]) => { const b = h('button', k === tab ? 'on' : '', label); b.onclick = () => { tab = k; [...tabs.children].forEach(x => x.classList.toggle('on', x === b)); renderList(); }; tabs.append(b); });
  const list = h('div', 'clist'), fab = h('button', 'fabc'); fab.append(A.ico('plus')); fab.title = A.t('newChat'); fab.setAttribute('aria-label', A.t('newChat')); fab.onclick = () => G.openSheet(cl);
  cl.append(top, sbx, tabs, list, fab);

  const ph = h('div', 'cph'), bg = h('div', 'cphbg'), mbox = h('div', 'mascot'), card = h('div', 'cphc');
  bg.append(h('i'), h('i'), h('i')); card.append(mbox, h('b', null, 'DeLoY Messenger'), h('span', null, A.t('chooseChat')), h('small', null, A.t('encryptedInfo'))); ph.append(bg, card);

  const pane = h('div', 'cpane hidden'), head = h('div', 'ch'), back = h('button', 'icb back'), hav = h('div', 'av sm'), hbox = h('div', 'grow hb'), title = h('b'), sub = h('div', 's');
  back.append(A.ico('back')); back.setAttribute('aria-label', A.t('back')); back.onclick = () => { location.hash = '#/chat'; };
  hbox.append(title, sub); hbox.onclick = hav.onclick = () => { if (curPeer) showInfo(curPeer); else if (curGroup) showGroupInfo(); };
  const cA = h('button', 'icb dmonly'), cV = h('button', 'icb dmonly'), ib = h('button', 'icb');
  cA.append(A.ico('phone')); cV.append(A.ico('video')); ib.append(A.ico('more')); cA.title = A.t('voiceCall'); cV.title = A.t('videoCall'); ib.title = A.t('chatInfo');
  cA.onclick = () => curPeer && users[curPeer] && startCall(users[curPeer], false); cV.onclick = () => curPeer && users[curPeer] && startCall(users[curPeer], true); ib.onclick = e => { e.stopPropagation(); toggleHMenu(); };
  head.append(back, hav, hbox, cA, cV, ib);

  const hm = h('div', 'hmenu hidden'); hm.onclick = e => e.stopPropagation();
  const selbar = h('div', 'selbar hidden'), sx = h('button', 'icb'), scnt = h('b'), srep = h('button', 'icb'), scpy = h('button', 'icb'), sdel = h('button', 'icb'), smore = h('button', 'icb', '🚩');
  sx.append(A.ico('x')); srep.append(A.ico('reply')); scpy.append(A.ico('copy')); sdel.append(A.ico('trash'));
  sx.onclick = clearSel; srep.onclick = selReply; scpy.onclick = selCopy; sdel.onclick = selDelete; smore.onclick = selReport;
  selbar.append(sx, scnt, h('span', 'grow'), srep, scpy, sdel, smore);
  const csr = h('div', 'csearch hidden'), csi = h('input'), csc = h('span', 's'), cup = h('button', 'icb'), cdn = h('button', 'icb'), cx = h('button', 'icb');
  csi.placeholder = A.t('searchInChat'); cup.append(A.ico('down')); cup.style.transform = 'rotate(180deg)'; cdn.append(A.ico('down')); cx.append(A.ico('x'));
  csi.oninput = () => runSearch(csi.value); cup.onclick = () => stepSearch(-1); cdn.onclick = () => stepSearch(1); cx.onclick = closeSearch;
  csi.onkeydown = e => { if (e.key === 'Enter') stepSearch(e.shiftKey ? -1 : 1); if (e.key === 'Escape') closeSearch(); };
  csr.append(csi, csc, cup, cdn, cx);
  const kw = h('div', 'keywarn hidden'), kwt = h('span', 'grow'), kwv = h('button', 'go ghost', 'Yoxla'), kwx = h('button', 'icb'); kwx.append(A.ico('x')); kw.append(kwt, kwv, kwx);
  const msgs = h('div', 'msgs'), down = h('button', 'down'), newc = h('i', 'hidden'); down.append(A.ico('down'), newc); down.onclick = () => { newCount = 0; toBottom(true); };
  msgs.onscroll = () => { if (atBottom()) newCount = 0; updateDown(); };
  const rbar = h('div', 'rbar hidden'), rq = h('div', 'quote'), rn = h('b'), rt = h('span'), rx = h('button', 'icb'); const rth = h('img', 'qth hidden'); rq.append(h('div', 'qtx'), rth); rq.firstChild.append(rn, rt); rx.append(A.ico('x')); rx.onclick = () => setReply(null); rbar.append(rq, rx);
  const emo = h('div', 'emo hidden');

  const form = h('form', 'comp'), eb = h('button', 'icb'), inp = h('textarea'), send = h('button', 'sendb'), mic = h('button', 'sendb mic');
  emo.append(EM.picker(ch => { const s = inp.selectionStart; inp.setRangeText(ch, s, inp.selectionEnd, 'end'); inp.oninput(); if (!touch) inp.focus(); }));
  eb.type = 'button'; eb.append(A.ico('smile')); eb.onclick = () => emo.classList.toggle('hidden');
  inp.rows = 1; inp.maxLength = 1000; inp.placeholder = touch ? A.t('messagePlaceholder') : A.t('messagePlaceholderDesktop');
  send.append(A.ico('send')); send.setAttribute('aria-label', A.t('send')); mic.type = 'button'; mic.append(A.ico('mic')); mic.setAttribute('aria-label', A.t('voiceMessage')); mic.onclick = startRec;
  inp.oninput = () => { inp.style.height = '42px'; inp.style.height = Math.min(inp.scrollHeight, 120) + 'px'; inp.value.trim() ? typed() : stopTyping(); swapSend(); };
  inp.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !touch) { e.preventDefault(); form.requestSubmit(); } };

  // Вставка картинки из буфера обмена (Ctrl+V)
  inp.onpaste = async e => {
    if (!encRoom() || !room) return;
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const it of items) {
      if (it.type && it.type.startsWith('image/')) {
        e.preventDefault();
        const f = it.getAsFile();
        if (f) await sendImage(f);
        break;
      }
    }
  };

  // Drag & Drop файлов в окно чата
  pane.ondragover = e => { if (encRoom()) e.preventDefault(); };
  pane.ondrop = async e => {
    if (!encRoom() || !room) return;
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files || []);
    for (const f of files) {
      if (f.type.startsWith('image/')) await sendImage(f);
      else if (f.type.startsWith('video/')) await sendVideoFile(f);
      else await sendDocFile(f);
    }
  };

  const att = h('button', 'icb');
  att.type = 'button';
  att.append(A.ico('clip'));
  att.setAttribute('aria-label', A.t('photoSend'));
  att.onclick = e => { e.stopPropagation(); openMediaPicker(att); };

  form.onsubmit = sendText;
  form.append(eb, inp, att, send, mic);

  const recbar = h('div', 'recbar hidden'), rdel = h('button', 'icb'), rdot = h('i', 'rdot'), rtm_ = h('span', 'rtm', '00:00'), rok = h('button', 'sendb');
  rdel.append(A.ico('trash')); rdel.setAttribute('aria-label', A.t('remove')); rdel.onclick = () => stopRec(false); rok.append(A.ico('send')); rok.setAttribute('aria-label', A.t('send')); rok.onclick = () => stopRec(true);
  recbar.append(rdel, rdot, rtm_, h('span', 'grow'), rok);
  const blk = h('div', 'blkbar hidden'), bb = h('button', 'go ghost', A.t('unblock')); blk.append(h('span', null, A.t('blockedByYou')), bb); bb.onclick = () => curPeer && toggleBlock(users[curPeer]);

  const info = h('div', 'info'), ipt = h('div', 'ptop'), ix = h('button', 'icb'), big = h('div', 'big'), iav = h('div', 'av pav'), inm = h('h3'), iun = h('div', 's'), ist = h('div', 's'), ibio = h('div', 'ibio'), ifp = h('div', 'ifp hidden'), ibtns = h('div', 'ibtns');
  ix.append(A.ico('x')); ix.onclick = closeInfo; ipt.append(ix, h('b', null, A.t('chatInfo'))); big.append(iav, inm, iun, ist, ibio, ifp); info.append(ipt, big, ibtns);
  pane.append(head, selbar, csr, kw, hm, msgs, down, rbar, emo, form, recbar, blk, info);
  swipeToReply(msgs);
  cv.append(ph, pane); root.append(cl, cv);
  ui = { rth, kw, kwt, kwv, kwx, hm, selbar, scnt, srep, scpy, sdel, smore, csr, csi, csc, att, root, cl, cv, ph, mbox, pane, list, search, tabs, onl, hav, title, sub, msgs, down, newc, rbar, rn, rt, emo, form, inp, send, mic, recbar, rtm: rtm_, blk, info, iav, inm, iun, ist, ibio, ifp, ibtns, cA, cV, ib };
  A.mount(root); renderList(); open(arg);
  import('./logo3d.js').then(m => { if (ui && ui.mbox === mbox) mascotOff = m.mountLogo3D(mbox, { calm: true }); }).catch(() => {});
}
export function leave() {
  stopTyping(); stopRec(false); stopChecklistListeners(); unsubMsg && unsubMsg(); unsubT && unsubT(); unsubR && unsubR(); unsubRx && unsubRx(); unsubMsg = unsubT = unsubR = unsubRx = null;
  if (curAudio) { curAudio.pause(); curAudio = null; } if (mascotOff) { mascotOff(); mascotOff = null; }
  room = null; curPeer = null; curGroup = null; ui = null; document.body.classList.remove('chatmode', 'convopen');
}
export function open(arg) {
  if (!ui) return;
  if (!arg) return closeRoom();
  if (arg[0] === '@') return startChatWith(arg.slice(1));
  if (arg.startsWith('dm_')) {
    const p = arg.split('_'); if (!p.includes(uid)) return A.toast('Bu söhbət sizə aid deyil');
    const pid = p[1] === uid ? p[2] : p[1];
    return A.loadUser(pid).then(u => { if (!u) return A.toast(A.t('userNotFound')); openRoom({ id: arg, uid: pid, title: nameOf(u), url: u.photoURL, sub: '@' + u.username }); });
  }
  if (arg === 'sav_' + uid) return openRoom({ id: arg, saved: true, title: A.t('saved'), icon: '🔖', sub: A.t('savedDesc') });
  if (arg.startsWith('grp_')) {
    const g = G.all()[arg.slice(4)];
    if (g) return openRoom({ id: arg, group: g.id, title: g.name, url: g.photoURL, sub: g.members.length + ' ' + A.t('member') });
    const t = setTimeout(() => { A.toast('Qrup tapılmadı'); location.replace('#/chat'); }, 4000), w = setInterval(() => { const g2 = G.all()[arg.slice(4)]; if (g2) { clearTimeout(t); clearInterval(w); open(arg); } }, 250);
    return;
  }
  const r = ROOMS.find(x => x.id === arg); if (r) return openRoom({ ...r });
  A.toast('Bu söhbət tapılmadı'); location.replace('#/chat');
}
function closeRoom() {
  stopTyping(); stopRec(false); stopChecklistListeners(); unsubMsg && unsubMsg(); unsubT && unsubT(); unsubR && unsubR(); unsubMsg = unsubT = unsubR = null;
  room = null; curPeer = null; curGroup = null; curSaved = false; if (!ui) return;
  ui.root.classList.remove('open', 'isdm', 'isgrp'); ui.pane.classList.add('hidden'); ui.ph.classList.remove('hidden'); document.body.classList.remove('convopen'); renderList();
}

// ---------- chat list ----------
function buildItems() {
  const rooms = ROOMS.map(r => { const p = previews[r.id], title = A.t(r.titleKey), sub = A.t(r.subKey); return { kind: 'room', id: r.id, title, icon: r.icon, sub, last: p ? `${p.uid === uid ? A.t('you') : (p.name || '').split(' ')[0]}: ${p.text}` : sub, ts: p ? dt(p.createdAt).getTime() : 0 }; });
  const grps = Object.values(G.all()).map(g => { const id = 'grp_' + g.id, p = previews[id], members = g.members.length + ' ' + A.t('member'); return { kind: 'group', id, title: g.name, url: g.photoURL, sub: members, last: p ? `${p.uid === uid ? A.t('you') : (p.name || '').split(' ')[0]}: ${p.text}` : (g.desc || members), ts: p ? dt(p.createdAt).getTime() : dt(g.createdAt).getTime() }; });
  const dms = Object.entries(dialogRaw).map(([p, x]) => { const u = users[p] || {}; return { kind: 'dm', id: dmId(p), uid: p, title: nameOf(u) || '…', url: u.photoURL, sub: '@' + (u.username || ''), last: (x.from === uid ? A.t('you') + ': ' : '') + (x.text || '🔒'), ts: x.at }; });
  const sp = previews['sav_' + uid], saved = { kind: 'saved', id: 'sav_' + uid, title: A.t('saved'), icon: '🔖', sub: A.t('savedDesc'), last: sp ? sp.text : A.t('savedHint'), ts: sp ? dt(sp.createdAt).getTime() : 0 };
  const all = tab === 'groups' ? grps : tab === 'dm' ? dms : [...dms, ...grps, saved, ...rooms], arch = new Set(archived);
  const list = all.filter(i => showArchive ? arch.has(i.id) : !arch.has(i.id));
  const pi = id => pinned.indexOf(id);
  return list.sort((a, b) => (pi(a.id) < 0 ? 1e3 : pi(a.id)) - (pi(b.id) < 0 ? 1e3 : pi(b.id)) || b.ts - a.ts);
}
function renderList() {
  if (!ui) return;
  const q = ui.search.value.trim().toLowerCase().replace(/^@/, ''), frag = document.createDocumentFragment();
  if (!q && showArchive) { const back = h('div', 'item archrow'), a = h('div', 'av sm act'), b2 = h('div', 'body'); a.append(A.ico('back')); b2.append(h('div', 't', A.t('archived')), h('div', 's', A.t('archivedChats'))); back.append(a, b2); back.onclick = () => { showArchive = false; renderList(); }; frag.append(back); }
  if (!q && !showArchive && archived.length) { const r = h('div', 'item archrow'), a = h('div', 'av sm act'), b2 = h('div', 'body'); a.append(A.ico('archive')); b2.append(h('div', 't', A.t('archived')), h('div', 's', archived.length + ' ' + A.t('archivedChats'))); r.append(a, b2); r.onclick = () => { showArchive = true; renderList(); }; frag.append(r); }
  buildItems().filter(i => !q || (i.title + ' ' + (i.sub || '')).toLowerCase().includes(q)).forEach(i => {
    const row = h('div', 'item' + (i.id === room ? ' on' : '') + (unread[i.id] ? ' unread' : '')), a = h('div', 'av sm'), body = h('div', 'body'), r1 = h('div', 'row1'), tm = h('div', 'tm', i.ts ? fmt(i.ts) : '');
    A.avatar(a, i.title, i.url); if (i.icon) { a.style.background = 'var(--sf2)'; a.textContent = i.icon; }
    if (i.uid && online[i.uid]) a.classList.add('onl_');
    if (unread[i.id]) tm.append(h('span', muted.has(i.id) ? 'dot mutd' : 'dot'));
    if (muted.has(i.id)) tm.prepend(h('span', null, '🔕')); if (pinned.includes(i.id)) tm.prepend(h('span', 'pinic', '📌'));
    const t = h('div', 't', i.title); if (i.kind === 'group') t.prepend(h('span', 'gico', '👥'));
    const last = h('div', 's'); last.textContent = i.last; EM.emojify(last);
    r1.append(t, tm); body.append(r1, last); row.append(a, body);
    row.onclick = () => { location.hash = '#/chat/' + i.id; };
    row.oncontextmenu = e => { e.preventDefault(); listMenu(i, e.clientX, e.clientY); };
    let lp = null, fired = false; const stop = () => clearTimeout(lp);
    row.onpointerdown = e => { if (e.pointerType === 'mouse') return; fired = false; lp = setTimeout(() => { fired = true; if (navigator.vibrate) navigator.vibrate(12); const r = row.getBoundingClientRect(); listMenu(i, r.left + 40, r.bottom - 10); }, 450); };
    row.onpointerup = row.onpointercancel = row.onpointerleave = stop; row.addEventListener('click', e => { if (fired) { e.stopImmediatePropagation(); fired = false; } }, true);
    frag.append(row);
  });
  if (/^[a-z0-9_]{4,20}$/.test(q)) {
    const row = h('div', 'item'), a = h('div', 'av sm', '🔎'), body = h('div', 'body'); body.append(h('div', 't', '@' + q), h('div', 's', 'İstifadəçi adı ilə axtar və yaz'));
    row.append(a, body); row.onclick = () => { location.hash = '#/chat/@' + q; }; frag.append(row);
  }
  if (!frag.children.length) frag.append(h('div', 'empty', A.t('noChats')));
  ui.list.replaceChildren(frag);
}
function listMenu(i, x, y) {
  closeMsgMenu(); const m = h('div', 'pmw'), box = h('div', 'pmenu'), it = (ic, t, fn, cls) => { const b = h('button', cls || ''); b.type = 'button'; b.append(A.ico(ic), h('span', null, t)); b.onclick = e => { e.stopPropagation(); closeMsgMenu(); fn(); }; return b; };
  box.append(it('pin', pinned.includes(i.id) ? 'Sancağı götür' : 'Sancaqla', () => togglePin(i.id)), it('bellOff', muted.has(i.id) ? 'Bildirişləri aç' : 'Səssizə al', () => toggleMute(i.id)),
    it('archive', archived.includes(i.id) ? 'Arxivdən çıxar' : 'Arxivə at', () => toggleArchive(i.id)), ...(unread[i.id] ? [it('check', 'Oxunmuş say', () => { markRead(i.id); renderList(); })] : []));
  m.append(box); document.body.append(m); place(m, x, y);
}
async function togglePin(id) { if (pinned.includes(id)) pinned = pinned.filter(x => x !== id); else { if (pinned.length >= 5) return A.toast('Ən çox 5 söhbət sancaqlana bilər'); pinned = [...pinned, id]; } savePrefs(); renderList(); }
function toggleArchive(id) { if (archived.includes(id)) archived = archived.filter(x => x !== id); else { archived = [...archived, id]; pinned = pinned.filter(x => x !== id); if (id === room) location.hash = '#/chat'; } if (!archived.length) showArchive = false; savePrefs(); renderList(); A.toast(archived.includes(id) ? '🗄 Arxivə atıldı' : 'Arxivdən çıxarıldı'); }
function startPrefs() {
  onSnapshot(doc(db, 'prefs', uid), s => { const d = s.exists() ? s.data() : null; if (d) { pinned = d.pinned || []; archived = d.archived || []; muted = new Set(d.muted || []); } else if (muted.size) savePrefs(); setTitle(); renderList(); fillInfo(); }, () => {});
}
const savePrefs = () => setDoc(doc(db, 'prefs', uid), { pinned, archived, muted: [...muted] }, { merge: true }).catch(() => A.toast('Alınmadı'));
function startSaved() {
  onSnapshot(query(collection(db, 'messages'), where('room', '==', 'sav_' + uid), orderBy('createdAt', 'desc'), limit(1)), async s => {
    const d = s.docs[0]; if (!d) { previews['sav_' + uid] = null; return renderList(); } const m = d.data({ serverTimestamps: 'estimate' }); let text = '🔒 Şifrələnmiş mesaj';
    await keyReady; try { const pl = await E.decrypt(await savedKey(), m, 'sav_' + uid); text = payloadPreview(pl); } catch {}
    previews['sav_' + uid] = { uid, name: me.name, text, createdAt: m.createdAt }; renderList();
  }, () => {});
}
const savedKey = async () => savedK || (savedK = await E.dmKey(myKey, me.pub, uid, uid));
async function startChatWith(name) {
  name = (name || '').toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_]{4,20}$/.test(name)) { A.toast('İstifadəçi adı: 4–20 simvol, a-z, 0-9, _'); return location.replace('#/chat'); }
  try {
    const s = await getDoc(doc(db, 'usernames', name));
    if (!s.exists()) { A.toast('❌ Belə istifadəçi tapılmadı'); return location.replace('#/chat'); }
    const id = s.data().uid; if (id === uid) { A.toast('Bu sizsiniz 🙂'); return location.replace('#/chat'); }
    location.replace('#/chat/' + dmId(id));
  } catch { A.toast('Axtarış alınmadı'); location.replace('#/chat'); }
}

async function openRoom(i) {
  if (i.uid) await A.loadUser(i.uid);
  if (!ui) return;
  document.body.classList.add('convopen'); ui.root.classList.add('open'); ui.ph.classList.add('hidden'); ui.pane.classList.remove('hidden');
  if (room === i.id && unsubMsg) { renderList(); return; }
  closeSearch(); stopTyping(); stopRec(false); room = i.id; curPeer = i.uid || null; curGroup = i.group || null; curSaved = !!i.saved; lim = 50; baseSub = i.sub || ''; setReply(null); ui.emo.classList.add('hidden'); closeInfo();
  const pu = curPeer && users[curPeer]; if (pu) checkKey(pu);
  ui.title.textContent = pu ? nameOf(pu) : i.title; A.avatar(ui.hav, i.title, pu ? pu.photoURL : i.url);
  if (i.icon) { ui.hav.style.background = 'var(--sf2)'; ui.hav.textContent = i.icon; }
  ui.msgs.classList.toggle('grp', !curPeer); ui.root.classList.toggle('isdm', !!curPeer); ui.root.classList.toggle('isgrp', !!curGroup); updateComposer();
  markRead(room); renderList(); subscribe(); listenTyping(); listenReceipts(); statusLine();
  if (curPeer) writeRead();
  if (!touch) ui.inp.focus();
}
const encRoom = () => !!(curPeer || curGroup || curSaved);
function updateComposer() {
  if (!ui) return; const b = !!curPeer && blocked.has(curPeer);
  ui.form.classList.toggle('hidden', b); ui.blk.classList.toggle('hidden', !b); swapSend();
}
function swapSend() { if (!ui) return; ui.att.classList.toggle('hidden', !encRoom()); const voice = encRoom() && !ui.inp.value.trim(); ui.mic.classList.toggle('hidden', !voice); ui.send.classList.toggle('hidden', voice); }

// ---------- read receipts ----------
function writeRead() { clearTimeout(rtm); rtm = setTimeout(() => { if (curPeer && !document.hidden) setDoc(doc(db, 'reads', room + '__' + uid), { room, uid, at: serverTimestamp() }).catch(() => {}); }, 500); }
function listenReceipts() {
  unsubR && unsubR(); peerReadAt = 0; if (!curPeer) return;
  unsubR = onSnapshot(doc(db, 'reads', room + '__' + curPeer), s => {
    peerReadAt = s.exists() ? dt(s.data({ serverTimestamps: 'estimate' }).at).getTime() : 0;
    ui && ui.msgs.querySelectorAll('.msg.out').forEach(b => { const t = b.querySelector('.tick'); if (t && !t.classList.contains('p')) setTick(t, +b.dataset.ts); });
  }, () => {});
}
const setTick = (t, ts) => { const read = !!(curPeer && ts <= peerReadAt); t.textContent = read ? '✓✓' : '✓'; t.classList.toggle('read', read); };

// ---------- messages ----------
const atBottom = () => ui.msgs.scrollHeight - ui.msgs.scrollTop - ui.msgs.clientHeight < 120;
const toBottom = smooth => ui.msgs.scrollTo({ top: ui.msgs.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
function updateDown() { if (!ui) return; ui.down.classList.toggle('show', !atBottom()); ui.newc.classList.toggle('hidden', !newCount); ui.newc.textContent = newCount; }
const $m = id => ui && ui.msgs.querySelector('#m_' + CSS.escape(id));

function voiceEl(pl, seed) {
  const w = h('div', 'vm'), b = h('button', 'vp'), wave = h('div', 'wv'), t = h('span', 'vt', mmss(pl.dur || 0)), sp = h('button', 'vsp hidden', '1×'), bars = []; let au = null, rate = 1;
  let x = [...String(seed)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  for (let k = 0; k < 34; k++) { x = (x * 1664525 + 1013904223) >>> 0; const s = h('i'); s.style.height = (22 + (x % 78)) + '%'; wave.append(s); bars.push(s); }
  b.type = 'button'; sp.type = 'button'; b.append(A.ico('play')); w.append(b, wave, sp, t);
  const prog = f => bars.forEach((s, k) => s.classList.toggle('on', k / bars.length < f)), len = () => (au && isFinite(au.duration) && au.duration) || pl.dur || 1;
  wave.onclick = e => { e.stopPropagation(); if (!au || sel.size) return; const r = wave.getBoundingClientRect(); au.currentTime = ((e.clientX - r.left) / r.width) * len(); };
  sp.onclick = e => { e.stopPropagation(); rate = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; sp.textContent = rate + '×'; if (au) au.playbackRate = rate; };
  b.onclick = e => {
    e.stopPropagation(); if (sel.size) return;
    if (!au) {
      au = new Audio(URL.createObjectURL(new Blob([Uint8Array.from(atob(pl.a), ch => ch.charCodeAt(0))], { type: pl.mime || 'audio/webm' })));
      au.ontimeupdate = () => { prog(au.currentTime / len()); t.textContent = mmss(au.currentTime); };
      au.onended = () => { b.replaceChildren(A.ico('play')); prog(0); t.textContent = mmss(pl.dur || 0); sp.classList.add('hidden'); };
      au.onpause = () => b.replaceChildren(A.ico('play')); au.onplay = () => { b.replaceChildren(A.ico('pause')); sp.classList.remove('hidden'); };
    }
    if (au.paused) { if (curAudio && curAudio !== au) curAudio.pause(); curAudio = au; au.playbackRate = rate; au.play().catch(() => A.toast('Səs oxunmadı')); } else au.pause();
  };
  return w;
}



function videoEl(pl) {
  const box = h('div', 'tg-mbox');
  const v = h('video');
  v.controls = true;
  v.playsInline = true;
  v.preload = 'metadata';

  const cacheKey = `${pl.url}|${pl.mk}|${pl.miv}`;
  if (mediaUrlCache.has(cacheKey)) {
    v.src = mediaUrlCache.get(cacheKey);
    box.append(v);
    return box;
  }

  const ring = createProgressRing(pl.url, null);
  box.classList.add('is-uploading');
  box.append(v, ring);

  decryptVaultMedia(pl.url, pl.mk, pl.miv, pl.mime)
    .then(src => {
      v.src = src;
      box.classList.remove('is-uploading');
      ring.remove();
    })
    .catch(() => {
      box.classList.remove('is-uploading');
      ring.remove();
      box.textContent = A.t('mediaLoadFailed');
    });

  return box;
}

function stopChecklistListeners() {
  checklistUnsubs.forEach(unsub => unsub());
  checklistUnsubs.clear();
}

function imgEl(pl) {
  if (!/^data:image\/jpeg;base64,/.test(pl.img || '')) {
    const w = h('div', 'mimgw');
    w.textContent = A.t('mediaLoadFailed');
    return w;
  }
  const box = h('div', 'tg-mbox');
  const i = h('img');
  i.src = pl.img;
  i.alt = 'Foto';
  i.onclick = e => {
    if (sel.size) return;
    e.stopPropagation();
    lightbox(pl);
  };
  box.append(i);
  return box;
}





function docEl(pl) {
  const card = h('div', 'dly-doc-card');
  const ico = h('div', 'dly-doc-ico', '📄');
  const info = h('div', 'dly-doc-info');
  const name = h('div', 'dly-doc-name', pl.fileName || 'Sənəd');
  const meta = h('div', 'dly-doc-meta', (pl.fileSize ? fmtBytes(pl.fileSize) + ' · ' : '') + 'Yükləmək üçün toxun');
  info.append(name, meta);
  card.append(ico, info);

  card.onclick = async e => {
    e.stopPropagation();
    if (sel.size) return;
    meta.textContent = '🔒 Şifrə açılır...';
    try {
      const src = await decryptVaultMedia(pl.url, pl.mk, pl.miv, pl.mime);
      const a = document.createElement('a');
      a.href = src;
      a.download = pl.fileName || 'file';
      document.body.appendChild(a);
      a.click();
      a.remove();
      meta.textContent = (pl.fileSize ? fmtBytes(pl.fileSize) + ' · ' : '') + 'Hazırdır ✔';
    } catch {
      meta.textContent = '❌ Fayl açıla bilmədi';
    }
  };
  return card;
}

function musicEl(pl) {
  const card = h('div', 'dly-audio-card'), play = h('button', 'dly-audio-play', '▶'), body = h('div', 'dly-audio-body');
  const name = h('b', 'dly-audio-name', pl.fileName || 'Audio');
  const meta = h('span', 'dly-audio-meta', fmtBytes(pl.fileSize || 0));
  const audio = h('audio');
  audio.controls = true;
  audio.preload = 'none';
  audio.className = 'hidden';
  body.append(name, meta, audio);
  card.append(play, body);
  let loading = false;
  play.onclick = async e => {
    e.stopPropagation();
    if (loading) return;
    if (audio.src) {
      if (audio.paused) audio.play().catch(() => A.toast(A.t('audioPlaybackFailed')));
      else audio.pause();
      return;
    }
    loading = true;
    play.textContent = '…';
    try {
      audio.src = await decryptVaultMedia(pl.url, pl.mk, pl.miv, pl.mime);
      audio.classList.remove('hidden');
      await audio.play();
      play.textContent = 'Ⅱ';
      audio.onplay = () => { play.textContent = 'Ⅱ'; };
      audio.onpause = () => { play.textContent = '▶'; };
    } catch (error) {
      console.error('Unable to play encrypted audio', error);
      play.textContent = '▶';
      A.toast(A.t('audioPlaybackFailed'));
    } finally {
      loading = false;
    }
  };
  return card;
}

function checklistEl(pl, messageId, messageRoom) {
  const card = h('div', 'dly-checklist'), head = h('div', 'dly-attach-head');
  const title = h('b', null, pl.title || A.t('checklistTitle')), count = h('span', 'dly-checklist-count');
  const list = h('div', 'dly-checklist-items');
  head.append(title, count);
  card.append(head, list);
  const items = Array.isArray(pl.items) ? pl.items.slice(0, 20) : [];
  const draw = docs => {
    const checkedByItem = new Map();
    docs.forEach(d => {
      const data = d.data();
      const row = checkedByItem.get(data.item) || { count: 0, mine: false };
      row.count++;
      if (data.uid === uid) row.mine = true;
      checkedByItem.set(data.item, row);
    });
    const done = [...checkedByItem.values()].filter(x => x.count).length;
    count.textContent = `${done}/${items.length}`;
    list.replaceChildren(...items.map((item, index) => {
      const current = checkedByItem.get(index) || { count: 0, mine: false };
      const button = h('button', 'dly-check-item' + (current.mine ? ' checked' : ''));
      button.type = 'button';
      button.setAttribute('aria-pressed', String(current.mine));
      const mark = h('span', 'dly-check-mark', current.mine ? '✓' : '');
      const text = h('span', 'dly-check-text', item.text || '');
      button.append(mark, text);
      if (current.count > 1) button.append(h('small', 'dly-check-count', String(current.count)));
      button.onclick = async e => {
        e.stopPropagation();
        const tickId = `${messageId}__${uid}__${index}`;
        try {
          if (current.mine) await deleteDoc(doc(db, 'checklistTicks', tickId));
          else await setDoc(doc(db, 'checklistTicks', tickId), {
            room: messageRoom,
            mid: messageId,
            item: index,
            uid,
            at: serverTimestamp()
          });
        } catch (error) {
          A.toast('Siyahı yenilənmədi: ' + error.message);
        }
      };
      return button;
    }));
  };
  if (!checklistUnsubs.has(messageId)) {
    const ticks = query(
      collection(db, 'checklistTicks'),
      where('room', '==', messageRoom),
      where('mid', '==', messageId)
    );
    const unsub = onSnapshot(ticks, snap => draw(snap.docs), error => {
      console.error('Checklist updates could not be loaded', error);
      if (card.isConnected) count.textContent = '—';
    });
    checklistUnsubs.set(messageId, unsub);
  }
  return card;
}

function dateEl(pl) {
  const card = h('div', 'dly-date-card'), icon = h('span', 'dly-date-icon', '📅');
  const body = h('div', 'dly-date-body'), title = h('b', null, pl.title || 'Tarix');
  const date = new Date(pl.date);
  body.append(title, h('time', 'dly-date-time', Number.isNaN(date.getTime()) ? A.t('invalidDate') : date.toLocaleString(appLocale())));
  if (pl.note) body.append(h('p', 'dly-date-note', pl.note));
  card.append(icon, body);
  return card;
}

function articleEl(pl) {
  const card = h('a', 'dly-article-card');
  let url;
  try {
    url = new URL(pl.url);
    if (!['https:', 'http:'].includes(url.protocol)) return h('div', 'dly-article-card', A.t('invalidArticleLink'));
  } catch {
    return h('div', 'dly-article-card', A.t('invalidArticleLink'));
  }
  card.href = url.href;
  card.target = '_blank';
  card.rel = 'noopener noreferrer nofollow';
  card.append(h('span', 'dly-article-icon', '↗'), h('b', null, pl.title || url.hostname), h('span', 'dly-article-host', url.hostname));
  if (pl.summary) card.append(h('p', null, pl.summary));
  return card;
}


function downloadMedia(payload) {
  return (async () => {
    let src;
    let fileName;
    if (payload.type === 'img') {
      src = payload.img;
      fileName = 'photo.jpg';
    } else {
      src = await decryptVaultMedia(payload.url, payload.mk, payload.miv, payload.mime);
      fileName = payload.fileName || (payload.type === 'video' ? 'video.mp4' : payload.type === 'music' ? 'audio' : 'file');
    }
    const link = h('a');
    link.href = src;
    link.download = fileName;
    document.body.append(link);
    link.click();
    link.remove();
    A.toast('Fayl endirilməsi başladıldı');
  })().catch(error => {
    console.error('Media download failed', error);
    A.toast('Fayl endirilə bilmədi');
  });
}

async function copyPhoto(payload) {
  try {
    if (!navigator.clipboard || !window.ClipboardItem) throw new Error('Clipboard image is not supported');
    const image = new Image();
    image.src = payload.img;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d').drawImage(image, 0, 0);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Image conversion failed');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    A.toast('Foto kopyalandı');
  } catch (error) {
    console.error('Photo copy failed', error);
    A.toast('Foto kopyalana bilmədi');
  }
}

function lightbox(payload) {
  const o = h('div', 'lbox'), i = h('img'), tools = h('div', 'lbox-tools');
  let scale = 1;
  i.src = payload.img;
  i.alt = 'Foto';
  const button = (label, title, action) => {
    const b = h('button', null, label);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.onclick = e => { e.stopPropagation(); action(); };
    tools.append(b);
  };
  const close = () => { o.remove(); removeEventListener('keydown', onKey); };
  button('−', 'Kiçilt', () => { scale = Math.max(.5, scale - .25); i.style.transform = `scale(${scale})`; });
  button('+', 'Böyüt', () => { scale = Math.min(3, scale + .25); i.style.transform = `scale(${scale})`; });
  button('↓', 'Endir', () => downloadMedia(payload));
  button('×', 'Bağla', close);
  i.onclick = e => e.stopPropagation();
  o.append(i, tools);
  o.onclick = e => { if (e.target === o) close(); };
  const onKey = e => {
    if (e.key === 'Escape') close();
    if (e.key === '+' || e.key === '=') { scale = Math.min(3, scale + .25); i.style.transform = `scale(${scale})`; }
    if (e.key === '-') { scale = Math.max(.5, scale - .25); i.style.transform = `scale(${scale})`; }
  };
  addEventListener('keydown', onKey);
  document.body.append(o);
}
const build = (d, a) => { try { return build0(d, a); } catch (e) { console.error(e); return []; } };
function build0(d, anim) {
  const m = d.data({ serverTimestamps: 'estimate' }); if (!m.uid) return [];
  const pl = plain.get(d.id); if (pl) { m.text = pl.text; m.reply = pl.reply; }
  const t = dt(m.createdAt), ds = t.toDateString(), out = [];
  if (ds !== ctx.day) {
    ctx.day = ds; ctx.uid = null;
    const daysAgo = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5);
    let label = t.toLocaleDateString(appLocale());
    try { if (daysAgo === 0 || daysAgo === 1) label = new Intl.RelativeTimeFormat(appLocale(), { numeric: 'auto' }).format(-daysAgo, 'day'); }
    catch (e) { console.error('Unable to format chat date for interface language', e); }
    out.push(h('div', 'day', label));
  }
  const mine = m.uid === uid, isFirst = ctx.uid !== m.uid || t - ctx.t > 3e5; ctx.uid = m.uid; ctx.t = t;
  const b = h('div', 'msg ' + (mine ? 'out' : 'in') + (isFirst ? ' first' : '') + (anim ? ' new' : '')); b.id = 'm_' + d.id; b.dataset.ts = t.getTime();
  if (!mine && isFirst && !curPeer) {
    const w = h('div', 'who', m.name); w.style.color = colorOf(m.uid); w.onclick = e => { e.stopPropagation(); showInfo(m.uid); }; b.append(w);
    const a = h('div', 'av mav'); a.dataset.uid = m.uid; A.avatar(a, m.name, users[m.uid] && users[m.uid].photoURL); a.onclick = e => { e.stopPropagation(); showInfo(m.uid); }; b.append(a);
  }
  if (m.reply) {
    const q = h('div', 'quote' + (m.reply.id ? ' jump' : '')), tx = h('div', 'qtx'); tx.append(h('b', null, m.reply.name), h('span', null, m.reply.text)); q.append(tx);
    if (m.reply.thumb && /^data:image\/jpeg;base64,/.test(m.reply.thumb)) { const t = h('img', 'qth'); t.src = m.reply.thumb; t.alt = ''; q.append(t); }
    if (m.reply.id) q.onclick = e => { e.stopPropagation(); if (!sel.size) jumpTo(m.reply.id); }; b.append(q);
  }
  if (pl && pl.type === 'call') { out.push(callNote(pl, mine, t)); return out; }
  if (pl && pl.fwd) b.append(h('div', 'fwd', '↪ ' + pl.fwd + ' tərəfindən yönləndirilib'));
  let body;
  const isVoice = !!(pl && pl.type === 'voice');
  const isImg = !!(pl && pl.type === 'img');
  const isVideo = !!(pl && pl.type === 'video');
  const isDoc = !!(pl && pl.type === 'doc');
  const isMusic = !!(pl && pl.type === 'music');
  const isChecklist = !!(pl && pl.type === 'checklist');
  const isDate = !!(pl && pl.type === 'date');
  const isArticle = !!(pl && pl.type === 'article');
  const big = !isVoice && !isImg && !isVideo && !isDoc && !isMusic && !isChecklist && !isDate && !isArticle ? EM.onlyEmoji(m.text || '') : 0;

  if (isVoice) body = voiceEl(pl, d.id);
  else if (isImg) body = imgEl(pl);
  else if (isVideo) body = videoEl(pl);
  else if (isDoc) body = docEl(pl);
  else if (isMusic) body = musicEl(pl);
  else if (isChecklist) body = checklistEl(pl, d.id, m.room);
  else if (isDate) body = dateEl(pl);
  else if (isArticle) body = articleEl(pl);
  else { body = h('span'); linkify(body, m.text || ''); EM.emojify(body); if (big) { b.classList.add('bigemo'); body.querySelectorAll('img.emj').forEach(x => x.classList.add('xl')); } }

  const meta = h('span', 'meta', hm(t));
  if (mine) { const p = d.metadata.hasPendingWrites, tk = h('span', 'tick' + (p ? ' p' : ''), p ? '🕓' : ''); if (!p) setTick(tk, t.getTime()); meta.append(tk); }
  b.append(body, meta);
  const rrow = reactRow(d.id); if (rrow) b.append(rrow);
  const label = isVoice ? '🎤 Səsli mesaj' : isImg ? '📷 Foto' : isVideo ? '🎬 Video' : isDoc ? '📄 ' + (pl.fileName || 'Sənəd') : isMusic ? '🎵 ' + (pl.fileName || 'Audio') : isChecklist ? '☑️ ' + (pl.title || 'Yoxlama siyahısı') : isDate ? '📅 ' + (pl.title || 'Tarix') : isArticle ? '📰 ' + (pl.title || 'Məqalə') : (m.text || '').slice(0, 120);
  const mediaMessage = isVoice || isImg || isVideo || isDoc || isMusic || isChecklist || isDate || isArticle;
  msgInfo.set(d.id, { id: d.id, mine, text: mediaMessage ? '' : (m.text || ''), label, name: m.name, uid: m.uid, username: m.username, ref: d.ref, payload: pl && !pl.bad ? pl : { text: m.text || '' } });

  const chev = h('button', 'mchev'); chev.type = 'button'; chev.append(A.ico('down')); chev.setAttribute('aria-label', 'Menyu');
  chev.onclick = e => { e.stopPropagation(); const r = chev.getBoundingClientRect(); msgMenu(d.id, r.right, r.bottom, b); }; b.append(chev);
  b.oncontextmenu = e => { e.preventDefault(); msgMenu(d.id, e.clientX, e.clientY, b); };
  let lp = null, fired = false; const stop = () => clearTimeout(lp);
  b.onpointerdown = e => { if (e.pointerType === 'mouse') return; fired = false; lp = setTimeout(() => { fired = true; if (navigator.vibrate) navigator.vibrate(12); const r = b.getBoundingClientRect(); msgMenu(d.id, mine ? r.right : r.left, r.bottom, b); }, 430); };
  b.onpointerup = stop; b.onpointercancel = stop; b.onpointerleave = stop;
  b.onclick = e => { if (fired) { fired = false; return; } if (e.target.closest('a')) return; if (sel.size) toggleSel(d.id); };
  out.push(b); return out;
}
function skeleton() { ui.msgs.textContent = ''; for (let i = 0; i < 6; i++) { const s = h('div', 'sk' + (i % 3 ? '' : ' r')); s.style.width = 30 + (i * 17) % 40 + '%'; ui.msgs.append(s); } }
async function fillAvatars() {
  if (!ui) return; const els = [...ui.msgs.querySelectorAll('.mav')], ids = [...new Set(els.map(a => a.dataset.uid))];
  await Promise.all(ids.map(i => A.loadUser(i))); els.forEach(a => { const u = users[a.dataset.uid]; if (u) A.avatar(a, u.name, u.photoURL); });
}
function subscribe() {
  clearSel(); msgInfo.clear(); stopChecklistListeners(); listenReactions(); unsubMsg && unsubMsg(); first = true; newCount = 0; skeleton(); clearTimeout(wd);
  wd = setTimeout(() => { if (first && ui) { const b = h('button', 'more', 'Yenidən cəhd et'); b.onclick = subscribe; ui.msgs.textContent = ''; ui.msgs.append(h('div', 'day', 'Mesajlar yüklənmir. İnterneti və Firestore indeksini yoxlayın.'), b); } }, 12000);
  const q = query(collection(db, 'messages'), where('room', '==', room), orderBy('createdAt', 'desc'), limit(lim)), myRoom = room; let chain = Promise.resolve();
  const render = snap => {
    if (!ui) return; const box = ui.msgs, changes = snap.docChanges({ includeMetadataChanges: true });
    if (first || older || changes.some(c => c.type === 'removed')) {
      stopChecklistListeners();
      const prevH = box.scrollHeight, prevT = box.scrollTop, frag = document.createDocumentFragment(); ctx = {};
      const vis = snap.docs.filter(d => dt(d.data({ serverTimestamps: 'estimate' }).createdAt).getTime() > (cleared[room] || 0));
      frag.append(h('div', 'day lock' + (encRoom() ? '' : ' g'), curPeer ? A.t('encryptedPrivate') : curGroup ? A.t('encryptedGroup') : A.t('unencryptedRoom')));
      if (snap.size >= lim) { const b = h('button', 'more', 'Əvvəlki mesajlar'); b.onclick = () => { lim += 50; older = true; subscribe(); }; frag.append(b); }
      if (!vis.length) { const e = h('div', 'day', 'Hələ mesaj yoxdur. İlk yazan siz olun!'); e.id = 'emptynote'; frag.append(e); }
      vis.slice().reverse().forEach(d => frag.append(...build(d)));
      box.textContent = ''; box.append(frag);
      if (older) { box.scrollTop = box.scrollHeight - prevH + prevT; older = false; } else if (first) toBottom(false); else box.scrollTop = prevT;
      first = false; clearTimeout(wd); updateDown(); fillAvatars(); if (curPeer) writeRead();
      if (pendingJump) { const id = pendingJump; pendingJump = null; const el = $m(id); if (el) { el.scrollIntoView({ block: 'center' }); setTimeout(() => flash(el), 120); } else A.toast('Mesaj tapılmadı'); }
      return;
    }
    changes.forEach(c => {
      const d = c.doc;
      if (c.type === 'added' && !$m(d.id)) {
        const wasBottom = atBottom(), mine = d.data().uid === uid; box.querySelector('#emptynote')?.remove();
        box.append(...build(d, true)); fillAvatars();
        if (mine || wasBottom) toBottom(true); else { newCount++; updateDown(); }
        if (!mine && !d.metadata.hasPendingWrites) { if (document.hidden) { if (!muted.has(room)) A.beep(); } else if (curPeer) writeRead(); }
      } else if (c.type === 'modified') {
        const b = $m(d.id), t = b && b.querySelector('.tick');
        if (t) { if (d.metadata.hasPendingWrites) { t.textContent = '🕓'; t.className = 'tick p'; } else { b.dataset.ts = dt(d.data().createdAt).getTime(); t.className = 'tick'; setTick(t, +b.dataset.ts); } }
      }
    });
  };
  unsubMsg = onSnapshot(q, { includeMetadataChanges: true }, snap => {
    chain = chain.then(async () => { await decryptAll(snap.docs, myRoom); if (myRoom === room) render(snap); }).catch(console.error);
  }, err => { if (ui) { ui.msgs.textContent = ''; ui.msgs.append(h('div', 'day', 'Xəta: ' + err.message)); } });
}

// ---------- sending ----------
function setReply(r) {
  replyTo = r; if (!ui) return; ui.rbar.classList.toggle('hidden', !r);
  if (r) { ui.rn.textContent = r.name; ui.rt.textContent = r.text; const ok = r.thumb && /^data:image\/jpeg;base64,/.test(r.thumb); ui.rth.classList.toggle('hidden', !ok); if (ok) ui.rth.src = r.thumb; ui.inp.focus(); }
}
async function mkReply(i) {
  const r = { id: i.id, name: i.name, text: i.label }, img = i.payload && i.payload.type === 'img' ? i.payload.img : null;
  if (img && /^data:image\/jpeg;base64,/.test(img)) { try { r.thumb = await thumbOf(img); } catch {} }
  return r;
}
const quickReply = i => mkReply(i).then(setReply);
function thumbOf(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => { const s = 64, c = document.createElement('canvas'); c.width = c.height = s; const k = Math.max(s / im.width, s / im.height), w = im.width * k, h2 = im.height * k; c.getContext('2d').drawImage(im, (s - w) / 2, (s - h2) / 2, w, h2); res(c.toDataURL('image/jpeg', .62)); }; im.onerror = rej; im.src = src; });
}
let pendingJump = null;
function flash(el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1900); }
function jumpTo(id) {
  const el = $m(id); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => flash(el), 260); return; }
  if (pendingJump || lim >= 700) return A.toast('Mesaj tapılmadı'); pendingJump = id; lim += 150; older = true; subscribe();
}
async function commit(data, prev, kind = 'text') {
  const b = writeBatch(db); b.set(doc(collection(db, 'messages')), data);
  if (curPeer) {
    const dd = { at: serverTimestamp(), from: uid, ...prev };
    b.set(doc(collection(db, 'activity')), { from: uid, to: curPeer, type: kind, at: serverTimestamp() });
    b.set(doc(db, 'dialogs', uid + '__' + curPeer), { owner: uid, peer: curPeer, ...dd }); b.set(doc(db, 'dialogs', curPeer + '__' + uid), { owner: curPeer, peer: uid, ...dd });
  } else if (curGroup) b.set(doc(collection(db, 'activity')), { from: uid, to: room, type: kind, at: serverTimestamp() });
  await b.commit(); markRead(room);
}
const sendErr = err => A.toast(err.code === 'permission-denied' ? 'Göndərilə bilmədi (hesab təsdiqlənməyib, bloklanıb, qrupdan çıxarılmısınız və ya mesaj çox böyükdür).' : 'Göndərilmədi: ' + err.message);
async function seal(payload) {
  if (curGroup) { const g = G.all()[curGroup]; return { ...await E.encrypt(await G.keyFor(curGroup, g.keyVer), payload, room), kv: g.keyVer }; }
  if (curSaved) return E.encrypt(await savedKey(), payload, room);
  return E.encrypt(await roomKey(room), payload, room);
}
async function sendText(e) {
  e.preventDefault(); const inp = ui.inp, text = inp.value.trim(); if (!text || !room) return;
  if (isBad(text)) return A.toast('Mesajda qadağan olunmuş söz var. Nəzakətli olun 🙂');
  if (Date.now() - lastSend < 800) return A.toast('Çox tez yazırsınız 🙂');
  if (curPeer && blocked.has(curPeer)) return A.toast('Bu istifadəçini blokladınız');
  lastSend = Date.now(); inp.value = ''; inp.oninput(); ui.emo.classList.add('hidden');
  const base = { room, uid, name: me.name, username: me.username, createdAt: serverTimestamp() }; let data, enc;
  try { if (encRoom()) { enc = await seal({ text, reply: replyTo }); data = { ...base, ...enc }; } else data = { text, ...base, ...(replyTo ? { reply: replyTo } : {}) }; }
  catch (err) { inp.value = text; inp.oninput(); return A.toast('🔒 ' + err.message); }
  setReply(null); try { await commit(data, enc, 'text'); } catch (err) { sendErr(err); }
}

// ---------- voice messages ----------
async function startRec() {
  if (!encRoom() || recorder) return;
  if (!(navigator.mediaDevices && window.MediaRecorder)) return A.toast('Bu brauzer səs yazmağı dəstəkləmir (HTTPS lazımdır)');
  try { recStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { return A.toast('Mikrofona icazə verilmədi'); }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(x => MediaRecorder.isTypeSupported(x)) || '';
  recorder = new MediaRecorder(recStream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 24000 });
  recChunks = []; recCancel = false; const rm = room, rec = recorder;
  rec.ondataavailable = e => { if (e.data.size) recChunks.push(e.data); };
  rec.onstop = async () => {
    const dur = Math.round((Date.now() - recT0) / 1000), type = rec.mimeType || mime || 'audio/webm', chunks = recChunks, cancelled = recCancel; cleanupRec();
    if (cancelled || dur < 1 || rm !== room) return;
    try { await sendVoice(new Blob(chunks, { type }), dur, type); } catch (err) { sendErr(err); }
  };
  rec.start(); recT0 = Date.now(); ui.form.classList.add('hidden'); ui.recbar.classList.remove('hidden'); ui.rtm.textContent = '00:00';
  recTick = setInterval(() => { const s = Math.floor((Date.now() - recT0) / 1000); if (ui) ui.rtm.textContent = mmss(s); if (s >= MAX_VOICE) stopRec(true); }, 250);
}
function stopRec(send) { if (!recorder) return; recCancel = !send; clearInterval(recTick); try { recorder.state !== 'inactive' ? recorder.stop() : cleanupRec(); } catch { cleanupRec(); } }
function cleanupRec() { clearInterval(recTick); if (recStream) recStream.getTracks().forEach(t => t.stop()); recStream = null; recorder = null; if (ui) { ui.recbar.classList.add('hidden'); updateComposer(); } }
async function sendVoice(blob, dur, mime) {
  if (curPeer && blocked.has(curPeer)) return A.toast('Bu istifadəçini blokladınız');
  const a = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
  if (a.length > 450000) return A.toast('Səsli mesaj çox uzundur');
  const base = { room, uid, name: me.name, username: me.username, createdAt: serverTimestamp() }, enc = await seal({ type: 'voice', dur, mime, a, reply: replyTo });
  const prev = curPeer ? await E.encrypt(await roomKey(room), { text: '🎤 Səsli mesaj' }, room) : undefined;
  setReply(null); await commit({ ...base, ...enc }, prev, 'voice');
}

// ---------- end-to-end encryption ----------
async function initKeys() {
  if (!(window.crypto && crypto.subtle)) return A.toast('⚠️ Şifrələmə üçün sayt HTTPS (və ya localhost) ilə açılmalıdır');
  myKey = await E.loadKey(uid).catch(() => null);
  if (myKey) { keyRes(); buildDialogs(); if (curPeer || curGroup) subscribe(); return; }
  const s = await getDoc(doc(db, 'keys', uid));
  const pw = await A.ask(s.exists() ? '🔒 Şifrələmə açarını açmaq üçün şifrənizi daxil edin' : '🔒 Şifrələməni aktivləşdirmək üçün şifrənizi daxil edin', { input: true, type: 'password', ok: 'Aç' });
  if (!pw) return A.toast('Şəxsi söhbətləri oxumaq üçün açar lazımdır');
  try { if (s.exists()) myKey = (await E.openIdentity(pw, s.data())).privateKey; else await newIdentity(pw); await E.saveKey(uid, myKey); keyRes(); buildDialogs(); if (curPeer || curGroup) subscribe(); }
  catch {
    if (!await A.ask('Şifrə düzgün deyil. Köhnə şifrəni unutmusunuzsa yeni açar yaradıla bilər — amma köhnə şəxsi mesajlar oxunmayacaq. Davam edilsin?', { ok: 'Yeni açar yarat', danger: true })) return;
    const cur = await A.ask('Hazırkı hesab şifrəniz', { input: true, type: 'password' }); if (!cur) return;
    try { await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, cur)); await newIdentity(cur); await E.saveKey(uid, myKey); A.toast('✔️ Yeni açarlar yaradıldı'); keyRes(); buildDialogs(); if (curPeer || curGroup) subscribe(); }
    catch { A.toast('❌ Şifrə səhvdir'); }
  }
}
async function newIdentity(pw) { const id = await E.createIdentity(pw); await setDoc(doc(db, 'keys', uid), id.rec); await updateDoc(doc(db, 'users', uid), { pub: id.pub }); me.pub = id.pub; myKey = id.privateKey; }
const peerOf = (r = room) => r && r.startsWith('dm_') ? users[r.split('_').find(x => x !== 'dm' && x !== uid)] : null;
async function roomKey(r) {
  if (!(window.crypto && crypto.subtle)) throw new Error('Şifrələmə üçün HTTPS və ya localhost lazımdır');
  if (!myKey) throw new Error('Şifrələmə açarı açılmayıb');
  const p = peerOf(r); if (!p) throw new Error('İstifadəçi tapılmadı');
  if (!p.pub) throw new Error('Bu istifadəçi hələ şifrələməni aktivləşdirməyib');
  const c = keyCache[r]; if (c && c.pub === p.pub) return c.k;
  const k = await E.dmKey(myKey, p.pub, uid, p.uid); keyCache[r] = { pub: p.pub, k }; return k;
}
async function decryptAll(docs, r) {
  const isGrp = r.startsWith('grp_'), isSav = r.startsWith('sav_'); if (!isGrp && !isSav && !r.startsWith('dm_')) return;
  await Promise.race([keyReady, new Promise(res => setTimeout(res, 3000))]);
  let k = null;
  for (const d of docs) {
    const old = plain.get(d.id); if (old && !old.bad) continue;
    const m = d.data({ serverTimestamps: 'estimate' });
    if (!m.ct) { plain.set(d.id, { text: m.text || '', reply: m.reply }); continue; }
    try { const key = isGrp ? await G.keyFor(r.slice(4), m.kv || 1) : isSav ? await savedKey() : (k = k || await roomKey(r)); plain.set(d.id, await E.decrypt(key, m, r)); } catch { plain.set(d.id, { text: '🔒 Mesaj açıla bilmədi', bad: true }); }
  }
}

// ---------- menus & actions ----------
const sheetHost = () => matchMedia('(max-width:899px)').matches ? document.body : ui.cl;
function newGroup(pre) { G.openSheet(sheetHost(), { preselect: pre }); }
async function leaveGroup() { const g = G.all()[curGroup]; if (g && await A.ask('Qrupdan çıxılsın? Yeni mesajları oxuya bilməyəcəksiniz.', { ok: 'Çıx', danger: true })) G.leave(g.id).then(() => { closeInfo(); location.hash = '#/chat'; }).catch(() => A.toast('Alınmadı')); }
function toggleHMenu() {
  const m = ui.hm; if (!m.classList.contains('hidden')) return m.classList.add('hidden'); closeMsgMenu();
  const it = (t, fn, cls) => { const b = h('button', cls || '', t); b.type = 'button'; b.onclick = () => { m.classList.add('hidden'); fn(); }; return b; }, items = [];
  if (curPeer) items.push(it('👤 Kontaktı göstər', () => showInfo(curPeer)));
  if (curGroup) items.push(it('👥 Qrup məlumatı', showGroupInfo));
  items.push(it('🔍 Axtar', openSearch), it(muted.has(room) ? '🔔 Bildirişləri aç' : '🔕 Bildirişləri səssizə al', () => toggleMute(room)));
  if (curPeer) items.push(it('👥 Yeni qrup', () => newGroup([curPeer])));
  items.push(it('🧹 Söhbəti təmizlə', clearChat));
  if (curPeer && users[curPeer]) { const u = users[curPeer]; items.push(it(blocked.has(curPeer) ? '✅ Blokdan çıxar' : '🚫 Blokla', () => toggleBlock(u), 'red'), it('🚩 Şikayət et', () => A.report('user', u.uid, u, ''), 'red')); }
  if (curGroup) items.push(it('🚪 Qrupdan çıx', leaveGroup, 'red'));
  m.replaceChildren(...items); m.classList.remove('hidden');
}
const closeMsgMenu = () => { document.querySelectorAll('.pmw,.pback,.wa-att-wrap').forEach(x => x.remove()); document.querySelectorAll('.msg.menuon').forEach(x => x.classList.remove('menuon')); };
function place(m, x, y) { const r = m.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px'; m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px'; }

function msgMenu(id, x, y, anchor) {
  closeMsgMenu(); if (ui) ui.hm.classList.add('hidden'); const i = msgInfo.get(id); if (!i) return;
  const back = h('div', 'pback'); back.onclick = closeMsgMenu; document.body.append(back); if (anchor) anchor.classList.add('menuon');
  const w = h('div', 'pmw'), mine = (reactMap.get(id) || []).find(r => r.uid === uid), box = h('div', 'pmenu'); let bar;
  const pick = ch => { closeMsgMenu(); react(id, ch); };
  const more = () => { const pk = EM.picker(ch => { closeMsgMenu(); react(id, ch); }); pk.classList.add('inmenu'); w.replaceChildren(pk); place(w, x, y); };
  bar = EM.reactionBar(pick, mine && mine.e, more);
  const it = (ic, t, fn, cls) => { const b = h('button', cls || ''); b.type = 'button'; b.append(A.ico(ic), h('span', null, t)); b.onclick = e => { e.stopPropagation(); closeMsgMenu(); fn(); }; return b; };
  box.append(it('reply', 'Cavab ver', () => quickReply(i)));
  if (i.text) box.append(it('copy', 'Kopyala', () => navigator.clipboard && navigator.clipboard.writeText(i.text).then(() => A.toast('Kopyalandı'))));
  if (i.payload.type === 'img') box.append(it('copy', 'Fotonu kopyala', () => copyPhoto(i.payload)));
  if (['img', 'video', 'music', 'doc'].includes(i.payload.type)) box.append(it('down', 'Endir', () => downloadMedia(i.payload)));
  box.append(it('fwd', 'Yönləndir', () => forwardDialog([i])), it('bookmark', 'Saxlanmışlara əlavə et', () => forwardTo(['sav_' + uid], [i]).then(() => A.toast('🔖 Saxlanıldı')).catch(() => A.toast('Alınmadı'))), it('check', 'Seç', () => toggleSel(id)));
  if (!i.mine) box.append(it('flag', 'Şikayət et', () => A.report('message', i.id, { uid: i.uid, name: i.name, username: i.username }, i.text || i.label), 'red'));
  if (i.mine || me.role === 'admin') box.append(it('trash', 'Sil', async () => { if (await A.ask('Mesaj silinsin?', { ok: 'Sil', danger: true })) deleteDoc(i.ref).catch(() => A.toast('Silmək mümkün olmadı')); }, 'red'));
  w.append(bar, box); document.body.append(w); place(w, x, y + 6);
  const r = w.getBoundingClientRect(); if (y + 6 + r.height > innerHeight - 8 && anchor) { const ar = anchor.getBoundingClientRect(); place(w, x, ar.top - r.height - 8); }
}

function reactRow(id) {
  const list = reactMap.get(id); if (!list || !list.length) return null; const g = new Map();
  list.forEach(r => { const k = g.get(r.e) || { n: 0, mine: false }; k.n++; if (r.uid === uid) k.mine = true; g.set(r.e, k); });
  const row = h('div', 'rx'); g.forEach((v, e) => { const b = h('button', 'rxc' + (v.mine ? ' mine' : '')); b.type = 'button'; b.append(EM.img(e, 'emj'), h('b', null, String(v.n))); b.onclick = ev => { ev.stopPropagation(); react(id, e); }; row.append(b); });
  return row;
}
function paintReacts(id) { const b = $m(id); if (!b) return; b.querySelector(':scope > .rx')?.remove(); const r = reactRow(id); if (r) b.append(r); }
async function decKey(r, kv) { return r.startsWith('grp_') ? G.keyFor(r.slice(4), kv || 1) : r.startsWith('sav_') ? savedKey() : roomKey(r); }
function listenReactions() {
  unsubRx && unsubRx(); reactMap = new Map(); if (!room) return; const myRoom = room;
  unsubRx = onSnapshot(query(collection(db, 'reactions'), where('room', '==', room), limit(800)), async s => {
    const next = new Map();
    for (const d of s.docs) {
      const x = d.data(); let e = x.e;
      if (!e && x.ct) { try { e = (await E.decrypt(await decKey(myRoom, x.kv), x, myRoom)).e; } catch { continue; } }
      if (!e) continue; next.set(x.mid, [...(next.get(x.mid) || []), { uid: x.uid, e }]);
    }
    if (myRoom !== room) return; const was = new Set([...reactMap.keys(), ...next.keys()]); reactMap = next; was.forEach(paintReacts);
  }, () => {});
}
async function react(mid, e) {
  if (!room) return; const rid = mid + '__' + uid, cur = (reactMap.get(mid) || []).find(x => x.uid === uid);
  try {
    if (cur && cur.e === e) await deleteDoc(doc(db, 'reactions', rid));
    else await setDoc(doc(db, 'reactions', rid), { mid, room, uid, at: serverTimestamp(), ...(encRoom() ? await seal({ e }) : { e }) });
  } catch (err) { A.toast(err.code === 'permission-denied' ? 'İcazə yoxdur' : 'Alınmadı'); }
}

async function keyOfRoom(r) {
  if (r.startsWith('grp_')) { const g = G.all()[r.slice(4)]; if (!g) throw new Error('Qrup tapılmadı'); return { key: await G.keyFor(g.id, g.keyVer), kv: g.keyVer }; }
  if (r.startsWith('sav_')) return { key: await savedKey() };
  const p = r.split('_').find(x => x !== 'dm' && x !== uid); await A.loadUser(p); return { key: await roomKey(r), peer: p };
}
async function post(r, payload, kind, preview) {
  const { key, kv, peer } = await keyOfRoom(r); if (peer && blocked.has(peer)) throw new Error('Bu istifadəçini blokladınız');
  const enc = await E.encrypt(key, payload, r), b = writeBatch(db), base = { room: r, uid, name: me.name, username: me.username, createdAt: serverTimestamp() };
  b.set(doc(collection(db, 'messages')), { ...base, ...enc, ...(kv ? { kv } : {}) });
  if (peer) { const pe = await E.encrypt(key, { text: preview }, r), dd = { at: serverTimestamp(), from: uid, ...pe }; b.set(doc(collection(db, 'activity')), { from: uid, to: peer, type: kind, at: serverTimestamp() }); b.set(doc(db, 'dialogs', uid + '__' + peer), { owner: uid, peer, ...dd }); b.set(doc(db, 'dialogs', peer + '__' + uid), { owner: peer, peer: uid, ...dd }); }
  else if (r.startsWith('grp_')) b.set(doc(collection(db, 'activity')), { from: uid, to: r, type: kind, at: serverTimestamp() });
  await b.commit();
}
const kindOf = p => ['voice', 'img', 'video', 'doc', 'music', 'checklist', 'date', 'article'].includes(p.type)
  ? p.type === 'img' ? 'image' : p.type
  : 'text';
const prevOf = p => payloadPreview(p).slice(0, 80);
async function forwardTo(targets, infos) {
  for (const t of targets) for (const i of infos) { const p = { ...i.payload }; delete p.reply; if (!p.fwd) p.fwd = i.name; await post(t, p, kindOf(p), prevOf(p)); }
}
function forwardDialog(infos) {
  const w = h('div', 'shw fwdw'), head = h('div', 'shd'), sel2 = new Set(), list = h('div', 'shl'), go = h('button', 'fabc go2 hidden'), x = h('button', 'icb'); x.append(A.ico('x')); x.onclick = A.closeModal; head.append(x, h('b', null, 'Yönləndir'));
  const rows = [{ id: 'sav_' + uid, title: 'Saxlanmışlar', icon: '🔖', sub: 'Özünüz' }, ...Object.entries(dialogRaw).filter(([p]) => !blocked.has(p)).map(([p]) => { const u = users[p] || {}; return { id: dmId(p), title: nameOf(u) || '…', url: u.photoURL, sub: '@' + (u.username || '') }; }), ...Object.values(G.all()).map(g => ({ id: 'grp_' + g.id, title: g.name, url: g.photoURL, sub: g.members.length + ' üzv' }))];
  go.append(A.ico('send')); go.title = 'Göndər';
  rows.forEach(r => { const row = h('div', 'prow'), a = h('div', 'av sm'), b = h('div', 'grow'), ck = h('span', 'chkc'); A.avatar(a, r.title, r.url); if (r.icon) { a.style.background = 'var(--sf2)'; a.textContent = r.icon; } ck.append(A.ico('check')); b.append(h('b', null, r.title), h('div', 's', r.sub)); row.append(a, b, ck); row.onclick = () => { if (sel2.has(r.id)) sel2.delete(r.id); else sel2.add(r.id); ck.classList.toggle('on', sel2.has(r.id)); go.classList.toggle('hidden', !sel2.size); }; list.append(row); });
  go.onclick = async () => { go.disabled = true; try { await forwardTo([...sel2], infos); A.closeModal(); A.toast('✔️ Yönləndirildi'); clearSel(); } catch (e) { go.disabled = false; A.toast(e.message || 'Alınmadı'); } };
  w.append(head, list, go); A.openModal(w);
}

const logCall = ({ peer, video, outcome, dur }) => post(dmId(peer), { type: 'call', video, outcome, dur }, 'text', video ? '🎥 Video zəng' : '📞 Zəng').catch(() => {});
function callNote(pl, mine, t) {
  const o = pl.outcome, kind = pl.video ? 'Video zəng' : 'Səsli zəng', bad = o !== 'done';
  const text = o === 'done' ? (mine ? 'Çıxan ' : 'Gələn ') + kind.toLowerCase() + ' · ' + mmss(pl.dur || 0) : mine ? (o === 'declined' ? kind + ' rədd edildi' : o === 'busy' ? 'Xətt məşğul idi' : o === 'missed' ? 'Cavabsız ' + kind.toLowerCase() : kind + ' ləğv edildi') : (o === 'declined' ? 'Rədd etdiniz' : 'Buraxılmış ' + kind.toLowerCase());
  const n = h('div', 'callnote' + (bad ? ' bad' : '')); n.append(A.ico(pl.video ? 'video' : 'phone'), h('span', null, text), h('small', null, hm(t))); return n;
}
function toggleSel(id) { if (sel.has(id)) sel.delete(id); else sel.add(id); const el = $m(id); el && el.classList.toggle('selmsg', sel.has(id)); updateSelBar(); }
function clearSel() { [...sel].forEach(id => { const el = $m(id); el && el.classList.remove('selmsg'); }); sel.clear(); updateSelBar(); }
function updateSelBar() {
  if (!ui) return; const n = sel.size, all = [...sel].map(i => msgInfo.get(i)).filter(Boolean), one = n === 1 ? all[0] : null;
  ui.selbar.classList.toggle('hidden', !n); ui.scnt.textContent = n; ui.srep.classList.toggle('hidden', !one); ui.scpy.classList.toggle('hidden', !all.some(i => i.text));
  ui.sdel.classList.toggle('hidden', !all.length || !all.every(i => i.mine || me.role === 'admin')); ui.smore.classList.toggle('hidden', !one || one.mine);
}
function selReply() { const i = msgInfo.get([...sel][0]); if (i) quickReply(i); clearSel(); }
function selCopy() { const t = [...sel].map(id => msgInfo.get(id)).filter(i => i && i.text).map(i => i.text).join('\n'); if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => A.toast('Kopyalandı')); clearSel(); }
async function selDelete() { const all = [...sel].map(id => msgInfo.get(id)).filter(Boolean); if (!await A.ask(all.length > 1 ? all.length + ' mesaj silinsin?' : 'Mesaj silinsin?', { ok: 'Sil', danger: true })) return; clearSel(); all.forEach(i => deleteDoc(i.ref).catch(() => A.toast('Silmək mümkün olmadı'))); }
function selReport() { const i = msgInfo.get([...sel][0]); if (i) A.report('message', i.id, { uid: i.uid, name: i.name, username: i.username }, i.text || i.label); clearSel(); }
function swipeToReply(box) {
  let s = null;
  box.addEventListener('touchstart', e => { const m = e.target.closest('.msg'); if (!m || sel.size) return; const t = e.touches[0]; s = { m, x: t.clientX, y: t.clientY, dx: 0, on: false }; }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (!s) return; const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.on && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { s = null; return; }
    if (dx > 12 && Math.abs(dx) > Math.abs(dy)) { s.on = true; s.dx = Math.min(dx, 80); s.m.style.transition = 'none'; s.m.style.transform = 'translateX(' + s.dx + 'px)'; }
  }, { passive: true });
  const end = () => { if (!s) return; const { m, dx, on } = s; s = null; m.style.transition = 'transform .18s'; m.style.transform = ''; if (on && dx > 55) { const i = msgInfo.get(m.id.slice(2)); if (i) quickReply(i); } };
  box.addEventListener('touchend', end); box.addEventListener('touchcancel', end);
}
function openSearch() { ui.csr.classList.remove('hidden'); ui.csi.value = ''; ui.csc.textContent = ''; ui.csi.focus(); }
function closeSearch() { if (!ui) return; ui.csr.classList.add('hidden'); ui.msgs.querySelectorAll('.hit,.cur').forEach(x => x.classList.remove('hit', 'cur')); hits = []; hitI = -1; }
function runSearch(q) {
  ui.msgs.querySelectorAll('.hit,.cur').forEach(x => x.classList.remove('hit', 'cur')); hits = []; hitI = -1; q = q.trim().toLowerCase(); if (!q) { ui.csc.textContent = ''; return; }
  ui.msgs.querySelectorAll('.msg').forEach(el => { const i = msgInfo.get(el.id.slice(2)); if (i && i.text.toLowerCase().includes(q)) { el.classList.add('hit'); hits.push(el); } });
  ui.csc.textContent = hits.length ? hits.length + ' nəticə' : 'Tapılmadı'; if (hits.length) stepSearch(0, true);
}
function stepSearch(d, first) {
  if (!hits.length) return; if (hits[hitI]) hits[hitI].classList.remove('cur'); hitI = first ? hits.length - 1 : (hitI + d + hits.length) % hits.length;
  hits[hitI].classList.add('cur'); hits[hitI].scrollIntoView({ block: 'center', behavior: 'smooth' }); ui.csc.textContent = (hitI + 1) + ' / ' + hits.length;
}
function toggleMute(id) { if (muted.has(id)) muted.delete(id); else muted.add(id); try { localStorage.setItem('mute_' + uid, JSON.stringify([...muted])); } catch {} savePrefs(); setTitle(); renderList(); A.toast(muted.has(id) ? '🔕 Səssizə alındı' : '🔔 Bildirişlər açıldı'); fillInfo(); }
async function clearChat() {
  if (!room) return; if (!await A.ask('Söhbət bu cihazda təmizlənsin? Qarşı tərəfdə və serverdə qalır.', { ok: 'Təmizlə', danger: true })) return;
  cleared[room] = Date.now(); try { localStorage.setItem('clr_' + uid, JSON.stringify(cleared)); } catch {} closeInfo(); subscribe(); A.toast('Təmizləndi');
}


// ---------- verification ----------
const getVer = () => { try { return JSON.parse(localStorage.getItem('ver_' + uid) || '{}'); } catch { return {}; } };
const setVer = (peer, n) => { const v = getVer(); if (n) v[peer] = { n, at: Date.now() }; else delete v[peer]; try { localStorage.setItem('ver_' + uid, JSON.stringify(v)); } catch {} };
const snCache = new Map();
function safety(u) { const k = [me.pub, uid, u.pub, u.uid].join('|'); if (!snCache.has(k)) snCache.set(k, E.safetyNumber(me.pub, uid, u.pub, u.uid)); return snCache.get(k); }
async function isVerified(u) { const v = getVer()[u.uid]; return !!v && !!me.pub && !!u.pub && v.n === await safety(u); }
async function checkKey(u) {
  if (!u || !u.pub || !ui || !ui.kw) return; let m = {}; try { m = JSON.parse(localStorage.getItem('pk_' + uid) || '{}'); } catch {}
  const hh = await E.pubHash(u.pub), save = () => { m[u.uid] = hh; try { localStorage.setItem('pk_' + uid, JSON.stringify(m)); } catch {} };
  if (!m[u.uid]) return save(); if (m[u.uid] === hh) return; if (!ui || curPeer !== u.uid) return;
  ui.kw.classList.remove('hidden'); ui.kwt.textContent = '⚠️ ' + u.name + ' üçün təhlükəsizlik kodu dəyişdi. Bu yeni cihaz və ya hesabın yenilənməsi ola bilər. Vacib söhbətdən əvvəl kodu yoxlayın.';
  ui.kwv.onclick = () => openVerify(u); ui.kwx.onclick = () => { save(); setVer(u.uid, null); ui.kw.classList.add('hidden'); };
}
const LOCK_ART = '<svg viewBox="0 0 160 160" fill="none" aria-hidden="true"><circle cx="80" cy="80" r="74" fill="color-mix(in srgb,var(--ac) 14%,var(--sf))"/><rect x="44" y="26" width="48" height="84" rx="9" fill="var(--sf)" stroke="var(--tx)" stroke-width="4"/><rect x="62" y="46" width="48" height="84" rx="9" fill="var(--sf)" stroke="var(--tx)" stroke-width="4"/><rect x="72" y="62" width="26" height="12" rx="3" fill="var(--ac)"/><rect x="72" y="82" width="18" height="10" rx="3" fill="var(--mut)" opacity=".5"/><circle cx="116" cy="118" r="26" fill="#22c55e" stroke="var(--sf)" stroke-width="4"/><rect x="105" y="115" width="22" height="16" rx="3" fill="none" stroke="#fff" stroke-width="3.5"/><path d="M109 115v-5a7 7 0 0 1 14 0v5" stroke="#fff" stroke-width="3.5" fill="none"/></svg>';
async function openVerify(u) {
  if (!me.pub || !u.pub) return A.toast('Şifrələmə açarları tapılmadı');
  closeInfo(); const page = h('div', 'vpage'); ui.pane.append(page); let stopScan = null;
  const close = () => { if (stopScan) stopScan(); page.classList.add('out'); setTimeout(() => page.remove(), 220); };
  const head = (title, back) => { const t = h('div', 'vhd'), b = h('button', 'icb'), tt = h('div', 'grow'); b.append(A.ico('back')); b.onclick = back; tt.append(h('b', null, title), h('div', 's', 'Siz, ' + u.name)); t.append(b, tt); return t; };
  const row = (ic, t, fn) => { const r = h('button', 'irow'); r.type = 'button'; r.append(h('span', 'iri', ic), h('b', 'grow', t), h('span', 's', '›')); r.onclick = fn; return r; };
  const show = (...els) => { if (stopScan) { stopScan(); stopScan = null; } page.replaceChildren(...els); };
  async function home() {
    const ver = await isVerified(u), art = h('div', 'vart'), body = h('div', 'vbody');
    art.innerHTML = LOCK_ART;
    body.append(art, h('h2', null, ver ? 'Şifrələmə yoxlanılıb ✔' : 'Şifrələmə aktivdir'), h('p', 's', ver ? 'Kodlar uyğun gəldi: ' + u.name + ' ilə yazışma kənar şəxs tərəfindən dinlənmir.' : 'Mesajlar, fotolar, səsli mesajlar və zənglər yalnız sizin və ' + u.name + ' arasında qalır. Əmin olmaq üçün kodu qarşı tərəflə yoxlaya bilərsiniz.'));
    if (ver) { const at = getVer()[u.uid].at; body.append(h('div', 's', new Date(at).toLocaleString())); }
    const list = h('div', 'vlist'); list.append(h('div', 'capt', 'YOXLAMAĞIN YOLLARI'), row('▦', 'QR kodu skan et', qr), row('123', '60 rəqəmli kodu müqayisə et', number));
    const more = h('button', 'lnk', 'Bu necə işləyir?'); more.onclick = () => { const t = h('p', 'vexp', 'Hər cihaz şifrələmə açarını özündə saxlayır. Kod iki açardan hesablanır və yalnız bu iki nəfərdə eyni olur. Əgər kodlar uyğun gəlirsə, aradakı server və ya başqa biri açarı dəyişməyib. Kodlar fərqlidirsə, söhbətə etibar etməyin.'); more.replaceWith(t); };
    show(head('Şifrələməni yoxla', close), h('div', 'vscroll')); page.lastChild.append(body, list, more);
  }
  async function number() {
    const wrap = h('div', 'vbody'); show(head('60 rəqəmli kod', home), h('div', 'vscroll')); page.lastChild.append(wrap); wrap.append(h('p', 's', 'Hesablanır...'));
    const n = await safety(u), ver = (getVer()[u.uid] || {}).n === n, grid = h('div', 'vnum'); n.match(/.{5}/g).forEach(g => grid.append(h('span', null, g)));
    const mark = h('button', 'go' + (ver ? ' ghost' : ''), ver ? 'Yoxlanmanı sil' : 'Uyğundur: yoxlanıldı kimi qeyd et'); mark.onclick = () => { setVer(u.uid, ver ? null : n); fillInfo(); home(); };
    wrap.replaceChildren(h('p', 's', 'Bu kodun ' + u.name + ' cihazındakı kodla eyni olduğunu yoxlayın (yanında oturursunuzsa göstərin, uzaqdasınızsa başqa kanaldan oxuyun).'), grid, mark);
  }
  async function qr() {
    const wrap = h('div', 'vbody'); show(head('QR kodu skan et', home), h('div', 'vscroll')); page.lastChild.append(wrap); wrap.append(h('p', 's', 'Hesablanır...'));
    const n = await safety(u), payload = 'LW1|' + [uid, u.uid].sort().join('|') + '|' + n, box = h('div', 'vqr');
    try { const m = await import('./qr.js'); box.append(m.qrEl(payload)); const logo = h('div', 'vlogo'); logo.append(A.ico('comment')); box.append(logo); } catch { box.textContent = 'QR kod yaradılmadı'; }
    const scan = h('button', 'go', '▦ Qarşı tərəfin QR kodunu skan et'); scan.onclick = () => scanPage(n);
    wrap.replaceChildren(h('p', 's', 'Şifrələməni yoxlamaq üçün ' + u.name + ' cihazındakı QR kodu skan edin və ya ona sizinkini skan etdirin.'), h('div', 'capt', 'SİZİN QR KODUNUZ'), box, scan);
  }
  function scanPage(n) {
    const vid = h('video'), frame = h('div', 'vframe'), msg = h('p', 's', 'QR kodu çərçivəyə gətirin'), wrap = h('div', 'vbody'); vid.playsInline = true; vid.muted = true; frame.append(vid, h('i'));
    show(head('QR kodu skan et', qr), h('div', 'vscroll')); wrap.append(frame, msg); page.lastChild.append(wrap);
    if (!('BarcodeDetector' in window)) { msg.textContent = 'Bu brauzer QR skan etməyi dəstəkləmir. “60 rəqəmli kodu müqayisə et” üsulundan istifadə edin.'; return; }
    let stream, alive = true; stopScan = () => { alive = false; if (stream) stream.getTracks().forEach(t => t.stop()); };
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(async s => {
      if (!alive) return s.getTracks().forEach(t => t.stop()); stream = s; vid.srcObject = s; await vid.play().catch(() => {}); const det = new BarcodeDetector({ formats: ['qr_code'] });
      const tick = async () => {
        if (!alive) return; try { const r = await det.detect(vid); if (r.length) { const [v, a, b, num] = (r[0].rawValue || '').split('|'); alive = false; stream.getTracks().forEach(t => t.stop());
          const ok = v === 'LW1' && [a, b].sort().join() === [uid, u.uid].sort().join() && num === n;
          if (ok) { setVer(u.uid, n); fillInfo(); show(head('Yoxlama', home), Object.assign(h('div', 'vscroll'), {})); page.lastChild.append(Object.assign(h('div', 'vbody vres ok'), {})); page.lastChild.lastChild.append(h('div', 'vbig', '✔'), h('h2', null, 'Kodlar uyğundur'), h('p', 's', 'Şifrələmə yoxlandı. ' + u.name + ' ilə yazışma qorunur.'), Object.assign(h('button', 'go', 'Hazırdır'), { onclick: home })); }
          else { show(head('Yoxlama', qr), h('div', 'vscroll')); page.lastChild.append(h('div', 'vbody vres bad')); page.lastChild.lastChild.append(h('div', 'vbig', '⚠️'), h('h2', null, 'Kodlar uyğun gəlmir'), h('p', 's', 'Bu QR başqa söhbətə aiddir və ya açar dəyişib. Bu söhbətə etibar etməyin, yeni kodu yenidən yoxlayın.'), Object.assign(h('button', 'go ghost', 'Geri'), { onclick: qr })); }
          return; } } catch {}
        setTimeout(tick, 280);
      }; tick();
    }).catch(() => { msg.textContent = 'Kameraya icazə verilmədi'; });
  }
  home();
}

// ---------- typing indicator ----------
function statusLine() {
  if (!ui || !room) return;
  const now = Date.now(), s = ui.sub, names = Object.values(typingMap).filter(x => now - x.at < 6000).map(x => (x.name || '').split(' ')[0]);
  if (names.length) { s.textContent = curPeer ? A.t('typing') : names.length > 2 ? A.t('typingMany').replace('{count}', names.length) : names.join(', ') + ' ' + A.t('typing'); s.style.color = 'var(--ac)'; return; }
  s.style.color = ''; const p = peerOf(); s.textContent = p ? (online[p.uid] ? 'onlayn' : '@' + p.username) : baseSub;
}
const tdoc = () => doc(db, 'typing', room + '__' + uid);
function typed() { if (!room) return; const n = Date.now(); if (n - lastTypeWrite > 2500) { lastTypeWrite = n; setDoc(tdoc(), { room, uid, name: me.name, at: serverTimestamp() }).catch(() => {}); } clearTimeout(typingTimer); typingTimer = setTimeout(stopTyping, 4000); }
function stopTyping() { clearTimeout(typingTimer); if (lastTypeWrite && room) { lastTypeWrite = 0; deleteDoc(tdoc()).catch(() => {}); } }
function listenTyping() {
  unsubT && unsubT(); typingMap = {};
  unsubT = onSnapshot(query(collection(db, 'typing'), where('room', '==', room)), s => { typingMap = {}; s.forEach(d => { const x = d.data({ serverTimestamps: 'estimate' }); if (x.uid !== uid) typingMap[x.uid] = { name: x.name, at: dt(x.at).getTime() }; }); statusLine(); }, () => {});
}

// ---------- contact & group info ----------
async function showInfo(id) {
  if (id === uid) { location.hash = '#/me'; return; }
  const u = await A.loadUser(id, true); if (!u) return A.toast('Məlumat tapılmadı');
  infoUser = u; fillInfo(); ui.info.classList.add('show');
}
function showGroupInfo() { infoUser = null; fillInfo(); ui.info.classList.add('show'); }
function fillInfo() {
  if (!ui) return;
  if (!infoUser && curGroup) return fillGroupInfo();
  if (!infoUser) return; const u = infoUser;
  A.avatar(ui.iav, u.name, u.photoURL); ui.inm.textContent = nameOf(u); ui.iun.textContent = '@' + u.username; ui.ist.textContent = online[u.uid] ? A.t('statusOnline') : A.t('statusOffline');
  ui.ibio.textContent = u.bio || ''; ui.ifp.classList.add('hidden');
  const row = (ic, t, fn, cls) => { const r = h('button', 'irow' + (cls ? ' ' + cls : '')); r.type = 'button'; r.append(h('span', 'iri', ic), h('b', 'grow', t)); r.onclick = fn; return r; };
  const named = (key, name) => A.t(key).replace('{name}', name);
  const isCur = curPeer === u.uid, acts = h('div', 'iacts');
  [['📞', A.t('voiceAction'), () => { closeInfo(); startCall(u, false); }], ['🎥', A.t('videoAction'), () => { closeInfo(); startCall(u, true); }], ['🔍', A.t('searchAction'), () => { closeInfo(); if (isCur) openSearch(); else location.hash = '#/chat/' + dmId(u.uid); }]]
    .forEach(([ic, t, fn]) => { const b = h('button', 'iact'); b.type = 'button'; b.append(h('span', null, ic), h('small', null, t)); b.onclick = fn; acts.append(b); });
  const mr = h('div', 'irow'), ml = h('label', 'sw'), mi = h('input'); mi.type = 'checkbox'; mi.checked = muted.has(room); mi.onchange = () => toggleMute(room); ml.append(mi, h('span')); mr.append(h('span', 'iri', '🔕'), h('b', 'grow', A.t('muteNotifications')), ml);
  const common = Object.values(G.all()).filter(g => g.members.includes(u.uid));
  const cap = h('div', 'capt', common.length ? A.t('commonGroups') + ' · ' + common.length : A.t('noCommonGroups'));
  const grows = common.map(g => { const r = h('div', 'prow'), a = h('div', 'av sm'), b = h('div', 'grow'); A.avatar(a, g.name, g.photoURL); b.append(h('b', null, g.name), h('div', 's', g.members.length + ' ' + A.t('membersLabel'))); r.append(a, b); r.onclick = () => { closeInfo(); location.hash = '#/chat/grp_' + g.id; }; return r; });
  const encRow = row('🔒', A.t('verifyEncryption'), () => openVerify(u)); if (getVer()[u.uid]) isVerified(u).then(v => { if (v) encRow.querySelector('b').textContent = A.t('verifyEncryption') + ' ✔'; });
  ui.ibtns.replaceChildren(acts, ...(isCur ? [mr] : []), encRow, row('👤', A.t('profileQuestions'), () => { location.hash = '#/u/' + u.uid; }), cap, row('👥', named('createGroupWith', u.name.split(' ')[0]), () => { closeInfo(); newGroup([u.uid]); }),
    ...grows, ...(isCur ? [row('🧹', A.t('clearChat'), clearChat, 'red')] : []), row(blocked.has(u.uid) ? '✅' : '🚫', blocked.has(u.uid) ? named('unblockWith', u.name.split(' ')[0]) : named('blockWith', u.name.split(' ')[0]), () => toggleBlock(u), 'red'), row('🚩', named('reportAbout', u.name.split(' ')[0]), () => A.report('user', u.uid, u, ''), 'red'));
}
async function fillGroupInfo() {
  const g = G.all()[curGroup]; if (!g) return; const admin = g.admins.includes(uid), mk = (t, fn, cls) => { const b = h('button', 'btn' + (cls ? ' ' + cls : ''), t); b.onclick = fn; return b; };
  A.avatar(ui.iav, g.name, g.photoURL); ui.inm.textContent = g.name; ui.iun.textContent = g.members.length + ' ' + A.t('membersLabel'); ui.ist.textContent = ''; ui.ibio.textContent = g.desc || ''; ui.ifp.classList.add('hidden');
  const mem = (await Promise.all(g.members.map(i => A.loadUser(i)))).filter(Boolean); if (!ui || curGroup !== g.id) return;
  const list = h('div', 'mlist'); list.append(h('div', 'capt', 'ÜZVLƏR'));
  mem.forEach(u => {
    const r = h('div', 'prow'), a = h('div', 'av sm'), b = h('div', 'grow'), t = h('b', null, u.uid === uid ? 'Siz' : u.name); A.avatar(a, u.name, u.photoURL);
    if (g.admins.includes(u.uid)) t.append(h('span', 'tag', 'admin')); b.append(t, h('div', 's', '@' + u.username)); r.append(a, b);
    if (admin && u.uid !== uid) { const rm = h('button', 'icb'); rm.append(A.ico('x')); rm.title = 'Qrupdan çıxar'; rm.onclick = async e => { e.stopPropagation(); if (await A.ask(u.name + ' qrupdan çıxarılsın?', { ok: 'Çıxar', danger: true })) G.removeMember(g.id, u.uid).then(() => A.toast('Çıxarıldı')).catch(() => A.toast('Alınmadı')); }; r.append(rm); }
    if (u.uid !== uid) r.onclick = () => { closeInfo(); location.hash = '#/chat/' + dmId(u.uid); };
    list.append(r);
  });
  const btns = [];
  if (admin) {
    btns.push(mk('➕ Üzv əlavə et', () => addMembers(g)));
    btns.push(mk('✏️ Adı dəyiş', async () => { const v = await A.ask('Qrupun adı', { input: true, val: g.name, ok: 'Yadda saxla' }); if (v && v.length <= 40 && !isBad(v)) G.edit(g.id, { name: v }).catch(() => A.toast('Alınmadı')); else if (v) A.toast('Ad 1–40 simvol olmalıdır'); }));
    btns.push(mk('📝 Təsviri dəyiş', async () => { const v = await A.ask('Qrup haqqında', { input: true, val: g.desc || '', ok: 'Yadda saxla' }); if (v !== null && v.length <= 200 && !isBad(v)) G.edit(g.id, { desc: v }).catch(() => A.toast('Alınmadı')); }));
    btns.push(mk('📷 Şəkli dəyiş', () => A.pick(async f => { try { await G.edit(g.id, { photoURL: await A.squareAvatar(f) }); } catch { A.toast('Alınmadı'); } })));
  }
  btns.push(mk('🔍 Söhbətdə axtar', () => { closeInfo(); openSearch(); }), mk(muted.has(room) ? '🔔 Bildirişləri aç' : '🔕 Səssizə al', () => toggleMute(room)), mk('🧹 Söhbəti təmizlə', clearChat), mk('🚪 Qrupdan çıx', leaveGroup, 'red'));
  ui.ibtns.replaceChildren(list, ...btns);
}
function addMembers(g) {
  const el = G.picker({ title: 'Üzv əlavə et', exclude: g.members, next: 'Əlavə et', onBack: A.closeModal, onNext: async ids => { try { await G.addMembers(g.id, ids); A.closeModal(); A.toast('✔️ Əlavə olundu'); } catch (e) { A.toast(e.code === 'permission-denied' ? 'İcazə yoxdur' : e.message); } }, max: G.MAX_MEMBERS - g.members.length });
  A.openModal(el);
}
function closeInfo() { ui && ui.info.classList.remove('show'); }
async function toggleBlock(u) {
  if (!u) return; const id = uid + '__' + u.uid;
  try {
    if (blocked.has(u.uid)) { await deleteDoc(doc(db, 'blocks', id)); A.toast('Blok götürüldü'); }
    else { if (!await A.ask(u.name + ' bloklansın? O sizə yaza, zəng edə və abunə ola bilməyəcək.', { ok: 'Blokla', danger: true })) return; await setDoc(doc(db, 'blocks', id), { owner: uid, target: u.uid, createdAt: serverTimestamp() }); A.toast('Bloklandı'); }
  } catch { A.toast('Alınmadı'); }
}