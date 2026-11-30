// Voice / video calls (WebRTC) — Claude WhatsApp-like UX + safer signaling, ICE queue, drag mini-card & camera switch.
import * as E from './crypto.js';
import { TURN_CREDENTIALS_URL } from './turn-config.js';
import { collection, query, where, onSnapshot, doc, addDoc, setDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// STUN still handles direct connections; TURN is fetched just before each call when configured.
const ICE = {
  iceServers: [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' }
  ]
};
const RING_MS = 40000;
let A, auth, db, uid, h, st = null, busyLock = false, ring = null, ac;

async function getIceConfig() {
  if (!TURN_CREDENTIALS_URL) return ICE;
  try {
    const user = auth && auth.currentUser;
    if (!user) throw new Error('Firebase user is not available');
    const token = await user.getIdToken();
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 8000);
    let result;
    try {
      result = await fetch(TURN_CREDENTIALS_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: '{}',
        cache: 'no-store',
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!result.ok) throw new Error(`TURN_HTTP_${result.status}`);
    const payload = await result.json();
    if (!Array.isArray(payload.iceServers) || !payload.iceServers.some(server => Array.isArray(server.urls) && server.urls.some(url => url.startsWith('turn:') || url.startsWith('turns:')))) {
      throw new Error('TURN_RESPONSE_INVALID');
    }
    return { iceServers: [...ICE.iceServers, ...payload.iceServers] };
  } catch (error) {
    console.error('TURN credentials unavailable; trying STUN only', error);
    A.toast('TURN server əlçatan deyil — birbaşa bağlantı yoxlanılır');
    return ICE;
  }
}

const dt = v => v && v.toDate ? v.toDate() : v ? new Date(v) : new Date();
const mmss = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');

function beep(f1, f2, vol = .07) {
  try {
    ac = ac || new AudioContext();
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    const t = ac.currentTime;
    [[f1, 0], [f2, .22]].forEach(([f, d]) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t + d);
      g.gain.linearRampToValueAtTime(vol, t + d + .03);
      g.gain.exponentialRampToValueAtTime(.001, t + d + .4);
      o.connect(g);
      g.connect(ac.destination);
      o.start(t + d);
      o.stop(t + d + .45);
    });
  } catch {}
}

const startRing = (kind) => {
  stopRing();
  const f = () => {
    if (kind === 'in') {
      beep(740, 988, .09);
      if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
    } else {
      beep(440, 480, .05);
    }
  };
  f();
  ring = setInterval(f, kind === 'in' ? 2200 : 3200);
};

const stopRing = () => {
  clearInterval(ring);
  ring = null;
  if (navigator.vibrate) navigator.vibrate(0);
};

export const inCall = () => !!st || busyLock;

export function initCalls(api) {
  A = api;
  ({ auth, db, uid, h } = api);
  onSnapshot(
    query(collection(db, 'calls'), where('to', '==', uid), where('state', '==', 'ringing')),
    s => {
      s.docChanges().forEach(c => {
        if (c.type !== 'added') return;
        const d = { id: c.doc.id, ...c.doc.data({ serverTimestamps: 'estimate' }) };
        if (Date.now() - dt(d.createdAt).getTime() > RING_MS) return; // old, already missed
        if (st || busyLock) {
          updateDoc(doc(db, 'calls', d.id), { state: 'busy' }).catch(() => {});
          return;
        }
        incoming(d);
      });
    },
    () => {}
  );
}

// ---------- UI ----------
const hue = n => [...(n || '?')].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360;

function makeIcon(name, fallback) {
  try {
    const ic = A.ico && A.ico(name);
    if (typeof ic === 'string' && ic.trim()) return ic;
    if (ic && (ic.nodeType === 1 || ic.innerHTML || ic.textContent || ic.children?.length)) return ic;
  } catch {}
  return fallback;
}

