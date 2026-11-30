import { auth, db } from './firebase.js';
import * as E from './crypto.js';
import { isBad } from './filter.js';
import { LANGUAGES, DEFAULT_LOCALE, isSupportedLocale } from './locales/languages.js';
import { COUNTRIES, countryName } from './locales/countries.js';
import { registrationText, registrationTopic, applyDocumentLocale } from './locales/registration.js';
import { interfaceText } from './locales/interface.js';
import { FEED_TOPICS } from './feedTopics.js';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { doc, getDoc, setDoc, writeBatch, Timestamp, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// One screen at a time, like WhatsApp. All text goes through textContent; innerHTML only for the static logo.
const $ = id => document.getElementById(id), root = $('app');
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, USER = /^[a-z0-9_]{4,20}$/, PASS = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
const RESERVED = ['admin', 'administrator', 'deloymessenger', 'support', 'moderator', 'official', 'system', 'root', 'deloy', 'staff'];
let busy = false, poll = null, first = true;
const t = key => registrationText(reg.locale, key);
const device = () => ({ ua: (navigator.userAgent || '').slice(0, 200), tz: ((Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || '').slice(0, 60), lang: (navigator.language || '').slice(0, 20) });
let savedLocale = DEFAULT_LOCALE;
try { const stored = localStorage.getItem('app-locale'); if (isSupportedLocale(stored)) savedLocale = stored; } catch (e) { console.error('Unable to read saved interface language', e); }
const reg = { email: '', name: '', username: '', photo: '', phone: '', birthDate: '', country: '', locale: savedLocale, feedTopics: [] };
applyDocumentLocale(reg.locale);

const LOGO = '<svg class="logo" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path pathLength="100" stroke-width="4" d="M12 14c0-3 2-5 5-5h30c3 0 5 2 5 5v24c0 3-2 5-5 5H30l-11 9v-9h-2c-3 0-5-2-5-5z"/><path pathLength="100" stroke-width="4.5" d="M24 20v16h14"/></svg>';
const logo = cls => { const s = h('span', cls || 'lg'); s.innerHTML = LOGO; return s; };
const link = (text, fn) => { const b = h('button', 'lk', text); b.type = 'button'; b.onclick = fn; return b; };
const field = (label, o = {}) => {
  const w = h('label', 'fld'), i = h('input');
  i.type = o.type || 'text'; i.placeholder = o.ph || ''; i.value = o.val || ''; i.autocapitalize = 'none'; i.spellcheck = false;
  if (o.ac) i.autocomplete = o.ac; if (o.max) i.maxLength = o.max; if (o.mode) i.inputMode = o.mode;
  w.append(h('span', null, label), i); return { w, i };
};

// one screen: top bar (back + progress), title, body, message line, primary button at the bottom
function view(o) {
  clearInterval(poll);
  const s = h('section', 'scr'), top = h('div', 'tb');
  if (o.back) { const b = h('button', 'bk', '←'); b.type = 'button'; b.setAttribute('aria-label', 'Geri'); b.onclick = o.back; top.append(b); }
  if (o.total) { const p = h('div', 'prog'), i = h('i'); i.style.width = (o.step / o.total * 100) + '%'; p.append(i); top.append(p); }
  s.append(top, h('h1', null, o.title)); if (o.sub) s.append(h('p', 'sub', o.sub));
  const bd = h('div', 'bd'); (o.body || []).forEach(x => bd.append(x)); s.append(bd);
  const msg = h('div', 'msg'); msg.setAttribute('role', 'alert'); s.append(msg);
  const ft = h('div', 'ft'), btn = h('button', 'pri', o.btn || t('next')); btn.type = 'button'; ft.append(btn); if (o.alt) ft.append(o.alt); s.append(ft);
  const ctl = {
    btn, say: (t, ok) => { msg.textContent = t || ''; msg.classList.toggle('ok', !!ok); },
    busy: v => { btn.disabled = v; btn.classList.toggle('ld', v); }
  };
  btn.onclick = () => o.next && o.next(ctl);
  s.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); if (!btn.disabled) btn.click(); } });
  root.replaceChildren(s);
  const f = s.querySelector('input'); if (f) setTimeout(() => f.focus(), 60);
  return ctl;
}

