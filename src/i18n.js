// SpaceDream i18n: English is the game's own language (it stays in the code as is); other languages are
// dictionaries laid over the English text that reaches the screen. Keys are the English strings themselves.
//   'Sell cargo': 'Продати вантаж'                                       exact line
//   'Sold {#n} units for {#cr} cr.': 'Продано {n} {n|одиницю|одиниці|одиниць} за {cr} кр.'   a pattern
// {x} matches any text and is translated too when it is known (ore names, moods…); {#n} matches only a number
// (+5, −2, 0.5, 40%); {s@stage} translates the value with a context ('stage|close'); {n|a|b|c} picks a plural form.
// '@@(mood)': '(настрій)' replaces a piece inside a line that has no other translation (labels in the dice line).
// Lines joined with " · ", "; " or made of sentences are translated part by part; anything without a translation
// stays English. Text written by the player or the model is never touched (see SKIP in watch()); a game line inside a
// chat message carries data-tr and is translated.
(function (root) {
  'use strict';
  const dicts = {};          // lang -> { exact: Map, patterns: [{ re, names, ctxs, to, weight }], inline: [[from, to]] }
  const NAMES = { en: 'English', uk: 'Українська', ru: 'Русский' };
  const CHAT = { en: 'English', uk: 'Ukrainian', ru: 'Russian' };   // the conversation language the model is told
  let lang = 'en';
  const cache = new Map(), outputs = new Set(), misses = new Set();
  const MAXD = 12;   // how deep values and parts are translated
  const BREAK = / · |[.!?)]\s+[A-Z("]/;
  const WEAK = 4;   // a pattern with less own text than this is tried last   // a value that holds this spans parts or sentences

  const escRe = s => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  const NUM = '([+\\-−±~]?\\d+(?:[.,]\\d+)?%?)';
  function compile(key, to) {
    const names = [], ctxs = [], wide = [];
    const parts = key.split(/\{([#*]?\w+(?:@\w+)?)\}/);
    let re = '^', literal = 0;
    parts.forEach((p, i) => {
      if (i % 2) {
        const num = p[0] === '#', [name, ctx] = p.replace(/^[#*]/, '').split('@');
        names.push(name); ctxs.push(ctx || null); wide.push(p[0] === '*');
        re += num ? NUM : '([\\s\\S]+?)';
        if (num) literal += 1;
      } else { re += escRe(p); literal += p.length; }
    });
    // a name used more than once in the key ({x} ({x}), {#n}/{#n}) fills in order: the k-th plain slot of the translation takes
    // the k-th value; a plural form ({n|…}) follows the slot of that name used last
    if (new Set(names).size < names.length) {
      const seen = {};
      names.forEach((n, i) => { seen[n] = (seen[n] || 0) + 1; if (seen[n] > 1) names[i] = n + '_' + seen[n]; });
      const used = {}, last = {};
      to = String(to).replace(/\{(\w+)((?:\|[^|}]*)+)?\}/g, (m, n, forms) => {
        if (!seen[n] || seen[n] < 2) return m;
        if (forms) return '{' + (last[n] || n) + forms + '}';
        used[n] = (used[n] || 0) + 1; last[n] = used[n] > 1 ? n + '_' + used[n] : n;
        return '{' + last[n] + '}';
      });
    }
    return { re: new RegExp(re + '$'), names, ctxs, wide, to, weight: literal };
  }
  function add(l, table) {
    const d = dicts[l] || (dicts[l] = { exact: new Map(), patterns: [], inline: [] });
    for (const [k, v] of Object.entries(table)) {
      if (k.startsWith('@@')) d.inline.push([k.slice(2), v]);
      else if (/\{[#*]?\w+(@\w+)?\}/.test(k)) d.patterns.push(compile(k, v));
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

  // parentheses in a value must pair up: "success); affinity +1 (you" is two items, not one value
  function balanced(v) {
    let n = 0;
    for (const ch of v) { if (ch === '(') n++; else if (ch === ')' && --n < 0) return false; }
    return n === 0;
  }
  function byPattern(s, d, depth, strong) {
    for (const p of d.patterns) {
      if ((p.weight >= WEAK) !== strong) continue;
      const m = s.match(p.re);
      // a value never swallows another sentence or part of the line, unless the slot says so ({*desc})
      if (!m || p.names.some((n, i) => !p.wide[i] && (BREAK.test(m[i + 1]) || !balanced(m[i + 1])))) continue;
      const vals = {};
      p.names.forEach((n, i) => {
        const v = m[i + 1], cx = p.ctxs[i];
        vals[n] = cx && d.exact.has(cx + '|' + v) ? d.exact.get(cx + '|' + v) : depth < MAXD ? one(v, d, depth + 1) : v;
      });
      return fill(p.to, vals);
    }
    return null;
  }
  function core(s, d, depth) {
    if (d.exact.has(s)) return d.exact.get(s);
    const strong = byPattern(s, d, depth, true);
    if (strong != null) return strong;
    // symbols around the words (level pips, icons): translate the words, keep the symbols
    const sym = s.match(/^([^A-Za-z]*?)([A-Za-z][\s\S]*?)([\s●○◆✓⚔▶◀❚⚠]*)$/);
    if (sym && (sym[1] || sym[3]) && /[●○◆✓⚔▶◀❚⚠]/.test(sym[1] + sym[3])) {
      const t = core(sym[2], d, depth + 1);
      if (t != null) return sym[1] + t + sym[3];
    }
    if (depth < MAXD) {
      // a line made of parts: translate each part
      // bigger units first: lines, " · " parts, sentences, then "; " parts
      for (const sep of ['\n', ' · ', 'SENTENCE', '; ']) {
        const parts = sep === 'SENTENCE' ? s.split(/(?<=[.!?])\s+(?=[A-Z"(])/) : s.includes(sep) ? s.split(sep) : [s];
        if (parts.length < 2) continue;
        const out = parts.map(x => one(x, d, depth + 1));
        if (out.some((x, i) => x !== parts[i])) return out.join(sep === 'SENTENCE' ? ' ' : sep);
      }
      // a list ("affinity +1, intimacy +1"): only when every item has a translation
      if (s.includes(', ')) {
        const parts = s.split(', ');
        const out = parts.map(x => core(x.trim(), d, depth + 1));
        if (out.every(x => x != null)) return out.join(', ');
      }
    }
    // patterns that are almost all values ("{g} ×{#n}") come after the line is split into parts
    const weak = byPattern(s, d, depth, false);
    if (weak != null) return weak;
    // labels inside a line with no other translation (e.g. "9 − 2 (relationship) + 1 (mood) = 8")
    if (d.inline.length) {
      let t = s;
      for (const [a, b] of d.inline) t = t.split(a).join(b);
      if (t !== s) return t;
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
      if (!el || (el.closest(SKIP) && !el.closest('[data-tr]'))) return;
      const cx = el.closest('[data-ctx]');
      const v = node.nodeValue, t = tr(v, cx && cx.dataset.ctx);
      if (t !== v) node.nodeValue = t;
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.closest(SKIP.replace('textarea,input,', '')) && !node.closest('[data-tr]')) {   // 0.15.3: a game line inside a chat message (data-tr) is still the game's
      if (node.querySelectorAll) for (const x of Array.from(node.querySelectorAll('[data-tr]'))) if (!x.parentElement.closest('[data-tr]')) translateTree(x);
      return;
    }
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
