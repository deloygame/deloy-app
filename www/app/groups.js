// Groups (like WhatsApp). Messages are end-to-end encrypted with ONE shared AES key per group version:
//  - the creator makes a random key and wraps it separately for every member with the pairwise ECDH key (groupKeys/{gid}__{uid}__{ver})
//  - adding a member wraps the current key for him; removing a member (or a member leaving) makes a NEW key version for those who remain
//  - a new member cannot read messages older than the key version he received
import * as E from './crypto.js';
import { isBad } from './filter.js';
import { collection, query, where, orderBy, startAt, endAt, documentId, limit, onSnapshot, doc, getDoc, getDocs, writeBatch, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

let C, groups = {}, kc = {}, rotating = false;
const aad = (gid, ver) => 'gk_' + gid + '_' + ver;
export const init = ctx => { C = ctx; };
export const all = () => groups;
export const MAX_MEMBERS = 50;
export const listen = cb => onSnapshot(query(collection(C.db, 'groups'), where('members', 'array-contains', C.uid)), s => {
  groups = {}; s.forEach(d => { groups[d.id] = { id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }; }); cb(groups);
}, () => {});

// ---------- keys ----------
async function wrap(u, raw, gid, ver) {
  if (!u || !u.pub) throw new Error((u ? u.name : C.t('user')) + ' ' + C.t('encryptionNotEnabled'));
  const k = await E.dmKey(C.myKey(), u.pub, C.uid, u.uid);
  return { gid, uid: u.uid, ver, from: C.uid, ...await E.encrypt(k, { k: raw }, aad(gid, ver)) };
}
export async function keyFor(gid, ver) {
  const id = gid + '__' + ver; if (kc[id]) return kc[id].key;
  if (!C.myKey()) throw new Error('Şifrələmə açarı açılmayıb');
  const s = await getDoc(doc(C.db, 'groupKeys', gid + '__' + C.uid + '__' + ver)); if (!s.exists()) throw new Error('Qrup açarı tapılmadı');
  const d = s.data(), from = d.from === C.uid ? C.me : await C.loadUser(d.from); if (!from || !from.pub) throw new Error('Qrup açarı açıla bilmədi');
  const k = await E.dmKey(C.myKey(), from.pub, C.uid, d.from), { k: raw } = await E.decrypt(k, d, aad(gid, ver));
  kc[id] = { raw, key: await E.importGroupKey(raw) }; return kc[id].key;
}
// ---------- actions ----------
export async function createGroup({ name, desc, photo, ids }) {
  const ref = doc(collection(C.db, 'groups')), gid = ref.id, raw = E.newGroupKey(), members = [C.uid, ...ids], b = writeBatch(C.db);
  b.set(ref, { name, desc, photoURL: photo || '', owner: C.uid, admins: [C.uid], members, keyVer: 1, needRotate: false, createdAt: serverTimestamp() });
  for (const m of members) b.set(doc(C.db, 'groupKeys', gid + '__' + m + '__1'), await wrap(m === C.uid ? C.me : await C.loadUser(m), raw, gid, 1));
  await b.commit(); return gid;
}
export async function addMembers(gid, ids) {
  const g = groups[gid], members = [...new Set([...g.members, ...ids])];
  if (members.length > MAX_MEMBERS + 1) throw new Error(C.t('maxMembers') + ' ' + MAX_MEMBERS);
  if (members.length === g.members.length) return;
  await rotate(gid, members);
}
async function rotate(gid, members, extra = {}) {   // a new key version for exactly these members
  const g = groups[gid], ver = g.keyVer + 1, raw = E.newGroupKey(), b = writeBatch(C.db);
  b.update(doc(C.db, 'groups', gid), { ...extra, members, keyVer: ver, needRotate: false });
  for (const m of members) b.set(doc(C.db, 'groupKeys', gid + '__' + m + '__' + ver), await wrap(m === C.uid ? C.me : await C.loadUser(m), raw, gid, ver));
  await b.commit();
}
export const removeMember = (gid, id) => { const g = groups[gid]; return rotate(gid, g.members.filter(m => m !== id), { admins: g.admins.filter(a => a !== id) }); };
export const makeAdmin = (gid, id) => updateDoc(doc(C.db, 'groups', gid), { admins: [...groups[gid].admins, id] });
export const edit = (gid, patch) => updateDoc(doc(C.db, 'groups', gid), patch);
export async function leave(gid) {
  const g = groups[gid], rest = g.members.filter(m => m !== C.uid); let admins = g.admins.filter(a => a !== C.uid);
  if (rest.length && !admins.length) admins = [rest[0]];   // never leave a group without an admin
  await updateDoc(doc(C.db, 'groups', gid), { members: rest, admins, needRotate: true });   // an admin makes the new key the next time he opens the app
}
export async function rotateIfNeeded() {
  if (rotating) return; const g = Object.values(groups).find(x => x.needRotate && x.admins.includes(C.uid) && x.members.length); if (!g) return;
  rotating = true; try { await rotate(g.id, g.members); } catch (e) { console.error('rotate failed', e); } rotating = false;
}

// ---------- people ----------
const PHONE = /^\+?[0-9][0-9\s-]{6,}$/;
export async function findPeople(raw) {
  const q = raw.trim().toLowerCase().replace(/^@/, ''); if (!q) return [];
  const ids = new Map();
  if (PHONE.test(q)) { const p = (q.startsWith('+') ? '' : '+') + q.replace(/[\s-]/g, ''); try { const s = await getDoc(doc(C.db, 'phones', p)); if (s.exists()) ids.set(s.data().uid, 'phone'); } catch {} }
  else { try { (await getDocs(query(collection(C.db, 'usernames'), orderBy(documentId()), startAt(q), endAt(q + '\uf8ff'), limit(8)))).forEach(d => ids.set(d.data().uid, '')); } catch {} }
  ids.delete(C.uid);
  return (await Promise.all([...ids].map(async ([id, via]) => { const u = await C.loadUser(id); return u ? { ...u, via } : null; }))).filter(Boolean);
}
const personRow = (u, { sub, right, onClick, off } = {}) => {
  const r = C.h('div', 'prow' + (off ? ' off' : '')), a = C.h('div', 'av sm'), b = C.h('div', 'grow'); C.avatar(a, u.name, u.photoURL);
  b.append(C.h('b', null, u.name), C.h('div', 's', sub || '@' + u.username)); r.append(a, b); if (right) r.append(right); if (onClick && !off) r.onclick = onClick; return r;
};

// member picker: used by "new group" and by "add members"
export function picker({ title, exclude = [], initial = [], next = C.t('next'), arrow = false, onNext, onBack, max = MAX_MEMBERS }) {
  const h = C.h, w = h('div', 'shw'), sel = new Map(), chips = h('div', 'pchips'), list = h('div', 'shl'), s = h('input'), fab = h('button', 'fabc go2');
  const head = h('div', 'shd'), bk = h('button', 'icb'); bk.append(C.ico('back')); bk.onclick = onBack; const ttl = h('div', 'grow'); ttl.append(h('b', null, title)); const sub = h('div', 's', C.t('selectMembers')); ttl.append(sub); head.append(bk, ttl);
  const sb = h('div', 'sbx'); s.placeholder = C.t('usernameOrPhone'); s.autocomplete = 'off'; sb.append(s);
  fab.append(C.ico(arrow ? 'back' : 'check')); fab.classList.toggle('arrow', arrow); fab.title = next; fab.classList.add('hidden'); fab.onclick = () => onNext([...sel.keys()]);
  const upd = () => {
    chips.replaceChildren(...[...sel.values()].map(u => { const c = h('button', 'pchip'); c.type = 'button'; c.append(h('span', null, u.name.split(' ')[0]), h('b', null, '✕')); c.onclick = () => { sel.delete(u.uid); upd(); draw(); }; return c; }));
    chips.classList.toggle('hidden', !sel.size); fab.classList.toggle('hidden', !sel.size); sub.textContent = sel.size ? sel.size + ' / ' + max + ' ' + C.t('selectedCount') : C.t('selectMembers');
  };
  let cur = [], q = '';
  const draw = () => {
    const rows = cur.filter(u => !exclude.includes(u.uid)).map(u => {
      const mark = h('span', 'chkc' + (sel.has(u.uid) ? ' on' : '')); mark.append(C.ico('check')); const off = !u.pub;
      return personRow(u, { sub: off ? C.t('encryptionNotEnabled') : u.via === 'phone' ? '@' + u.username + ' • ' + C.t('phoneNotVerified') : '@' + u.username, right: mark, off, onClick: () => { if (sel.has(u.uid)) sel.delete(u.uid); else if (sel.size < max) sel.set(u.uid, u); else C.toast(C.t('maxMembers') + ' ' + max + ' ' + C.t('member')); upd(); draw(); } });
    });
    list.replaceChildren(...(rows.length ? rows : [h('div', 'empty', q ? C.t('noUsersMatch') : C.t('noContacts'))]));
  };
  const base = async () => { const ids = [...new Set([...initial, ...C.contacts()])]; cur = (await Promise.all(ids.map(id => C.loadUser(id)))).filter(Boolean); if (!sel.size && initial.length) { cur.filter(u => initial.includes(u.uid) && u.pub).forEach(u => sel.set(u.uid, u)); upd(); } draw(); };
  let t; s.oninput = () => { clearTimeout(t); t = setTimeout(async () => { q = s.value.trim(); if (!q) return base(); const f = await findPeople(q); const known = new Set(f.map(u => u.uid)); cur = f.concat(cur.filter(u => sel.has(u.uid) && !known.has(u.uid))); draw(); }, 300); };
  w.append(head, sb, chips, list, fab); base(); setTimeout(() => s.focus(), 80); return w;
}

// ---------- the "new chat" panel (round button in the chat list) ----------
export function openSheet(host, opts = {}) {
  const h = C.h, sh = h('div', 'sheetp'); host.append(sh);
  const close = () => { sh.classList.add('out'); setTimeout(() => sh.remove(), 220); };
  const set = el => sh.replaceChildren(el);
  addEventListener('keydown', function esc(e) { if (!sh.isConnected) return removeEventListener('keydown', esc); if (e.key === 'Escape') close(); });

  function home() {
    const w = h('div', 'shw'), head = h('div', 'shd'), bk = h('button', 'icb'), sb = h('div', 'sbx'), s = h('input'), list = h('div', 'shl'); bk.append(C.ico('back')); bk.onclick = close; head.append(bk, h('b', null, C.t('newChat')));
    s.placeholder = C.t('usernameOrPhone'); s.autocomplete = 'off'; sb.append(s); w.append(head, sb, list); set(w);
    const act = (ic, t, fn) => { const r = h('div', 'prow'), a = h('div', 'av sm act'); a.append(C.ico(ic)); r.append(a, h('b', 'grow', t)); r.onclick = fn; return r; };
    const people = u => personRow(u, { sub: u.via === 'phone' ? '@' + u.username + ' • nömrə təsdiqlənməyib' : undefined, onClick: () => { close(); C.openDm(u.uid); } });
    const base = async () => { const us = (await Promise.all(C.contacts().map(id => C.loadUser(id)))).filter(Boolean); list.replaceChildren(act('users', C.t('newGroup'), () => newGroup()), h('div', 'capt', C.t('contacts')), ...(us.length ? us.map(people) : [h('div', 'empty', C.t('noContacts'))])); };
    let t; s.oninput = () => { clearTimeout(t); t = setTimeout(async () => { const q = s.value.trim(); if (!q) return base(); list.replaceChildren(h('div', 'empty', C.t('searching'))); const f = await findPeople(q); list.replaceChildren(...(f.length ? f.map(people) : [h('div', 'empty', C.t('phoneDiscoverHint'))])); }, 300); };
    base(); setTimeout(() => s.focus(), 80);
  }
  function newGroup(pre = []) { set(picker({ title: C.t('newGroup'), initial: pre, next: C.t('next'), arrow: true, onBack: opts.preselect ? close : home, onNext: ids => details(ids) })); }
  function details(ids) {
    const w = h('div', 'shw'), head = h('div', 'shd'), bk = h('button', 'icb'), photo = h('button', 'gphoto'), name = h('input'), desc = h('textarea'), fab = h('button', 'fabc go2'); let img = '';
    bk.append(C.ico('back')); bk.onclick = () => newGroup(ids); const t = h('div', 'grow'); t.append(h('b', null, C.t('newGroup')), h('div', 's', ids.length + 1 + ' ' + C.t('member'))); head.append(bk, t);
    photo.type = 'button'; photo.setAttribute('aria-label', C.t('changePhoto')); const paint = () => { photo.replaceChildren(); if (img) { const i = h('img'); i.src = img; i.alt = ''; photo.append(i); } else photo.append(C.ico('camera')); }; paint();
    photo.onclick = () => C.pick(async f => { try { img = await C.squareAvatar(f); paint(); } catch { C.toast('Şəkil işlənmədi'); } });
    name.placeholder = C.t('groupNameRequired'); name.maxLength = 40; desc.placeholder = C.t('groupAboutOptional'); desc.maxLength = 200; desc.rows = 3;
    const body = h('div', 'gdet'); body.append(photo, h('label', 'fl', C.t('name')), name, h('label', 'fl', C.t('description')), desc, h('div', 's', C.t('groupEncryptedInfo')));
    fab.append(C.ico('check')); fab.title = C.t('createGroup');
    fab.onclick = async () => {
      const n = name.value.trim(), d = desc.value.trim(); if (!n) return C.toast(C.t('enterGroupName'));
      if (isBad(n) || isBad(d)) return C.toast('Qadağan olunmuş söz var');
      fab.disabled = true;
      try { const gid = await createGroup({ name: n, desc: d, photo: img, ids }); close(); C.toast(C.t('groupCreated')); location.hash = '#/chat/grp_' + gid; }
      catch (e) { fab.disabled = false; C.toast(C.t('groupCreateFailed') + (e.code === 'permission-denied' ? '' : ': ' + e.message)); }
    };
    w.append(head, body, fab); set(w); setTimeout(() => name.focus(), 80);
  }
  if (opts.preselect) newGroup(opts.preselect); else home();
}
