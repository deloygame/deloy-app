// 3D emoji (Microsoft Fluent Emoji, MIT licence) shown as images; emoji not in this set fall back to the system font.
export const SETS = {"Üzlər": ["😀", "😃", "😄", "😁", "😆", "😅", "😂", "🤣", "😊", "😇", "🙂", "😉", "😌", "😍", "🥰", "😘", "😗", "😋", "😛", "😜", "🤪", "😎", "🤩", "🥳", "😏", "😒", "😞", "😔", "😟", "😕", "🙁", "😣", "😖", "😫", "😩", "🥺", "😢", "😭", "😤", "😠", "😡", "🤬", "🤯", "😳", "🥵", "🥶", "😱", "😨", "😰", "😥", "😓", "🤗", "🤔", "🤭", "🤫", "😶", "😐", "😑", "😬", "🙄", "😯", "😮", "😲", "🥱", "😴", "🤤", "😪", "😵", "🤐", "🥴", "🤢", "🤮", "🤧", "😷", "🤒", "🤕", "🥲", "🫠"], "Jestlər": ["👍", "👎", "👌", "✌", "🤞", "🤟", "🤘", "🤙", "👈", "👉", "👆", "👇", "☝", "✋", "🤚", "🖐", "🖖", "👋", "🤝", "🙏", "💪", "👏", "🙌", "👐", "🤲", "🫶", "🫡"], "Ürəklər": ["❤", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔", "❣", "💕", "💞", "💓", "💗", "💖", "💘", "💝"], "Digər": ["🔥", "✨", "⭐", "🌟", "💫", "🎉", "🎊", "🎈", "🎁", "🏆", "🥇", "💯", "✅", "❌", "⚠", "❓", "❗", "💤", "💥", "💦", "🌈", "☀", "🌙", "⚡", "❄", "🍕", "🍔", "🍟", "🍿", "🍩", "🍪", "🎂", "☕", "🍺", "⚽", "🏀", "🎮", "🎵", "🎧", "📚", "✏", "💻", "📱", "📷", "🚗", "✈", "🏠", "🐶", "🐱", "🐼", "🦁", "🐵", "🙈", "🙉", "🙊", "👀", "🧠", "💀", "👻", "🤡", "🎯"]};
const norm = s => s.replace(/\ufe0f/g, '');
const ALL = new Set(Object.values(SETS).flat().map(norm));
const key = ch => [...norm(ch)].map(c => c.codePointAt(0).toString(16)).join('-');
const SEQ = '\\p{Extended_Pictographic}(?:\\ufe0f|\\p{Emoji_Modifier}|\\u200d\\p{Extended_Pictographic})*';
export const supported = ch => ALL.has(norm(ch));
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
export function img(ch, cls = 'emj') { const i = el('img', cls); i.alt = ch; i.draggable = false; i.onerror = () => { i.onerror = null; if (i.isConnected || i.parentNode) i.replaceWith(document.createTextNode(ch)); else { i.removeAttribute('src'); } }; i.src = 'emoji/' + key(ch) + '.webp'; return i; }
// replace supported emoji inside the text of an element with images (links and other nodes stay as they are)
export function emojify(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = []; for (let n; (n = w.nextNode());) nodes.push(n);
  nodes.forEach(n => {
    const t = n.nodeValue, re = new RegExp(SEQ, 'gu'); if (!new RegExp(SEQ, 'u').test(t)) return;
    const f = document.createDocumentFragment(); let i = 0, m;
    while ((m = re.exec(t))) { if (m.index > i) f.append(t.slice(i, m.index)); f.append(supported(m[0]) ? img(m[0]) : m[0]); i = m.index + m[0].length; }
    if (i < t.length) f.append(t.slice(i)); n.replaceWith(f);
  });
}
// 1 to 3 supported emoji and nothing else -> shown big, without a bubble (like Telegram)
export function onlyEmoji(text) {
  let n = 0; const rest = (text || '').trim().replace(new RegExp(SEQ, 'gu'), m => { if (supported(m)) n++; else n = 99; return ''; });
  return rest.replace(/\s/g, '') === '' && n >= 1 && n <= 3 ? n : 0;
}
export const QUICK = ['❤', '👍', '😂', '😮', '😢', '🙏', '🔥'];
// emoji panel: category tabs + grid
export function picker(onPick) {
  const w = el('div', 'epk'), tabs = el('div', 'epk-tabs'), body = el('div', 'epk-body');
  Object.entries(SETS).forEach(([name, list], i) => {
    const t = el('button', 'epk-tab'); t.type = 'button'; t.title = name; t.append(img(list[0], 'emj s')); tabs.append(t);
    const sec = el('div', 'epk-sec'), g = el('div', 'epk-grid'); sec.append(el('div', 'epk-cap', name.toUpperCase()));
    list.forEach(ch => { const b = el('button', 'epk-b'); b.type = 'button'; b.append(img(ch, 'emj m')); b.onclick = () => onPick(ch); g.append(b); });
    sec.append(g); body.append(sec); t.onclick = () => body.scrollTo({ top: sec.offsetTop - 6, behavior: 'smooth' });
  });
  w.append(tabs, body); return w;
}
// reaction bar above the message menu: quick reactions + "more"
export function reactionBar(onPick, mine, onMore) {
  const bar = el('div', 'rbar2');
  QUICK.forEach(ch => { const b = el('button', 'rb' + (mine && norm(mine) === norm(ch) ? ' on' : '')); b.type = 'button'; b.append(img(ch, 'emj r')); b.onclick = e => { e.stopPropagation(); onPick(ch); }; bar.append(b); });
  if (onMore) { const m = el('button', 'rb rbmore'); m.type = 'button'; m.textContent = '⌄'; m.setAttribute('aria-label', 'Daha çox'); m.onclick = e => { e.stopPropagation(); onMore(); }; bar.append(m); }
  return bar;
}