function roundBtn(cls, label, icon, fn) {
  const w = h('div', 'cbw');
  const b = h('button', 'cb ' + cls);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.append(typeof icon === 'string' ? h('span', null, icon) : icon);
  b.onclick = e => { e.stopPropagation(); fn(); };
  w.append(b, h('small', null, label));
  return { w, b };
}

// Claude WhatsApp-like call window + draggable mini-card
function windowUi(peer, video) {
  const el = h('div', 'callwin' + (video ? ' vid' : ''));
  const bg = h('div', 'cbg');
  const media = h('div', 'cmedia');
  const rv = h('video');
  const lv = h('video', 'lvid call-local-video hidden');
  const au = h('audio');
  const wm = h('div', 'cwm');

  rv.autoplay = rv.playsInline = true;
  lv.autoplay = lv.playsInline = lv.muted = true;
  au.autoplay = true;

  bg.style.setProperty('--h', hue(peer.name));
  if (peer.photoURL && /^data:image\/jpeg;base64,/.test(peer.photoURL)) {
    bg.style.backgroundImage = 'url(' + peer.photoURL + ')';
  }

  const top = h('div', 'ctop');
  const mini = h('button', 'ctb');
  const ver = h('button', 'ctb');
  const mid = h('div', 'ctitle');
  const nm = h('b', null, peer.name);
  const enc = h('div', 'cenc', '🔒 Uçdan-uca şifrələnib');
  const stt = h('div', 's', '');

  mini.type = ver.type = 'button';
  mini.append(makeIcon('shrink', '▼'));
  ver.append(makeIcon('shield', '🛡️'));
  mini.setAttribute('aria-label', 'Kiçilt');
  ver.setAttribute('aria-label', 'Şifrələməni yoxla');
  mid.append(nm, enc, stt);
  top.append(mini, mid, ver);

  const rings = h('div', 'crings');
  const av = h('div', 'av pav');
  const who = h('div', 'cwho');
  A.avatar(av, peer.name, peer.photoURL);
  rings.append(h('i'), h('i'), av);
  who.append(rings);

  const sheet = h('div', 'csheet');
  const bar = h('div', 'cbtns');
  sheet.append(bar);

  const mb = h('div', 'cminibar');
  const ma = h('div', 'av sm');
  const mt = h('span', 'mt', '');
  const mend = h('button', 'cb red sm');
  A.avatar(ma, peer.name, peer.photoURL);
  mend.type = 'button';
  mend.append(makeIcon('phone', '📞'));
  mb.append(ma, h('b', null, (peer.name || '').split(' ')[0]), mt, mend);

  media.append(rv, lv, au);
  el.append(bg, media, wm, top, who, sheet, mb);
  document.body.append(el);

  // Draggable mini-card support
  let drag = null;
  let moved = false;

  const clampPos = (x, y) => {
    const pad = 10;
    const rect = el.getBoundingClientRect();
    const w = rect.width || 260;
    const hgt = rect.height || 66;
    const maxX = Math.max(pad, window.innerWidth - w - pad);
    const maxY = Math.max(pad, window.innerHeight - hgt - pad);
    return {
      x: Math.min(Math.max(pad, x), maxX),
      y: Math.min(Math.max(pad, y), maxY)
    };
  };

  el.addEventListener('pointerdown', e => {
    if (!el.classList.contains('mini')) return;
    if (e.target.closest('button')) return;
    const rect = el.getBoundingClientRect();
    drag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top
    };
    moved = false;
    el.classList.add('dragging');
    try { el.setPointerCapture(e.pointerId); } catch {}
  });

  el.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pointerId || !el.classList.contains('mini')) return;
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4) {
      moved = true;
    }
    const pos = clampPos(e.clientX - drag.offsetX, e.clientY - drag.offsetY);
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.left = pos.x + 'px';
    el.style.top = pos.y + 'px';
  });

  const endDrag = e => {
    if (!drag || (e && e.pointerId !== drag.pointerId)) return;
    try { el.releasePointerCapture(drag.pointerId); } catch {}
    drag = null;
    el.classList.remove('dragging');
    setTimeout(() => { moved = false; }, 0);
  };

  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);

  const onResize = () => {
    if (!el.classList.contains('mini') || !el.isConnected || !el.style.left) return;
    const rect = el.getBoundingClientRect();
    const pos = clampPos(rect.left, rect.top);
    el.style.left = pos.x + 'px';
    el.style.top = pos.y + 'px';
  };
  window.addEventListener('resize', onResize);

  let t;
  const wake = () => {
    el.classList.remove('idle');
    clearTimeout(t);
    if (el.classList.contains('live') && video && !el.classList.contains('mini')) {
      t = setTimeout(() => el.classList.add('idle'), 3500);
    }
  };
  el.addEventListener('pointermove', wake);
  el.addEventListener('click', wake);

  return {
    el, rv, lv, au, stt, mt, bar, who, wake, mini, ver, wm, mend,
    wasDragged: () => moved,
    cleanup: () => window.removeEventListener('resize', onResize)
  };
}

