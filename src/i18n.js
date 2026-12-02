// SpaceDream i18n: English is the game's own language (it stays in the code as is); other languages are
// dictionaries laid over the English text that reaches the screen. Keys are the English strings themselves.
//   'Sell cargo': 'Продати вантаж'                         exact line
//   'Sold {n} units for {cr} cr.': 'Продано {n} {n|одиницю|одиниці|одиниць} за {cr} кр.'   a pattern with values
// A value in {} is translated too when it is a known word (ore names, ranges…); {n|a|b|c} picks a plural form.
// Lines joined with " · " are translated part by part; anything without a translation stays English.
// Text written by the player or the model is never touched (see SKIP in watch()).
(function (root) {
  'use strict';
  const dicts = {};          // lang -> { exact: Map, patterns: [{ re, names, to, weight }] }
  const NAMES = { en: 'English', uk: 'Українська', ru: 'Русский' };
  const CHAT = { en: 'English', uk: 'Ukrainian', ru: 'Russian' };   // the conversation language the model is told
  let lang = 'en';
  const cache = new Map(), outputs = new Set(), misses = new Set();

  const escRe = s => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  function compile(key, to) {
    const names = [];
    const parts = key.split(/\{(\w+)\}/);
    let re = '^', literal = 0;
    parts.forEach((p, i) => {
      if (i % 2) { names.push(p); re += '([\\s\\S]+?)'; }
      else { re += escRe(p); literal += p.length; }
    });
    return { re: new RegExp(re + '$'), names, to, weight: literal };
  }
  function add(l, table) {
    const d = dicts[l] || (dicts[l] = { exact: new Map(), patterns: [] });
    for (const [k, v] of Object.entries(table)) {
      if (/\{\w+\}/.test(k)) d.patterns.push(compile(k, v));
      else d.exact.set(k, v);
    }
    d.patterns.sort((a, b) => b.weight - a.weight);
    cache.clear();
  }
  // Ukrainian and Russian plural forms: 1 / 2-4 / 5+ (fractions take the 2-4 form).
  function pluralIndex(n) {
    n = Math.abs(Number(n));
    if (!Number.isInteger(n)) return 1;
    const a = n % 10, b = n % 100;
    return a === 1 && b !== 11 ? 0 : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 1 : 2;
  }
  function fill(to, vals) {
    return to.replace(/\{(\w+)((?:\|[^|}]*)+)?\}/g, (m, name, forms) => {
      if (!(name in vals)) return m;
      if (forms) { const f = forms.slice(1).split('|'); const num = parseFloat(String(vals[name]).replace(/[^\d.\-]/g, '')); return f[Math.min(f.length - 1, isNaN(num) ? 2 : pluralIndex(num))]; }
      return vals[name];
    });
  }
  const wordy = s => /[A-Za-z]/.test(s);

  function core(s, d, depth) {
    if (d.exact.has(s)) return d.exact.get(s);
    for (const p of d.patterns) {
      const m = s.match(p.re);
      if (!m) continue;
      const vals = {};
      p.names.forEach((n, i) => { vals[n] = depth < 3 ? one(m[i + 1], d, depth + 1) : m[i + 1]; });
      return fill(p.to, vals);
    }
    // symbols around the words (level pips, icons): translate the words, keep the symbols
    const sym = s.match(/^([^A-Za-z]*?)([A-Za-z][\s\S]*?)([\s●○◆✓⚔▶◀❚⚠]*)$/);
    if (sym && (sym[1] || sym[3]) && /[●○◆✓⚔▶◀❚⚠]/.test(sym[1] + sym[3])) {
      const t = core(sym[2], d, depth + 1);
      if (t != null) return sym[1] + t + sym[3];
    }
    if (depth < 3) {
      // a line made of parts: translate each part
      for (const sep of [' · ', '; ', '\n']) {
        if (!s.includes(sep)) continue;
        const parts = s.split(sep);
        const out = parts.map(x => one(x, d, depth + 1));
        if (out.some((x, i) => x !== parts[i])) return out.join(sep);
      }
      // several sentences
      const sent = s.split(/(?<=[.!?])\s+(?=[A-Z"(])/);
      if (sent.length > 1) {
        const out = sent.map(x => one(x, d, depth + 1));
        if (out.some((x, i) => x !== sent[i])) return out.join(' ');
      }
    }
    return null;
  }
  function one(s, d, depth) {
    const m = String(s).match(/^(\s*)([\s\S]*?)(\s*)$/);
    const body = m[2];
    if (!body || !wordy(body)) return s;
    const t = core(body, d, depth);
    if (t == null) { if (depth === 0 && /[A-Za-z]{2}/.test(body)) misses.add(body); return s; }
    return m[1] + t + m[3];
  }
  // Translate one string into the current language. ctx picks a meaning for a word that has several
  // ('close' as a range vs. 'close' as a relationship stage): the dictionary key is 'ctx|word'.
  function tr(s, ctx) {
    if (lang === 'en' || s == null) return s;
    s = String(s);
    const d = dicts[lang];
    if (!d || outputs.has(s)) return s;
    if (ctx) { const t = s.trim(), k = ctx + '|' + t; if (d.exact.has(k)) { const r = s.replace(t, d.exact.get(k)); outputs.add(r); return r; } }
    if (cache.has(s)) return cache.get(s);
    const t = one(s, d, 0);
    if (cache.size > 5000) cache.clear();
    cache.set(s, t);
    if (t !== s) outputs.add(t);
    return t;
  }
  function setLang(l) { lang = dicts[l] || l === 'en' ? l : 'en'; cache.clear(); misses.clear(); }

  // ---- the page: translate every English text that appears, except what the player or the model wrote ----
  const SKIP = 'textarea,input,script,style,[data-notr],.msg,#say,.lyra span,.item .t,datalist';
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  function translateTree(node) {
    if (lang === 'en') return;
    if (node.nodeType === 3) {
      const el = node.parentElement;
      if (!el || el.closest(SKIP)) return;
      const cx = el.closest('[data-ctx]');
      const v = node.nodeValue, t = tr(v, cx && cx.dataset.ctx);
      if (t !== v) node.nodeValue = t;
      return;
    }
    if (node.nodeType !== 1 || node.closest(SKIP.replace('textarea,input,', ''))) return;
    for (const a of ATTRS) if (node.hasAttribute(a)) { const v = node.getAttribute(a), t = tr(v); if (t !== v) node.setAttribute(a, t); }
    if (node.matches('textarea,input')) return;
    for (const c of Array.from(node.childNodes)) translateTree(c);
  }
  function watch(rootEl) {
    if (typeof MutationObserver === 'undefined') return;
    translateTree(rootEl);
    new MutationObserver(list => {
      if (lang === 'en') return;
      for (const m of list) {
        if (m.type === 'characterData') translateTree(m.target);
        else for (const n of m.addedNodes) translateTree(n);
      }
    }).observe(rootEl, { childList: true, subtree: true, characterData: true });
  }

  const api = {
    add, tr, setLang, watch, pluralIndex,
    get lang() { return lang; },
    langs: () => ['en'].concat(Object.keys(dicts)),
    NAMES, CHAT, misses, dicts,
  };
  root.I18N = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