// ---------- welcome ----------
function welcome() {
  clearInterval(poll);
  const s = h('section', 'scr wl'), mid = h('div', 'wm'), ft = h('div', 'ft');
  const reg_ = h('button', 'pri', t('create')), log = h('button', 'sec', t('signIn')), browse = h('button', 'lk', '👁 ' + interfaceText(reg.locale, 'navFeed'));
  reg_.type = log.type = browse.type = 'button'; browse.onclick = () => { location.href = 'feed.html'; };
  reg_.onclick = regLanguage; log.onclick = loginMethods;
  const l3 = h('div', 'l3d'); l3.append(logo('lg big'));   // flat logo first; replaced by the 3D one as soon as it is ready
  import('./logo3d.js').then(m => m.mountLogo3D(l3)).catch(() => {});
  mid.append(l3, h('h1', null, 'DeLoY Messenger'), h('p', 'sub', t('tagline')));
  ft.append(reg_, log, browse); s.append(mid, ft); root.replaceChildren(s);
}

function loginMethods() {
  const methods = h('div', 'providers');
  const later = (name, text) => {
    const b = h('button', 'sec provider', name + ' · Tezliklə');
    b.type = 'button';
    b.onclick = () => c.say(text);
    methods.append(b);
  };
  let c;
  later('Telegram', 'Telegram girişi serverdə qurulduqdan sonra aktiv olacaq.');
  later('WhatsApp', 'WhatsApp girişi serverdə qurulduqdan sonra aktiv olacaq.');
  later('DeLoYGame', 'DeLoYGame ilə giriş sonrakı mərhələdə əlavə olunacaq.');
  c = view({
    title: 'Daxil ol',
    sub: 'Hesabınıza daxil olmaq üçün üsul seçin.',
    back: welcome,
    body: [methods],
    btn: 'E-poçt və ya istifadəçi adı ilə',
    alt: link('Hesabınız yoxdur? Qeydiyyatdan keçin', regLanguage),
    next: loginId
  });
}

