import { auth, db } from './firebase.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { collection, query, where, orderBy, limit, startAfter, startAt, endAt, documentId, onSnapshot, doc, getDoc, getDocs, getCountFromServer, addDoc, updateDoc, deleteDoc, runTransaction, increment, Timestamp, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// Admin panel. Only users with role "admin" get in (checked here AND by firestore.rules).
// All text goes through textContent. Every action taken here is written to the append-only "adminLog".
const $ = id => document.getElementById(id);
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const dt = v => v && v.toDate ? v.toDate() : v ? new Date(v) : null;
const when = v => { const d = dt(v); return d ? d.toLocaleString([], { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'; };
function ago(v) { const d = dt(v); if (!d) return '—'; const s = (Date.now() - d.getTime()) / 1000; if (s < 60) return 'indi'; if (s < 3600) return Math.floor(s / 60) + ' dəq'; if (s < 86400) return Math.floor(s / 3600) + ' saat'; if (s < 2592000) return Math.floor(s / 86400) + ' gün'; return d.toLocaleDateString(); }
const dur = (a, b) => { const x = dt(a), y = dt(b); if (!x || !y) return '—'; const s = Math.max(0, Math.round((y - x) / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
let me = null, uid = null, subs = [], cur = 'dash';
const cache = new Map();   // uid -> Promise<user>

function avatar(b, name, url) {
  b.textContent = ''; b.style.background = '';
  if (url && /^(https:\/\/|data:image\/jpeg;base64,)/.test(url)) { const i = h('img'); i.src = url; i.alt = ''; b.append(i); return; }
  const x = [...(name || '?')].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360;
  b.style.background = `linear-gradient(135deg,hsl(${x} 70% 55%),hsl(${(x + 40) % 360} 65% 42%))`; b.textContent = (name || '?')[0].toUpperCase();
}
const loadU = (id, force) => { if (String(id).startsWith('grp_')) return Promise.resolve({ uid: id, name: '👥 Qrup', username: id.slice(4, 10) }); if (force) cache.delete(id); if (!cache.has(id)) cache.set(id, getDoc(doc(db, 'users', id)).then(s => s.exists() ? { uid: id, ...s.data() } : { uid: id, name: '(tapılmadı)', username: '?' }).catch(() => ({ uid: id, name: '?', username: '?' }))); return cache.get(id); };
const who = u => u ? `${u.name} (@${u.username})` : '?';
function errBox(e) {
  const b = h('div', 'err'), m = String((e && e.message) || e), url = (m.match(/https:\/\/console\.firebase\.google\.com\S*/) || [])[0];
  b.append(h('b', null, 'Xəta: '), url ? m.replace(url, '').trim() + ' ' : m);
  if (url) { const a = h('a', null, 'İndeksi yarat →'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; b.append(a); }
  return b;
}
const empty = t => h('div', 'empty', t);
const mount = (...els) => $('view').replaceChildren(...els);
async function log(action, target, targetName, detail) {   // append-only audit trail
  try { await addDoc(collection(db, 'adminLog'), { admin: uid, adminName: me.name, action, target: target || '', targetName: targetName || '', detail: String(detail || '').slice(0, 300), at: serverTimestamp() }); } catch (e) { console.error('log failed', e); }
}

// ---------- start ----------
onAuthStateChanged(auth, async u => {
  if (!u || !u.emailVerified) return location.replace('start.html');
  const s = await getDoc(doc(db, 'users', u.uid)).catch(() => null);
  if (!s || !s.exists() || s.data().role !== 'admin') return location.replace('app.html');
  uid = u.uid; me = { uid, ...s.data() }; cache.set(uid, Promise.resolve(me));
  $('mname').textContent = me.name; avatar($('mav'), me.name, me.photoURL);
  buildNav(); go(location.hash.slice(1) || 'dash');
});
const VIEWS = { dash: ['📊', 'Ümumi baxış', dash], moderation: ['🛡', 'Paylaşım yoxlaması', moderation], users: ['👥', 'İstifadəçilər', users], reports: ['🚩', 'Şikayətlər', reports], msgs: ['💬', 'Açıq söhbətlər', msgs], calls: ['📞', 'Zənglər', calls], log: ['📜', 'Admin jurnalı', adminLog] };
function buildNav() {
  $('nav').replaceChildren(...Object.entries(VIEWS).map(([k, [ic, t]]) => { const b = h('button', null, ic + '  ' + t); b.dataset.v = k; b.onclick = () => go(k); if (k === 'reports') { const bd = h('span', 'bd hidden'); bd.id = 'rbd'; b.append(bd); } return b; }));
  onSnapshot(query(collection(db, 'reports'), limit(100)), s => { const b = $('rbd'); if (b) { b.textContent = s.size; b.classList.toggle('hidden', !s.size); } }, () => {});
}
function go(v) {
  if (!VIEWS[v]) v = 'dash'; subs.forEach(f => { try { f(); } catch {} }); subs = []; cur = v; history.replaceState(null, '', '#' + v);
  [...$('nav').children].forEach(b => b.classList.toggle('on', b.dataset.v === v)); $('ttl').textContent = VIEWS[v][1]; mount(empty('Yüklənir...'));
  Promise.resolve(VIEWS[v][2]()).catch(e => mount(errBox(e)));
}
$('refresh').onclick = () => go(cur);
$('scrim').onclick = closeCard; addEventListener('keydown', e => { if (e.key === 'Escape') closeCard(); });

// ---------- dashboard ----------
async function dash() {
  const cnt = q => getCountFromServer(q).then(s => s.data().count).catch(() => '—'), today = new Date(); today.setHours(0, 0, 0, 0);
  const [uc, nc, bc, rc, cc, pc, ac] = await Promise.all([cnt(collection(db, 'users')), cnt(query(collection(db, 'users'), where('createdAt', '>=', Timestamp.fromDate(today)))), cnt(query(collection(db, 'users'), where('banned', '==', true))),
    cnt(collection(db, 'reports')), cnt(collection(db, 'calls')), cnt(collection(db, 'posts')), cnt(collection(db, 'activity'))]);
  const stat = (ic, t, v) => { const c = h('div', 'stat'); c.append(h('div', 'ic', ic), h('small', null, t), h('b', null, String(v))); return c; };
  const st = h('div', 'stats'); st.append(stat('👥', 'İstifadəçilər', uc), stat('🆕', 'Bu gün qeydiyyat', nc), stat('⛔', 'Bloklu', bc), stat('🚩', 'Açıq şikayətlər', rc), stat('📞', 'Zənglər', cc), stat('📰', 'Paylaşımlar', pc), stat('✉️', 'Şəxsi mesaj qeydləri', ac));
  const l = h('div', 'panel'), r = h('div', 'panel'); l.append(h('h2', null, 'Son qeydiyyatlar')); r.append(h('h2', null, 'Son şikayətlər'));
  const [us, rs] = await Promise.all([getDocs(query(collection(db, 'users'), orderBy('createdAt', 'desc'), limit(8))), getDocs(query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(6)))]);
  us.forEach(d => l.append(userRow({ uid: d.id, ...d.data() }))); if (us.empty) l.append(empty('Hələ istifadəçi yoxdur.'));
  rs.forEach(d => { const x = d.data(), row = h('div', 'row'), b = h('div', 'grow'); b.append(h('div', 't', `${x.reporterName} → ${x.targetName}`), h('small', null, `[${x.kind || 'mesaj'}] ${x.reason}`)); row.append(b, h('small', null, ago(x.createdAt))); r.append(row); }); if (rs.empty) r.append(empty('Şikayət yoxdur.'));
  const cols = h('div', 'cols'); cols.append(l, r); mount(st, cols);
}

// ---------- public post moderation ----------
function moderation() {
  const notice = h('div', 'notice', 'Yeni və köhnə yoxlanılmamış paylaşımlar, hekayələr və şərhlər təsdiqədək gizlidir. 18+ məzmun üçün yaş yoxlaması qurulmayıb; bu cür məzmunu təsdiq etməyin. Qanunsuz məzmun hər yaş üçün qadağandır.');
  const box = h('div', 'panel'); mount(notice, box);
  const pending = { posts: [], stories: [], comments: [], legacy: [], legacyComments: [] };
  let legacyCursor = null, legacyDone = false, legacyLoading = false, legacyError = null;
  let legacyCommentCursor = null, legacyCommentDone = false, legacyCommentLoading = false, legacyCommentError = null;
  const moreLegacy = h('button', 'btn ghost', 'Daha köhnə paylaşımları yüklə'); moreLegacy.type = 'button';
  const moreLegacyComments = h('button', 'btn ghost', 'Daha köhnə şərhləri yüklə'); moreLegacyComments.type = 'button';
  const draw = () => {
    const items = [...pending.posts.map(d => ({ d, kind: 'post' })), ...pending.stories.map(d => ({ d, kind: 'story' })),
      ...pending.comments.map(d => ({ d, kind: 'comment' })), ...pending.legacy.map(d => ({ d, kind: 'legacy' })),
      ...pending.legacyComments.map(d => ({ d, kind: 'legacyComment' }))]
      .sort((a, b) => (dt(a.d.data().createdAt) || 0) - (dt(b.d.data().createdAt) || 0));
    const cards = items.length ? items.map(({ d, kind }) => submissionCard(d.id, d.data({ serverTimestamps: 'estimate' }), kind, kind === 'legacy' || kind === 'legacyComment' ? () => {
      const key = kind === 'legacy' ? 'legacy' : 'legacyComments'; pending[key] = pending[key].filter(x => x.id !== d.id); draw();
    } : null)) : [empty('Yoxlanılacaq paylaşım yoxdur.')];
    if (legacyError) cards.push(errBox(legacyError));
    if (legacyCommentError) cards.push(errBox(legacyCommentError));
    if (!legacyDone) { moreLegacy.disabled = legacyLoading; moreLegacy.textContent = legacyLoading ? 'Yüklənir…' : 'Daha köhnə paylaşımları yüklə'; cards.push(moreLegacy); }
    if (!legacyCommentDone) { moreLegacyComments.disabled = legacyCommentLoading; moreLegacyComments.textContent = legacyCommentLoading ? 'Yüklənir…' : 'Daha köhnə şərhləri yüklə'; cards.push(moreLegacyComments); }
    box.replaceChildren(...cards);
  };
  const failed = e => box.replaceChildren(errBox(e));
  subs.push(onSnapshot(query(collection(db, 'postSubmissions'), where('status', '==', 'pending')), snap => { pending.posts = snap.docs; draw(); }, failed));
  subs.push(onSnapshot(query(collection(db, 'storySubmissions'), where('status', '==', 'pending')), snap => { pending.stories = snap.docs; draw(); }, failed));
  subs.push(onSnapshot(query(collection(db, 'commentSubmissions'), where('status', '==', 'pending')), snap => { pending.comments = snap.docs; draw(); }, failed));
  subs.push(onSnapshot(query(collection(db, 'posts'), where('scope', '==', 'school'), orderBy('createdAt', 'desc'), limit(100)),
    snap => {
      const currentIds = new Set(snap.docs.map(d => d.id));
      pending.legacy = [...snap.docs.filter(d => !Object.prototype.hasOwnProperty.call(d.data(), 'approved')), ...pending.legacy.filter(d => !currentIds.has(d.id))];
      legacyCursor = snap.docs[snap.docs.length - 1] || null; legacyDone = snap.size < 100; draw();
    }, failed));
  subs.push(onSnapshot(query(collection(db, 'comments'), where('scope', '==', 'school'), orderBy('createdAt', 'desc'), limit(100)),
    snap => {
      const currentIds = new Set(snap.docs.map(d => d.id));
      pending.legacyComments = [...snap.docs.filter(d => !Object.prototype.hasOwnProperty.call(d.data(), 'approved')), ...pending.legacyComments.filter(d => !currentIds.has(d.id))];
      legacyCommentCursor = snap.docs[snap.docs.length - 1] || null; legacyCommentDone = snap.size < 100; draw();
    }, failed));
  moreLegacy.onclick = async () => {
    if (legacyLoading || legacyDone || !legacyCursor) return;
    legacyLoading = true; legacyError = null; draw();
    try {
      const snap = await getDocs(query(collection(db, 'posts'), where('scope', '==', 'school'), orderBy('createdAt', 'desc'), startAfter(legacyCursor), limit(100)));
      pending.legacy.push(...snap.docs.filter(d => !Object.prototype.hasOwnProperty.call(d.data(), 'approved')));
      legacyCursor = snap.docs[snap.docs.length - 1] || legacyCursor; legacyDone = snap.size < 100;
    } catch (e) { legacyError = e; }
    finally { legacyLoading = false; draw(); }
  };
  moreLegacyComments.onclick = async () => {
    if (legacyCommentLoading || legacyCommentDone || !legacyCommentCursor) return;
    legacyCommentLoading = true; legacyCommentError = null; draw();
    try {
      const snap = await getDocs(query(collection(db, 'comments'), where('scope', '==', 'school'), orderBy('createdAt', 'desc'), startAfter(legacyCommentCursor), limit(100)));
      pending.legacyComments.push(...snap.docs.filter(d => !Object.prototype.hasOwnProperty.call(d.data(), 'approved')));
      legacyCommentCursor = snap.docs[snap.docs.length - 1] || legacyCommentCursor; legacyCommentDone = snap.size < 100;
    } catch (e) { legacyCommentError = e; }
    finally { legacyCommentLoading = false; draw(); }
  };
}
function submissionCard(id, submission, kind, onDone) {
  const card = h('article', 'panel'), head = h('div', 'row'), info = h('div', 'grow');
  const label = kind === 'story' ? 'Hekayə' : kind === 'comment' ? 'Şərh' : kind === 'legacyComment' ? 'Köhnə şərh' : kind === 'legacy' ? 'Köhnə paylaşım' : 'Paylaşım';
  info.append(h('b', null, `${submission.name} (@${submission.username})`), h('div', 'muted', `${label} • ${when(submission.createdAt)}`));
  if (kind === 'comment' || kind === 'legacyComment') {
    const link = h('a', 'muted', 'Paylaşıma bax →'); link.href = `app.html#/post/${encodeURIComponent(submission.pid)}`; link.target = '_blank'; link.rel = 'noopener noreferrer'; info.append(link);
  }
  head.append(info);
  const body = h('div'); body.textContent = kind === 'story' ? (submission.cap || '') : (submission.text || '');
  const media = h('div', 'review-media'), images = Array.isArray(submission.images) && submission.images.length ? submission.images : submission.img ? [submission.img] : [];
  images.forEach(src => {
    if (typeof src !== 'string' || !src.startsWith('data:image/jpeg;base64,')) return;
    const image = h('img'); image.src = src; image.alt = 'Yoxlama üçün paylaşım şəkli'; image.loading = 'lazy'; media.append(image);
  });
  if (kind !== 'story' && submission.poll) {
    const poll = h('div', 'notice'); poll.append(h('b', null, submission.poll.question || ''), h('div', null, (submission.poll.options || []).map(x => x.text).join(' · '))); body.append(poll);
  }
  const actions = h('div', 'acts'), approve = h('button', 'btn ok', 'Təsdiqlə'), reject = h('button', 'btn red', 'Rədd et');
  approve.onclick = () => kind === 'legacy' ? decideLegacyPost(id, submission, true, actions, onDone)
    : kind === 'legacyComment' ? decideLegacyComment(id, submission, true, actions, onDone)
      : kind === 'comment' ? decideCommentSubmission(id, submission, true, actions)
        : decideSubmission(id, submission, kind, true, actions);
  reject.onclick = () => kind === 'legacy' ? decideLegacyPost(id, submission, false, actions, onDone)
    : kind === 'legacyComment' ? decideLegacyComment(id, submission, false, actions, onDone)
      : kind === 'comment' ? decideCommentSubmission(id, submission, false, actions)
        : decideSubmission(id, submission, kind, false, actions);
  actions.append(approve, reject);
  card.append(head, body, media, actions);
  return card;
}
async function decideLegacyPost(id, post, approved, actions, onDone) {
  const buttons = [...actions.querySelectorAll('button')]; buttons.forEach(b => { b.disabled = true; });
  try {
    await updateDoc(doc(db, 'posts', id), { approved });
    await log(approved ? 'approve_legacy_post' : 'reject_legacy_post', id, post.name, (post.text || '[şəkil]').slice(0, 120));
    onDone();
  } catch (e) {
    buttons.forEach(b => { b.disabled = false; });
    alert('Əməliyyat alınmadı: ' + e.message);
  }
}
async function decideLegacyComment(id, comment, approved, actions, onDone) {
  const buttons = [...actions.querySelectorAll('button')]; buttons.forEach(b => { b.disabled = true; });
  try {
    await updateDoc(doc(db, 'comments', id), { approved, public: true });
    await log(approved ? 'approve_legacy_comment' : 'reject_legacy_comment', id, comment.name, comment.text.slice(0, 120));
    onDone();
  } catch (e) {
    buttons.forEach(b => { b.disabled = false; });
    alert('Əməliyyat alınmadı: ' + e.message);
  }
}
async function decideCommentSubmission(id, submission, approve, actions) {
  const buttons = [...actions.querySelectorAll('button')]; buttons.forEach(b => { b.disabled = true; });
  try {
    await runTransaction(db, async tx => {
      const submissionRef = doc(db, 'commentSubmissions', id), fresh = await tx.get(submissionRef);
      if (!fresh.exists() || fresh.data().status !== 'pending') throw new Error('Bu şərh artıq yoxlanılıb.');
      let postSnapshot, parentSnapshot, commentRef, existingComment;
      if (approve) {
        postSnapshot = await tx.get(doc(db, 'posts', submission.pid));
        if (!postSnapshot.exists() || postSnapshot.data().approved !== true) throw new Error('Paylaşım artıq təsdiqlənməyib.');
        if (submission.parent) {
          parentSnapshot = await tx.get(doc(db, 'comments', submission.parent));
          if (!parentSnapshot.exists() || parentSnapshot.data().approved !== true || parentSnapshot.data().pid !== submission.pid) throw new Error('Cavab verilən şərh artıq mövcud deyil.');
        }
        commentRef = doc(db, 'comments', id);
        existingComment = await tx.get(commentRef);
        if (existingComment.exists()) throw new Error('Bu şərh artıq dərc olunub.');
        const comment = {
          pid: submission.pid, scope: submission.scope, cls: submission.cls || '',
          uid: submission.uid, name: submission.name, username: submission.username,
          text: submission.text, createdAt: submission.createdAt, approved: true, public: true,
          ...(submission.parent ? { parent: submission.parent, rname: submission.rname } : {})
        };
        tx.set(commentRef, comment);
      }
      tx.update(submissionRef, { status: approve ? 'approved' : 'rejected', moderatedBy: uid, moderatedAt: serverTimestamp() });
    });
    await log(approve ? 'approve_comment' : 'reject_comment', id, submission.name, submission.text.slice(0, 120));
  } catch (e) {
    buttons.forEach(b => { b.disabled = false; });
    alert('Əməliyyat alınmadı: ' + e.message);
  }
}
async function decideSubmission(id, submission, kind, approve, actions) {
  const buttons = [...actions.querySelectorAll('button')]; buttons.forEach(b => { b.disabled = true; });
  try {
    await runTransaction(db, async tx => {
      const submissionRef = doc(db, kind === 'story' ? 'storySubmissions' : 'postSubmissions', id), fresh = await tx.get(submissionRef);
      if (!fresh.exists() || fresh.data().status !== 'pending') throw new Error('Bu paylaşım artıq yoxlanılıb.');
      if (approve) {
        if (kind === 'story') {
          const storyRef = doc(db, 'stories', id), existingStory = await tx.get(storyRef);
          if (existingStory.exists()) throw new Error('Bu hekayə artıq dərc olunub.');
          tx.set(storyRef, {
            uid: submission.uid, name: submission.name, username: submission.username,
            img: submission.img, cap: submission.cap, createdAt: serverTimestamp(),
            exp: Timestamp.fromMillis(Date.now() + 24 * 3600 * 1000)
          });
        } else {
          const post = {
            uid: submission.uid, name: submission.name, username: submission.username,
            cls: submission.cls || '', scope: submission.scope, img: submission.img || '',
            text: submission.text, tags: submission.tags || [], likedBy: [], approved: true, createdAt: serverTimestamp()
          };
          if (submission.images) post.images = submission.images;
          if (submission.poll) post.poll = submission.poll;
          const postRef = doc(db, 'posts', id), existingPost = await tx.get(postRef);
          if (existingPost.exists()) throw new Error('Bu paylaşım artıq dərc olunub.');
          tx.set(postRef, post);
          [...new Set(post.tags)].forEach(tag => tx.set(doc(db, 'tags', tag), { count: increment(1), last: serverTimestamp() }, { merge: true }));
        }
      }
      tx.update(submissionRef, { status: approve ? 'approved' : 'rejected', moderatedBy: uid, moderatedAt: serverTimestamp() });
    });
    await log((approve ? 'approve_' : 'reject_') + kind, id, submission.name, ((kind === 'story' ? submission.cap : submission.text) || '[şəkil]').slice(0, 120));
  } catch (e) {
    buttons.forEach(b => { b.disabled = false; });
    alert('Əməliyyat alınmadı: ' + e.message);
  }
}

// ---------- users: search by username / e-mail / phone / name, filters, user card ----------
const badges = u => { const f = document.createDocumentFragment(); if (u.role && u.role !== 'student') f.append(h('span', 'tag ac', u.role)); if (u.verified) f.append(h('span', 'tag ok', '✔ təsdiqli')); if (u.banned) f.append(h('span', 'tag red', 'bloklu')); return f; };
function userRow(u) {
  const r = h('div', 'row click'), a = h('div', 'av'), b = h('div', 'grow'), t = h('div', 't', u.name || '?'); avatar(a, u.name, u.photoURL); t.append(badges(u));
  b.append(t, h('small', null, `@${u.username} • qeydiyyat: ${ago(u.createdAt)}`)); r.append(a, b, h('small', null, 'Aç →')); r.onclick = () => openCard(u.uid); return r;
}
async function users() {
  const inp = h('input'), bar = h('div', 'bar'), chips = h('div', 'chips'), out = h('div', 'panel'); let filter = 'all', timer, last = null;
  inp.placeholder = 'İstifadəçi adı, e-poçt, telefon (+994...) və ya ad'; inp.autocomplete = 'off'; bar.append(inp);
  [['all', 'Hamısı'], ['banned', 'Bloklu'], ['verified', 'Təsdiqli'], ['staff', 'Admin / müəllim']].forEach(([k, t]) => { const b = h('button', 'chip' + (k === filter ? ' on' : ''), t); b.onclick = () => { filter = k; [...chips.children].forEach(x => x.classList.toggle('on', x === b)); inp.value = ''; list(); }; chips.append(b); });
  bar.append(chips); mount(bar, out);
  inp.oninput = () => { clearTimeout(timer); timer = setTimeout(() => inp.value.trim() ? search(inp.value) : list(), 350); };
  async function list(more) {
    if (!more) { last = null; out.replaceChildren(empty('Yüklənir...')); }
    try {
      const cons = []; if (filter === 'banned') cons.push(where('banned', '==', true)); else if (filter === 'verified') cons.push(where('verified', '==', true)); else if (filter === 'staff') cons.push(where('role', 'in', ['admin', 'teacher', 'monitor']));
      const s = await getDocs(query(collection(db, 'users'), ...cons, orderBy('createdAt', 'desc'), ...(last ? [startAfter(last)] : []), limit(30)));
      if (!more) out.replaceChildren(); out.querySelector('.more')?.remove();
      s.forEach(d => out.append(userRow({ uid: d.id, ...d.data() }))); last = s.docs[s.docs.length - 1];
      if (!out.children.length) out.append(empty('Heç kim tapılmadı.'));
      if (s.size >= 30) { const m = h('button', 'btn more', 'Daha çox'); m.onclick = () => list(true); out.append(m); }
    } catch (e) { out.replaceChildren(errBox(e)); }
  }
  async function search(raw) {
    out.replaceChildren(empty('Axtarılır...'));
    try {
      const q = raw.trim().toLowerCase().replace(/^@/, ''), ids = new Set();
      if (q.includes('@')) { const s = await getDoc(doc(db, 'logins', 'e_' + q)); if (s.exists()) ids.add(s.data().uid); }   // exact e-mail
      else if (/^\+?[0-9][0-9\s-]{6,}$/.test(q)) { const p = (q.startsWith('+') ? '' : '+') + q.replace(/[\s-]/g, ''); (await getDocs(query(collection(db, 'private'), where('phone', '==', p), limit(5)))).forEach(d => ids.add(d.id)); }
      else {
        const [a, b] = await Promise.all([getDocs(query(collection(db, 'usernames'), orderBy(documentId()), startAt(q), endAt(q + '\uf8ff'), limit(10))), getDocs(query(collection(db, 'usernames'), orderBy('n'), startAt(q), endAt(q + '\uf8ff'), limit(10))).catch(() => ({ docs: [] }))]);
        [...a.docs, ...b.docs].forEach(d => ids.add(d.data().uid));
      }
      const found = (await Promise.all([...ids].slice(0, 15).map(i => loadU(i, true)))).filter(u => u && u.username !== '?');
      out.replaceChildren(...(found.length ? found.map(userRow) : [empty('Heç kim tapılmadı. Dəqiq e-poçt, telefon (+994...) və ya istifadəçi adının əvvəli ilə yoxlayın.')]));
    } catch (e) { out.replaceChildren(errBox(e)); }
  }
  list();
}

// ---------- user card ----------
function closeCard() { $('drawer').classList.add('hidden'); $('scrim').classList.add('hidden'); }
async function openCard(id) {
  const d = $('drawer'); d.classList.remove('hidden'); $('scrim').classList.remove('hidden'); d.replaceChildren(empty('Yüklənir...'));
  try {
    const u = await loadU(id, true); if (!u || u.username === '?') return d.replaceChildren(empty('İstifadəçi tapılmadı'));
    const pv = await getDoc(doc(db, 'private', id)).then(s => s.exists() ? s.data() : {}).catch(() => ({}));
    log('view_user', id, u.name, 'İstifadəçi kartı açıldı');
    const cnt = q => getCountFromServer(q).then(s => s.data().count).catch(() => '—');
    const [followers, following, posts, sent, recv, repAbout] = await Promise.all([cnt(query(collection(db, 'follows'), where('target', '==', id))), cnt(query(collection(db, 'follows'), where('follower', '==', id))), cnt(query(collection(db, 'posts'), where('uid', '==', id))),
      cnt(query(collection(db, 'activity'), where('from', '==', id))), cnt(query(collection(db, 'activity'), where('to', '==', id))), cnt(query(collection(db, 'reports'), where('target', '==', id)))]);
    const head = h('div', 'dh'), av = h('div', 'av lg'), tt = h('div', 'grow'), x = h('button', 'btn', '✕'); avatar(av, u.name, u.photoURL); x.onclick = closeCard;
    const nm = h('h2', null, u.name); nm.append(badges(u)); tt.append(nm, h('small', null, '@' + u.username)); head.append(av, tt, x);
    const kv = h('div', 'kv'), add = (k, v, mono) => { kv.append(h('div', 'k', k), h('div', mono ? 'mono' : null, v == null || v === '' ? '—' : String(v))); };
    add('UID', id, true); add('E-poçt', pv.email || '(köhnə hesab: istifadəçi bir dəfə daxil olmalıdır)'); add('Telefon', pv.phone || '—'); add('Qeydiyyat', when(u.createdAt)); add('Son giriş', pv.lastLoginAt ? when(pv.lastLoginAt) + ' (' + ago(pv.lastLoginAt) + ')' : '—');
    add('Cihaz / brauzer', pv.ua, true); add('Dil / saat qurşağı', [pv.lang, pv.tz].filter(Boolean).join(' • ')); add('Razılıq', pv.consentAt ? 'v' + (pv.consentV || 1) + ' • ' + when(pv.consentAt) : '—');
    add('Rol', u.role || 'user'); add('Abunəçi / abunə', `${followers} / ${following}`); add('Paylaşımlar', posts); add('Şəxsi mesaj (göndərdi / aldı)', `${sent} / ${recv}`); add('Şikayətlər (haqqında)', repAbout);
    const acts = h('div', 'acts'), self = id === uid, isAdm = u.role === 'admin';
    const vb = h('button', 'btn ' + (u.verified ? '' : 'ok'), u.verified ? 'Təsdiqi götür' : '✔ Təsdiqlə');
    vb.onclick = () => act(() => updateDoc(doc(db, 'users', id), { verified: !u.verified }), u.verified ? 'unverify' : 'verify', u);
    acts.append(vb);
    if (!self) {
      const sel = h('select', 'btn'); ['student', 'teacher', 'monitor', 'admin'].forEach(r => { const o = h('option', null, r); o.value = r; if ((u.role || 'student') === r) o.selected = true; sel.append(o); });
      sel.onchange = () => { if (sel.value === 'admin' && !confirm(u.name + ' admin olsun? Admin bütün şəxsi məlumatlara baxa bilər.')) { sel.value = u.role || 'student'; return; } act(() => updateDoc(doc(db, 'users', id), { role: sel.value }), 'role', u, sel.value); };
      acts.append(sel);
      if (!isAdm) { const bb = h('button', 'btn ' + (u.banned ? 'ok' : 'red'), u.banned ? 'Blokdan çıxar' : '⛔ Blokla'); bb.onclick = () => { if (confirm(`${u.name} ${u.banned ? 'blokdan çıxarılsın' : 'bloklansın'}?`)) act(() => updateDoc(doc(db, 'users', id), { banned: !u.banned }), u.banned ? 'unban' : 'ban', u); }; acts.append(bb); }
    }
    const tabs = h('div', 'chips'), body = h('div', 'panel');
    const show = k => { [...tabs.children].forEach(b => b.classList.toggle('on', b.dataset.k === k)); k === 'act' ? timeline(id, body) : k === 'posts' ? postsOf(id, body) : reportsOf(id, body); };
    [['act', 'Fəaliyyət'], ['posts', 'Paylaşımlar'], ['rep', 'Şikayətlər']].forEach(([k, t]) => { const b = h('button', 'chip', t); b.dataset.k = k; b.onclick = () => show(k); tabs.append(b); });
    const note = h('div', 'notice', 'Şəxsi söhbətlərin məzmunu uçdan-uca şifrələnib və burada görünmür: yalnız kim, kimə, nə vaxt yazdığı qeyd olunur. Bu kartın açılması admin jurnalına yazılır.');
    d.replaceChildren(head, note, kv, acts, tabs, body); show('act');
  } catch (e) { d.replaceChildren(errBox(e)); }
  async function act(fn, action, u, detail) { try { await fn(); await log(action, u.uid, u.name, detail); await openCard(u.uid); if (cur === 'users') go('users'); } catch (e) { alert('Alınmadı: ' + e.message); } }
}
async function timeline(id, box) {
  box.replaceChildren(empty('Yüklənir...'));
  try {
    const qy = (c, f) => getDocs(query(collection(db, c), where(f, '==', id), orderBy(c === 'calls' ? 'createdAt' : 'at', 'desc'), limit(40)));
    const [so, si, co, ci] = await Promise.all([qy('activity', 'from'), qy('activity', 'to'), qy('calls', 'from'), qy('calls', 'to')]), items = [];
    so.forEach(d => { const v = d.data(); items.push({ t: dt(v.at), peer: v.to, text: v.type === 'voice' ? '🎤 səsli mesaj göndərdi → ' : v.type === 'image' ? '📷 foto göndərdi → ' : '✉️ mesaj yazdı → ' }); });
    si.forEach(d => { const v = d.data(); items.push({ t: dt(v.at), peer: v.from, text: v.type === 'voice' ? '🎤 səsli mesaj aldı ← ' : v.type === 'image' ? '📷 foto aldı ← ' : '✉️ mesaj aldı ← ' }); });
    co.forEach(d => { const v = d.data(); items.push({ t: dt(v.createdAt), peer: v.to, text: `📞 ${v.video ? 'video' : 'səsli'} zəng etdi (${v.state}, ${dur(v.startedAt, v.endedAt)}) → ` }); });
    ci.forEach(d => { const v = d.data(); items.push({ t: dt(v.createdAt), peer: v.from, text: `📞 ${v.video ? 'video' : 'səsli'} zəng aldı (${v.state}, ${dur(v.startedAt, v.endedAt)}) ← ` }); });
    items.sort((a, b) => (b.t || 0) - (a.t || 0)); const top = items.slice(0, 80);
    const peers = await Promise.all([...new Set(top.map(i => i.peer))].map(p => loadU(p))), nm = new Map(peers.map(p => [p.uid, p]));
    box.replaceChildren(...(top.length ? top.map(i => { const r = h('div', 'tl'), t = h('time', null, when(i.t)), s = h('div', 'grow', i.text), a = h('a', null, who(nm.get(i.peer))); a.href = '#'; a.onclick = e => { e.preventDefault(); if (!String(i.peer).startsWith('grp_')) openCard(i.peer); }; s.append(a); r.append(t, s); return r; }) : [empty('Fəaliyyət qeydi yoxdur.')]));
  } catch (e) { box.replaceChildren(errBox(e)); }
}
async function postsOf(id, box) {
  box.replaceChildren(empty('Yüklənir...'));
  try {
    const s = await getDocs(query(collection(db, 'posts'), where('uid', '==', id), orderBy('createdAt', 'desc'), limit(20)));
    box.replaceChildren(...(s.size ? s.docs.map(d => { const p = d.data(), r = h('div', 'tl'), t = h('div', 'grow'); t.append(h('div', null, p.text || (p.img ? '[şəkil]' : '')), h('small', null, `${(p.likedBy || []).length} bəyənmə`)); const del = h('button', 'btn red', 'Sil'); del.onclick = async () => { if (confirm('Paylaşım silinsin?')) { await deleteDoc(d.ref); log('delete_post', id, '', (p.text || '').slice(0, 120)); postsOf(id, box); } }; r.append(h('time', null, when(p.createdAt)), t, del); return r; }) : [empty('Paylaşım yoxdur.')]));
  } catch (e) { box.replaceChildren(errBox(e)); }
}
async function reportsOf(id, box) {
  box.replaceChildren(empty('Yüklənir...'));
  try {
    const [a, b] = await Promise.all([getDocs(query(collection(db, 'reports'), where('target', '==', id), limit(30))), getDocs(query(collection(db, 'reports'), where('reporter', '==', id), limit(30)))]), rows = [];
    a.forEach(d => rows.push({ k: 'haqqında', ...d.data() })); b.forEach(d => rows.push({ k: 'göndərdi', ...d.data() })); rows.sort((x, y) => (dt(y.createdAt) || 0) - (dt(x.createdAt) || 0));
    box.replaceChildren(...(rows.length ? rows.map(r => { const e = h('div', 'tl'), t = h('div', 'grow'); t.append(h('div', null, `[${r.k}] ${r.reporterName} → ${r.targetName}: ${r.reason}`), ...(r.msgText ? [h('small', null, 'Mesaj: ' + r.msgText)] : [])); e.append(h('time', null, when(r.createdAt)), t); return e; }) : [empty('Şikayət yoxdur.')]));
  } catch (e) { box.replaceChildren(errBox(e)); }
}

// ---------- reports ----------
function reports() {
  const box = h('div', 'panel'); mount(box);
  subs.push(onSnapshot(query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(100)), snap => {
    box.replaceChildren(); if (!snap.size) return box.append(empty('Şikayət yoxdur.'));
    snap.forEach(d => {
      const r = d.data({ serverTimestamps: 'estimate' }), row = h('div', 'row'), info = h('div', 'grow'), t = h('div', 't', `${r.reporterName} → ${r.targetName}`); t.append(h('span', 'tag warn', r.kind || 'mesaj'));
      info.append(t, h('div', null, 'Səbəb: ' + r.reason)); if (r.msgText) info.append(h('small', null, 'Məzmun: ' + r.msgText)); info.append(h('div', 'muted', when(r.createdAt)));
      row.append(info);
      if (r.target && r.target !== 'anonymous') { const o = h('button', 'btn', 'İstifadəçi'); o.onclick = () => openCard(r.target); const ban = h('button', 'btn red', 'Blokla'); ban.onclick = async () => { if (!confirm(r.targetName + ' bloklansın?')) return; try { await updateDoc(doc(db, 'users', r.target), { banned: true }); log('ban', r.target, r.targetName, 'şikayət əsasında: ' + r.reason); alert('Bloklandı'); } catch (e) { alert(e.message); } }; row.append(o, ban); }
      if (r.kind === 'ask') { const w = h('button', 'btn', 'Göndərəni göstər'); w.onclick = async () => { try { const au = await getDoc(doc(db, 'askAuthors', r.refId)); if (!au.exists()) return alert('Tapılmadı'); const x = await loadU(au.data().uid, true); log('reveal_ask_author', x.uid, x.name, 'anonim sual: ' + r.refId); if (confirm('Göndərən: ' + who(x) + '\n\nKartı açılsın?')) openCard(x.uid); } catch (e) { alert(e.message); } }; row.append(w); }
      const cl = h('button', 'btn ok', 'Bağla'); cl.onclick = () => { deleteDoc(d.ref); log('close_report', r.target, r.targetName, r.reason); }; row.append(cl); box.append(row);
    });
  }, e => box.replaceChildren(errBox(e))));
}

// ---------- public rooms (not encrypted: moderation) ----------
function msgs() {
  const flt = h('input'), bar = h('div', 'bar'), box = h('div', 'panel'); let unsub, rows = [];
  flt.placeholder = 'İstifadəçiyə görə süz (@ad)'; bar.append(h('div', 'chip', 'Ümumi söhbət'), flt); mount(bar, box); subs.push(() => unsub && unsub());
  const draw = () => {
    const q = flt.value.trim().toLowerCase().replace(/^@/, ''), list = rows.filter(m => !q || (m.username || '').toLowerCase().includes(q) || (m.name || '').toLowerCase().includes(q));
    box.replaceChildren(...(list.length ? list.map(m => { const r = h('div', 'row'), i = h('div', 'grow'), del = h('button', 'btn red', 'Sil'); i.append(h('small', null, `${m.name} (@${m.username}) • ${when(m.createdAt)}`), h('div', null, m.text)); del.onclick = async () => { if (confirm('Mesaj silinsin?')) { await deleteDoc(m.ref); log('delete_message', m.uid, m.name, (m.text || '').slice(0, 120)); } }; r.append(i, del); return r; }) : [empty('Mesaj yoxdur.')]));
  };
  unsub = onSnapshot(query(collection(db, 'messages'), where('room', '==', 'general'), orderBy('createdAt', 'desc'), limit(100)), s => { rows = s.docs.map(d => ({ ref: d.ref, ...d.data({ serverTimestamps: 'estimate' }) })); draw(); }, e => box.replaceChildren(errBox(e)));
  flt.oninput = draw;
}

// ---------- calls (metadata) ----------
function calls() {
  const box = h('div', 'panel tw'); mount(box);
  subs.push(onSnapshot(query(collection(db, 'calls'), orderBy('createdAt', 'desc'), limit(60)), async snap => {
    const items = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })), ids = [...new Set(items.flatMap(i => [i.from, i.to]))], us = new Map((await Promise.all(ids.map(i => loadU(i)))).map(u => [u.uid, u]));
    if (!items.length) return box.replaceChildren(empty('Hələ zəng yoxdur. Zənglərin məzmunu şifrələnir və görünmür: yalnız kim, kimə, nə vaxt və nə qədər.'));
    const tb = h('table'), th = h('tr'); ['Vaxt', 'Kimdən', 'Kimə', 'Növ', 'Nəticə', 'Müddət'].forEach(t => th.append(h('th', null, t))); tb.append(th);
    const clr = { ended: 'ok', active: 'ok', declined: 'red', busy: 'warn', missed: 'warn', ringing: 'ac' };
    items.forEach(i => {
      const tr = h('tr'), ta = h('td'), tbd = h('td'), st = h('td'), a = h('a', null, who(us.get(i.from))), b = h('a', null, who(us.get(i.to)));
      a.href = b.href = '#'; a.onclick = e => { e.preventDefault(); openCard(i.from); }; b.onclick = e => { e.preventDefault(); openCard(i.to); };
      ta.append(a); tbd.append(b); st.append(h('span', 'tag ' + (clr[i.state] || ''), i.state));
      tr.append(h('td', null, when(i.createdAt)), ta, tbd, h('td', null, i.video ? 'video' : 'səsli'), st, h('td', null, dur(i.startedAt, i.endedAt))); tb.append(tr);
    });
    box.replaceChildren(tb);
  }, e => box.replaceChildren(errBox(e))));
}

// ---------- admin log ----------
function adminLog() {
  const box = h('div', 'panel tw'); mount(h('div', 'notice', 'Paneldən edilən hər baxış və əməliyyat burada qeyd olunur (yalnız əlavə etmək olar, dəyişmək və silmək olmaz). Qeyd: jurnalı panelin özü yazır; tam toxunulmaz jurnal üçün sonradan server funksiyaları lazımdır.'), box);
  subs.push(onSnapshot(query(collection(db, 'adminLog'), orderBy('at', 'desc'), limit(150)), s => {
    if (!s.size) return box.replaceChildren(empty('Jurnal boşdur.'));
    const tb = h('table'), th = h('tr'); ['Vaxt', 'Admin', 'Əməliyyat', 'İstifadəçi', 'Təfərrüat'].forEach(t => th.append(h('th', null, t))); tb.append(th);
    s.forEach(d => { const x = d.data({ serverTimestamps: 'estimate' }), tr = h('tr'); [when(x.at), x.adminName, x.action, x.targetName, x.detail].forEach(v => tr.append(h('td', null, v || '—'))); tb.append(tr); });
    box.replaceChildren(tb);
  }, e => box.replaceChildren(errBox(e))));
}