const setStatus = (c, t) => {
  c.ui.stt.textContent = t;
  c.ui.mt.textContent = t;
};

const setMini = (c, on) => {
  c.ui.el.classList.toggle('mini', on);
  if (!on) {
    c.ui.el.style.left = '';
    c.ui.el.style.top = '';
    c.ui.el.style.right = '';
    c.ui.el.style.bottom = '';
  }
};

function watermark(c) {
  const wm = c.ui.wm;
  const txt = () => (A.label || '') + ' · ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const place = () => {
    wm.replaceChildren(...[0, 1, 2].map(() => {
      const s = h('span', null, txt());
      s.style.left = (4 + Math.random() * 62) + '%';
      s.style.top = (10 + Math.random() * 76) + '%';
      return s;
    }));
  };
  place();
  c.wmTimer = setInterval(place, 9000);
}

async function flushIce(c) {
  if (!c || c.ended || !c.pc || c.pc.signalingState === 'closed') return;
  if (!c.pc.remoteDescription) return;
  while (c.pendingIce.length) {
    const cand = c.pendingIce.shift();
    if (!cand || c.ended || c.pc.signalingState === 'closed') return;
    try {
      await c.pc.addIceCandidate(cand);
    } catch {}
  }
}

function createCallState({ id, peer, video, key, stream, caller, iceConfig }) {
  return {
    id,
    peer,
    video: !!video,
    key,
    aad: 'call_' + id,
    pc: new RTCPeerConnection(iceConfig),
    stream,
    subs: [],
    pendingIce: [],
    ui: windowUi(peer, video),
    caller: !!caller,
    t0: 0,
    tick: null,
    timeout: null,
    iceRetry: null,
    wmTimer: null,
    ended: false,
    facing: 'user',
    speaker: true,
    outcome: ''
  };
}