// ---------- login: 1) e-mail or username  2) password ----------
function loginId(val = '') {
  const f = field('E-poçt və ya istifadəçi adı', { val, ph: 'ad@mail.com və ya ali_200', ac: 'username', mode: 'email' });
  view({
    title: 'Daxil ol', sub: 'Əvvəlcə hesabınızı tapaq.', back: welcome, body: [f.w], alt: link('Hesabınız yoxdur? Qeydiyyatdan keçin', regLanguage),
    next: async c => {
      const raw = f.i.value.trim().toLowerCase().replace(/^@/, ''); if (!raw) return c.say('E-poçt və ya istifadəçi adını yazın.');
      const isMail = raw.includes('@');
      if (isMail ? !MAIL.test(raw) : !USER.test(raw)) return c.say(isMail ? 'E-poçt düzgün deyil.' : 'İstifadəçi adı: 4–20 simvol, a-z, 0-9, _');
      c.busy(true); c.say('');
      try {
        if (isMail) loginPass({ raw, isMail, rec: null });
        else {
          const s = await getDoc(doc(db, 'logins', 'u_' + raw));
          if (!s.exists()) { c.busy(false); return c.say('Bu istifadəçi adı ilə hesab tapılmadı.'); }
          loginPass({ raw, isMail, rec: s.data() });
        }
      } catch { c.busy(false); c.say('Yoxlamaq alınmadı. İnterneti yoxlayıb yenidən cəhd edin.'); }
    }
  });
}
function loginPass(id) {
  const f = field('Şifrə', { type: 'password', ac: 'current-password' }), chip = h('button', 'chip'); chip.type = 'button';
  chip.append(h('span', null, (id.isMail ? '' : '@') + id.raw), h('b', null, id.isMail ? 'E-poçtu dəyiş' : 'Adı dəyiş')); chip.onclick = () => loginId(id.raw);
  let c;
  const forgot = id.isMail ? link('Şifrəni unutdum', async () => {
    try { await sendPasswordResetEmail(auth, id.raw); } catch {}
    c.say('Əgər belə hesab varsa, sıfırlama linki göndərildi. Diqqət: şifrə sıfırlananda köhnə şəxsi mesajlar oxunmaz olur (uçdan-uca şifrələmə).', true);
  }) : null;
  c = view({
    title: 'Şifrənizi yazın', back: () => loginId(id.raw), body: [chip, f.w], btn: 'Daxil ol', alt: forgot,
    next: async c => {
      const pass = f.i.value; if (!pass) return c.say('Şifrəni yazın.');
      c.busy(true); busy = true; c.say('');
      try {
        let email = id.raw;
        if (!id.isMail) { try { email = await E.openText(id.rec, pass); } catch { throw { code: 'auth/wrong-password' }; } }   // the e-mail is sealed with the password: a wrong password reveals nothing
        const cred = await signInWithEmailAndPassword(auth, email, pass);
        await afterLogin(cred.user, pass);
      } catch (e) { busy = false; c.busy(false); c.say(e.code === 'auth/too-many-requests' ? 'Çox cəhd edildi. Bir az sonra yenidən yoxlayın.' : 'Şifrə səhvdir.'); }
    }
  });
}
async function afterLogin(user, pass) {
  try { // unlock the end-to-end key with the password; it stays on THIS device only
    const ks = await getDoc(doc(db, 'keys', user.uid));
    if (ks.exists() && window.crypto && crypto.subtle) await E.saveKey(user.uid, (await E.openIdentity(pass, ks.data())).privateKey);
  } catch (e) { console.error('key unlock failed', e); }
  try { // keep the "login by username" record in step with the current password
    const us = await getDoc(doc(db, 'users', user.uid));
    if (us.exists() && us.data().username) await setDoc(doc(db, 'logins', 'u_' + us.data().username), { uid: user.uid, un: us.data().username, ...await E.sealText(user.email, pass) });
  } catch {}
  try { await setDoc(doc(db, 'private', user.uid), { email: (user.email || '').toLowerCase(), lastLoginAt: serverTimestamp(), ...device() }, { merge: true }); } catch {}   // last login + device (also fills the record for older accounts)
  busy = false; go(user);
}
async function go(user) {
  try { await user.reload(); } catch {}
  if (user.emailVerified) { try { await user.getIdToken(true); } catch {} location.replace('app.html#/chat'); } else verifyScreen(user, false);
}