// ---------- outgoing ----------
export async function startCall(peer, video) {
  if (st || busyLock) return A.toast('Zəng davam edir');
  if (!(window.RTCPeerConnection && navigator.mediaDevices)) {
    return A.toast('Bu brauzer zəngləri dəstəkləmir (HTTPS lazımdır)');
  }
  busyLock = true;
  let key, stream, iceConfig;
  try {
    key = await A.getKey(peer.uid);
    iceConfig = await getIceConfig();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: video ? { facingMode: 'user' } : false
    });
  } catch (e) {
    busyLock = false;
    return A.toast(key ? 'Mikrofon/kamera icazəsi verilmədi' : ('🔒 ' + e.message));
  }

  const ref = doc(collection(db, 'calls'));
  const id = ref.id;
  const c = createCallState({ id, peer, video, key, stream, caller: true, iceConfig });
  st = c;
  busyLock = false;

  setupCommon(c, stream);
  setStatus(c, 'Zəng edilir...');
  controls(c);
  startRing('out');
  if (video) watermark(c);

  try {
    const offer = await c.pc.createOffer();
    if (c.ended || st !== c) return;
    await setDoc(ref, {
      from: uid,
      to: peer.uid,
      video: !!video,
      state: 'ringing',
      createdAt: serverTimestamp(),
      offer: await E.encrypt(key, { sdp: offer.sdp, type: offer.type }, c.aad)
    });
    if (c.ended || st !== c || c.pc.signalingState === 'closed') return;
    await c.pc.setLocalDescription(offer);
  } catch (e) {
    console.error(e);
    A.toast('Zəng başlamadı');
    return finish(false);
  }

  c.subs.push(onSnapshot(ref, async s => {
    if (!st || st.id !== id || c.ended || !s.exists()) return;
    const d = s.data();
    if (d.answer && !c.pc.currentRemoteDescription && c.pc.signalingState !== 'closed') {
      try {
        const ans = await E.decrypt(key, d.answer, c.aad);
        if (c.ended || st !== c || c.pc.signalingState === 'closed') return;
        await c.pc.setRemoteDescription(ans);
        await flushIce(c);
        if (c.ended || st !== c) return;
        setStatus(c, 'Qoşulur...');
        stopRing();
      } catch (e) {
        console.error(e);
        A.toast('Zəng açılmadı');
        finish(true);
        return;
      }
    }
    if (['declined', 'busy', 'missed', 'ended'].includes(d.state)) {
      if (!c.t0) c.outcome = d.state;
      A.toast(
        d.state === 'declined' ? 'Zəng rədd edildi'
          : d.state === 'busy' ? 'Xətt məşğuldur'
            : d.state === 'missed' ? 'Cavab verilmədi'
              : 'Zəng bitdi'
      );
      finish(false);
    }
  }));

  listenIce(c);

  c.timeout = setTimeout(() => {
    if (st && st.id === id && !c.ended && !c.t0) {
      c.outcome = 'missed';
      updateDoc(ref, { state: 'missed', endedAt: serverTimestamp() }).catch(() => {});
      A.toast('Cavab verilmədi');
      finish(false);
    }
  }, RING_MS);
}

// ---------- incoming ----------
async function incoming(d) {
  const peer = await A.loadUser(d.from);
  if (!peer || st || busyLock) return;

  const card = h('div', 'incall');
  const av = h('div', 'av sm');
  const tx = h('div', 'grow');
  const btns = h('div', 'icbt');

  startRing('in');
  A.avatar(av, peer.name, peer.photoURL);
  tx.append(h('b', null, peer.name), h('div', 's', d.video ? '🎥 Gələn video zəng' : '📞 Gələn səsli zəng'));
  card.append(av, tx, btns);
  document.body.append(card);

  const ref = doc(db, 'calls', d.id);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    stopRing();
    card.classList.add('out');
    setTimeout(() => card.remove(), 200);
    un();
    clearTimeout(tm);
  };

  const un = onSnapshot(ref, s => {
    if (!s.exists() || s.data().state !== 'ringing') close();
  }, () => {});
  const tm = setTimeout(close, RING_MS);

  const no = h('button', 'cb red sm');
  const yes = h('button', 'cb green sm');
  no.append(makeIcon('phone', '📞'));
  yes.append(makeIcon(d.video ? 'video' : 'phone', d.video ? '🎥' : '📞'));
  no.setAttribute('aria-label', 'Rədd et');
  yes.setAttribute('aria-label', 'Cavabla');

  no.onclick = () => {
    close();
    updateDoc(ref, { state: 'declined', endedAt: serverTimestamp() }).catch(() => {});
  };
  yes.onclick = () => {
    close();
    accept(d, peer);
  };
  btns.append(no, yes);
}

async function accept(d, peer) {
  if (st || busyLock) return;
  busyLock = true;
  let key, stream, iceConfig;
  try {
    key = await A.getKey(peer.uid);
    iceConfig = await getIceConfig();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: d.video ? { facingMode: 'user' } : false
    });
  } catch (e) {
    busyLock = false;
    if (!key) return A.toast('🔒 ' + e.message);
    updateDoc(doc(db, 'calls', d.id), { state: 'declined', endedAt: serverTimestamp() }).catch(() => {});
    return A.toast('Mikrofon/kamera icazəsi verilmədi');
  }

  const ref = doc(db, 'calls', d.id);
  const c = createCallState({ id: d.id, peer, video: d.video, key, stream, caller: false, iceConfig });
  st = c;
  busyLock = false;

  setupCommon(c, stream);
  setStatus(c, 'Qoşulur...');
  controls(c);
  if (d.video) watermark(c);

  try {
    const offer = await E.decrypt(key, d.offer, c.aad);
    if (c.ended || st !== c || c.pc.signalingState === 'closed') return;
    await c.pc.setRemoteDescription(offer);
    await flushIce(c);
    if (c.ended || st !== c || c.pc.signalingState === 'closed') return;
    const ans = await c.pc.createAnswer();
    if (c.ended || st !== c || c.pc.signalingState === 'closed') return;
    await updateDoc(ref, {
      answer: await E.encrypt(key, { sdp: ans.sdp, type: ans.type }, c.aad),
      state: 'active',
      startedAt: serverTimestamp()
    });
    if (c.ended || st !== c || c.pc.signalingState === 'closed') return;
    await c.pc.setLocalDescription(ans);
  } catch (e) {
    console.error(e);
    A.toast('Zəng açılmadı');
    return finish(true);
  }

  listenIce(c);

  c.subs.push(onSnapshot(ref, s => {
    if (st && st.id === d.id && !c.ended && s.exists() && ['ended', 'missed', 'declined'].includes(s.data().state)) {
      A.toast('Zəng bitdi');
      finish(false);
    }
  }));
}

// ---------- shared ----------
function setupCommon(c, stream) {
  const rs = new MediaStream();
  stream.getTracks().forEach(t => {
    const sn = c.pc.addTrack(t, stream);
    if (t.kind === 'video') c.vsender = sn;
  });
  c.ui.lv.srcObject = stream;
  c.ui.lv.classList.toggle('hidden', !c.video);

  c.pc.ontrack = e => {
    if (c.ended) return;
    const srcStream = e.streams && e.streams[0];
    if (srcStream) {
      srcStream.getTracks().forEach(t => {
        if (!rs.getTracks().some(x => x.id === t.id)) rs.addTrack(t);
      });
    } else if (e.track && !rs.getTracks().some(x => x.id === e.track.id)) {
      rs.addTrack(e.track);
    }
    c.ui.rv.srcObject = rs;
    c.ui.au.srcObject = rs;
    if (c.video) c.ui.rv.play().catch(() => {});
    else c.ui.au.play().catch(() => {});
  };

  c.pc.onicecandidate = async e => {
    if (!e.candidate || !st || st.id !== c.id || c.ended) return;
    try {
      await addDoc(collection(db, 'calls', c.id, 'ice'), {
        from: uid,
        ...await E.encrypt(c.key, { c: e.candidate.toJSON() }, c.aad)
      });
    } catch {}
  };

  c.pc.onconnectionstatechange = () => {
    if (st !== c || c.ended) return;
    const s = c.pc.connectionState;
    if (s === 'connected') {
      clearTimeout(c.iceRetry);
      stopRing();
      c.ui.el.classList.add('live');
      c.ui.wake();
      if (!c.t0) {
        c.t0 = Date.now();
        clearTimeout(c.timeout);
        c.tick = setInterval(() => {
          if (!c.ended) setStatus(c, mmss(Math.floor((Date.now() - c.t0) / 1000)));
        }, 1000);
        setStatus(c, '00:00');
      } else {
        setStatus(c, mmss(Math.floor((Date.now() - c.t0) / 1000)));
      }
    } else if (s === 'disconnected') {
      setStatus(c, 'Yenidən qoşulur...');
      clearTimeout(c.iceRetry);
      c.iceRetry = setTimeout(() => {
        if (!c.ended && st === c && c.pc.connectionState === 'disconnected' && typeof c.pc.restartIce === 'function') {
          c.pc.restartIce();
        }
      }, 2500);
    } else if (s === 'failed') {
      if (typeof c.pc.restartIce === 'function' && !c.didRestartIce) {
        c.didRestartIce = true;
        setStatus(c, 'Yenidən qoşulur...');
        c.pc.restartIce();
        clearTimeout(c.iceRetry);
        c.iceRetry = setTimeout(() => {
          if (!c.ended && st === c && c.pc.connectionState === 'failed') {
            A.toast('Qoşulmaq alınmadı. Şəbəkə bağlantını əngəlləyə bilər.');
            finish(true);
          }
        }, 6000);
      } else {
        A.toast('Qoşulmaq alınmadı. Şəbəkə bağlantını əngəlləyə bilər.');
        finish(true);
      }
    }
  };
}