// ---------- registration: consent, e-mail, name, username, photo, phone, password, verify ----------
const T = 10;
function regConsent() {
  const pts = h('div', 'pts');
  t('consentItems').forEach(([a, b]) => { const p = h('div', 'pt'); p.append(h('b', null, a), h('span', null, b)); pts.append(p); });
  const l = h('label', 'chk'), cb = h('input'); cb.type = 'checkbox'; l.append(cb, h('span', null, t('agree')));
  const rl = h('a', 'lk', t('readRules')); rl.href = 'rules.html'; rl.target = '_blank'; rl.rel = 'noopener';
  const c = view({ title: t('consentTitle'), sub: t('consentSubtitle'), back: regLanguage, body: [pts, l], btn: t('next'), alt: rl, next: regCountry });
  c.btn.disabled = true; cb.onchange = () => { c.btn.disabled = !cb.checked; };
}
function regLanguage() {
  const wrap = h('label', 'fld'), title = h('span', null, t('languageTitle'));
  const select = h('select', 'langselect');
  LANGUAGES.forEach(([code, name]) => {
    const option = h('option', null, name); option.value = code; option.selected = code === reg.locale; select.append(option);
  });
  select.onchange = () => {
    reg.locale = select.value; applyDocumentLocale(reg.locale);
    try { localStorage.setItem('app-locale', reg.locale); }
    catch (e) { console.error('Unable to save selected language locally', e); }
  };
  wrap.append(title, select);
  view({
    title: t('languageTitle'),
    sub: t('languageSubtitle'),
    back: welcome,
    step: 1,
    total: T,
    body: [wrap],
    next: () => {
      try { localStorage.setItem('app-locale', reg.locale); }
      catch (e) { console.error('Unable to save selected language locally', e); }
      applyDocumentLocale(reg.locale);
      regConsent();
    }
  });
}
function regCountry() {
  const wrap = h('label', 'fld'), label = h('span', null, t('countryTitle')), select = h('select', 'countryselect');
  const blank = h('option', null, t('skip')); blank.value = ''; select.append(blank);
  COUNTRIES.forEach(([code, flag]) => {
    const option = h('option', null, flag + ' ' + countryName(code, reg.locale));
    option.value = code; option.selected = code === reg.country; select.append(option);
  });
  wrap.append(label, select);
  const visible = h('div', 's', '🌍 ' + t('countryPublic'));
  view({
    title: t('countryTitle'), sub: t('countrySubtitle'), back: regConsent, step: 2, total: T,
    body: [wrap, visible],
    alt: link(t('skip'), () => { reg.country = ''; regEmail(); }),
    next: () => { reg.country = select.value; regEmail(); }
  });
}
function regEmail() {
  const f = field(t('emailLabel'), { type: 'email', val: reg.email, ph: 'name@example.com', ac: 'email', mode: 'email' }); let c;
  c = view({
    title: t('emailTitle'), sub: t('emailSubtitle'), back: regCountry, step: 3, total: T, body: [f.w],
    next: async c => {
      const v = f.i.value.trim().toLowerCase(); if (!MAIL.test(v)) return c.say(t('emailInvalid'));
      c.busy(true); c.say('');
      try { if ((await getDoc(doc(db, 'logins', 'e_' + v))).exists()) { c.busy(false); return c.say(t('emailExists')); } } catch {}
      reg.email = v; regName();
    }
  });
}
function regName() {
  const f = field(t('nameLabel'), { val: reg.name, ph: 'Ali Mammadov', ac: 'name', max: 40 });
  view({
    title: t('nameTitle'), sub: t('nameSubtitle'), back: regEmail, step: 4, total: T, body: [f.w],
    next: c => {
      const v = f.i.value.trim().replace(/\s+/g, ' ');
      if (v.length < 2 || v.length > 40 || !/\p{L}/u.test(v)) return c.say(t('nameInvalid'));
      if (isBad(v)) return c.say(t('badName'));
      reg.name = v; regUser();
    }
  });
}
function regUser() {
  const f = field(t('usernameLabel'), { val: reg.username, ph: 'ali_200', ac: 'off', max: 20 }), hint = h('div', 'hint', t('usernameHint')); let timer, ok = false;
  const check = async () => {
    const v = f.i.value.trim().toLowerCase().replace(/^@/, ''); ok = false; hint.className = 'hint';
    if (!v || !USER.test(v)) return hint.textContent = t('usernameHint');
    if (RESERVED.includes(v) || isBad(v)) { hint.className = 'hint bad'; return hint.textContent = t('usernameInvalid'); }
    hint.textContent = t('usernameBusy');
    try { const s = await getDoc(doc(db, 'logins', 'u_' + v)); if (f.i.value.trim().toLowerCase().replace(/^@/, '') !== v) return; ok = !s.exists(); hint.className = 'hint ' + (ok ? 'good' : 'bad'); hint.textContent = ok ? t('usernameFree') : t('usernameTaken'); } catch { hint.textContent = ''; }
  };
  f.i.oninput = () => { clearTimeout(timer); timer = setTimeout(check, 350); };
  view({
    title: t('usernameTitle'), sub: t('usernameSubtitle'), back: regName, step: 5, total: T, body: [f.w, hint],
    next: async c => {
      const v = f.i.value.trim().toLowerCase().replace(/^@/, ''); await check();
      if (!ok) return c.say(t('usernameInvalid'));
      reg.username = v; regInterests();
    }
  });
}
function regInterests() {
  const selected = new Set(reg.feedTopics), choices = h('div', 'topic-grid');
  const savePending = () => {
    try { localStorage.setItem('pending-feed-prefs', JSON.stringify({ email: reg.email, locale: reg.locale, feedTopics: reg.feedTopics })); }
    catch (e) { console.error('Unable to save pending feed preferences', e); }
  };
  const draw = () => choices.replaceChildren(...FEED_TOPICS.map(topic => {
    const b = h('button', 'topic' + (selected.has(topic.id) ? ' on' : ''), registrationTopic(reg.locale, topic.id, topic.label));
    b.type = 'button'; b.setAttribute('aria-pressed', String(selected.has(topic.id)));
    b.onclick = () => { selected.has(topic.id) ? selected.delete(topic.id) : selected.add(topic.id); draw(); };
    return b;
  }));
  draw();
  view({
    title: t('interestsTitle'),
    sub: t('interestsSubtitle'),
    back: regUser,
    step: 6,
    total: T,
    body: [choices],
    alt: link(t('skip'), () => { reg.feedTopics = []; savePending(); regPhoto(); }),
    next: () => { reg.feedTopics = [...selected]; savePending(); regPhoto(); }
  });
}
async function squareAvatar(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }), s = Math.min(bmp.width, bmp.height), c = document.createElement('canvas');
  c.width = c.height = 160; c.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 160, 160);
  let q = .85, u = c.toDataURL('image/jpeg', q); while (u.length > 20000 && q > .3) { q -= .1; u = c.toDataURL('image/jpeg', q); } return u;
}
function regPhoto() {
  const pv = h('button', 'pv'); pv.type = 'button'; pv.setAttribute('aria-label', 'Şəkil seç');
  const paint = () => { pv.textContent = ''; if (reg.photo) { const i = h('img'); i.src = reg.photo; i.alt = ''; pv.append(i); } else pv.append(h('span', null, (reg.name || '?')[0].toUpperCase())); };
  paint(); pv.onclick = () => $('file').click();
  pv.setAttribute('aria-label', t('photoChoose'));
  const c = view({ title: t('photoTitle'), sub: t('photoSubtitle'), back: regInterests, step: 7, total: T, body: [pv], alt: link(t('skip'), () => { reg.photo = ''; regPhone(); }), next: () => regPhone() });
  $('file').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (!/^image\//.test(f.type)) return c.say(t('photoChoose'));
    try { reg.photo = await squareAvatar(f); paint(); c.say(''); } catch { c.say(t('photoError')); }
  };
}
function regPhone() {
  const f = field(t('phoneLabel'), { type: 'tel', val: reg.phone, ph: '+994501234567', ac: 'tel', mode: 'tel', max: 20 });
  view({
    title: t('phoneTitle'), sub: t('phoneSubtitle'), back: regPhoto, step: 8, total: T, body: [f.w], alt: link(t('skip'), () => { reg.phone = ''; regBirthDate(); }),
    next: c => {
      const v = f.i.value.replace(/[\s\-()]/g, ''); if (!v) { reg.phone = ''; return regBirthDate(); }
      if (!/^\+[0-9]{9,15}$/.test(v)) return c.say(t('phoneInvalid'));
      reg.phone = v; regBirthDate();
    }
  });
}
function regBirthDate() {
  const f = field(t('birthDateLabel'), { type: 'date', val: reg.birthDate, ac: 'bday' }), now = new Date();
  f.i.max = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  view({
    title: t('birthDateTitle'), sub: t('birthDateSubtitle'), back: regPhone, step: 9, total: T, body: [f.w],
    alt: link(t('skip'), () => { reg.birthDate = ''; regPass(); }),
    next: c => {
      if (f.i.value && f.i.value > f.i.max) return c.say(t('birthDateInvalid'));
      reg.birthDate = f.i.value;
      regPass();
    }
  });
}
function regPass() {
  const f1 = field(t('passwordLabel'), { type: 'password', ac: 'new-password' }), f2 = field(t('passwordRepeat'), { type: 'password', ac: 'new-password' });
  view({
    title: t('passwordTitle'), sub: t('passwordSubtitle'),
    back: regBirthDate, step: 10, total: T, body: [f1.w, f2.w], btn: t('createAccount'),
    next: async c => {
      const p = f1.i.value;
      if (!PASS.test(p)) return c.say(t('passwordInvalid'));
      if (p !== f2.i.value) return c.say(t('passwordMismatch'));
      if (!(window.crypto && crypto.subtle)) return c.say(t('encryptionRequired'));
      c.busy(true); busy = true; c.say('');
      let cred;
      try { cred = await createUserWithEmailAndPassword(auth, reg.email, p); }
      catch (e) { busy = false; c.busy(false); return c.say(e.code === 'auth/email-already-in-use' ? t('emailInUse') : e.code === 'auth/weak-password' ? t('weakPassword') : 'Error: ' + e.code); }
      try {
        try { localStorage.setItem('pending-profile-country', JSON.stringify({ email: reg.email, country: reg.country })); }
        catch (e) { console.error('Unable to save pending profile country', e); }
        const id = await E.createIdentity(p), uid = cred.user.uid, b = writeBatch(db);   // one atomic batch: the SERVER refuses it if the username is taken
        b.set(doc(db, 'usernames', reg.username), { uid, n: reg.name.toLowerCase() });
        b.set(doc(db, 'keys', uid), id.rec);
        const u = { name: reg.name, username: reg.username, photoURL: reg.photo || '', bio: '', rulesV: 1, pub: id.pub, createdAt: serverTimestamp() };
        b.set(doc(db, 'users', uid), u);
        const pv = { email: reg.email, consentV: 2, consentAt: serverTimestamp(), createdAt: serverTimestamp(), lastLoginAt: serverTimestamp(), ...device() };
        if (reg.phone) pv.phone = reg.phone;
        if (reg.birthDate) pv.birthDate = Timestamp.fromDate(new Date(reg.birthDate + 'T00:00:00'));
        b.set(doc(db, 'private', uid), pv);   // contact data lives apart from the public profile
        b.set(doc(db, 'logins', 'u_' + reg.username), { uid, un: reg.username, ...await E.sealText(reg.email, p) });
        b.set(doc(db, 'logins', 'e_' + reg.email), { uid });
        await b.commit(); await E.saveKey(uid, id.privateKey); await sendEmailVerification(cred.user);
        busy = false; verifyScreen(cred.user, true);
      } catch (err) {
        console.error(err); await cred.user.delete().catch(() => {});   // never leave a half-created account behind
        busy = false; c.busy(false); c.say(t('accountError'));
      }
    }
  });
}