function listenIce(c) {
  c.subs.push(onSnapshot(
    query(collection(db, 'calls', c.id, 'ice'), where('from', '==', c.peer.uid)),
    s => {
      s.docChanges().forEach(async ch => {
        if (ch.type !== 'added' || !st || st.id !== c.id || c.ended) return;
        try {
          const { c: cand } = await E.decrypt(c.key, ch.doc.data(), c.aad);
          if (!cand || c.ended || st !== c || !c.pc || c.pc.signalingState === 'closed') return;
          if (!c.pc.remoteDescription) {
            c.pendingIce.push(cand);
          } else {
            await c.pc.addIceCandidate(cand);
          }
        } catch {}
      });
    },
    () => {}
  ));
}

const cameras = async () => {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
  } catch {
    return [];
  }
};

async function flip(c) {
  if (!c || c.ended || !c.video || c.flipping) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;

  c.flipping = true;
  const old = c.stream ? c.stream.getVideoTracks()[0] : null;
  const wasOn = old ? old.enabled : true;
  const prevFacing = c.facing || 'user';
  const next = prevFacing === 'user' ? 'environment' : 'user';

  try {
    let track = null;
    if (old && old.applyConstraints) {
      try {
        await old.applyConstraints({ facingMode: { exact: next } });
        if ((old.getSettings().facingMode || next) === next) track = old;
      } catch {}
    }
    if (!track) {
      const cams = await cameras();
      let cons = { facingMode: { exact: next } };
      if (cams.length > 1 && old) {
        const cur = old.getSettings().deviceId;
        const other = cams.find(d => d.deviceId && d.deviceId !== cur);
        if (other) cons = { deviceId: { exact: other.deviceId } };
      }
      if (old) old.stop();
      let ns;
      try {
        ns = await navigator.mediaDevices.getUserMedia({ video: cons });
      } catch {
        ns = await navigator.mediaDevices.getUserMedia({ video: { facingMode: next } });
      }
      track = ns.getVideoTracks()[0];
      if (!track) throw new Error('NO_VIDEO_TRACK');
      const sender = c.vsender || c.pc.getSenders().find(s => s.track && s.track.kind === 'video');
      if (sender) await sender.replaceTrack(track);
      if (c.stream) {
        if (old) c.stream.removeTrack(old);
        c.stream.addTrack(track);
      }
    }

    track.enabled = wasOn;
    c.facing = track.getSettings().facingMode || next;
    c.ui.lv.srcObject = new MediaStream(c.stream.getTracks());
    c.ui.lv.classList.toggle('no-mirror', c.facing !== 'user');
    c.ui.lv.style.transform = c.facing === 'user' ? 'scaleX(-1)' : 'none';
    c.ui.lv.play().catch(() => {});
  } catch (e) {
    console.error(e);
    c.facing = prevFacing;
    c.ui.lv.classList.toggle('no-mirror', prevFacing !== 'user');
    c.ui.lv.style.transform = prevFacing === 'user' ? 'scaleX(-1)' : 'none';
    A.toast('Kamera dəyişmədi');
  } finally {
    c.flipping = false;
  }
}