// ---------- e-mail verification (the page continues by itself) ----------
function verifyScreen(user, fresh) {
  let cool = 0, c;
  const check = async manual => {
    try {
      await user.reload();
      if (user.emailVerified) { await user.getIdToken(true); clearInterval(poll); return fresh ? done() : location.replace('app.html#/chat'); }
      if (manual) c.say(t('emailNotVerified'));
    } catch {}
  };
  const resend = link(t('resend'), async () => {
    if (Date.now() < cool) return c.say(t('waitMinute'));
    try { await sendEmailVerification(user); cool = Date.now() + 60000; c.say(t('linkSent'), true); } catch { c.say(t('tooManyRequests')); }
  });
  const out = link(t('logout'), async () => { try { await E.wipeKeys(); } catch {} await signOut(auth); welcome(); });
  const alt = h('div', 'alts'); alt.append(resend, out);
  c = view({ title: t('verifyTitle'), sub: t('verifySubtitle') + ' ' + user.email + '. ', btn: t('verifyButton'), alt, next: () => check(true) });
  poll = setInterval(() => check(false), 4000);
}
function done() {
  view({ title: t('doneTitle'), sub: t('doneSubtitle'), btn: t('openApp'), next: () => location.replace('app.html#/chat') });
}

// ---------- start ----------
onAuthStateChanged(auth, async u => {
  if (!first || busy) return; first = false;
  if (!u) return welcome();
  try { await u.reload(); } catch {}
  if (u.emailVerified) return location.replace('app.html#/chat');
  verifyScreen(u, false);
});




if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js')
      .then(reg => console.log('Service Worker completed:', reg.scope))
      .catch(err => console.log('Service Worker error:', err));
  });
}