async function speaker(c, b) {
  const outs = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === 'audiooutput');
  if (outs.length < 2) {
    c.speaker = !c.speaker;
    b.classList.toggle('off', !c.speaker);
    const targetEl = c.video ? c.ui.rv : c.ui.au;
    targetEl.volume = c.speaker ? 1 : 0.65;
    return;
  }
  c.sink = ((c.sink || 0) + 1) % outs.length;
  try {
    await c.ui.au.setSinkId(outs[c.sink].deviceId);
    await c.ui.rv.setSinkId(outs[c.sink].deviceId);
    b.classList.toggle('off', c.sink !== 0);
  } catch {
    A.toast('Dinamik dəyişmədi');
  }
}

async function controls(c) {
  const mute = roundBtn('', 'Mikrofon', makeIcon('mic', '🎤'), () => {
    const t = c.stream.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    mute.b.classList.toggle('off', !t.enabled);
  });
  const msg = roundBtn('', 'Mesaj', makeIcon('comment', '💬'), () => {
    setMini(c, true);
    if (A.openChat) A.openChat(c.peer.uid);
  });
  const code = roundBtn('', 'Kod', makeIcon('shield', '🛡️'), () => {
    setMini(c, true);
    if (A.verify) A.verify(c.peer);
  });
  const end = roundBtn('red', 'Bitir', makeIcon('phone', '📞'), () => finish(true));
  const items = [];
  const spk = 'setSinkId' in HTMLMediaElement.prototype
    ? roundBtn('', 'Dinamik', makeIcon('speaker', '🔊'), () => speaker(c, spk.b))
    : null;

  if (c.video) {
    const cam = roundBtn('', 'Kamera', makeIcon('video', '🎥'), () => {
      const t = c.stream.getVideoTracks()[0];
      if (!t) return;
      t.enabled = !t.enabled;
      cam.b.classList.toggle('off', !t.enabled);
      c.ui.lv.classList.toggle('dim', !t.enabled);
    });
    const many = (await cameras()).length > 1 || matchMedia('(pointer:coarse)').matches;
    items.push(
      mute.w,
      cam.w,
      ...(many ? [roundBtn('', 'Çevir', makeIcon('flip', '🔄'), () => flip(c)).w] : []),
      ...(spk ? [spk.w] : []),
      msg.w,
      end.w
    );
  } else {
    items.push(...(spk ? [spk.w] : []), msg.w, mute.w, code.w, end.w);
  }

  c.ui.bar.replaceChildren(...items);
  c.ui.mini.onclick = e => {
    e.stopPropagation();
    setMini(c, true);
  };
  c.ui.ver.onclick = e => {
    e.stopPropagation();
    setMini(c, true);
    if (A.verify) A.verify(c.peer);
  };
  c.ui.mend.onclick = e => {
    e.stopPropagation();
    finish(true);
  };
  c.ui.el.addEventListener('click', e => {
    if (c.ui.wasDragged()) return;
    if (c.ui.el.classList.contains('mini') && !e.target.closest('.cb')) setMini(c, false);
  });
}

function finish(notify) {
  const c = st;
  if (!c || c.ended) return;
  c.ended = true;
  st = null;
  busyLock = false;

  clearTimeout(c.timeout);
  clearTimeout(c.iceRetry);
  clearInterval(c.tick);
  clearInterval(c.wmTimer);
  stopRing();

  c.subs.forEach(f => { try { f(); } catch {} });
  c.pendingIce = [];
  try { c.ui.cleanup?.(); } catch {}

  if (notify) {
    updateDoc(doc(db, 'calls', c.id), { state: 'ended', endedAt: serverTimestamp() }).catch(() => {});
  }
  if (c.caller && A.onEnd) {
    A.onEnd({
      peer: c.peer.uid,
      video: c.video,
      outcome: c.t0 ? 'done' : (c.outcome || 'canceled'),
      dur: c.t0 ? Math.round((Date.now() - c.t0) / 1000) : 0
    });
  }
  try {
    c.stream.getTracks().forEach(t => t.stop());
    c.pc.close();
  } catch {}

  c.ui.el.classList.add('out');
  setTimeout(() => c.ui.el.remove(), 220);
}