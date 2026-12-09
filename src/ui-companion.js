// ---------- companion runtime (UI side of the contract) ----------
const KEY_KEY = 'spacedream.apikey', SPEND_KEY = 'spacedream.spend';
let comp = null, lastUsage = null, lastCheckTokens = null, pending = false, lastReactReal = 0, notes = [], commsSub = 'chat', models = [], optimistic = null, adultConfirm = false, clearConfirm = false;
const HINT_TEXT = { return_to_station: 'head back to the station', refuel: 'refuel', repair: 'repair the hull', sell_cargo: 'sell the cargo', avoid_hazard: 'stay away from cracked rocks', explore: 'explore further out', rest: 'take a break' };

function cs() { return state.companion; }
// Chat text: *an action* (or **an action**) is grey italic, "speech" / «speech» / “speech” is bright; the rest as written.
function fmt(t) {
  const re = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|("[^"\n]+"|«[^»\n]+»|“[^”\n]+”)/g;
  let out = '', last = 0, m; t = String(t == null ? '' : t);
  while ((m = re.exec(t))) {
    out += esc(t.slice(last, m.index)).replace(/\*/g, '');
    out += m[3] ? `<span class="sp">${esc(m[3])}</span>` : `<i class="ma">${esc(m[1] || m[2])}</i>`;
    last = re.lastIndex;
  }
  return out + esc(t.slice(last)).replace(/\*/g, '');
}
function ensureCompanion() {
  const c = cs();
  if (!c.character) c.character = Companion.defaultCharacter();
  if (!c.memory) c.memory = Companion.newMemory();
  if (c.character.looks == null && c.character.name === 'Lyra') c.character.looks = Companion.LYRA_LOOKS;   // 0.13.1: an older save's Lyra learns her looks
  // a free-text language from older versions ("Ukraine") becomes the name the model knows best
  const L = String(c.settings.lang || '');
  if (/^(укр|ukr)/i.test(L)) c.settings.lang = 'Ukrainian';
  else if (/^(рус|рос|russ)/i.test(L)) c.settings.lang = 'Russian';
  else if (/^(eng|англ)/i.test(L)) c.settings.lang = 'English';
  langFollow();
}
// 0.17.9 (fix, owner 07.12: Ukrainian speech, English *actions*): a new game's conversation language was 'English',
// so the prompt told the model to narrate in English while the player wrote Ukrainian. Until the player picks a
// language that differs from the interface, the conversation follows the interface language.
function langFollow() {
  const st = cs().settings;
  if (!st.langV) { st.langV = 2; if (st.lang === 'English') st.langSet = false; }   // older saves: the default English was never a choice
  if (!st.langSet && I18N.CHAT[I18N.lang]) st.lang = I18N.CHAT[I18N.lang];
}
function getKey() { try { return localStorage.getItem(KEY_KEY) || ''; } catch (e) { return ''; } }
let localModelList = [];   // what the PC server offered at the last check
const LTOKEN_KEY = 'spacedream.localtoken';   // 0.15.1: the PC server's API token (LM Studio), on this device only, never in a save
function getLocalToken() { try { return localStorage.getItem(LTOKEN_KEY) || ''; } catch (e) { return ''; } }
function setLocalToken(k) { try { if (k) localStorage.setItem(LTOKEN_KEY, k); else localStorage.removeItem(LTOKEN_KEY); } catch (e) {} }
function setKey(k) { try { if (k) localStorage.setItem(KEY_KEY, k); else localStorage.removeItem(KEY_KEY); } catch (e) {} }
function today() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
// 0.12.6: her idea (a flight or a light activity) became a button on the panel: redraw it
function ideaShown(res) {
  if (res && res.change) {   // 0.14.8: she changed on her own (the game checked it)
    const n = cs().character ? cs().character.name : 'She';
    sys(res.change.on ? `${n} put on ${res.change.name}.` : `${n} took off ${res.change.name}.`);
    if (typeof lookShow === 'function') lookShow();
  }
  if (res && (res.go || res.offer || res.invite || res.change) && typeof render === 'function') { panelKey = ''; render(); }
}
function spendDay() { try { const j = JSON.parse(localStorage.getItem(SPEND_KEY) || '{}'); return j.date === today() ? j : { date: today(), usd: 0 }; } catch (e) { return { date: today(), usd: 0 }; } }
function spent() { return Number(spendDay().usd) || 0; }
// 0.12.4: today's spend by kind: chat (the captain's messages, reports), react (automatic reactions), scene (time together), memory (upkeep), other
const SPEND_KINDS = [['chat', 'chat'], ['react', 'reactions'], ['scene', 'scenes'], ['memory', 'memory'], ['picture', 'pictures'], ['eyes', 'pictures shown'], ['other', 'other']];
function addSpend(c, kind) { if (!c) return; try { const j = spendDay(), by = Object.assign({}, j.by); const k = SPEND_KINDS.some(x => x[0] === kind) ? kind : 'other'; by[k] = (Number(by[k]) || 0) + c; localStorage.setItem(SPEND_KEY, JSON.stringify({ date: today(), usd: spent() + c, by })); } catch (e) {} }
function spendByKind() { const by = spendDay().by || {}; return SPEND_KINDS.filter(([k]) => by[k] > 0).map(([k, label]) => `${label} $${by[k].toFixed(4)}`).join(' · '); }
function live() { return !!(state && state.companion && state.companion.settings.provider !== 'stub'); }
function canSpend() { const st = cs().settings; return st.provider !== 'openrouter' || spent() < (Number(st.dailyLimit) || 0); }
function makeLLM() {
  const st = cs().settings;
  if (st.provider === 'openrouter') return Companion.openRouterLLM({ key: getKey(), model: st.model });
  if (st.provider === 'kobold') return Companion.localLLM(Object.assign(Companion.localOf(st), { token: getLocalToken() }));
  return Companion.stubLLM(cs().character.name);
}
function buildComp() {
  ensureCompanion();
  const c = cs();
  comp = Companion.create({ character: c.character, memory: c.memory, settings: c.settings, llm: makeLLM(), now: () => state.time });
  if (!Array.isArray(c.character.interests)) readInterests();
}
// Map the character sheet onto the game's hook catalog (her personal wants). One small call; the stub uses keywords.
let interestsBusy = false;
async function readInterests(fillEditor) {
  if (interestsBusy || !comp || (live() && !canSpend())) return;
  interestsBusy = true;
  try {
    const r = await comp.extractInterests(SD.HOOK_KEYS);
    addSpend(r.cost, 'memory');
    if (fillEditor && $('ce-interests')) { $('ce-interests').value = Companion.interestsToText(r.list); whyEl().textContent = r.list.length ? 'Suggested from the sheet. Check them and tap Save.' : 'Nothing fitting found in the sheet.'; }
    else { cs().character.interests = r.list; save(); renderAllChat(); }
  } catch (e) { if (fillEditor) whyEl().textContent = 'Could not read interests: ' + e.message; }
  finally { interestsBusy = false; }
}
// Diagnostics for cut-off replies: remember the last reply's token use and warn when it hit the limit.
function trackUsage(r) {
  if (r && r.usage) lastUsage = r.usage;
  if (r && r.classified) lastCheckTokens = r.classified.tokens;
  // the short cap on small reactions is intended: trimmed silently; only a real cut gets the red note
  if (r && r.cut && r.cut.limit >= Companion.CFG.replyTokens) note(`Reply cut off: hit the ${r.cut.limit}-token limit (${r.cut.out} output tokens, ${r.cut.reasoning} of them hidden reasoning); shown up to the last full sentence.`, 'bad');
}
function usageLine() {
  if (!lastUsage) return '';
  return ` · last reply: ${lastUsage.out}/${lastUsage.limit} tokens, ${lastUsage.reasoning} reasoning, end: ${lastUsage.finish || '?'}` +
    (lastCheckTokens != null ? ` · check: ${lastCheckTokens} tokens` : '');
}
function note(text, cls) { notes.push({ text, cls }); notes = notes.slice(-4); renderAllChat(); }
function showHint(h) { $('hint').textContent = h ? `${cs().character.name} suggests: ${HINT_TEXT[h]}` : ''; }

async function sendChat(text, inputEl) {
  text = String(text || '').trim();
  const pick = showPick;   // 0.19.0: a picture attached to these words
  if ((!text && !pick) || pending) return;
  if (live() && !canSpend()) { note('Daily AI spending limit reached. Raise it in Settings or switch to the test stub.', 'bad'); return; }
  if (!comp) buildComp();
  if (inputEl) inputEl.value = '';
  pending = true; notes = []; optimistic = text; optimisticPic = pick ? pick.id : null; showPick = null; renderShowChip(); renderAllChat();
  let failed = false, courseEvents = null, actEvents = null, seen0 = null;   // 0.11.3: course lines go to the journal after the captain's words and her answer
  try {
    // dice: the companion module asks whether this is an attempt; the game rolls and saves before she answers
    // 0.15.6: what each answer does lives in the logic (SD.chatHooks); here it is only saved and drawn
    const Hk = SD.chatHooks(state), saved = f => (...a) => { const v = f(...a); save(); return v; };
    const decide = saved(Hk.decide), onDecline = saved(Hk.onDecline), onPromise = saved(Hk.onPromise), onAppreciate = saved(Hk.onAppreciate);
    // 0.11.3: a course order — the game checks and sets the autopilot; what happened goes to her before she answers
    const onCourse = to => { const v = Hk.onCourse(to); courseEvents = Hk.out.course; if (courseEvents.some(e => e.type === 'inviteGo') && typeof openInterior === 'function') setTimeout(openInterior, 0);   // 0.12.6: "yes" to her idea of a flight
      save(); if (typeof render === 'function') { panelKey = ''; render(); } return v; };
    // 0.11.5: "let's play" — the game starts the real thing (its own roll, or none when it was her idea)
    const onActivity = key => { const v = Hk.onActivity(key); if (v) { actEvents = Hk.out.act; save(); } return v; };
    // 0.14.5: «put it on / take it off» — the game's own ask about her own thing (dice, her limits); the result goes to her
    const wearList = Hk.wearList;
    const onWear = w => { const v = Hk.onWear(w); if (v) { actEvents = Hk.out.act; save(); } return v; };
    let picture = null;
    if (pick) {   // 0.19.0: her eyes read it once (or the album remembers the words); the safety rules decide before she sees it
      const r = await showRead(pick);
      if (!r.ok) { note(r.why, 'bad'); failed = true; showPick = pick; renderShowChip(); return; }
      picture = { id: r.rec.id, desc: r.rec.desc, kind: r.rec.kind };
    }
    SD.noteTalk(state);   // talking to her is the "attention" she may want
    seen0 = state.companion.seen;   // if the line fails, the events she has not heard wait for the next call
    const r = await comp.chat(text, SD.getState(state), SD.drainEvents(state), SD.relView(state),
      { picture, decide, onDecline, onPromise, onAppreciate, onCourse, onActivity, onWear, intimate: SD.intimateNow(state), things: wearList.map(x => `${x.n} = ${x.name} (${x.worn ? 'wearing' : 'in her things'})`), acts: SD.offerKeys(state).map(k => `${k} = ${SD.ACTIVITIES[k].name.toLowerCase()}`), openGoals: SD.pressureView(state), agreed: SD.agreedGoals(state), wishes: SD.wantsView(state).map(w => ({ id: w.id, desc: w.desc })), full: SD.closeNow(state), herGo: (p => !p ? null : p.what === 'go' ? 'suggested flying ' + p.desc : 'invited the captain to ' + p.desc.replace(/^the /, 'the '))(SD.pendingIdea(state)) });
    addSpend(r.cost, 'chat');
    trackUsage(r);
    if (r.blocked) note(r.text, 'bad');
    else if (r.error) { note('No reply: ' + r.error, 'bad'); failed = true; if (seen0 != null) state.companion.seen = seen0; }
    else {
      if (r.check) SD.commitAttempt(state);
      const res = SD.applyCompanionMeta(state, r.meta); showHint(res.hint); ideaShown(res);   // her words reach the journal from her memory
    }
    save();
    if (!r.blocked && !r.error) {
      comp.maintain().then(m => { addSpend(m.cost, 'memory'); save(); renderAllChat(); }).catch(e => note('Memory upkeep failed: ' + e.message, 'bad'));
    }
  } catch (e) { note('Comms down: ' + e.message, 'bad'); failed = true; if (seen0 != null) state.companion.seen = seen0; save(); }
  finally {
    if (courseEvents) { journalSync(); handle(courseEvents); courseEvents = null; }
    if (actEvents) {   // the card game opens on the ship once she has answered
      journalSync(); handle(actEvents); const sp = actEvents[0].speed; actEvents = null;
      if (sp && typeof startSpeedUI === 'function') { if (typeof closeJournal === 'function') closeJournal(); interiorOpen = true; startSpeedUI(sp); }
      else if (typeof render === 'function') render();
    }
    pending = false; optimistic = null; optimisticPic = null;
    if (failed && inputEl && !inputEl.value) inputEl.value = text;
    renderAllChat();
    runQueuedReact();
  }
}

// 0.17.13 (owner): ▶ — the captain says nothing and listens; she goes on from her last reply (no roll, no relationship change)
async function listenOn() {
  if (pending) return;
  if (live() && !canSpend()) { note('Daily AI spending limit reached. Raise it in Settings or switch to the test stub.', 'bad'); return; }
  if (!comp) buildComp();
  pending = true; notes = []; renderAllChat();
  const seen0 = state.companion.seen;
  try {
    const r = await comp.goOn(SD.getState(state), SD.drainEvents(state), SD.relView(state), { intimate: SD.intimateNow(state) });
    addSpend(r.cost, r.kind || 'chat');
    trackUsage(r);
    if (r.error) { note('No reply: ' + r.error, 'bad'); state.companion.seen = seen0; }
    else { const res = SD.applyCompanionMeta(state, r.meta); showHint(res.hint); ideaShown(res); }
    save();
  } catch (e) { note('Comms down: ' + e.message, 'bad'); state.companion.seen = seen0; save(); }
  finally { pending = false; renderAllChat(); runQueuedReact(); }
}

let reactQueued = false;
async function maybeReact(force) {
  const c = cs();
  if (!live() || (!c.settings.react && !force)) return;
  if (pending) { if (force) reactQueued = true; return; }
  if (npcQueue.length) return npcExchangeNow();
  if (!SD.peekEvents(state, 2).length) return;
  if (!force && (state.time - c.lastReact < 45 || Date.now() - lastReactReal < 20000)) return;
  if (!canSpend()) return;
  if (!comp) buildComp();
  c.lastReact = state.time; lastReactReal = Date.now();
  pending = true; renderAllChat();
  const seen0 = c.seen;   // a failed call keeps the events for the next one
  try {
    const r = await comp.react(SD.getState(state), SD.drainEvents(state), SD.relView(state));
    addSpend(r.cost, r.kind || 'react');
    trackUsage(r);
    if (r.text) { const res = SD.applyCompanionMeta(state, r.meta); showHint(res.hint); ideaShown(res); }
    save();
  } catch (e) { note('Comms down: ' + e.message, 'bad'); c.seen = seen0; c.lastReact = 0; save(); }
  finally { pending = false; renderAllChat(); runQueuedReact(); }
}
// ---------- 0.10.1: short exchanges with people at the stations ----------
let npcQueue = [];
function npcMode() { return cs().settings.npcLines || 'ai'; }
// called for a contract event with a notable moment (a first meeting, a job done or failed)
function npcTalk(e) {
  const m = npcMode();
  if (m === 'off' || !e.npc || !e.talk) return;
  e.talked = true;   // this exchange answers the event: no separate reaction to it
  if (m === 'ai' && live() && canSpend()) { npcQueue.push(e); setTimeout(() => maybeReact(true), 0); return; }
  setTimeout(() => npcTemplateTalk(e), 0);   // after the event's own note reaches the journal
}
function npcTemplateTalk(e) {
  const t = SD.npcTemplate(state, e);
  jpush('npc', t.npc, false, true, e.npc.name);
  say(t.her);
  SD.npcTalkMemory(state, e, t.npc, t.her);
  if (e.talk === 'meet') SD.npcHerView(state, e.npc.id, t.her, true);
  save();
}
async function npcExchangeNow() {
  const e = npcQueue.shift();
  if (!comp) buildComp();
  pending = true; renderAllChat();
  try {
    const r = await comp.npcExchange(SD.getState(state), SD.drainEvents(state), SD.relView(state), e);
    addSpend(r.cost || 0);
    if (r.npc) { journalSync(); jpush('npc', r.npc, false, false, e.npc.name); if (e.talk === 'meet') SD.npcHerView(state, e.npc.id, r.her, false); }
    else npcTemplateTalk(e);
    save();
  } catch (err) { npcTemplateTalk(e); }
  finally { pending = false; renderAllChat(); if (npcQueue.length) setTimeout(() => maybeReact(true), 0); else runQueuedReact(); }
}
function runQueuedReact() { if (reactQueued) { reactQueued = false; setTimeout(() => maybeReact(true), 50); } }

// ---------- comms view ----------
// 0.10.1: the people you have met at the stations
function contactsSub() { const n = SD.contactsView(state).length; return n ? `${n} people` : 'nobody yet'; }
function renderContacts(v) {
  const list = SD.contactsView(state), her = esc(cs().character.name);
  const cls = a => a >= 15 ? 'good' : a <= -15 ? 'bad' : '';
  v.innerHTML = `<div class="card"><h3>Contacts</h3><p>People at the stations you have dealt with. Only deeds change what they think of you; those you share nothing with are forgotten in time.</p>` +
    (list.length ? list.map(p => `<div class="contact"><div class="npcava" data-notr>${esc(p.name[0])}</div><div style="flex:1;min-width:0"><b data-notr>${esc(p.name)}</b> <span class="chip">${esc(p.role)}</span>` +
      `<div class="t2"><span data-notr>${esc(p.station)}</span> · <span class="${cls(p.att)}" data-ctx="att">${esc(p.attName)}</span>${p.deals ? ` · <span>jobs done ${p.deals}</span>` : ''} · ${p.traits.map(t => `<span>${esc(t)}</span>`).join(', ')}</div>` +
      (p.facts.length ? `<div class="t2">${esc(p.facts[p.facts.length - 1])}</div>` : '') +
      (p.her ? `<div class="t2 herv"><span data-notr>${her}:</span> <span${p.her.g ? '' : ' data-notr'}>«${esc(p.her.text)}»</span></div>` : '') + `</div></div>`).join('')
      : `<p>Nobody yet. Station → Contracts: every job comes from someone.</p>`) +
    `<div class="btns one" style="margin-top:10px">${button('Back', () => { commsSub = 'chat'; renderComms(); })}</div></div>`;
}
function relBar(label, v) { return `<div class="bar"><div class="row"><span>${label}</span><span>${v}</span></div><div class="track"><div class="fill" style="width:${v}%;background:#9b7de0"></div></div></div>`; }
function condBar(label, v, color) { return `<div class="bar"><div class="row"><span>${label}</span><span>${Math.round(v)}</span></div><div class="track"><div class="fill" style="width:${v}%;background:${color}"></div></div></div>`; }
function renderRel() {
  const el = $('relbox'); if (!el) return;
  const r = SD.relView(state), k = state.companion.cond;
  el.innerHTML = `<div style="font-size:12px;color:var(--dim)"><span>Mood: ${esc(r.mood)}</span> · <span data-ctx="stage">${esc(r.stage)}</span></div><div class="mini">${relBar('Trust', r.trust)}${relBar('Affinity', r.affinity)}${relBar('Intimacy', r.intimacy)}</div>` +
    `<div class="mini" style="grid-template-columns:1fr 1fr">${condBar('Energy', k.energy, lvlColor(k.energy))}${condBar('Stress', k.stress, k.stress > 60 ? 'var(--bad)' : k.stress > 35 ? 'var(--warn)' : 'var(--good)')}</div>` +
    (SD.injured(state) ? `<div style="font-size:12px;color:var(--bad);margin-top:6px">Injured in a fight · energy stays at 50 or less · ~${Math.max(1, Math.ceil((state.companion.injury.until - state.time) / 60))} min of play</div>` : '') +
    bondLine() + outfitLine() + wantsLine() + promisesLine() + refusalLine() + pressureLine() + todayLine();
  const g = $('giftbox'); if (!g) return;
  const have = SD.inventoryView(state).mine.stacks;
  g.innerHTML = have.length
    ? `<div style="font-size:12px;color:var(--dim);margin:8px 0 4px">Give from the ship locker:</div><div style="display:flex;flex-wrap:wrap;gap:6px">` +
      have.map(x => `<button ${x.shop && !x.crafted ? `data-give="${x.shop}"` : `data-givething="${x.id}"`} style="min-height:36px;padding:6px 10px;font-size:13px"><span${x.crafted && x.named ? ' data-notr' : ''}>${esc(x.name)}</span> ×${x.qty}${x.crafted ? ' ✋' : ''}</button>`).join('') + `</div>`
    : `<div style="font-size:12px;color:var(--dim);margin-top:8px">No gifts aboard. Station → Shop.</div>`;
}
// What she is wearing now (0.8.0): her choice, or her work suit in danger.
function outfitLine() {
  const o = SD.outfitView(state);
  if (!o.shown.length && !o.danger) return '';
  return `<div id="outfit" style="font-size:12px;color:var(--dim);margin-top:6px">Wearing: <span data-notr>${o.shown.length ? o.shown.map(x => esc(x.name)).join(', ') : ''}</span>${!o.shown.length ? 'her work suit' : ''}${o.danger ? ' (danger)' : ''}</div>`;
}
// Her wants, with how long she will wait (game time moves only on missions).
function wantsLine() {
  const w = SD.wantsView(state);
  if (!w.length) return '';
  const list = w.map(x => `${esc(x.short)}${x.level ? ' (' + ['', 'asked', 'insists'][x.level] + ')' : ''} · ~${Math.max(1, Math.ceil(x.left / 60))} min`).join('; ');
  return `<div id="wants" style="font-size:12px;color:#ffd27a;margin-top:6px">${esc(cs().character.name)} wants: ${list}</div>`;
}
// 0.17.6: what stands between her and the next stage — scales still short, and the time together still to come.
function bondLine() {
  const b = SD.bondView(state); if (!b.next) return '';
  const parts = b.short.map(x => `<span>${x.k} ${x.have}/${x.need}</span>`);
  // 0.17.10: shared moments of different kinds — the count and what she already holds, never a list of what is missing
  const m = b.moments; if (m && m.need) parts.push(`<span>shared moments ${Math.min(m.have, m.need)}/${m.need}</span>` + (m.labels.length ? ' (' + m.labels.map(l => `<span data-ctx="moment">${l}</span>`).join(', ') + ')' : ''));
  if (b.wait > 0) parts.push(`<span>${b.wait >= 3600 ? `needs ~${Math.ceil(b.wait / 3600)} h more of time together` : `needs ~${Math.max(1, Math.ceil(b.wait / 60))} min more of time together`}</span>`);
  return `<div id="bond" style="font-size:12px;color:var(--dim);margin-top:6px"><span>Next stage:</span> <span data-ctx="stage">${esc(b.next)}</span>${parts.length ? ' · ' + parts.join(' · ') : ''}</div>`;
}
// The daily limit on relationship gains: what is used today and when it resets (game time).
function todayLine() {
  const t = SD.todayView(state), g = t.gained;
  if (!g.trust && !g.affinity && !g.intimacy) return '';
  const full = ['trust', 'affinity', 'intimacy'].some(k => g[k] >= t.cap);
  return `<div id="today" style="font-size:12px;color:var(--dim);margin-top:6px">Today: trust ${g.trust}/${t.cap} · affinity ${g.affinity}/${t.cap} · intimacy ${g.intimacy}/${t.cap}` +
    ` · resets in ~${Math.max(1, Math.ceil(t.resetIn / 60))} min of play${full ? ' (game time moves only on missions)' : ''}</div>`;
}
// Her refusal of a risk, and what overruling it means.
function refusalLine() {
  const r = SD.refusalView(state);
  if (!r) return '';
  return `<div id="refusal" style="font-size:12px;color:var(--bad);margin-top:6px">Refused: ${esc(r.what)} · ~${Math.max(1, Math.ceil(r.left / 60))} min · drilling a cracked rock now overrules her: no drone cover, trust drops</div>`;
}
// Your promises to her, with the time left to keep them.
function promisesLine() {
  const p = SD.promisesView(state);
  if (!p.length) return '';
  return `<div id="promises" style="font-size:12px;color:#8fd3c7;margin-top:6px">You promised: ${p.map(x => `${esc(x.short)} · ~${Math.max(1, Math.ceil(x.left / 60))} min`).join('; ')}</div>`;
}
// Transparency: which asks she feels pushed about, and how that cools down.
function pressureLine() {
  const p = SD.pressureView(state);
  if (!p.length) return '';
  const list = p.map(g => `${esc(g.goal.replace(/^[a-z]+:/, '').replace(/_/g, ' '))} ×${g.pressure}`).join(', ');
  return `<div id="pressure" style="font-size:12px;color:var(--warn);margin-top:6px">Feels pushed: ${list} · cools down with time on missions or rest</div>`;
}
// Report: the game's exact numbers since the last one, and her comment on them.
async function askReport() {
  if (pending) return;
  if (live() && !canSpend()) { note('Daily AI spending limit reached.', 'bad'); return; }
  if (!comp) buildComp();
  commsSub = 'chat';
  pending = true; notes = []; renderAllChat();
  try {
    const text = SD.reportText(SD.reportData(state));
    const r = await comp.report(text, SD.getState(state), SD.relView(state), SD.drainEvents(state));
    addSpend(r.cost, 'chat'); trackUsage(r);
    if (r.error) note('No report: ' + r.error, 'bad');
    else { SD.resetLedger(state); SD.applyCompanionMeta(state, r.meta); }
    save();
  } catch (e) { note('Comms down: ' + e.message, 'bad'); }
  finally { pending = false; renderAllChat(); }
}
// 0.7.1: any thing (handmade, found, a material) — the game computes what it means to her
function giveThingUI(itemId) {
  const r = SD.giveThing(state, itemId);
  if (!r.ok) { note(r.reason, 'bad'); return; }
  onEvents(r.events); save();
  renderAllChat();
  if (live()) maybeReact(true);
}
function giveGift(id) {
  const r = SD.giveItem(state, id);
  if (!r.ok) { note(r.reason, 'bad'); return; }
  onEvents(r.events); save();
  renderAllChat();
  if (live()) maybeReact(true);
}
// Event lines in chat: the player's note, coloured by kind (relationship changes, her wishes, a new stage).
function eventLine(text, kind) {
  const cls = kind === 'rel' ? 'note rel' : kind === 'stage' ? 'note rel stage' : kind === 'want' ? 'note want' : kind === 'cap' ? 'note cap' : kind === 'roll' ? 'note roll' : 'note';
  return `<div class="${cls}">${esc(text)}</div>`;
}
// Older saves stored the model's instructions in event lines; show only the human part.
function cleanOld(t) {
  return String(t || '')
    .replace(/ The captain must decide\..*$/s, '')
    .replace(/ Now you think we should:.*$/s, '')
    .replace(/ Before the choice you wanted.*$/s, '')
    .replace(/ Be honest about what you advised.*$/s, '')
    .replace(/ Say so briefly, in character\./g, '')
    .replace(/ \((you already got this recently; react briefly|a keepsake, something personal and meaningful; this matters to you|a small everyday thing; a short reaction is enough)\)/g, '')
    .replace(/ Bring it up yourself now, in your own words.*$/s, '')
    .trim();
}
// ---------- the journal (owner's request 03.12): everything in one place, in the order it happened ----------
// The game's lines, her words, your words, rolls, relationship changes and her wishes. One line above the tabs (with
// unread counters: her messages and everything else); a tap opens it up to the top with the reply field.
// Kept per device (localStorage), not in the save. Her words come from her memory as they arrive (by message id).
const JOURNAL_KEY = 'spacedream.journal', JOURNAL_MAX = 200;
let journal = [], jseen = 0, jfromEvents = [], journalOpen = false, unread = { her: 0, other: 0 };
function journalSave() { if (slotGone) return; try { localStorage.setItem(JOURNAL_KEY, JSON.stringify({ list: journal, seen: jseen, unread, ev: jfromEvents.slice(-20) })); } catch (e) {} }
function journalLoad() {
  try { const j = JSON.parse(localStorage.getItem(JOURNAL_KEY) || 'null'); if (j && Array.isArray(j.list)) { const kept = new Set(photoQLoad().map(x => x.id)); journal = j.list.filter(x => !(x.k === 'photo' && x.wait && !kept.has(x.id))); jseen = j.seen || 0; unread = j.unread || unread; jfromEvents = j.ev || []; } } catch (e) {}
  const msgs = cs().memory.messages;
  if (!journal.length && msgs.length) {   // first run with a journal: start from her memory
    for (const m of msgs.slice(-40)) jpush(...jentry(m), true);
  }
  jseen = Math.max(jseen, msgs.reduce((t, m) => Math.max(t, m.id || 0), 0));
  renderJBar();
}
function journalReset() { journal = []; jfromEvents = []; unread = { her: 0, other: 0 }; jseen = cs().memory.messages.reduce((t, m) => Math.max(t, m.id || 0), 0); journalSave(); }
function jentry(m) {
  if (m.role === 'user') return ['me', m.text, m.pic];
  if (m.role === 'assistant') return ['her', m.text];
  if (m.role === 'event') return [m.note ? (m.noteKind || 'plain') : (/^Relationship:/.test(m.text) ? 'rel' : 'plain'), m.note || cleanOld(m.text)];
  if (m.role === 'report') return ['report', m.text];
  if (m.role === 'roll') return ['roll', m.text];
  return ['plain', m.text];
}
function jpush(k, text, quiet, game, who, tone, pic) {
  if (!text && !pic) return;
  // the same thing told twice (a short game line, then its fuller note): keep the fuller one
  if (k !== 'sys') for (let i = journal.length - 1; i >= Math.max(0, journal.length - 4); i--) {
    const s = journal[i];
    if (s.k === 'sys' && String(text).startsWith(s.text.replace(/\.$/, ''))) { journal.splice(i, 1); if (!journalOpen && unread.other) unread.other--; break; }
  }
  journal.push(Object.assign({ k, text: String(text || '') }, game ? { g: 1 } : {}, who ? { who: String(who) } : {}, tone ? { tone: String(tone) } : {}, pic ? { pic: String(pic) } : {}));
  if (journal.length > JOURNAL_MAX) journal.splice(0, journal.length - JOURNAL_MAX);
  if (!quiet && !journalOpen && k !== 'me' && !(k === 'roll' && cs().settings.showRolls === false)) unread[k === 'her' ? 'her' : 'other']++;
  journalSave();
  if (journalOpen) renderChatLog();
  renderJBar();
}
// new messages in her memory, and event notes that show at once (they reach her memory later: not twice)
function journalSync() {
  const c = cs();
  for (const m of c.memory.messages) {
    if (!(m.id > jseen)) continue;
    jseen = m.id;
    const [k, t, pic] = jentry(m);
    const i = m.role === 'event' && m.note ? jfromEvents.indexOf(m.note) : -1;
    if (i >= 0) { jfromEvents.splice(i, 1); continue; }
    if (m.role === 'event' && !m.note) continue;   // model-side text without a line for the player
    if (m.silent) continue;   // 0.17.13: the captain only listened (▶)
    jpush(k, t, false, false, null, (m.role === 'user' || m.role === 'assistant') && m.tone, pic);
  }
  for (const e of c.events.filter(e => e.seq > c.seen && e.note && !e.jshown)) { e.jshown = true; jfromEvents.push(e.note); jpush(e.noteKind || 'plain', e.note); }
}
function openJournal() {
  journalOpen = true; unread = { her: 0, other: 0 }; journalSave();
  document.body.classList.add('jopen'); $('journal').hidden = false;
  placeJournal(); renderAllChat();
  const el = $('chatlog'); if (el) el.scrollTop = el.scrollHeight;
}
function closeJournal() { if (!journalOpen) return; journalOpen = false; document.body.classList.remove('jopen'); $('journal').hidden = true; renderJBar(); }
function placeJournal() { const nav = document.querySelector('nav'); $('journal').style.bottom = (nav ? nav.offsetHeight : 0) + 'px'; }   // nav sits at the bottom of the screen; the journal ends right above it
function renderJHead() {
  const c = cs(), k = c.cond || { energy: 0, stress: 0 };
  $('jname').textContent = c.character.name;
  const ci = $('chatin'); if (ci) ci.placeholder = tr(`Say something to ${c.character.name}…`);
  $('jstat').textContent = `${c.mood} · energy ${Math.round(k.energy)} · stress ${Math.round(k.stress)} · ${c.stage || ''}`;
}
let jbarKey = '';
function renderJBar() {
  const bar = $('jbar'); if (!bar) return;
  const key = journal.length + '|' + (journal.length ? journal[journal.length - 1].text : '') + '|' + unread.her + '|' + unread.other + '|' + I18N.lang + I18N.sex;
  if (key === jbarKey) return;
  jbarKey = key;
  const lastE = [...journal].reverse().find(x => !(x.k === 'roll' && cs().settings.showRolls === false));
  const el = $('jlast');
  el.className = 'jlast' + (lastE && lastE.k === 'her' ? ' her' : '');
  const own = !!lastE && (lastE.k === 'me' || ((lastE.k === 'her' || lastE.k === 'npc') && !lastE.g));   // the model's or the player's words: never translated
  el.innerHTML = !lastE ? '' : lastE.k === 'npc' ? `<b data-notr class="npcn">${esc(lastE.who || '')}:</b> <span${own ? ' data-notr' : ''}>${esc(lastE.text)}</span>` : lastE.k === 'her' ? `<b data-notr>${esc(cs().character.name)}:</b> <span${own ? ' data-notr' : ''}>${esc(lastE.text.replace(/\*/g, ''))}</span>` : `<span${own ? ' data-notr' : ''}>${lastE.k === 'me' ? '› ' : ''}${esc(lastE.text.replace(/\*/g, ''))}</span>`;
  $('jbadges').innerHTML = (unread.her ? `<span class="bh">💬 ${unread.her}</span>` : '') + (unread.other ? `<span class="bo">🔔 ${unread.other}</span>` : '') + `<span>▴</span>`;
  bar.classList.toggle('pulse', unread.her + unread.other > 0);
}
// 0.18.4: the colour hint of a chat line (the tone the game gave it: chatTone); off in the AI settings
const TONES = ['ok', 'part', 'fail', 'intim', 'warm', 'care', 'tense'];
function tint(x) { return x.tone && TONES.includes(x.tone) && cs().settings.chatTint !== false ? ' t-' + x.tone : ''; }
function renderChatLog() {
  const el = $('chatlog'); if (!el) return;
  const c = cs().character, mem = cs().memory;
  const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  let h = '';
  if (mem.summaries.length) h += `<div class="note">Older conversations are kept in long-term memory (${mem.summaries.length} summaries, see Memory).</div>`;
  if (!mem.messages.length && !optimistic) h += `<div class="note">Say hi to ${esc(c.name)}. She sees the ship's state and remembers what you talk about.</div>`;
  for (const x of journal) {
    if (x.k === 'me') h += `<div class="msg me${tint(x)}"${x.pic ? '' : ''} data-notr>${x.pic ? shownThumb(x.pic) : ''}${fmt(x.text)}</div>`;
    else if (x.k === 'her') h += `<div class="msg her${tint(x)}"><b data-notr>${esc(c.name)}</b> <span${x.g ? ' data-tr' : ' data-notr'}>${x.g ? esc(x.text) : fmt(x.text)}</span></div>`;
    else if (x.k === 'npc') h += `<div class="msg npc"><b data-notr>${esc(x.who || '')}</b> <span${x.g ? ' data-tr' : ' data-notr'}>${esc(x.text)}</span></div>`;
    else if (x.k === 'photo') h += photoMsg(x);   // 0.13.20
    else if (x.k === 'report') h += `<div class="report">${esc(x.text)}</div>`;
    else if (x.k === 'roll') { if (cs().settings.showRolls !== false) h += `<div class="note roll">${esc(x.text)}</div>`; }
    else if (x.k === 'sys') h += `<div class="note sys">${esc(x.text)}</div>`;
    else h += eventLine(x.text, x.k);
  }
  if (optimistic) h += `<div class="msg me" data-notr>${optimisticPic ? shownThumb(optimisticPic) : ''}${esc(optimistic)}</div>`;
  for (const n of notes) h += `<div class="note ${n.cls || ''}">${esc(n.text)}</div>`;
  if (pending) h += `<div class="msg her typing"><b>${esc(c.name)}</b> is typing…</div>`;
  el.innerHTML = h;
  if (atEnd || pending || optimistic) el.scrollTop = el.scrollHeight;
}
function renderAllChat() {
  journalSync();
  if (journalOpen) { renderChatLog(); renderChatStatus(); renderJHead(); }
  if (view === 'comms' && commsSub === 'chat') renderRel();
  renderJBar();
  const qs = $('chatsend'); if (qs) { qs.classList.toggle('busy', !!pending); }
}
function localLine(st) { const L = Companion.localOf(st); return `${Companion.LOCAL.apps[L.app].name} · ${L.model ? L.model + ' · ' : ''}${L.url}`; }
function renderChatStatus() {
  const el = $('chatstatus'); if (!el) return;
  const st = cs().settings;
  const prov = st.provider === 'openrouter' ? `OpenRouter · ${st.model || 'no model set'} · today $${spent().toFixed(3)} of $${Number(st.dailyLimit).toFixed(2)}${usageLine()}`
    : st.provider === 'kobold' ? localLine(st) + usageLine() : 'Test stub (free, canned replies). Connect a real AI in Settings.';
  el.textContent = prov;
}

function renderComms() {
  ensureCompanion();
  const v = $('view-comms');
  if (commsSub === 'character') return renderCharacter(v);
  if (commsSub === 'memory') return renderMemory(v);
  if (commsSub === 'contacts') return renderContacts(v);
  const c = cs().character;
  v.innerHTML =
    `<div class="card"><div class="comms"><div class="ava" data-notr>${esc(c.name.slice(0, 1).toUpperCase())}</div><div style="flex:1"><b data-notr>${esc(c.name)}</b> <span data-notr style="color:var(--dim);font-size:13px">${esc(c.role || '')}</span><div id="relbox"></div></div></div><div id="giftbox"></div>
      <div class="btns" style="margin-top:10px">${button('Character', () => { commsSub = 'character'; renderComms(); })}${button('Memory', () => { commsSub = 'memory'; renderComms(); })}${button('Contacts', () => { commsSub = 'contacts'; renderComms(); }, null, { sub: contactsSub() })}</div>
      <div class="btns" style="margin-top:8px">${button('Time together', openInterior, null, { sub: 'the ship interior' })}${button('Report', askReport, null, { sub: 'real numbers since the last report, and what she makes of them' })}</div></div>`;
  renderAllChat();
}

// ---------- 0.13.1: her picture — the reference all her pictures are made from ----------
// The pictures live in this browser (IndexedDB), never in the save. The default Lyra has a built-in one (AVATAR_LYRA);
// any other character shows the drawn placeholder until a picture is picked. Four variants at a time, from the looks text
// and a bikini colour; a tap picks one, a second tap shows it big; older references stay in the archive.
const PICKEY = 'spacedream.avatar.ref';
let picCur = null, picRefs = [], picPick = { list: [], sel: -1, busy: false, color: 'blue', note: '', zoom: null, archive: false, nudeFirst: false, pair: null };
// ---------- 0.13.22: the English record of older things (pictures are drawn from it) ----------
// Things made before 0.13.22 in another language get it in one batch call (at most 12 a call, one call at a time, a minute apart).
let enBusy = false, enLast = 0;
async function itemsEnTick() {
  if (enBusy || !state || !state.companion || !live() || Date.now() - enLast < 60000 || !canSpend()) return;   // a real model only: the stub would keep the words as they are
  const need = SD.itemsNeedEn(state); if (!need.length) return;
  if (!comp) buildComp();
  enBusy = true; enLast = Date.now();
  try {
    const r = await comp.itemsEn(need);
    addSpend(r.cost, 'other');
    let n = 0;
    for (const x of r.list) if (SD.setItemEn(state, x.id, x.en).ok) n++;
    if (n) { save(); avKey = ''; if (typeof lookShow === 'function') lookShow(); }
  } catch (e) {}
  enBusy = false;
}
setInterval(() => { itemsEnTick(); }, 5000);

// ---------- 0.13.20: a photo of the moment ----------
// The game gives the facts (SD.photoScene: place, time, what she wears now, what they do, her mood), one short call gives a
// pose and a caption, the code builds the picture prompt (Companion.photoPrompt) and the face in use draws it. Kept in this
// browser (store 'photos'), never in the save; the journal entry { k: 'photo', id } shows a preview where it was asked for.
const PHOTO_SIZES = { '1:1': [1024, 1024], '2:3': [832, 1248], '3:2': [1248, 832] };
let photoSet = { aspect: '2:3', pair: false, chat: true, adult: false }, photoCache = {}, photoBusy = '', photoSheetOpen = false, photoOpen = null, photoFrom = '', photoDel = false, photoNote = '', photoQueue = [], photoOther = false;   // 0.15.3 fix (owner): photos wait in a queue, each with the moment it was asked in
const PHOTO_QUEUE = 5;
try { const j = JSON.parse(localStorage.getItem('spacedream.photo') || '{}'); if (PHOTO_SIZES[j.aspect]) photoSet.aspect = j.aspect; photoSet.pair = !!j.pair; photoSet.chat = j.chat !== false; photoSet.adult = !!j.adult; } catch (e) {}
function photoKeep() { try { localStorage.setItem('spacedream.photo', JSON.stringify(photoSet)); } catch (e) {} }
function photoAdult() { return picAdult() && photoSet.adult; }
function photoWhy() {
  if (photoQueue.length >= PHOTO_QUEUE) return 'The queue is full: wait for a photo to finish.';
  if (!picReady) return 'Her pictures are still loading.';
  if (!herPic()) return 'She has no picture yet: make one first (Comms → Character → Her picture).';
  const w = picWhyNot(); if (w) return w;
  if (picProv() === 'kobold' && !picPreset().ref) return 'This KoboldCpp preset cannot keep her face: pick one that takes a reference.';
  const sc = SD.photoScene(state, { explicit: photoAdult() });
  return sc.ok ? '' : sc.reason;
}
function photoCost() {
  const pv = picProv();
  return pv === 'comfy' ? 'Your PC (ComfyUI) · free' : pv === 'kobold' ? 'Your PC (KoboldCpp) · free' : 'OpenRouter · about $0.03 · counts toward today\'s limit';
}
function photoSheet(open) {
  photoSheetOpen = !!open; photoNote = '';
  const el = $('photosheet'); if (!el) return;
  el.hidden = !open; if (open) renderPhotoSheet(); else el.innerHTML = '';
}
function renderPhotoSheet() {
  const el = $('photosheet'); if (!el || !photoSheetOpen) return;
  const P = photoSet, why = photoWhy(), n = photoList().length;
  const icon = { '1:1': 'width:18px;height:18px', '2:3': 'width:14px;height:21px', '3:2': 'width:21px;height:14px' };
  let h = `<div class="pdim" data-ph="close"></div><div class="sheet"><h3><span>📷 Photo of the moment</span><button data-ph="close">✕</button></h3>` +
    `<div class="sub">A picture of what is going on now: the place, the time, her clothes and mood come from the game. The photo changes nothing in the game.</div>` +
    `<div class="f">Size</div><div class="seg">${Object.keys(PHOTO_SIZES).map(a => `<button data-phs="${a}" class="${P.aspect === a ? 'on' : ''}"><i style="${icon[a]}"></i>${a}<small>${PHOTO_SIZES[a].join('×')}</small></button>`).join('')}</div>` +
    `<div class="f">Mode</div><div class="seg two"><button data-phm="solo" class="${P.pair ? '' : 'on'}">👤 Solo<small>only her</small></button><button data-phm="pair" class="${P.pair ? 'on' : ''}">👥 Pair<small>her and the captain</small></button></div>`;
  if (P.pair && !String(cs().character.playerLooks || '').trim()) h += `<p class="picnote">Your appearance is not filled in (Comms → Character): the picture makes the captain up.</p>`;
  h += `<button class="tog${P.chat ? ' on' : ''}" data-pht="chat"><b>Show in the chat<small>a preview here in the journal, where you asked for it</small></b><span class="sw2"></span></button>`;
  if (picAdult()) h += `<button class="tog${P.adult ? ' on' : ''}" data-pht="adult"><b>Allow 18+<small>only what the game has now (her clothes, strip Speed, an intimate moment); drawn on your PC only</small></b><span class="sw2"></span></button>`;
  h += `<button class="primary go${why ? ' off' : ''}" data-ph="take">${photoBusy ? 'Queue the photo' : 'Take the photo'}</button><div class="cost">${photoCost()}</div>`;
  if (photoBusy) h += `<p class="picnote">A photo is being taken; ${photoQueue.length} more in the queue. A new one keeps this very moment.</p>`;
  if (why) h += `<p class="picnote">${esc(why)}</p>`;
  if (photoNote) h += `<p class="picnote">${esc(photoNote)}</p>`;
  h += `<button class="glink" data-ph="gallery">🖼 Gallery (${n})</button></div>`;
  el.innerHTML = h;
}
// the photos this browser shows: an 18+ one only while 18+ pictures are drawn on this PC
// 0.18.1: one game, one album — a photo carries the id of the game it was taken in; other games' albums stay, out of the way
function photoGame() { return (typeof state !== 'undefined' && state && state.gameId) || ''; }
function photoMine() { const g = photoGame(); return Object.values(photoCache).filter(p => !p.game || p.game === g); }
function photoShown(list) { return list.filter(p => !p.explicit || picAdult()).sort((a, b) => b.created - a.created); }
function photoList() { return photoShown(photoMine()); }
function photoHidden() { return photoMine().length - photoList().length; }
// the other games' albums, newest first: [{ game, list, all, from, to }]
function photoAlbums() {
  const g = photoGame(), by = {};
  for (const p of Object.values(photoCache)) if (p.game && p.game !== g) (by[p.game] = by[p.game] || []).push(p);
  return Object.entries(by).map(([game, all]) => { const list = photoShown(all), days = all.map(p => p.day || 0);
    return { game, all, list, from: Math.min(...days), to: Math.max(...days), last: Math.max(...all.map(p => p.created || 0)) }; }).sort((a, b) => b.last - a.last);
}
function photoFallback(sc) { return `A photo from the ${sc.roomName || (sc.sortie ? 'wreck' : 'ship')}, day ${sc.day}, ${sc.clock}.`; }
function photoEntry(id) { return journal.find(x => x.k === 'photo' && x.id === id); }
// 0.15.3 fix (owner: a reload lost the queued photos while ComfyUI kept drawing them): the queue is kept in the browser with
// each moment and ComfyUI's prompt id; after a reload it goes on, and a picture ComfyUI already draws is picked up, not lost
const PHOTOQ_KEY = 'spacedream.photoq';
let photoNow = null;
function photoQSave() { try { localStorage.setItem(PHOTOQ_KEY, JSON.stringify((photoNow ? [photoNow] : []).concat(photoQueue))); } catch (e) {} }
function photoQLoad() { try { const j = JSON.parse(localStorage.getItem(PHOTOQ_KEY) || '[]'); return Array.isArray(j) ? j.filter(x => x && x.id && x.scene) : []; } catch (e) { return []; } }
function photoResume() {
  if (photoBusy || photoQueue.length) return;
  const q = photoQLoad(); if (!q.length) return;
  photoQueue.push(...q);
  photoRun();
}
function photoTake() {
  const why = photoWhy(); if (why) { photoNote = ''; renderPhotoSheet(); return; }
  // the moment is fixed now: the place, her clothes and the settings of this very tap
  const job = { pair: photoSet.pair, aspect: photoSet.aspect, chat: photoSet.chat, scene: SD.photoScene(state, { explicit: photoAdult() }), game: photoGame(),
    id: 'ph' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
  photoSheet(false);
  if (job.chat) { journal.push({ k: 'photo', id: job.id, wait: 1, a: job.aspect, p: job.pair ? 1 : 0, text: '' }); journalSave(); if (journalOpen) renderChatLog(); }
  photoQueue.push(job); photoQSave();
  if (!photoBusy) photoRun();
}
// ✕ on a waiting photo: out of the queue, or stopped in ComfyUI if it is being drawn
function photoCancel(id) {
  const i = photoQueue.findIndex(j => j.id === id);
  if (i >= 0) photoQueue.splice(i, 1);
  else if (photoNow && photoNow.id === id) {
    photoNow.cancel = true;
    if (photoNow.cid && picProv() === 'comfy') Companion.comfyCancel(cs().settings.comfyUrl, photoNow.cid).catch(() => {});
  }
  const k = journal.findIndex(x => x.k === 'photo' && x.id === id); if (k >= 0) journal.splice(k, 1);
  journalSave(); photoQSave();
  if (journalOpen) renderChatLog();
  renderPhotoSheet();
}
async function photoRun() {
  while (photoQueue.length) {
    const job = photoNow = photoQueue.shift(), { pair, aspect, scene, id } = job, pic = herPic();
    photoBusy = id; photoQSave();
    if (journalOpen) renderChatLog();   // «In the queue…» becomes «Taking the photo…»
    try {
      if (!pic) throw new Error('She has no picture.');
      let r;
      if (!job.ask) { job.ask = { pose: '', caption: '' }; if (comp && canSpend()) { job.ask = await comp.photoAsk(scene, { pair }); addSpend(job.ask.cost, 'picture'); } photoQSave(); }
      if (job.cancel) throw new Error('cancelled');
      if (job.cid && picProv() === 'comfy') r = await Companion.comfyResult(cs().settings.comfyUrl, job.cid, 0);   // drawn while the page reloaded
      else {
        const pr = Companion.photoPrompt(cs().character, scene, { aspect, pair, pose: job.ask.pose });
        if (!pr.ok) throw new Error(pr.why);
        job.explicit = !!pr.anatomy;
        // an explicit photo starts from the face's nude base (18+ on the player's PC only; never sent anywhere else)
        const ref = pr.anatomy && picAdult() && pic.nude ? pic.nude : pic.full || pic.src;
        r = await picGen({ prompt: pr.prompt, refs: [ref], seed: 1 + Math.floor(Math.random() * 999999), nude: pr.nude, anatomy: pr.anatomy, male: pr.male, aspect, onQueued: cid => { job.cid = cid; photoQSave(); } });
      }
      addSpend(r.cost, 'picture');
      if (job.cancel) throw new Error('cancelled');
      if (!r.src) throw new Error('no picture came back');
      const ask = job.ask, full = await picFull(r.src), src = await picShrink(r.src);
      const rec = { id, src, full, created: Date.now(), caption: ask.caption || photoFallback(scene), g: ask.caption ? 0 : 1, day: scene.day, clock: scene.clock,
        room: scene.roomName || (scene.sortie ? 'wreck' : ''), sector: scene.sector, aspect, pair, explicit: !!job.explicit, face: pic.id || 'builtin', model: picModelName(), game: job.game || photoGame() };
      photoCache[id] = rec;
      try { await picStore(st => st.put(rec), 'photos'); } catch (e) {}
      if (comp) { comp.photoTaken(rec.caption, pair); save(); }
      const en = photoEntry(id);
      if (en) { delete en.wait; en.text = rec.caption; if (rec.g) en.g = 1; journalSave(); }
      else jpush('sys', 'The photo is in the gallery.');
    } catch (e) {
      const i = journal.findIndex(x => x.k === 'photo' && x.id === id); if (i >= 0) journal.splice(i, 1);
      if (!job.cancel) jpush('sys', `The photo failed: ${String(e && e.message || e)}`); else journalSave();
    }
    photoBusy = ''; photoNow = null; photoQSave();
    if (journalOpen) renderChatLog();
    renderPhotoSheet();
  }
}
function photoMeta(r) { return `<span>Day ${r.day}</span> · ${esc(r.clock)}${r.room ? ` · <span>${esc(r.room)}</span>` : ''}`; }
function photoMsg(x) {
  const tag = (a, p) => `<span class="tag">📷 ${esc(a)} · <span>${p ? 'Pair' : 'Solo'}</span></span>`;
  if (x.wait) { const [w, hh] = PHOTO_SIZES[x.a] || PHOTO_SIZES['2:3']; return `<div class="msg photo her wait"><div class="ph" style="aspect-ratio:${w}/${hh}"><button class="phx" data-phx="${esc(x.id)}" title="Cancel">✕</button>⏳<span>${photoBusy === x.id ? 'Taking the photo…' : 'In the queue…'}</span><small><span>${x.p ? 'Pair' : 'Solo'}</span> · ${esc(x.a || '')}</small></div></div>`; }
  const r = photoCache[x.id];
  if (!r) return picReady ? `<div class="note">The photo is deleted.</div>` : '';
  if (r.explicit && !picAdult()) return `<div class="msg photo her wait"><div class="phnz">18+<small>shown only with 18+ on and pictures on your PC</small></div></div>`;
  return `<div class="msg photo her" data-phid="${esc(r.id)}"><div class="ph"><img src="${r.src}" alt="">${tag(r.aspect, r.pair)}<span class="ex">⤢</span></div>` +
    `<p class="cap"${r.g ? '' : ' data-notr'}>${esc(r.caption)}</p><div class="meta">${photoMeta(r)}</div></div>`;
}
// the full view (id) or the gallery ('gallery'); null closes
function photoShow(what, from) { photoOpen = what; photoFrom = from || ''; photoDel = false; if (!what) photoOther = false; renderPhotoView(); }
// 0.18.1: one album out as a pictures file (the faces and looks stay home); the import adds it back to the same game
function photoExportAlbum(game) {
  const list = game ? (photoAlbums().find(a => a.game === game) || { all: [] }).all : photoMine();
  if (list.length) picExport(picPack([], [], list), 'album');
}
function renderPhotoView() {
  const el = $('photoview'); if (!el) return;
  if (!photoOpen) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  if (photoOpen === 'gallery') {
    const list = photoList(), hid = photoHidden(), albums = photoAlbums();
    const grid = l => `<div class="grid">${l.map(r => `<div class="t" data-phid="${esc(r.id)}"><img src="${r.src}" alt=""><small>${photoMeta(r)}</small></div>`).join('')}</div>`;
    const tabs = albums.length ? `<div class="ptabs"><button data-pv="mine"${photoOther ? '' : ' class="on"'}>📷 <span>This game</span> (${list.length})</button>` +
      `<button data-pv="others"${photoOther ? ' class="on"' : ''}>🗂 <span>Other games</span> (${albums.length})</button></div>` : '';
    let body;
    if (photoOther && albums.length) body = `<div class="pscroll"><p class="empty">Albums of your other games. They stay here; a new game never deletes them.</p>` +
      albums.map(a => `<div class="album" data-album="${esc(a.game)}"><div class="ah"><span><span>Another game</span> · <span>${a.from === a.to ? `Day ${a.from}` : `days ${a.from}–${a.to}`}</span> · ${a.all.length} 📷</span>` +
        `<button data-pv="exp" data-g="${esc(a.game)}">⬇ Export album</button></div>${a.list.length ? grid(a.list) : ''}` +
        (a.all.length > a.list.length ? `<div class="empty">${a.all.length - a.list.length} 18+ photos are hidden: 18+ is off or pictures are not drawn on your PC.</div>` : '') + `</div>`).join('') + `</div>`;
    else body = (list.length ? grid(list) : `<div class="empty">No photos yet. Tap 📷 in the journal to take one.</div>`) +
      (hid ? `<div class="empty">${hid} 18+ photos are hidden: 18+ is off or pictures are not drawn on your PC.</div>` : '') +
      (photoMine().length ? `<div class="pexp"><button data-pv="exp" data-g="">⬇ Export album</button></div>` : '');
    el.innerHTML = `<div class="pview"><div class="top"><span>🖼 <span>Photos</span> (${list.length})</span><button data-pv="close">✕</button></div>` + tabs + body + `</div>`;
    return;
  }
  if (photoOpen === 'look') {   // 0.16.3: her outfit picture at full size (a tap on the avatar window's picture)
    const p = herLook(); if (!p) { photoOpen = null; renderPhotoView(); return; }
    const c = cs().character;
    el.innerHTML = `<div class="pview wide" data-pv="bg"><div class="top"><span data-notr>${esc(c.name || '')}</span><button data-pv="close">✕</button></div>` +
      `<div class="img" data-pv="bg"><img src="${p.full || p.src}" alt=""></div><div class="bot"><small><span>Wearing: ${esc(avWear())}</span> · <span>tap outside the picture or ✕ to close</span></small>` +
      `<div class="btns3 one"><button data-pv="down">⬇ Save to device</button></div></div></div>`;
    return;
  }
  const r = photoCache[photoOpen];
  if (!r) { photoOpen = null; renderPhotoView(); return; }
  el.innerHTML = `<div class="pview" data-pv="bg"><div class="top"><span>📷 ${photoMeta(r)}${r.sector ? ' · ' + esc(r.sector) : ''}</span>` +
    `<span>${photoFrom === 'gallery' ? '<button data-pv="gallery">‹</button> ' : ''}<button data-pv="close">✕</button></span></div>` +
    `<div class="img" data-pv="bg"><img src="${r.full || r.src}" alt=""></div><div class="bot"><p${r.g ? '' : ' data-notr'}>${esc(r.caption)}</p>` +
    `<small>${esc(r.aspect)} · <span>${r.pair ? 'Pair' : 'Solo'}</span> · ${esc(r.model || '')} · <span>tap outside the photo or ✕ to close</span></small>` +
    `<div class="btns3"><button data-pv="down">⬇ Save to device</button><button data-pv="gallery">🖼 Gallery</button><button data-pv="del">${photoDel ? 'Tap again to delete' : '🗑 Delete'}</button></div></div></div>`;
}
async function photoDelete(id) {
  delete photoCache[id];
  try { await picStore(st => st.delete(id), 'photos'); } catch (e) {}
  if (journalOpen) renderChatLog();
}
function photoDownload(r) {
  const a = document.createElement('a'); a.href = r.full || r.src; a.download = `spacedream-photo-day${r.day}-${String(r.clock).replace(':', '')}.jpg`;
  document.body.appendChild(a); a.click(); a.remove();
}
function photoClick(e) {
  const t = e.target;
  if (photoSheetOpen && t.closest('#photosheet')) {
    const b = t.closest('[data-ph],[data-phs],[data-phm],[data-pht]'); if (!b) return;
    if (b.dataset.ph === 'close') photoSheet(false);
    else if (b.dataset.ph === 'take') photoTake();
    else if (b.dataset.ph === 'gallery') { photoSheet(false); photoShow('gallery'); }
    else if (b.dataset.phs) { photoSet.aspect = b.dataset.phs; photoKeep(); renderPhotoSheet(); }
    else if (b.dataset.phm) { photoSet.pair = b.dataset.phm === 'pair'; photoKeep(); renderPhotoSheet(); }
    else if (b.dataset.pht) { photoSet[b.dataset.pht] = !photoSet[b.dataset.pht]; photoKeep(); renderPhotoSheet(); }
    return;
  }
  if (photoOpen && t.closest('#photoview')) {
    const ph = t.closest('[data-phid]'); if (ph) { photoShow(ph.dataset.phid, 'gallery'); return; }
    const b = t.closest('button[data-pv]'), v = b ? b.dataset.pv : t.dataset.pv;
    const r = photoCache[photoOpen];
    if (v === 'close' || v === 'bg') photoShow(null);
    else if (v === 'gallery') photoShow('gallery');
    else if (v === 'mine' || v === 'others') { photoOther = v === 'others'; renderPhotoView(); }
    else if (v === 'exp') photoExportAlbum(b.dataset.g || '');
    else if (v === 'down' && photoOpen === 'look') { const p = herLook(); if (p) { const a = document.createElement('a'); a.href = p.full || p.src; a.download = 'spacedream-outfit.jpg'; document.body.appendChild(a); a.click(); a.remove(); } }
    else if (v === 'down' && r) photoDownload(r);
    else if (v === 'del' && r) { if (!photoDel) { photoDel = true; renderPhotoView(); } else { photoDelete(r.id); photoShow(photoFrom === 'gallery' ? 'gallery' : null); } }
    return;
  }
  const m = t.closest('#chatlog [data-phid]'); if (m) photoShow(m.dataset.phid);
}

// 0.13.14: «Start nude» is remembered in this browser
try { picPick.nudeFirst = localStorage.getItem('spacedream.avatar.nudefirst') === '1'; } catch (e) {}
// 0.13.14: a face is one picked reference (her picture in a bikini, and with 18+ on the PC maybe its nude base) and every look drawn from it
function picDB() {
  return new Promise((ok, no) => {
    try {
      const r = indexedDB.open('spacedream-pictures', 4);   // 2 (0.13.2): + 'looks', her pictures in what she wears; 3 (0.13.20): + 'photos'; 4 (0.19.0): + 'shown'
      r.onupgradeneeded = () => { for (const n of ['refs', 'looks', 'photos', 'shown']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); };
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    } catch (e) { no(e); }
  });
}
async function picStore(fn, name) { const db = await picDB(), n = name || 'refs'; return new Promise((ok, no) => { const tx = db.transaction(n, 'readwrite'), st = tx.objectStore(n); const r = fn(st); tx.oncomplete = () => ok(r && r.result); tx.onerror = () => no(tx.error); }); }
async function picLoad() {
  try { picRefs = (await picStore(st => st.getAll())) || []; } catch (e) { picRefs = []; }
  picRefs.sort((a, b) => b.created - a.created);
  let id = null; try { id = localStorage.getItem(PICKEY); } catch (e) {}
  const own = state && state.companion && state.companion.character && state.companion.character.face;   // 0.18.3: this game's face first
  if (typeof own === 'string') id = own;
  picCur = picRefs.find(x => x.id === id) || null;
  try { for (const l of (await picStore(st => st.getAll(), 'looks')) || []) lookCache[l.id] = l; } catch (e) {}
  try { for (const p of (await picStore(st => st.getAll(), 'photos')) || []) photoCache[p.id] = p; } catch (e) {}
  try { for (const x of (await picStore(st => st.getAll(), 'shown')) || []) shownCache[x.id] = x; } catch (e) {}   // 0.19.0
  // 0.18.1: photos from before the albums belong to the game open now (once: then they carry its id)
  const g = photoGame();
  if (g) for (const p of Object.values(photoCache)) if (!p.game) { p.game = g; picStore(st => st.put(p), 'photos').catch(() => {}); }
  picReady = true; lookShow();
  photoResume();   // 0.15.3 fix: photos that waited when the page reloaded
  if (journalOpen) renderChatLog();
}
// ---------- 0.13.2: her picture in what she wears ----------
// The look of her visible things (SD.outfitLook) + her reference = one picture, drawn once and kept in this browser;
// the same look again costs nothing. Drawn only when it shows (her window open, or the big portrait in the journal),
// with OpenRouter and within the daily limit. Explicit things are never drawn: with only those on, she shows as her reference.
let lookCache = {}, lookBusy = '', lookFail = {}, picReady = false;   // picReady: the store is read (no drawing before: it may be kept)
function lookShow() { avKey = ''; if (typeof renderAvatar === 'function') setTimeout(renderAvatar, 0); }   // the window shows the new status / picture
const DEFAULT_APPEARANCE = Companion.defaultCharacter().appearance;
function lookNow() {
  const pic = herPic(); if (!pic) return null;
  const look = herOutfitLook(), c = cs().character;
  const key = (pic.id || 'builtin') + '#' + look.key + (look.kind === 'usual' ? '#' + (c.appearance || '') : '');
  return { pic, look, key };
}
// what the window shows now: { src, key, missing } (missing: her reference stands in until the look is drawn)
function herLook() {
  const k = lookNow(); if (!k) return null;
  // 0.15.3 fix (owner): in a bare moment (her live explicit yes) the window shows the face's 18+ base, on the player's PC only
  if (k.look.kind === 'bare') return { src: picAdult() && k.pic.nude ? k.pic.nude : k.pic.src, key: k.key };
  if (k.look.kind === 'base') return { src: k.pic.src, key: k.key };
  if (lookCache[k.key]) return { src: lookCache[k.key].src, full: lookCache[k.key].full, key: k.key, drawn: true };
  if (k.pic.builtin && k.look.kind === 'usual' && cs().character.appearance === DEFAULT_APPEARANCE && AVATAR_LYRA.usual) return { src: AVATAR_LYRA.usual, key: k.key, builtin: true };
  return { src: k.pic.src, key: k.key, missing: true };
}
// 0.13.3: where her pictures come from — OpenRouter (paid, in the daily limit), KoboldCpp on the player's PC (free) or off
function picProv() { const st = cs().settings; return st.picProvider || (st.provider === 'kobold' && Companion.localOf(st).app === 'kobold' ? 'kobold' : st.provider === 'openrouter' ? 'openrouter' : 'off'); }
function picPreset() { return Companion.KPIC.presets[cs().settings.picPreset] || Companion.KPIC.presets.kontext; }
function picCanPay() { const st = cs().settings; return spent() < (Number(st.dailyLimit) || 0); }
// one picture from the chosen place: { src, cost, seed }
function picGen(o) {
  const st = cs().settings;
  o = Object.assign({ nude: picAdult() }, o);
  if (o.male == null && Companion.compSex(cs().character) === 'man') { o.male = true; o.solo = true; }   // 0.17.8: his 18+ pictures take the male LoRA alone
  if (picProv() === 'kobold') return Companion.koboldImageGen(Object.assign({ url: st.picUrl || st.koboldUrl || '', preset: st.picPreset || 'kontext' }, o));
  if (picProv() === 'comfy') return Companion.comfyImageGen(Object.assign({ url: st.comfyUrl }, o));
  return Companion.imageGen(Object.assign({ key: getKey(), model: st.imageModel || Companion.PIC.model }, o));
}
function picModelName() { const st = cs().settings, pv = picProv(); return pv === 'kobold' ? 'koboldcpp:' + (st.picPreset || 'kontext') : pv === 'comfy' ? 'comfyui' : st.imageModel || Companion.PIC.model; }
// pictures drawn on the player's own PC (free, one at a time)
function picLocal() { const pv = picProv(); return pv === 'kobold' || pv === 'comfy'; }
// 0.13.5: with 18+ on and pictures drawn on the player's own PC, explicit things are drawn too (never through OpenRouter)
function picAdult() { return picLocal() && !!cs().settings.adult; }
function herOutfitLook() { return (picAdult() && SD.bareLook(state, { explicit: true })) || SD.outfitLook(state, { explicit: picAdult() }); }   // 0.15.3 fix: a bare moment
// outfits need a model that keeps her from the reference
function lookCan() { const pv = picProv(); return pv === 'kobold' ? !!picPreset().ref : pv === 'comfy' ? true : pv === 'openrouter' && !!getKey() && picCanPay(); }
async function lookDraw(force) {
  const k = lookNow(); if (!picReady || !k || k.look.kind === 'base' || k.look.kind === 'bare' || lookBusy) return;
  if (!force && (lookCache[k.key] || lookFail[k.key] || !herLook().missing)) return;
  if (!lookCan()) return;
  return drawLook(k);
}
// one look from one face ({ pic, look, key }): shared by her window and «Draw ahead»; true when it was drawn
// 0.19.2: things made from a picture (album) go in as more references: picture 2, 3… (explicit ones only when 18+ draws locally)
const LOOK_MORE = 2;
function lookRefs(look) {
  const out = [], parts = (look.parts || []).map(p => {
    const x = p.pic && shownCache[p.pic];
    if (!x || !x.src || (x.explicit && !picAdult())) return p;
    let n = out.indexOf(x.src); if (n < 0) { if (out.length >= LOOK_MORE) return p; out.push(x.src); n = out.length - 1; }
    return Object.assign({}, p, { ref: n + 2 });
  });
  return { look: out.length ? Object.assign({}, look, { parts }) : look, srcs: out };
}
async function drawLook(k) {
  const lr = lookRefs(k.look);
  const pr = Companion.lookPrompt(cs().character, lr.look);
  if (!pr.ok) { lookFail[k.key] = pr.why; lookShow(); return false; }
  lookBusy = k.key; delete lookFail[k.key]; lookShow();
  try {
    // 0.13.14: an explicit look starts from the face's nude base (18+ on the player's PC only; never sent anywhere else)
    const ref = k.look.explicit && picAdult() && k.pic.nude ? k.pic.nude : k.pic.full || k.pic.src;
    const r = await picGen({ prompt: pr.prompt, refs: [ref].concat(lr.srcs), seed: 1 + Math.floor(Math.random() * 999999), anatomy: !!k.look.explicit });
    addSpend(r.cost, 'picture');
    const prev = lookCache[k.key];   // 0.13.14: a redraw keeps the older versions of the look (the newest first, up to LOOK_KEEP)
    const rec = { id: k.key, src: await picShrink(r.src), full: await picFull(r.src), created: Date.now(), label: k.look.kind === 'usual' ? 'her usual clothes' : k.look.parts.map(p => p.desc).join(' · '), explicit: !!k.look.explicit, old: prev ? [{ src: prev.src, full: prev.full, created: prev.created }].concat(prev.old || []).slice(0, LOOK_KEEP) : [] };
    lookCache[k.key] = rec;
    try { await picStore(st => st.put(rec), 'looks'); } catch (e) {}
  } catch (e) { lookFail[k.key] = String(e && e.message || e); }
  lookBusy = ''; lookShow();
  return !lookFail[k.key];
}
const LOOK_KEEP = 12;
// ---------- 0.13.18: «Draw ahead» — the player's PC draws her likely next looks while the game is open ----------
// Off by default; a limit per session (the page). Anything the player asks for goes first: a step starts only while
// nothing else is drawing. An error stops it and says why. Everything goes into the looks of the face in use.
const AHEAD_LIMITS = [10, 30, 100, 0];
let ahead = { on: false, limit: 30, done: 0, busy: '', err: '' };
try { const a = JSON.parse(localStorage.getItem('spacedream.avatar.ahead') || '{}'); ahead.on = !!a.on; if (AHEAD_LIMITS.includes(a.limit)) ahead.limit = a.limit; } catch (e) {}
function aheadKeep() { try { localStorage.setItem('spacedream.avatar.ahead', JSON.stringify({ on: ahead.on, limit: ahead.limit })); } catch (e) {} }
function lookKeyOf(pic, look) { const c = cs().character; return (pic.id || 'builtin') + '#' + look.key + (look.kind === 'usual' ? '#' + (c.appearance || '') : ''); }
// the queue, most likely first: missing looks (now, one thing on, one thing off), then a second version of single ones
function aheadQueue() {
  const pic = herPic(); if (!picReady || !pic || typeof state === 'undefined' || !state) return [];
  const q = [], near = SD.outfitAhead(state, { explicit: picAdult() });
  for (const a of near) {
    const key = lookKeyOf(pic, a.look);
    if (lookCache[key] || lookFail[key]) continue;
    if (pic.builtin && a.look.kind === 'usual' && cs().character.appearance === DEFAULT_APPEARANCE && AVATAR_LYRA.usual) continue;
    q.push({ pic, look: a.look, key, label: a.look.kind === 'usual' ? 'her usual clothes' : a.look.parts.map(p => p.desc).join(' · ') });
  }
  for (const a of near) { const key = lookKeyOf(pic, a.look), l = lookCache[key]; if (l && !(l.old || []).length && !lookFail[key + '#2']) q.push({ pic, look: a.look, key, label: lookLabel(l), again: true }); }
  return q;
}
function aheadIdle() { return !lookBusy && !picPick.busy && !picPick.dressing && !ahead.busy; }
async function aheadTick() {
  if (!ahead.on || !picLocal() || !picReady || !aheadIdle() || (ahead.limit && ahead.done >= ahead.limit)) return;
  const k = aheadQueue()[0]; if (!k) return;
  ahead.busy = k.label; ahead.err = ''; aheadShow();
  const ok = await drawLook(k);
  ahead.busy = '';
  if (ok) ahead.done++;
  else { ahead.err = lookFail[k.key] || 'no picture came back'; ahead.on = false; aheadKeep(); if (k.again) { lookFail[k.key + '#2'] = ahead.err; delete lookFail[k.key]; } }
  aheadShow();
}
function aheadShow() { if ($('picbox') && !picPick.face) renderPicBox(); }
setInterval(() => { aheadTick(); }, 3000);
function aheadHtml() {
  let h = `<button class="tog${ahead.on ? ' on' : ''}" data-ahead="1"><b>Draw ahead (your PC)<small>While the game is open, your PC draws the looks she is likely to wear next. Any picture you ask for goes first.</small></b><span class="sw2"></span></button>`;
  h += `<div class="f">At most per session</div><div class="chips">${AHEAD_LIMITS.map(n => `<button data-alim="${n}" class="${ahead.limit === n ? 'on' : ''}">${n || 'No limit'}</button>`).join('')}</div>`;
  if (ahead.err) h += `<p class="picnote"><span>Drawing ahead stopped:</span> <span data-notr>${esc(ahead.err)}</span></p>`;
  else if (ahead.on) {
    const n = aheadQueue().length;
    h += `<p class="picnote"><span>${ahead.limit ? `Drawing ahead: ${ahead.done} of ${ahead.limit} · ${n} in the queue.` : `Drawing ahead: ${ahead.done} drawn · ${n} in the queue.`}</span>` +
      (ahead.busy ? ` <span>Now:</span> <span data-notr>${esc(ahead.busy)}</span>` : ahead.limit && ahead.done >= ahead.limit ? ` <span>The session limit is reached.</span>` : !n ? ` <span>Every likely look is drawn.</span>` : '') + `</p>`;
  }
  return h;
}
async function lookRedraw() {   // 0.13.14: the current picture stays shown and is kept as an older version
  const k = lookNow(); if (!k || k.look.kind === 'base' || lookBusy || !lookCan()) return;
  delete lookFail[k.key];
  lookDraw(true);
}
// what a face holds: its looks and pictures (every version)
function faceStats(f) {
  const pre = (f.id || 'builtin') + '#';
  let looks = 0, pics = 0;
  for (const [id, l] of Object.entries(lookCache)) if (id.startsWith(pre)) { looks++; pics += 1 + (l.old || []).length; }
  return { looks, pics };
}
// the picture shown for her now: the one picked in this browser, else the built-in one of the default Lyra
function herPic() {
  if (picCur) return picCur;
  const c = cs().character;
  return typeof AVATAR_LYRA !== 'undefined' && c && c.name === 'Lyra' && (!c.looks || c.looks === Companion.LYRA_LOOKS) ? AVATAR_LYRA : null;
}
function picUse(ref) {
  picCur = ref && !ref.builtin ? ref : null;
  try { if (picCur) localStorage.setItem(PICKEY, picCur.id); else localStorage.removeItem(PICKEY); } catch (e) {}
  // 0.18.3: each game remembers her face (the browser key stays as the fallback for older saves)
  if (state && state.companion && state.companion.character) { state.companion.character.face = picCur ? picCur.id : ''; save(); }
  avKey = '';
}
// a generated picture, made smaller for the browser store (512 wide keeps the face sharp in the window)
// 0.13.15: the full-size picture (JPEG) for the big view and as the reference of later edits; the small one is for the window
function picFull(src) {
  return new Promise(ok => {
    const im = new Image();
    im.onload = () => { const cv = document.createElement('canvas'); cv.width = im.naturalWidth; cv.height = im.naturalHeight; cv.getContext('2d').drawImage(im, 0, 0); ok(cv.toDataURL('image/jpeg', 0.92)); };
    im.onerror = () => ok(src); im.src = src;
  });
}
function picShrink(src) {
  return new Promise(ok => {
    const im = new Image();
    im.onload = () => { const w = Math.min(512, im.naturalWidth), h = Math.round(im.naturalHeight * w / im.naturalWidth), cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(im, 0, 0, w, h); ok(cv.toDataURL('image/jpeg', 0.82)); };
    im.onerror = () => ok(src); im.src = src;
  });
}
function picWhyNot() {
  const st = cs().settings;
  const pv = picProv();
  if (pv === 'kobold' || pv === 'comfy') return '';
  if (pv !== 'openrouter') return 'Pictures need OpenRouter, ComfyUI or KoboldCpp (Settings → Companion AI → Her pictures).';
  if (!getKey()) return 'Pictures need an OpenRouter key (Settings → Companion AI).';
  if (!picCanPay()) return 'Today\'s spending limit is reached.';
  return '';
}
async function picGenerate() {
  if (picPick.busy) return;
  const why = picWhyNot(); if (why) { picPick.note = why; renderPicBox(); return; }
  const looks = $('ce-looks') ? $('ce-looks').value : cs().character.looks, age = $('ce-age') ? Number($('ce-age').value) : cs().character.age;
  const nudeFirst = picAdult() && picPick.nudeFirst;   // 0.13.14: nude variants first, the picked one is dressed after
  const pr = nudeFirst ? Companion.nudePicPrompt({ looks, age }) : Companion.picPrompt({ looks, age, refTop: cs().character.refTop, refBottom: cs().character.refBottom }, picPick.color);
  if (!pr.ok) { picPick.note = pr.why; renderPicBox(); return; }
  picPick.busy = true; picPick.note = ''; picPick.err = ''; picPick.list = []; picPick.sel = -1; picPick.pair = null; picPick.nudeList = nudeFirst; renderPicBox();
  const gen = seed => picGen(nudeFirst ? { prompt: pr.prompt, seed, nude: true, anatomy: true } : { prompt: pr.prompt, seed });
  const seeds = Array.from({ length: Companion.PIC.variants }, () => 1 + Math.floor(Math.random() * 999999));
  let res;
  if (picLocal()) {   // one PC draws one at a time: in turn, with a progress line
    res = [];
    for (let i = 0; i < seeds.length; i++) {
      picPick.note = `Drawing ${i + 1} of ${seeds.length} on your PC…`; renderPicBox();
      try { res.push({ status: 'fulfilled', value: await gen(seeds[i]) }); }
      catch (e) { res.push({ status: 'rejected', reason: e }); if (/not reachable|drew nothing|has no |missing|too old/.test(e.message)) break; }
    }
  } else res = await Promise.allSettled(seeds.map(gen));
  let cost = 0, errs = [];
  for (const r of res) {
    if (r.status === 'fulfilled') { cost += r.value.cost; picPick.list.push({ src: await picShrink(r.value.src), full: await picFull(r.value.src), seed: r.value.seed }); }
    else errs.push(String(r.reason && r.reason.message || r.reason));
  }
  addSpend(cost, 'picture');
  picPick.busy = false;
  picPick.note = picPick.list.length ? (picLocal() ? (nudeFirst ? `${picPick.list.length} nude variants from your PC. Tap one to pick it, tap again to see it big; the one you pick is then dressed.` : `${picPick.list.length} variants from your PC. Tap one to pick it, tap again to see it big.`) : `${picPick.list.length} variants · $${cost.toFixed(3)}. Tap one to pick it, tap again to see it big.`) : 'No pictures came back.';
  picPick.err = errs.length ? errs[0] : '';   // the provider's own words (a refusal, no credit): shown as is
  picPick.looks = looks;
  renderPicBox();
}
async function picChoose() {
  const v = picPick.list[picPick.sel]; if (!v) return;
  if (picPick.nudeList) { picPick.pair = { nude: v.full || v.src, seed: v.seed, looks: picPick.looks || '', color: picPick.color, dressed: '' }; picDress(); return; }
  await picKeep({ src: v.src, full: v.full, seed: v.seed, color: picPick.color, looks: picPick.looks || '' });
}
async function picKeep(o) {
  const ref = Object.assign({ id: 'p' + Date.now().toString(36), model: picModelName(), created: Date.now() }, o);
  try { await picStore(st => st.put(ref)); } catch (e) {}
  picRefs.unshift(ref); picUse(ref);
  picPick.list = []; picPick.sel = -1; picPick.pair = null; picPick.note = 'Picked. This is her picture now.';
  renderPicBox(); if (typeof render === 'function') render();
}
// 0.13.14: the picked nude variant is dressed in the chosen bikini on the player's PC (again: a new try, the nude one stays)
async function picDress() {
  const P = picPick, pr = P.pair; if (!pr || P.dressing || !picAdult()) return;
  const d = Companion.dressPrompt({ age: cs().character.age, refTop: cs().character.refTop, refBottom: cs().character.refBottom }, pr.color);
  if (!d.ok) { P.note = d.why; renderPicBox(); return; }
  P.dressing = true; pr.dressed = ''; P.err = ''; P.note = 'Dressing her in the bikini on your PC…'; renderPicBox();
  try { const raw = (await picGen({ prompt: d.prompt, refs: [pr.nude], seed: 1 + Math.floor(Math.random() * 999999), nude: false, anatomy: false })).src; pr.dressed = await picShrink(raw); pr.dressedFull = await picFull(raw); P.note = 'Is it the same woman? Use this face, or dress her again.'; }
  catch (e) { P.note = ''; P.err = String(e && e.message || e); }
  P.dressing = false; renderPicBox();
}
function picPairUse() { const pr = picPick.pair; if (pr && pr.dressed) picKeep({ src: pr.dressed, full: pr.dressedFull, nude: pr.nude, seed: pr.seed, color: pr.color, looks: pr.looks }); }
const PIC_COLORS = [['black', 'Black', '#111'], ['white', 'White', '#eee'], ['red', 'Red', '#c0392b'], ['blue', 'Blue', '#6cb6e8']];
function picCard(c, ta) {
  return `<div class="card"><h3>Her look</h3>${ta('looks', 'Looks: her body and face (for her pictures, and she knows it)', c.looks, Companion.LIMITS.looks, 4)}<div id="picbox"></div></div>`;
}
// ---------- 0.13.16: the face screen — her looks drawn from one face, with their versions ----------
function faceOf(id) { return id === 'builtin' ? (typeof AVATAR_LYRA !== 'undefined' ? AVATAR_LYRA : null) : picRefs.find(r => r.id === id) || null; }
function faceLooks(f) {
  const pre = (f.id || 'builtin') + '#';
  return Object.values(lookCache).filter(l => l.id.startsWith(pre)).sort((a, b) => b.created - a.created);
}
// what a look shows: its saved label, else words read back from its key (looks drawn before 0.13.16)
function lookLabel(l) {
  if (l.label) return l.label;
  const rest = l.id.slice(l.id.indexOf('#') + 1);
  if (rest.startsWith('@usual')) return 'her usual clothes';
  return rest.split('|').map(x => x.slice(x.indexOf(':') + 1)).join(' · ');
}
// an explicit look (shown only with 18+ on the PC); for older looks, read from her explicit things
function lookExplicit(l) {
  if (l.explicit != null) return l.explicit;
  const words = lookLabel(l).toLowerCase();
  return SD.items(state).some(it => { const D = SD.ITEM_DEFS[it.def] || {}, tags = (it.tags || []).concat(D.tags || []), d = String(it.looks || it.name || D.name || '').toLowerCase().trim();
    return tags.includes('explicit') && d && words.includes(d); });
}
function faceSave(f) { if (f && !f.builtin) picStore(st => st.put(f)).catch(() => {}); }
function lookSave(l) { picStore(st => st.put(l), 'looks').catch(() => {}); lookShow(); }
function lookVersions(l) { return [{ src: l.src, full: l.full, created: l.created }].concat(l.old || []); }
function lookUseVersion(l, i) {   // i: an index into lookVersions; 0 is the one in use
  if (!i) return;
  const v = lookVersions(l), pick = v[i];
  l.old = v.filter((x, j) => j !== i); Object.assign(l, { src: pick.src, full: pick.full, created: pick.created });
  lookSave(l);
}
function lookDropVersion(l, i) {
  const v = lookVersions(l); if (v.length < 2) return;
  const rest = v.filter((x, j) => j !== i);
  Object.assign(l, { src: rest[0].src, full: rest[0].full, created: rest[0].created, old: rest.slice(1) });
  lookSave(l);
}
function lookDrop(l) { delete lookCache[l.id]; picStore(st => st.delete(l.id), 'looks').catch(() => {}); lookShow(); }
async function faceDrop(f) {
  if (!f || f.builtin) return;
  for (const l of faceLooks(f)) lookDrop(l);
  try { await picStore(st => st.delete(f.id)); } catch (e) {}
  picRefs = picRefs.filter(r => r !== f);
  if (picCur === f) picUse(null);
  if (typeof render === 'function') render();
}
// ---------- 0.19.0: show her a picture; the album of shown pictures ----------
// The album lives in this browser (IndexedDB 'shown', every game here): the picture, made small, and the words her eyes read
// from it — read once, so showing it again (in any game) costs nothing. Whether she has seen it is her memory, per game
// (Companion: memory.shown). Only her words about it go into the save; the picture never does.
let shownCache = {}, showPick = null, showSheetOpen = false, showNote = '', optimisticPic = null, showFor = 'chat';   // 0.19.1: 'craft' = a picture for the workbench
const SHOW = { side: 768, q: 0.85 };
function picHash(src) {   // two FNV-1a passes over the data URL: the same picture, the same id
  let a = 0x811c9dc5, b = 0x01000193 ^ src.length;
  for (let i = 0; i < src.length; i++) { const c = src.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x5bd1e995) >>> 0; }
  return 'sh' + a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
// a file → a small jpeg data URL (her eyes need no more; the album stays light)
function showShrink(file) {
  return new Promise((ok, no) => {
    if (!file || !/^image\//.test(file.type)) { no(new Error('This file is not a picture.')); return; }
    const fr = new FileReader();
    fr.onload = () => { const im = new Image(); im.onload = () => {
      const k = Math.min(1, SHOW.side / Math.max(im.width, im.height)), cv = document.createElement('canvas');
      cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); ok(cv.toDataURL('image/jpeg', SHOW.q)); };
      im.onerror = () => no(new Error('This file is not a picture.')); im.src = fr.result; };
    fr.onerror = () => no(new Error('This file is not a picture.')); fr.readAsDataURL(file);
  });
}
const shownSeen = id => !!(cs().memory.shown && cs().memory.shown[id]);
const shownVisible = x => !x.explicit || !!cs().settings.adult;
function shownList() { return Object.values(shownCache).filter(shownVisible).sort((a, b) => (b.used || b.created) - (a.used || a.created)); }
function shownThumb(id) { const x = shownCache[id]; return `<span class="shimg">${x && shownVisible(x) ? `<img src="${x.src}" alt="">` : '🖼'}</span>`; }
// read a picked picture into words (once), keep it in the album, and check it may be shown: { ok, rec } or { ok: false, why }
async function showRead(p) {
  let rec = shownCache[p.id];
  if (!rec || !rec.desc) {
    if (live() && !canSpend()) return { ok: false, why: 'Daily AI spending limit reached. Raise it in Settings or switch to the test stub.' };
    if (!comp) buildComp();
    const r = await comp.see(p.src);
    addSpend(r.cost, 'eyes');
    if (r.error) return { ok: false, why: r.error };
    rec = { id: p.id, src: p.src, desc: r.desc, kind: r.kind, person: r.person, explicit: r.explicit, minor: r.minor, created: Date.now() };
  }
  const ok = Companion.eyesOk(rec, !!cs().settings.adult);
  if (!ok.ok && ok.why === 'blocked') { delete shownCache[rec.id]; picStore(st => st.delete(rec.id), 'shown').catch(() => {}); return { ok: false, why: 'She will not look at that: the safety rules forbid it.' }; }
  rec.used = Date.now(); rec.games = Array.from(new Set((rec.games || []).concat(photoGame() ? [photoGame()] : [])));
  shownCache[rec.id] = rec; picStore(st => st.put(rec), 'shown').catch(() => {});
  if (!ok.ok) return { ok: false, why: ok.why === 'adult' ? 'That picture is 18+: turn 18+ on in the AI settings to show it.' : 'The picture could not be read.' };
  return { ok: true, rec };
}
function showSheet(open) {
  showSheetOpen = !!open; showNote = ''; if (!open) showFor = 'chat';
  const el = $('showsheet'); if (!el) return;
  el.hidden = !open; if (open) renderShowSheet(); else el.innerHTML = '';
}
function renderShowSheet() {
  const el = $('showsheet'); if (!el || !showSheetOpen) return;
  const list = shownList(), sel = showPick && shownCache[showPick.id];
  const craft = showFor === 'craft';
  let h = `<div class="pdim" data-sh="close"></div><div class="sheet"><h3><span>${craft ? '📎 A picture of the thing' : '📎 Show her a picture'}</span><button data-sh="close">✕</button></h3>` +
    `<div class="sub">${craft ? 'What you make will look like it: the name and the look follow the picture. Materials, the roll and quality stay the game\'s.'
      : 'She sees it once and remembers it in this game. The picture stays in this browser; only her words about it go into the save.'}</div>` +
    `<button class="primary go" data-sh="file">Choose a picture</button><input type="file" id="showfile" accept="image/*" hidden>`;
  if (showNote) h += `<p class="picnote">${esc(showNote)}</p>`;
  h += `<div class="f">Album</div><div class="sub">Pictures you have shown, in every game here. One she has seen in this game is marked ✓.</div>`;
  h += list.length ? `<div class="shgrid">${list.map(x => `<button class="sht${showPick && showPick.id === x.id ? ' on' : ''}" data-shp="${esc(x.id)}"><img src="${x.src}" alt="">${shownSeen(x.id) ? '<b>✓</b>' : ''}</button>`).join('')}</div>` : `<p class="picnote">Nothing shown yet.</p>`;
  if (sel) h += `<p class="picnote" data-notr>${esc(sel.desc || '')}</p><div class="seg two"><button data-sh="use" class="on">${craft ? 'Use it' : 'Show it'}</button><button data-sh="drop">Remove from the album</button></div>`;
  h += '</div>';
  el.innerHTML = h;
}
// the picture waiting above the reply box
function renderShowChip() {
  const el = $('showchip'); if (!el) return;
  el.hidden = !showPick;
  el.innerHTML = showPick ? `<img src="${showPick.src}" alt=""><span>${shownCache[showPick.id] && shownSeen(showPick.id) ? '✓ ' : ''}${tr('Picture attached')}</span><button data-sh="unpick">✕</button>` : '';
}
async function showClick(t) {
  const a = t.dataset.sh;
  if (t.dataset.shp) { const x = shownCache[t.dataset.shp]; if (x) { showPick = { id: x.id, src: x.src }; renderShowSheet(); } return; }
  if (a === 'benchoff') { bench.pic = null; bench.plan = null; renderShip(); return; }
  if (showFor === 'craft' && (a === 'use') && showPick) { benchPicUse(showPick); return; }
  if (a === 'close') showSheet(false);
  else if (a === 'file') { const f = $('showfile'); if (f) f.click(); }
  else if (a === 'use') { showSheet(false); renderShowChip(); const ci = $('chatin'); if (ci) ci.focus(); }
  else if (a === 'unpick') { showPick = null; renderShowChip(); }
  else if (a === 'drop' && showPick) { const id = showPick.id; delete shownCache[id]; picStore(st => st.delete(id), 'shown').catch(() => {}); showPick = null; renderShowSheet(); renderShowChip(); }
}
async function showFile(input) {
  const file = input.files && input.files[0]; input.value = '';
  try { const src = await showShrink(file), id = picHash(src); showPick = { id, src }; if (showFor === 'craft') { benchPicUse(showPick); return; } showSheet(false); renderShowChip(); const ci = $('chatin'); if (ci) ci.focus(); }
  catch (e) { showNote = e.message; renderShowSheet(); }
}
// 0.19.1: the picked picture goes to the workbench (read once, like a shown one; she has not seen it)
async function benchPicUse(p) {
  showNote = 'Reading the picture…'; renderShowSheet();
  const r = await showRead(p);
  showPick = null;
  if (!r.ok) { showNote = r.why; renderShowSheet(); return; }
  bench.pic = { id: r.rec.id, desc: r.rec.desc }; bench.plan = null;
  showSheet(false); renderShip();
}
// ---------- 0.13.17: export / import of faces to one file (the «prefab» for the phone) ----------
// One JSON file: { format, v, made, faces: [refs records], looks: [looks records] }. Never the save, keys or settings.
// Import adds and never replaces: a known face keeps its name, a known look gets the new versions as older ones.
const PICFILE = { format: 'spacedream-pics', v: 1, ext: '.spacedream-pics' };
// 0.14.9: photos of the moment go in too (an older file without them still imports)
function picPack(faces, looks, photos, shown) { return Object.assign({ format: PICFILE.format, v: PICFILE.v, made: Date.now(), faces: faces.filter(f => !f.builtin), looks, photos: photos || [] }, shown ? { shown } : {}); }
// the size without building the file (it can be tens of MB): the pictures are almost all of it
function packMB(pack) {
  let n = 0; const add = x => { for (const k of ['src', 'full', 'nude']) if (typeof x[k] === 'string') n += x[k].length; };
  for (const f of pack.faces) add(f);
  for (const l of pack.looks) { add(l); for (const v of l.old || []) add(v); }
  for (const p of pack.photos || []) add(p);
  for (const x of pack.shown || []) add(x);
  return Math.max(0.1, Math.round(n / 1048576 * 10) / 10);
}
function packAdult(pack) { return pack.faces.some(f => f.nude) || pack.looks.some(l => lookExplicit(l)) || (pack.photos || []).some(p => p.explicit) || (pack.shown || []).some(x => x.explicit); }
function allPack() { return picPack(picRefs, Object.values(lookCache), Object.values(photoCache), Object.values(shownCache)); }   // 0.19.0: + the album
function facePack(f) { return picPack([f], faceLooks(f), Object.values(photoCache).filter(p => p.face === (f.builtin ? 'builtin' : f.id))); }
function picExport(pack, name) {
  const d = new Date(), stamp = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(pack)], { type: 'application/json' }));
  a.download = `spacedream-${name}-${stamp}${PICFILE.ext}`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const isPic = s => typeof s === 'string' && /^data:image\/(jpeg|png|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(s);
const okId = s => typeof s === 'string' && s.length < 2000 && !/[<>]/.test(s);
// a version from the file: only pictures and a time
function cleanVer(v) { return v && isPic(v.src) ? { src: v.src, full: isPic(v.full) ? v.full : undefined, created: Number(v.created) || Date.now() } : null; }
async function picImport(text) {
  let pack; try { pack = JSON.parse(text); } catch (e) { pack = null; }
  if (!pack || pack.format !== PICFILE.format || !Array.isArray(pack.faces) || !Array.isArray(pack.looks)) return { error: 'This file is not a SpaceDream pictures file.' };
  const out = { faces: 0, looks: 0, photos: 0, pics: 0, dup: 0 };
  for (const x of pack.faces) {
    if (!x || !/^[\w-]{1,40}$/.test(String(x.id)) || !isPic(x.src)) continue;
    const have = picRefs.find(r => r.id === x.id);
    if (have) { let ch = false; if (!have.nude && isPic(x.nude)) { have.nude = x.nude; ch = true; } if (!have.full && isPic(x.full)) { have.full = x.full; ch = true; } if (ch) faceSave(have); out.dup++; continue; }
    const f = { id: x.id, src: x.src, full: isPic(x.full) ? x.full : undefined, nude: isPic(x.nude) ? x.nude : undefined, seed: Number(x.seed) || undefined,
      color: typeof x.color === 'string' ? x.color.slice(0, 20) : undefined, looks: typeof x.looks === 'string' ? x.looks.slice(0, 2000) : '', model: typeof x.model === 'string' ? x.model.slice(0, 80) : '',
      name: typeof x.name === 'string' ? x.name.slice(0, 40) : undefined, created: Number(x.created) || Date.now() };
    picRefs.push(f); faceSave(f); out.faces++; out.pics++;
  }
  picRefs.sort((a, b) => b.created - a.created);
  for (const x of pack.looks) {
    if (!x || !okId(x.id) || !x.id.includes('#')) continue;
    const vers = [cleanVer(x)].concat(Array.isArray(x.old) ? x.old.map(cleanVer) : []).filter(Boolean);
    if (!vers.length) continue;
    const have = lookCache[x.id];
    if (!have) {
      const l = { id: x.id, src: vers[0].src, full: vers[0].full, created: vers[0].created, old: vers.slice(1, LOOK_KEEP + 1),
        label: typeof x.label === 'string' ? x.label.slice(0, 300) : undefined, explicit: typeof x.explicit === 'boolean' ? x.explicit : undefined };
      lookCache[l.id] = l; picStore(st => st.put(l), 'looks').catch(() => {}); out.looks++; out.pics += 1 + l.old.length; continue;
    }
    const known = new Set(lookVersions(have).map(v => v.src)), add = vers.filter(v => !known.has(v.src));
    out.dup += vers.length - add.length;
    if (add.length) { have.old = (have.old || []).concat(add).sort((a, b) => b.created - a.created).slice(0, LOOK_KEEP); out.pics += add.length; picStore(st => st.put(have), 'looks').catch(() => {}); }
  }
  for (const x of Array.isArray(pack.photos) ? pack.photos : []) {   // 0.14.9: photos of the moment — only pictures and plain words
    if (!x || !/^ph[\w-]{1,40}$/.test(String(x.id)) || !isPic(x.src)) continue;
    if (photoCache[x.id]) { out.dup++; continue; }
    const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
    const rec = { id: x.id, src: x.src, full: isPic(x.full) ? x.full : undefined, created: Number(x.created) || Date.now(), caption: str(x.caption, 400), g: x.g ? 1 : 0,
      day: Number(x.day) || 0, clock: str(x.clock, 12), room: str(x.room, 60), sector: str(x.sector, 60), aspect: PHOTO_SIZES[x.aspect] ? x.aspect : '2:3',
      pair: !!x.pair, explicit: !!x.explicit, face: okId(x.face) ? x.face : 'builtin', model: str(x.model, 80), game: /^[\w-]{1,40}$/.test(String(x.game)) ? x.game : photoGame() };
    photoCache[rec.id] = rec; picStore(st => st.put(rec), 'photos').catch(() => {}); out.photos++; out.pics++;
  }
  for (const x of Array.isArray(pack.shown) ? pack.shown : []) {   // 0.19.0: the album of shown pictures — the picture and the words read from it
    if (!x || !/^sh[0-9a-f]{16}$/.test(String(x.id)) || !isPic(x.src) || typeof x.desc !== 'string' || x.minor) continue;
    if (shownCache[x.id]) { out.dup++; continue; }
    const rec = { id: x.id, src: x.src, desc: x.desc.slice(0, Companion.EYES.desc), kind: Companion.EYES.kinds.includes(x.kind) ? x.kind : 'other', person: !!x.person, explicit: !!x.explicit, created: Number(x.created) || Date.now() };
    if (!Companion.eyesOk(rec, true).ok) continue;
    shownCache[rec.id] = rec; picStore(st => st.put(rec), 'shown').catch(() => {}); out.shown = (out.shown || 0) + 1; out.pics++;
  }
  lookShow(); if (typeof render === 'function') render();
  return out;
}
function picImportPick() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = PICFILE.ext + ',.json,application/json'; inp.id = 'picimport'; inp.style.display = 'none';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; inp.remove(); if (!f) return;
    picPick.note = picPick.imp = 'Reading the file…'; picPick.err = ''; renderPicBox();
    const r = await picImport(await f.text());
    if (r.error) { picPick.note = ''; picPick.err = picPick.imp = r.error; }
    else picPick.note = picPick.imp = `Imported: ${r.faces} faces, ${r.looks} looks, ${r.photos} photos, ${r.pics} pictures; ${r.dup} were already here.`;
    renderPicBox(); setTimeout(() => { picPick.imp = ''; }, 15000);
  };
  document.body.appendChild(inp); inp.click();
}
function renderFace(P) {
  const f = faceOf(P.face); if (!f) { P.face = null; return ''; }
  const adult = picAdult(), looks = faceLooks(f).filter(l => adult || !lookExplicit(l)), cur = herPic();
  const pics = looks.reduce((n, l) => n + lookVersions(l).length, 0);
  const day = t => { const d = new Date(t); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`; };
  let h = `<div class="btns one">${button('‹ Back to her look', () => { P.face = null; P.lookOpen = null; P.delArm = false; renderPicBox(); })}</div><div class="fs" style="margin-top:8px">`;
  h += `<div class="hd"><div class="t on" data-fz="pic"><img src="${f.src}" alt=""><small>her picture</small></div>${adult && f.nude ? `<div class="t" data-fz="nude"><img src="${f.nude}" alt=""><small>nude base</small></div>` : ''}</div>`;
  if (!f.builtin) h += `<label class="f" for="fc-name" style="margin-top:8px">Name</label><input id="fc-name" maxlength="40" data-notr value="${esc(f.name || '')}" placeholder="Face ${picRefs.length - picRefs.indexOf(f)}">`;
  h += `<div class="meta">${cur === f ? '<span>in use</span> · ' : ''}${f.builtin ? '<span>built in</span>' : `<span data-notr>${f.seed ? 'seed ' + f.seed + ' · ' : ''}${esc(f.model || '')}${f.created ? ' · ' + day(f.created) : ''}</span>`}</div>`;
  h += `<div class="f" style="margin-top:12px">Looks (${looks.length}) · pictures (${pics})</div>`;
  if (!looks.length) h += `<p class="picnote">No looks yet: they are drawn when she wears something new and her window shows it.</p>`;
  else h += `<div class="vgrid three lg">${looks.map((l, i) => { const n = lookVersions(l).length;
    return `<div class="v${P.lookOpen === l.id ? ' open' : ''}" data-fl="${i}"><img src="${l.src}" alt="">${n > 1 ? `<b>${n} versions</b>` : ''}<small data-notr>${esc(lookLabel(l))}</small></div>`; }).join('')}</div>`;
  const l = looks.find(x => x.id === P.lookOpen);
  if (l) {
    const v = lookVersions(l), sel = Math.min(P.verSel || 0, v.length - 1);
    h += `<div class="vers"><h4><span data-notr>${esc(lookLabel(l))}</span> · <span>versions: ${v.length}</span></h4><div class="vgrid three">${v.map((x, i) => `<div class="v${i === sel ? ' on' : ''}" data-fv="${i}"><img src="${x.src}" alt=""><small>${i === 0 ? 'in use' : `<span data-notr>${day(x.created)}</span>`}</small></div>`).join('')}</div>`;
    h += `<div class="btns" style="margin-top:8px">${button('Use this version', () => { lookUseVersion(l, sel); P.verSel = 0; renderPicBox(); }, sel === 0 ? 'This version is in use.' : null, { primary: true })}${button('Big view', () => picZoom(v[sel].full || v[sel].src))}</div>`;
    h += `<div class="btns" style="margin-top:6px">${button('Delete this version', () => { lookDropVersion(l, sel); P.verSel = 0; renderPicBox(); }, v.length < 2 ? 'This is the only version: delete the look instead.' : null)}${button('Delete the look', () => { lookDrop(l); P.lookOpen = null; P.verSel = 0; renderPicBox(); }, null, { sub: 'all its versions' })}</div></div>`;
  } else if (looks.length) h += `<p class="picnote">Tap a look to see its versions.</p>`;
  if (looks.length || !f.builtin) { const pk = facePack(f);
    h += `<div class="btns one" style="margin-top:10px">${button('Export this face', () => picExport(facePack(f), f.builtin ? 'lyra' : 'face'), null, { sub: packAdult(pk) ? `its pictures and looks · about ${packMB(pk)} MB · 18+ inside` : `its pictures and looks · about ${packMB(pk)} MB` })}${button('Import from a file', picImportPick, null, { sub: 'adds, never replaces' })}</div>`; }
  if (!f.builtin) h += `<div class="btns one" style="margin-top:6px">${button(P.delArm ? 'Tap again to delete this face' : 'Delete this face', async () => { if (!P.delArm) { P.delArm = true; renderPicBox(); return; } P.delArm = false; P.face = null; P.lookOpen = null; await faceDrop(f); P.note = 'The face is deleted.'; renderPicBox(); }, null, { sub: P.delArm ? 'its pictures and looks are gone for good' : 'its pictures and looks; asks first' })}</div>`;
  return h + '</div>';
}
function renderPicBox() {
  const el = $('picbox'); if (!el) return;
  if (picPick.face) {   // 0.13.16: the face screen in place of the card's picture part
    const P = picPick, f = faceOf(P.face), h = renderFace(P);
    if (P.face) {
      el.innerHTML = h + (P.imp ? `<p class="picnote">${esc(P.imp)}</p>` : '');   // 0.18.4: the import's result shows here too
      const looks = faceLooks(f).filter(l => picAdult() || !lookExplicit(l));
      const nm = $('fc-name'); if (nm) nm.onchange = () => { f.name = nm.value.trim().slice(0, 40); faceSave(f); };
      el.onclick = e => {
        const z = e.target.closest('[data-fz]'); if (z) { picZoom(z.dataset.fz === 'nude' ? f.nude : f.full || f.src); return; }
        const t = e.target.closest('[data-fl]'); if (t) { const l = looks[+t.dataset.fl]; P.lookOpen = P.lookOpen === l.id ? null : l.id; P.verSel = 0; renderPicBox(); return; }
        const v = e.target.closest('[data-fv]'); if (v) { P.verSel = +v.dataset.fv; renderPicBox(); }
      };
      return;
    }
  }
  const cur = herPic(), why = picWhyNot(), P = picPick;
  let h = `<div class="pic"><div class="now">${cur ? `<img src="${cur.src}" alt="">` : avFigure(cs().character.name.slice(0, 1).toUpperCase(), false)}</div>` +
    `<p><span>${cur ? (cur.builtin ? 'Her built-in picture.' : 'Her picture, made in this browser.') : 'No picture yet: the window shows a silhouette.'}</span> <span>All her pictures start from it. Edit her looks and make new variants any time; older ones stay in the archive. Pictures stay in this browser, never in the save.</span></p></div>`;
  if (picAdult()) h += `<button class="tog${P.nudeFirst ? ' on' : ''}" data-pnf="1"><b>Start nude (18+)<small>Variants are drawn nude; the one you pick is then dressed in the bikini. Both are kept as one face. Don't like any? Just don't pick one: nothing is kept.</small></b><span class="sw2"></span></button>`;
  const nudeFirst = picAdult() && P.nudeFirst;
  h += `<div class="f">Bikini for the reference</div><div class="chips">${PIC_COLORS.map(([k, l, col]) => `<button data-pc="${k}" class="${P.color === k ? 'on' : ''}"><span class="sw" style="background:${col}"></span>${l}</button>`).join('')}</div>`;
  // 0.17.9 (fix, a player's ask): her own top and bottom for the reference instead of the bikini pieces (empty = the bikini piece)
  h += `<div class="f">Or describe your own (empty = the bikini)</div><input id="pic-top" maxlength="120" placeholder="Top, e.g. a black sports crop top" value="${esc(cs().character.refTop || '')}">` +
    `<input id="pic-bottom" style="margin-top:6px" maxlength="120" placeholder="Bottom, e.g. grey high-waisted shorts" value="${esc(cs().character.refBottom || '')}">`;
  h += `<div class="btns one" style="margin-top:8px">${button(P.busy ? 'Drawing…' : `Make ${Companion.PIC.variants} variants`, picGenerate, why || null, { primary: true, sub: why ? '' : nudeFirst ? '18+ · nude first · drawn on your PC, one by one' : picLocal() ? 'free · drawn on your PC, one by one' : `about $${(0.018 * Companion.PIC.variants).toFixed(2)} · counts toward the daily limit` })}</div>`;
  if (P.busy) h += `<div class="vgrid">${'<div class="v busy"></div>'.repeat(Companion.PIC.variants)}</div>`;
  if (P.pair) {   // 0.13.14: the nude base and her in the bikini, side by side
    h += `<div class="pair"><div class="vgrid"><div class="v" data-pz="n"><img src="${P.pair.nude}" alt=""><small>nude base</small></div></div><div class="vgrid">${P.pair.dressed ? `<div class="v" data-pz="d"><img src="${P.pair.dressed}" alt=""><small>her picture</small></div>` : `<div class="v${P.dressing ? ' busy' : ''}"></div>`}</div></div>`;
    h += `<div class="btns" style="margin-top:8px">${button('Use this face', picPairUse, !P.pair.dressed ? 'Wait for the bikini picture.' : null, { primary: true, sub: P.pair.dressed ? '' : 'wait for the bikini picture' })}${button('Dress again', picDress, P.dressing ? 'Wait for the bikini picture.' : null)}</div>`;
    h += `<div class="btns one" style="margin-top:6px">${button('Back to the variants', () => { P.pair = null; P.note = ''; renderPicBox(); }, P.dressing ? 'Wait for the bikini picture.' : null)}</div>`;
  } else if (P.list.length) {
    h += `<div class="vgrid">${P.list.map((v, i) => `<div class="v${P.sel === i ? ' on' : ''}" data-pv="${i}"><img src="${v.src}" alt=""><small data-notr>seed ${v.seed}</small></div>`).join('')}</div>`;
    h += `<div class="btns" style="margin-top:8px">${P.nudeList ? button('Pick and dress her', picChoose, P.sel < 0 ? 'Tap a variant first.' : null, { primary: true, sub: 'in the bikini of the chosen colour · about a minute' }) : button('Pick this one', picChoose, P.sel < 0 ? 'Tap a variant first.' : null, { primary: true })}${button(`${Companion.PIC.variants} more`, picGenerate, why || null)}</div>`;
  }
  if (P.note) h += `<p class="picnote">${esc(P.note)}</p>`;
  if (P.err && !P.busy) h += `<p class="picnote" data-notr>${esc(P.err)}</p>`;
  if (picLocal() && cur) h += aheadHtml();   // 0.13.18
  // 0.13.14: the archive is a list of faces; a tap uses one (her window and every look switch, nothing is drawn again)
  const arch = (typeof AVATAR_LYRA !== 'undefined' ? [AVATAR_LYRA] : []).concat(picRefs);
  if (arch.length > 1 || picRefs.length) {
    h += `<div class="f" style="margin-top:12px">Faces (${arch.length})</div>`;
    const num = r => picRefs.length - picRefs.indexOf(r);
    h += arch.map((r, i) => { const st = faceStats(r);
      return `<div class="face${cur === r ? ' on' : ''}" data-pa="${i}"><div class="t"><img src="${r.src}" alt=""></div><div><b>${r.builtin ? 'Built-in Lyra' : r.name ? `<span data-notr>${esc(r.name)}</span>` : `Face ${num(r)}`}</b>` +
        `<small>${cur === r ? '<span>in use</span> · ' : ''}<span>looks: ${st.looks} · pictures: ${st.pics}</span>${picAdult() && !r.builtin ? ` · <span>${r.nude ? 'nude base ✓' : 'no nude base'}</span>` : ''}${r.seed ? ` · <span data-notr>seed ${r.seed}</span>` : ''}</small></div></div>`; }).join('');
    h += `<p class="picnote">Tap a face to use it: her window and every outfit switch at once, nothing is drawn again. Tap the face in use to see its looks and versions.</p>`;
  }
  { // 0.13.17: one file with every face (also when there is nothing yet: an import fills the browser)
    const pk = allPack(), any = pk.faces.length || pk.looks.length || pk.photos.length;
    h += `<div class="btns" style="margin-top:8px">${button('Export all faces', () => picExport(allPack(), 'faces'), any ? null : 'There is nothing to export yet.', { sub: any ? `one file · about ${packMB(pk)} MB` : '' })}${button('Import from a file', picImportPick, null, { sub: 'adds, never replaces' })}</div>`;
    if (any && packAdult(pk)) h += `<p class="picnote">The file holds 18+ pictures (nude bases, explicit looks or photos). Keep it private. The game save never holds pictures.</p>`;
  }
  el.innerHTML = h;
  el.oninput = e => { const k = e.target.id === 'pic-top' ? 'refTop' : e.target.id === 'pic-bottom' ? 'refBottom' : ''; if (k) { cs().character[k] = e.target.value.slice(0, 120); save(); } };
  el.onclick = e => {
    const c = e.target.closest('[data-pc]'); if (c) { P.color = c.dataset.pc; if (P.pair && !P.dressing) P.pair.color = P.color; renderPicBox(); return; }
    if (e.target.closest('[data-ahead]')) { ahead.on = !ahead.on; ahead.err = ''; aheadKeep(); renderPicBox(); return; }
    const al = e.target.closest('[data-alim]'); if (al) { ahead.limit = +al.dataset.alim; aheadKeep(); renderPicBox(); return; }
    if (e.target.closest('[data-pnf]')) { P.nudeFirst = !P.nudeFirst; try { localStorage.setItem('spacedream.avatar.nudefirst', P.nudeFirst ? '1' : '0'); } catch (er) {} renderPicBox(); return; }
    const pz = e.target.closest('[data-pz]'); if (pz && P.pair) { picZoom(pz.dataset.pz === 'n' ? P.pair.nude : P.pair.dressedFull || P.pair.dressed); return; }
    const v = e.target.closest('[data-pv]');
    if (v) { const i = +v.dataset.pv; if (P.sel === i) picZoom(P.list[i].full || P.list[i].src); else { P.sel = i; renderPicBox(); } return; }
    const a = e.target.closest('[data-pa]');
    if (a) { const r = arch[+a.dataset.pa]; if (r === herPic()) { P.face = r.builtin ? 'builtin' : r.id; P.lookOpen = null; P.verSel = 0; P.delArm = false; renderPicBox(); } else { picUse(r); P.note = 'This picture is hers again.'; renderPicBox(); if (typeof render === 'function') render(); } }
  };
}
function picZoom(src) {
  const z = document.createElement('div'); z.className = 'piczoom'; z.innerHTML = `<img src="${src}" alt="">`;
  z.onclick = () => z.remove(); document.body.appendChild(z);
}

// ---------- character editor ----------
function renderCharacter(v) {
  const c = cs().character, L = Companion.LIMITS, sl = c.sliders || {};
  const ta = (id, label, val, max, rows) => `<label class="f" for="ce-${id}">${label} <span style="float:right"><span id="ce-${id}-n">${String(val || '').length}</span>/${max}</span></label><textarea id="ce-${id}" rows="${rows || 4}" maxlength="${max}" oninput="ceCount(this)">${esc(val || '')}</textarea>`;
  const sld = (id, label, val) => `<label class="f">${label}: <b id="ce-${id}-v">${val}</b></label><input type="range" id="ce-${id}" min="0" max="10" step="1" value="${val}" oninput="document.getElementById('ce-${id}-v').textContent=this.value">`;
  v.innerHTML = picCard(c, ta) +
    `<div class="card"><h3>Character</h3><p>Fields work like Kindroid. Everything is saved inside your game save.</p>
     <details><summary style="color:var(--accent);font-size:13px">Paste from Kindroid</summary>
      <p style="margin-top:8px">Paste text with headings like "Backstory:", "Key Memories:", "Response Directive:", "Example Message:".</p>
      <textarea id="ce-paste" rows="5"></textarea><div class="btns one" style="margin-top:8px">${button('Fill fields from text', fillFromPaste)}</div></details>
     <label class="f" for="ce-name">Name</label><input id="ce-name" maxlength="${L.name}" value="${esc(c.name)}">
     <div style="display:grid;grid-template-columns:1fr 2fr;gap:8px"><div><label class="f" for="ce-age">Age (18+)</label><input id="ce-age" type="number" min="18" step="1" value="${esc(c.age)}"></div>
     <div><label class="f" for="ce-role">Role aboard</label><input id="ce-role" maxlength="${L.role}" value="${esc(c.role || '')}"></div></div>
     ${ta('appearance', 'Appearance: her clothes and style', c.appearance, L.appearance, 3)}
     ${ta('backstory', 'Backstory', c.backstory, L.backstory, 7)}
     ${ta('keyMemories', 'Key memories (always remembered)', cs().memory.keyMemories, L.keyMemories, 4)}
     ${ta('directive', 'Response directive', c.directive, L.directive, 2)}
     ${ta('example', 'Example message', c.example, L.example, 3)}
     <label class="f" for="ce-playerName">Your name</label><input id="ce-playerName" maxlength="${L.playerName}" value="${esc(c.playerName || '')}">
     ${ta('player', 'Who you are (player persona)', c.player, L.player, 3)}
     ${ta('playerLooks', 'Your appearance (she sees it; later also for pictures)', c.playerLooks, L.playerLooks, 2)}
     <div class="f">The companion is</div><select id="ce-sex">${[['woman', 'a woman'], ['man', 'a man']].map(([v, t]) => `<option value="${v}" ${Companion.compSex(c) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
     <div class="f">The captain is</div><select id="ce-psex">${[['man', 'a man'], ['woman', 'a woman']].map(([v, t]) => `<option value="${v}" ${(c.playerSex === 'woman' ? 'woman' : 'man') === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
     ${sld('sarcasm', 'Sarcasm', sl.sarcasm ?? 5)}${sld('openness', 'Openness', sl.openness ?? 5)}${sld('jealousy', 'Jealousy', sl.jealousy ?? 2)}${sld('initiative', 'Initiative (0 = follows your lead, 10 = acts first)', sl.initiative ?? 5)}
     ${cs().settings.adult ? `<div class="f">Her adult side (18+): what she likes (+) and her limits (never)</div>` + SD.ADULT_TAGS.map(t => `<div class="adultrow"><span>${t}</span><label><input type="checkbox" data-like="${t}" ${(c.likes || []).includes(t) ? 'checked' : ''}>likes</label><label><input type="checkbox" data-limit="${t}" ${(c.limits || []).includes(t) ? 'checked' : ''}>limit</label></div>`).join('') : ''}
     <label class="f" for="ce-interests">Interests → personal wants (one per line: hook — why). Hooks: ${SD.HOOK_KEYS.join(', ')}</label>
     <textarea id="ce-interests" rows="4" placeholder="ore:crystal — for her drone prototype">${esc(Companion.interestsToText(c.interests))}</textarea>
     <div class="btns one" style="margin-top:6px">${button('Suggest from the character sheet', () => readInterests(true))}</div>
     <label class="f" for="ce-stage">Relationship stage (saving a new stage sets trust, affinity and intimacy right away; clearing memory returns to it)</label>
     <select id="ce-stage" data-ctx="stage">${['acquaintances', 'friends', 'close', 'devoted'].map(x => `<option value="${x}" ${c.startStage === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
     <div class="why"></div>
     <div class="btns" style="margin-top:12px">${button('Save character', saveCharacter, null, { primary: true })}${button('Back', () => { commsSub = 'chat'; renderComms(); })}</div>
     <label class="f" for="ce-preset">Ready companions (load one into the form, then Save)</label>
     <select id="ce-preset">${Companion.PRESET_LIST.map(p => `<option value="${p.key}">${esc(p.label)}</option>`).join('')}</select>
     <div class="btns one" style="margin-top:8px">${button('Load into the form', loadPreset)}</div></div>`;
  renderPicBox();
}
function ceCount(el) { const n = el && document.getElementById(el.id + '-n'); if (n) n.textContent = el.value.length; }   // the live character count of a form field
window.ceCount = ceCount;
// 0.17.7: a ready companion into the form (nothing changes until Save).
let presetKey = '';   // the ready companion last loaded into the form (her picture comes with her on Save)
function loadPreset() {
  presetKey = $('ce-preset').value;
  const c = Companion.presetCharacter(presetKey);
  fillForm(c); $('ce-stage').value = c.startStage || 'acquaintances';
  whyEl().textContent = c.name === 'Lyra' ? `${c.name} loaded into the form. Tap Save to keep her.` : presetFaceOf(presetKey) ? `${c.name} loaded into the form. Tap Save to keep her: her picture comes with her. For a fresh start, clear the memory after saving.` : `${c.name} loaded into the form. Tap Save to keep her. Her picture: draw a new face below. For a fresh start, clear the memory after saving.`;
}
window.loadPreset = loadPreset;
function presetFaceOf(key) { return typeof AVATAR_PRESETS !== 'undefined' && AVATAR_PRESETS[key] || null; }
// Her built-in face goes into the archive as an ordinary face (with her usual clothes as its first look) and is put to use.
// Only when her looks were kept as the preset has them: a changed face needs a picture of its own.
async function presetFace(key) {
  const a = presetFaceOf(key), c = cs().character;
  if (!a || c.looks !== Companion.presetCharacter(key).looks) return false;
  const id = 'preset-' + key + '-' + a.seed;   // a redrawn preset comes as a new face
  let ref = picRefs.find(r => r.id === id);
  if (!ref) {
    ref = { id, src: a.src, full: a.full, seed: a.seed, color: a.color, looks: c.looks, model: 'built in', name: c.name, created: Date.now() };
    try { await picStore(st => st.put(ref)); } catch (e) {}
    picRefs.unshift(ref);
  }
  const lk = id + '#@usual#' + (c.appearance || '');
  if (a.usual && c.appearance === Companion.presetCharacter(key).appearance && !lookCache[lk]) {
    const rec = { id: lk, src: a.usual, created: Date.now(), label: 'her usual clothes', explicit: false, old: [] };
    lookCache[lk] = rec;
    try { await picStore(st => st.put(rec), 'looks'); } catch (e) {}
  }
  picUse(ref);
  return true;
}
function fillForm(o) {
  for (const k of ['name', 'age', 'role', 'appearance', 'looks', 'backstory', 'keyMemories', 'directive', 'example', 'player', 'playerLooks']) {
    if (o[k] != null && $('ce-' + k)) { $('ce-' + k).value = o[k]; ceCount($('ce-' + k)); }
  }
  if ($('ce-sex')) $('ce-sex').value = o.sex === 'man' ? 'man' : 'woman';
  if (Array.isArray(o.interests) && $('ce-interests')) $('ce-interests').value = Companion.interestsToText(o.interests);
  if (o.sliders) for (const k of ['sarcasm', 'openness', 'jealousy', 'initiative']) { if (o.sliders[k] == null) continue; $('ce-' + k).value = o.sliders[k]; $('ce-' + k + '-v').textContent = o.sliders[k]; }
}
function fillFromPaste() {
  const r = Companion.parseKindroidText($('ce-paste').value || '');
  const n = Object.keys(r).length;
  fillForm(r);
  whyEl().textContent = n ? `Filled ${n} field(s). Check them and tap Save.` : 'No known headings found in the text.';
}
function saveCharacter() {
  const c = cs().character, val = id => $('ce-' + id).value;
  const next = {
    name: val('name').trim(), age: Number(val('age')), role: val('role').trim(), appearance: val('appearance'), looks: val('looks'), backstory: val('backstory'),
    directive: val('directive'), example: val('example'), player: val('player'), playerName: val('playerName').trim(), playerLooks: val('playerLooks'), playerSex: $('ce-psex').value === 'woman' ? 'woman' : 'man', sex: $('ce-sex').value === 'man' ? 'man' : 'woman',
    sliders: { sarcasm: +val('sarcasm'), openness: +val('openness'), jealousy: +val('jealousy'), initiative: +val('initiative') }, startStage: val('stage'),
  };
  // 0.8.1: her adult side (shown only with 18+ on; kept as it was otherwise). A limit wins over a like.
  if (document.querySelector('[data-limit]')) {
    next.limits = [...document.querySelectorAll('[data-limit]:checked')].map(x => x.dataset.limit).filter(t => SD.ADULT_TAGS.includes(t));
    next.likes = [...document.querySelectorAll('[data-like]:checked')].map(x => x.dataset.like).filter(t => SD.ADULT_TAGS.includes(t) && !next.limits.includes(t));
  }
  const ints = Companion.interestsFromText(val('interests'), SD.HOOK_KEYS);
  next.interests = ints.list;
  const errs = Companion.validateCharacter(next);
  if (ints.bad.length) errs.push('Unknown interest line(s): ' + ints.bad.join(' | ') + '. Use one of the listed hooks.');
  const km = val('keyMemories');
  if (!Companion.checkText(km).ok) errs.push('Key memories contain content that is not allowed.');
  if (errs.length) { whyEl().textContent = errs.join(' '); return; }
  const stageChanged = next.startStage !== c.startStage;
  Object.assign(c, next);
  cs().memory.keyMemories = km;
  if (stageChanged) SD.setStartStage(state, next.startStage);
  save(); buildComp();
  whyEl().textContent = 'Saved.';
  avKey = '';
  if (presetKey && next.name === Companion.presetCharacter(presetKey).name) {   // 0.17.7: a ready companion brings her picture
    const k = presetKey; presetKey = '';
    picLoad().then(() => presetFace(k)).then(ok => { if (ok) { whyEl().textContent = 'Saved. Her picture is in use.'; if (typeof render === 'function') render(); } }).catch(() => {});
  }   // the avatar window and the journal portrait follow the new name and picture
}

// ---------- memory screen ----------
function renderMemory(v) {
  const mem = cs().memory, L = Companion.LIMITS;
  const kb = (new Blob([JSON.stringify(mem)]).size / 1024).toFixed(1);
  const journals = mem.journals.map(j => `<div class="item"><div>${j.keys.map(k => `<span class="chip" data-notr>${esc(k)}</span>`).join('')}${j.enabled === false ? '<span class="chip">off</span>' : ''}</div><div class="t">${esc(j.text)}</div>
     <div class="a"><button data-mem="jtoggle" data-id="${j.id}">${j.enabled === false ? 'Turn on' : 'Turn off'}</button><button data-mem="jdel" data-id="${j.id}">Delete</button></div></div>`).join('') || '<p>No entries yet.</p>';
  const facts = mem.facts.map(f => `<div class="item"><div class="t">${f.pinned ? '📌 ' : ''}${esc(f.text)}</div>
     <div class="a"><button data-mem="fpin" data-id="${f.id}">${f.pinned ? 'Unpin' : 'Pin'}</button><button data-mem="fdel" data-id="${f.id}">Delete</button></div></div>`).join('') || '<p>None yet. They appear automatically as you talk.</p>';
  const sums = mem.summaries.slice().sort((a, b) => a.from - b.from).map(s2 => `<div class="item"><div><span class="chip">level ${s2.level}</span><span class="chip">${s2.n || '?'} messages</span></div><div class="t">${esc(s2.text)}</div>
     <div class="a"><button data-mem="sdel" data-id="${s2.id}">Delete</button></div></div>`).join('') || '<p>None yet. Old messages are folded into summaries automatically.</p>';
  v.innerHTML =
    `<div class="card"><h3>Memory</h3><p>Everything here is part of your game save (${kb} KB). Older layers are smaller summaries of newer ones.</p>
      <div class="btns one">${button('Back', () => { commsSub = 'chat'; renderComms(); })}</div></div>
     <div class="card"><h3>Key memories</h3><p>Always included. Edit freely.</p><textarea id="mem-key" rows="4" maxlength="${L.keyMemories}">${esc(mem.keyMemories)}</textarea>
      <div class="btns one" style="margin-top:8px">${button('Save key memories', () => { const t = $('mem-key').value; if (!Companion.checkText(t).ok) { whyEl().textContent = 'Not allowed.'; return; } mem.keyMemories = t; save(); whyEl().textContent = 'Saved.'; })}</div><div class="why"></div></div>
     <div class="card"><h3>Journal</h3><p>Entries are recalled when one of their keywords comes up in the chat or in ship events.</p>${journals}
      <label class="f" for="mem-jk">Keywords (comma separated)</label><input id="mem-jk" placeholder="mars, red planet">
      <label class="f" for="mem-jt">Entry</label><textarea id="mem-jt" rows="3" maxlength="${L.journalText}"></textarea>
      <div class="btns one" style="margin-top:8px">${button('Add journal entry', () => { const r = Companion.addJournal(mem, $('mem-jk').value, $('mem-jt').value); if (r.error) { $('mem-jerr').textContent = r.error; return; } save(); renderComms(); })}</div><div class="why" id="mem-jerr"></div></div>
     <div class="card"><h3>Learned facts</h3><p>${esc(cs().character.name)} extracts these from your talks. Pinned facts are always remembered.</p>${facts}
      <div class="chatin"><input id="mem-f" maxlength="${L.factText}" placeholder="Add a fact by hand"><button data-mem="fadd">Add</button></div></div>
     <div class="card"><h3>Long-term summaries</h3>${sums}</div>
     <div class="card"><h3>Recent messages</h3><p>${mem.messages.length} messages kept word for word.</p>
      <div class="btns one">${button(clearConfirm ? 'Tap again to clear everything' : 'Clear chat and all memory', clearMemory, null, { sub: 'relationship goes back to the chosen stage' })}</div></div>`;
}
function clearMemory() {
  if (!clearConfirm) { clearConfirm = true; renderComms(); setTimeout(() => { clearConfirm = false; if (view === 'comms' && commsSub === 'memory') renderComms(); }, 4000); return; }
  clearConfirm = false;
  cs().memory = Companion.newMemory();
  SD.setStartStage(state, cs().character.startStage || 'acquaintances');
  cs().mood = 'calm';
  save(); buildComp(); commsSub = 'chat'; renderComms();
}
function memAction(act, id) {
  const mem = cs().memory;
  id = Number(id);
  if (act === 'jtoggle') { const j = mem.journals.find(x => x.id === id); if (j) j.enabled = j.enabled === false; }
  if (act === 'jdel') mem.journals = mem.journals.filter(x => x.id !== id);
  if (act === 'fpin') { const f = mem.facts.find(x => x.id === id); if (f) f.pinned = !f.pinned; }
  if (act === 'fdel') mem.facts = mem.facts.filter(x => x.id !== id);
  if (act === 'sdel') mem.summaries = mem.summaries.filter(x => x.id !== id);
  if (act === 'fadd') { const t = $('mem-f').value; if (t.trim()) Companion.addFact(mem, t, true); }
  save(); renderComms();
}

// ---------- AI settings ----------
function aiSettingsHTML() {
  const st = cs().settings;
  const opt = (v, label) => `<option value="${v}" ${st.provider === v ? 'selected' : ''}>${label}</option>`;
  const m = models.find(x => x.id === st.model), lo = Companion.localOf(st);
  const pv = picProv(), popt = (v, label) => `<option value="${v}" ${pv === v ? 'selected' : ''}>${label}</option>`;
  return `<div class="card"><h3>Companion AI</h3>
    <label class="f" for="ai-prov">Provider</label>
    <select id="ai-prov">${opt('stub', 'Test stub (free, offline, canned)')}${opt('openrouter', 'OpenRouter')}${opt('kobold', 'Your PC (KoboldCpp, LM Studio, Ollama)')}</select>
    <div id="ai-keyw" ${st.provider === 'openrouter' || pv === 'openrouter' ? '' : 'hidden'}>
      <label class="f" for="ai-key">OpenRouter API key</label>
      <div class="chatin" style="margin-top:0"><input id="ai-key" data-notr type="password" autocomplete="off" value="${esc(getKey())}" placeholder="sk-or-…"><button id="ai-keyshow" type="button">Show</button></div>
      <p style="margin-top:4px">Stored only on this device. Never included in save files.</p>
    </div>
    <div id="ai-or" ${st.provider === 'openrouter' ? '' : 'hidden'}>
      <label class="f" for="ai-model">Model</label>
      <input id="ai-model" list="ai-models" value="${esc(st.model)}" placeholder="pick from the list or type a model id">
      <datalist id="ai-models">${models.map(x => `<option value="${esc(x.id)}">${esc(x.name)} · $${x.inPerM.toFixed(2)}/$${x.outPerM.toFixed(2)} per 1M</option>`).join('')}</datalist>
      <p id="ai-price" style="margin-top:4px">${m ? `Price: $${m.inPerM.toFixed(2)} in / $${m.outPerM.toFixed(2)} out per 1M tokens · context ${m.context}` : ''}</p>
      <label class="f" for="ai-smodel">Model for 18+ scenes (optional)</label>
      <input id="ai-smodel" list="ai-models" value="${esc(st.sceneModel || '')}" placeholder="empty: the same model">
      <p style="margin-top:4px">With adult content on, an intimate moment the game allows is written by this model with more room. Leave empty to use the model above.</p>
      <div class="btns one">${button(models.length ? `Reload model list (${models.length})` : 'Load model list', loadModels)}</div>
      <label class="f" for="ai-limit">Daily spending limit, USD</label><input id="ai-limit" type="number" min="0" step="0.1" value="${esc(st.dailyLimit)}">
      <p style="margin-top:4px">Spent today: $${spent().toFixed(4)}</p>${spendByKind() ? `<p style="margin-top:2px;opacity:.75">${spendByKind()}</p>` : ''}
    </div>
    <div id="ai-kb" ${st.provider === 'kobold' ? '' : 'hidden'}>
      <label class="f" for="ai-lapp">Program</label>
      <select id="ai-lapp">${Object.entries(Companion.LOCAL.apps).map(([k, a]) => `<option value="${k}" ${lo.app === k ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
      <label class="f" for="ai-url">Address</label><input id="ai-url" value="${esc(lo.url)}">
      <p id="ai-lhint" style="margin-top:4px">${esc(Companion.LOCAL.apps[lo.app].cors)}</p>
      <label class="f" for="ai-ltok">API token (only if the server asks for one)</label>
      <input id="ai-ltok" type="password" autocomplete="off" value="${esc(getLocalToken())}" placeholder="empty: none">
      <label class="f" for="ai-lmodel">Model</label>
      <input id="ai-lmodel" list="ai-lmodels" value="${esc(st.localModel || '')}" placeholder="empty: the first the server offers">
      <datalist id="ai-lmodels">${localModelList.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      <label class="f" for="ai-lsmodel">Model for 18+ scenes (optional)</label>
      <input id="ai-lsmodel" list="ai-lmodels" value="${esc(st.localSceneModel || '')}" placeholder="empty: the same model">
      <label class="f"><input type="checkbox" id="ai-lthink" ${st.localThink ? 'checked' : ''}>Let the model think before it answers (much slower; off: a model like Qwen3 is asked to answer at once)</label>
      <p style="margin-top:4px">Free, written by your PC. The game's own limits (adults only, the hard bans) hold here too; whether the model writes 18+ at all depends on the model. A small model writes languages other than English worse than a big one. From the website on a phone use an https tunnel address to your PC, with a token: a browser does not let an https page reach a plain http address.</p>
      <p style="margin-top:4px">Load the model with a context length of ${Companion.LOCAL.context} or more: the game sends about 4000 tokens to her each time. With less, or on a slow PC, she does not answer (after ${Math.round(Companion.LOCAL.timeout / 60000)} minutes the game gives up and says why).</p>
      <div class="btns one">${button(localModelList.length ? `Check and reload models (${localModelList.length})` : 'Check and load models', checkLocal)}</div>
    </div>
    <label class="f" for="ai-pprov">Her pictures</label>
    <select id="ai-pprov">${popt('openrouter', 'OpenRouter (about $0.02 a picture)')}${popt('comfy', 'ComfyUI on your PC (free)')}${popt('kobold', 'KoboldCpp on your PC (free)')}${popt('off', 'Off')}</select>
    <div id="ai-pcf" ${pv === 'comfy' ? '' : 'hidden'}>
      <label class="f" for="ai-curl">ComfyUI address</label><input id="ai-curl" value="${esc(st.comfyUrl || 'http://127.0.0.1:8188')}">
      <p style="margin-top:4px">Free, drawn by your PC's video card. The SpaceDream installer (Windows) sets up its own ComfyUI with a model chosen for your video card and makes start shortcuts; a ComfyUI of your own works too if it has the ComfyUI-GGUF node, Qwen Image Edit or Flux Kontext, and starts with --enable-cors-header. From the website on a phone use the address of «Start with phone access».</p>
      <div class="btns">${button('Get the installer', () => window.open(Companion.COMFY.installer, '_blank'))}${button('Check ComfyUI', checkComfy)}</div>
    </div>
    <div id="ai-por" ${pv === 'openrouter' ? '' : 'hidden'}>
      <label class="f" for="ai-imodel">Picture model (her avatar)</label>
      <input id="ai-imodel" value="${esc(st.imageModel || Companion.PIC.model)}" placeholder="${esc(Companion.PIC.model)}">
      <p style="margin-top:4px">About $0.02 a picture, counted in the daily limit. A model must take a reference image; some refuse a bikini.</p>
    </div>
    <div id="ai-pkb" ${pv === 'kobold' ? '' : 'hidden'}>
      <label class="f" for="ai-purl">KoboldCpp address for pictures</label><input id="ai-purl" value="${esc(st.picUrl || st.koboldUrl)}">
      <label class="f" for="ai-pset">Image model loaded in KoboldCpp</label>
      <select id="ai-pset">${Object.entries(Companion.KPIC.presets).map(([k, x]) => `<option value="${k}" ${(st.picPreset || 'kontext') === k ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <p style="margin-top:4px">Free, drawn by your PC's video card: a picture takes from seconds to minutes. To keep her face in new clothes the model must take a reference picture (Flux Kontext, Qwen Image Edit); a plain model draws only the four variants, not her outfits. From the website on a phone use KoboldCpp's https tunnel address (Remote Tunnel): a browser does not let an https page reach a plain http address.</p>
      <div class="btns one">${button('Check the image model', checkPicModel)}</div>
    </div>
    <label class="f" for="ai-lang">Conversation language</label>
    <select id="ai-lang">${[['English', 'English'], ['Ukrainian', 'Українська (Ukrainian)'], ['Russian', 'Русский (Russian)']].map(([v, l]) => `<option value="${v}" data-notr ${st.lang === v ? 'selected' : ''}>${l}</option>`).join('')}<option value="other" ${['English', 'Ukrainian', 'Russian'].includes(st.lang) ? '' : 'selected'}>Other…</option></select>
    <input id="ai-lang-other" style="margin-top:6px" value="${['English', 'Ukrainian', 'Russian'].includes(st.lang) ? '' : esc(st.lang)}" placeholder="Language name in English, e.g. Polish" ${['English', 'Ukrainian', 'Russian'].includes(st.lang) ? 'hidden' : ''}>
    <label class="f"><input type="checkbox" id="ai-react" ${st.react ? 'checked' : ''}>Let her react to big events on her own (costs a little)</label>
    <label class="f" for="ai-scene">Time together aboard: how to show it</label>
    <select id="ai-scene">${[['ask', 'Ask each time'], ['model', 'Always a scene by the AI'], ['short', 'Always short, no AI call']].map(([v, l]) => `<option value="${v}" ${(st.sceneMode || 'ask') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <label class="f" for="ai-npc">Lines of people at the stations (one each, only at notable moments)</label>
    <select id="ai-npc">${[['ai', 'By the AI'], ['templates', 'Templates, no AI call'], ['off', 'Off']].map(([v, l]) => `<option value="${v}" ${(st.npcLines || 'ai') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <label class="f"><input type="checkbox" id="ai-rolls" ${st.showRolls !== false ? 'checked' : ''}>Show dice rolls in chat (🎲 line when she decides on your attempt)</label>
    <label class="f"><input type="checkbox" id="ai-tint" ${st.chatTint !== false ? 'checked' : ''}>Colour hints in chat</label>
    <div class="tlegend"><span><i class="t-ok"></i>success</span><span><i class="t-part"></i>partly</span><span><i class="t-fail"></i>a no</span><span><i class="t-warm"></i>flirt, warmth</span><span><i class="t-intim"></i>intimate</span><span><i class="t-care"></i>comfort</span><span><i class="t-tense"></i>tension, danger</span></div>
    <label class="f"><input type="checkbox" id="ai-adult" ${st.adult ? 'checked' : ''}>Adult content (18+)</label>
    <p>All characters are adults. Minors, bestiality, incest, non-consent and real people are always blocked, in any mode.</p>
    <p style="margin-top:6px;opacity:.75">Changes here save by themselves. Only turning 18+ on needs the button.</p>
    <div class="why"></div>
    <div class="btns" style="margin-top:8px">${button('Save AI settings', saveAISettings, null, { primary: true })}${button('Test connection', testConnection)}</div></div>`;
}
function readAIForm() {
  return {
    provider: $('ai-prov').value, model: ($('ai-model') ? $('ai-model').value.trim() : ''), sceneModel: ($('ai-smodel') ? $('ai-smodel').value.trim() : ''), localApp: $('ai-lapp').value, localUrl: $('ai-url').value.trim(), localModel: $('ai-lmodel').value.trim(), localSceneModel: $('ai-lsmodel').value.trim(), localThink: $('ai-lthink').checked,
    lang: ($('ai-lang').value === 'other' ? $('ai-lang-other').value.trim() : $('ai-lang').value) || 'English', react: $('ai-react').checked, showRolls: $('ai-rolls').checked, chatTint: $('ai-tint').checked, adult: $('ai-adult').checked, sceneMode: $('ai-scene').value, npcLines: $('ai-npc').value,
    dailyLimit: Math.max(0, Number($('ai-limit').value) || 0),
    imageModel: ($('ai-imodel') ? $('ai-imodel').value.trim() : '') || Companion.PIC.model,
    picProvider: $('ai-pprov') ? $('ai-pprov').value : picProv(), comfyUrl: $('ai-curl') ? $('ai-curl').value.trim() || 'http://127.0.0.1:8188' : 'http://127.0.0.1:8188', picUrl: $('ai-purl') ? $('ai-purl').value.trim() : '', picPreset: $('ai-pset') ? $('ai-pset').value : 'kontext',
  };
}
// 0.17.13 (players: «settings are not saved»): every field saves itself on change; only turning 18+ on still waits for
// the Save button and its confirming second tap
let aiAutoT = 0;
function aiAutoSave() { clearTimeout(aiAutoT); aiAutoT = setTimeout(() => { if ($('ai-prov')) saveAISettings(true); }, 400); }
function saveAISettings(auto) {
  const st = cs().settings, next = readAIForm();
  if (auto === true) next.adult = st.adult && next.adult;   // never turned on by itself; turning it off saves at once
  if (next.adult && !st.adult && !adultConfirm) {
    adultConfirm = true;
    whyEl().textContent = 'Adult content: tap Save again to confirm you are 18 or older.';
    setTimeout(() => adultConfirm = false, 6000);
    return;
  }
  adultConfirm = false;
  if (next.localApp === 'kobold' && next.localUrl) next.koboldUrl = next.localUrl;   // KoboldCpp's pictures default to it
  next.langSet = !!st.langSet && next.lang === st.lang || next.lang !== I18N.CHAT[I18N.lang];   // a language other than the interface's is a choice
  Object.assign(st, next);
  setKey($('ai-key').value.trim()); setLocalToken($('ai-ltok').value.trim());
  save(); buildComp();
  if (auto !== true) whyEl().textContent = 'Saved.';   // the automatic save is quiet: it must not hide a check's answer
}
async function testConnection() {
  const st = cs().settings, tmp = Object.assign({}, st, readAIForm());
  const llm = tmp.provider === 'openrouter' ? Companion.openRouterLLM({ key: $('ai-key').value.trim(), model: tmp.model })
    : tmp.provider === 'kobold' ? Companion.localLLM(Object.assign(Companion.localOf(tmp), { token: $('ai-ltok').value.trim() })) : Companion.stubLLM();
  whyEl().textContent = 'Testing…';
  try {
    const r = await llm.complete([{ role: 'system', content: 'Reply with one word: ready' }, { role: 'user', content: 'ping' }], { maxTokens: 5, temperature: 0 });
    addSpend(r.cost);
    whyEl().textContent = 'Connected. The model answered: ' + String(r.text).slice(0, 40);
  } catch (e) { whyEl().textContent = 'Failed: ' + e.message; }
}
async function checkComfy() {
  whyEl().textContent = 'Asking ComfyUI…';
  try { whyEl().textContent = 'ComfyUI is ready: ' + Companion.comfyName(await Companion.comfyDetect($('ai-curl').value.trim(), true)); }
  catch (e) { whyEl().textContent = 'Failed: ' + e.message; }
}
async function checkPicModel() {
  const url = $('ai-purl').value.trim() || $('ai-url').value.trim();
  whyEl().textContent = 'Asking KoboldCpp…';
  try {
    const name = await Companion.koboldImageModel(url);
    whyEl().textContent = name ? 'KoboldCpp has the image model: ' + name : 'KoboldCpp answers, but no image model is loaded (its Image Gen tab).';
  } catch (e) { whyEl().textContent = 'Failed: ' + e.message; }
}
async function checkLocal() {
  const f = readAIForm(), L = Companion.localOf(f), name = Companion.LOCAL.apps[L.app].name;
  whyEl().textContent = `Asking ${name}…`;
  try {
    localModelList = await Companion.localModels({ app: L.app, url: L.url, token: $('ai-ltok').value.trim() });
    $('ai-lmodels').innerHTML = localModelList.map(x => `<option value="${esc(x)}">`).join('');
    whyEl().textContent = localModelList.length ? `${name} answers. Models: ${localModelList.slice(0, 6).join(', ')}${localModelList.length > 6 ? ' …' : ''}` : `${name} answers, but offers no model: download or load one.`;
  } catch (e) { whyEl().textContent = 'Failed: ' + e.message; }
}
async function loadModels() {
  whyEl().textContent = 'Loading models…';
  try {
    models = (await Companion.listOpenRouterModels()).sort((a, b) => a.inPerM + a.outPerM - b.inPerM - b.outPerM);
    const keep = readAIForm(); const key = $('ai-key').value;
    renderSettings();
    $('ai-model').value = keep.model; $('ai-smodel').value = keep.sceneModel; $('ai-key').value = key;
    whyEl().textContent = `Loaded ${models.length} models, cheapest first. Start typing in the Model field to search.`;
  } catch (e) { whyEl().textContent = 'Could not load models: ' + e.message; }
}

// ---------- companion input wiring ----------
document.addEventListener('click', e => {
  if (e.target.id === 'chatsend') sendChat($('chatin').value, $('chatin'));
  if (e.target.id === 'chatgo') listenOn();
  if (e.target.id === 'chatcam') photoSheet(true);
  if (e.target.id === 'chatpic') { showSheet(true); return; }   // 0.19.0
  { const sh = e.target.closest('[data-sh],[data-shp]'); if (sh) { showClick(sh); return; } }
  photoClick(e);   // 0.13.20
  { const px = e.target.closest && e.target.closest('[data-phx]'); if (px) photoCancel(px.dataset.phx); }   // 0.15.3 fix
  if (e.target.id === 'ai-keyshow') { const k = $('ai-key'); k.type = k.type === 'password' ? 'text' : 'password'; e.target.textContent = k.type === 'password' ? 'Show' : 'Hide'; }
  const gb = e.target.closest('[data-give]');
  if (gb) giveGift(gb.dataset.give);
  const gt = e.target.closest('[data-givething]');
  if (gt) giveThingUI(Number(gt.dataset.givething));
  const mb = e.target.closest('[data-mem]');
  if (mb) memAction(mb.dataset.mem, mb.dataset.id);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && (photoOpen || photoSheetOpen)) { if (photoOpen) photoShow(null); else photoSheet(false); return; }
  if (e.key !== 'Enter' || e.shiftKey) return;
  if (e.target.id === 'chatin') { e.preventDefault(); sendChat(e.target.value, e.target); }
});
document.addEventListener('input', e => { if (/^ai-/.test(e.target.id || '') && e.target.id !== 'ai-adult') aiAutoSave(); });
document.addEventListener('change', e => {
  if (e.target.id === 'showfile') showFile(e.target);   // 0.19.0
  if (/^ai-/.test(e.target.id || '') && e.target.id !== 'ai-adult') aiAutoSave();
  if (e.target.id === 'ai-adult' && !e.target.checked) aiAutoSave();
  if (e.target.id === 'ai-lang') $('ai-lang-other').hidden = e.target.value !== 'other';
  if (e.target.id === 'ai-adult' && e.target.checked && !cs().settings.adult) whyEl().textContent = 'Adult content: tap Save AI settings to confirm you are 18 or older.';
  if (e.target.id === 'ai-prov' || e.target.id === 'ai-pprov') {
    const tp = $('ai-prov').value, pp = $('ai-pprov').value;
    $('ai-or').hidden = tp !== 'openrouter'; $('ai-kb').hidden = tp !== 'kobold'; $('ai-keyw').hidden = tp !== 'openrouter' && pp !== 'openrouter';
    $('ai-por').hidden = pp !== 'openrouter'; $('ai-pkb').hidden = pp !== 'kobold'; $('ai-pcf').hidden = pp !== 'comfy';
  }
  if (e.target.id === 'ai-lapp') {   // a program's own address, unless the player typed another one
    const A = Companion.LOCAL.apps[e.target.value], u = $('ai-url');
    if (!u.value.trim() || Object.values(Companion.LOCAL.apps).some(x => x.url === u.value.trim())) u.value = A.url;
    $('ai-lhint').textContent = A.cors;
  }
  if (e.target.id === 'ai-model') { const m = models.find(x => x.id === e.target.value); $('ai-price').textContent = m ? `Price: $${m.inPerM.toFixed(2)} in / $${m.outPerM.toFixed(2)} out per 1M tokens · context ${m.context}` : ''; }
});

// ---------- 0.18.3: the new-game screen ----------
// Three steps: the captain (you), the companion (the one you have now with a fresh memory, a ready one, or your own),
// the start (difficulty, how well you know each other, the ship's name). The game open now goes into the Games list.
let ng = null;
const NG_STEPS = [['captain', 'user', 'Captain'], ['companion', 'heart', 'Companion'], ['start', 'rocket', 'Start']];
const NG_DIFF = { easy: 'pirates are softer', normal: 'the usual fights', hard: 'your choices decide fights' };
const NG_STAGE = { acquaintances: 'you have just met', friends: 'you already get on', close: 'there is something between you' };
function ngPresetPlayers() { return new Set(Companion.PRESET_LIST.map(p => Companion.presetCharacter(p.key).player)); }
function ngOpen() {
  const c = cs().character || {};
  ng = { step: 0, comp: 'current', preset: 'lyra', difficulty: SD.difficulty(state), stage: 'acquaintances', shipName: (state.ship && state.ship.name) || '', err: '',
    captain: { playerName: c.playerName || '', playerSex: c.playerSex === 'woman' ? 'woman' : 'man', playerLooks: c.playerLooks || '', player: c.player || '' } };
  closeJournal(); renderNewGame();
}
function ngClose() { ng = null; renderNewGame(); }
// who she will be: a character sheet for the choice, to show and to check
function ngCharacter() {
  if (ng.comp === 'current') return cs().character;
  return Companion.presetCharacter(ng.comp === 'preset' ? ng.preset : 'lyra');
}
// the captain as the new game will have him: «who you are» that was only a ready companion's default line follows the new companion
function ngCaptain() {
  const cap = Object.assign({}, ng.captain), p = String(cap.player || '').trim();
  if (ng.comp !== 'current' && (!p || ngPresetPlayers().has(cap.player))) cap.player = ngCharacter().player || '';
  cap.playerName = String(cap.playerName || '').trim();
  return cap;
}
function ngFace(key) {
  if (key === 'current') { const p = herPic(); return p ? p.src : ''; }
  if (key === 'lyra') return typeof AVATAR_LYRA !== 'undefined' ? AVATAR_LYRA.src : '';
  const a = presetFaceOf(key); return a ? a.src : '';
}
function ngShipSum() { const n = String(ng.shipName || '').trim(); return n ? ` · «<b data-notr>${esc(n)}</b>»` : ''; }
function ngValid() {
  const errs = Companion.validateCharacter(Object.assign({}, ngCharacter(), ngCaptain()));
  return errs.length ? errs.join(' ') : '';
}
function renderNewGame() {
  const el = $('newgame'); if (!el) return;
  if (!ng) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  const st = NG_STEPS[ng.step][0], cap = ng.captain;
  const steps = NG_STEPS.map(([k, ic, t], i) => `<button class="ngs${i === ng.step ? ' on' : i < ng.step ? ' done' : ''}" data-ng="go" data-i="${i}">${icon(ic)}<span>${t}</span></button>`).join('<i></i>');
  let body = '';
  if (st === 'captain') {
    body = `<h2>${icon('user')} <span>Who are you?</span></h2><p class="ngh">She will know you by this. All of it can be changed later in Comms → Character.</p>` +
      `<label class="f" for="ng-name">Your name</label><input id="ng-name" data-ngf="playerName" maxlength="40" placeholder="Captain" value="${esc(cap.playerName)}">` +
      `<div class="f">You are</div><div class="ngpick two">${[['man', 'a man'], ['woman', 'a woman']].map(([v, t]) => `<button data-ng="sex" data-v="${v}" class="${cap.playerSex === v ? 'on' : ''}">${t}</button>`).join('')}</div>` +
      `<label class="f" for="ng-looks">Your appearance <small>(optional: she sees it, and it goes into photos of you two)</small></label><textarea id="ng-looks" data-ngf="playerLooks" rows="3" maxlength="400" placeholder="Tall, short dark hair, a scar over the left eyebrow…">${esc(cap.playerLooks)}</textarea>` +
      `<label class="f" for="ng-player">Who you are <small>(optional)</small></label><textarea id="ng-player" data-ngf="player" rows="3" maxlength="1000">${esc(cap.player)}</textarea>`;
  } else if (st === 'companion') {
    const cur = cs().character || {}, card = (key, name, sub, val, pre) => {
      const f = ngFace(pre || key), on = ng.comp === val && (val !== 'preset' || ng.preset === pre);
      return `<button class="ngc${on ? ' on' : ''}" data-ng="comp" data-v="${val}" data-p="${pre || ''}">${f ? `<img src="${f}" alt="">` : `<span class="nof">${icon(val === 'own' ? 'scroll-text' : 'user')}</span>`}` +
        `<b${val === 'own' ? '' : ' data-notr'}>${esc(name)}</b><small>${sub}</small></button>`;
    };
    body = `<h2>${icon('heart')} <span>Who flies with you?</span></h2><p class="ngh">Every choice starts with a fresh memory: you meet again. The game you leave keeps its own.</p>` +
      `<div class="ngcards">${card('current', cur.name || 'Lyra', `<span>The one you have now</span>`, 'current')}` +
      Companion.PRESET_LIST.map(p => { const [nm, ...rest] = p.label.split(' · '); return card(p.key, nm, `<span>${esc(rest.join(' · '))}</span>`, 'preset', p.key); }).join('') +
      card('own', 'Your own', `<span>Start from Lyra and change her in the editor</span>`, 'own') + `</div>`;
  } else {
    const ch = ngCharacter(), capNow = ngCaptain();
    body = `<h2>${icon('rocket')} <span>The start</span></h2>` +
      `<div class="f">${icon('shield')} <span>Difficulty</span></div><div class="ngpick">${Object.keys(SD.THREAT.diff).map(k => `<button data-ng="diff" data-v="${k}" class="${ng.difficulty === k ? 'on' : ''}">${SD.THREAT.names[k]}<small>${NG_DIFF[k] || ''}</small></button>`).join('')}</div>` +
      `<div class="f">${icon('users')} <span>How well you know each other</span></div><div class="ngpick">${SD.START_STAGES.map(k => `<button data-ng="stage" data-v="${k}" class="${ng.stage === k ? 'on' : ''}"><span data-ctx="stage">${k}</span><small>${NG_STAGE[k]}</small></button>`).join('')}</div>` +
      `<label class="f" for="ng-ship">${icon('navigation')} <span>Your ship's name</span> <small>(optional)</small></label><input id="ng-ship" data-ngs="1" maxlength="${SD.SHIP_NAME_MAX}" placeholder="Swallow" value="${esc(ng.shipName)}">` +
      `<div class="ngsum">${icon('sparkles')} <span><span>Captain</span> <b data-notr>${esc(capNow.playerName || '—')}</b> · <b data-notr>${esc(ch.name || '')}</b> · <span data-ctx="stage">${ng.stage}</span> · <span>${SD.THREAT.names[ng.difficulty]}</span>` +
      `<span id="ng-sumship">${ngShipSum()}</span></span></div>` +
      `<p class="ngh">The game open now stays in Settings → Games, with its journal and photos.</p>`;
  }
  const last = ng.step === NG_STEPS.length - 1;
  el.innerHTML = `<div class="ngw"><div class="ngtop"><span>${icon('sparkles')} <span>New game</span></span><button data-ng="close" title="Cancel">✕</button></div>` +
    `<div class="ngsteps">${steps}</div><div class="ngbody">${body}${ng.err ? `<div class="ngerr">${esc(ng.err)}</div>` : ''}</div>` +
    `<div class="ngnav"><button data-ng="back"${ng.step ? '' : ' class="ghost"'}>${ng.step ? '‹ Back' : 'Cancel'}</button>` +
    `<button data-ng="next" class="primary">${last ? `${icon('rocket')}<span>Start the game</span>` : '<span>Next</span> ›'}</button></div></div>`;
}
document.addEventListener('input', e => {
  if (!ng) return;
  const f = e.target.dataset && e.target.dataset.ngf; if (f) ng.captain[f] = e.target.value;
  if (e.target.dataset && e.target.dataset.ngs) { ng.shipName = e.target.value; const sm = $('ng-sumship'); if (sm) sm.innerHTML = ngShipSum(); }
});
document.addEventListener('click', e => {
  if (!ng) return;
  const b = e.target.closest && e.target.closest('#newgame [data-ng]'); if (!b) return;
  const a = b.dataset.ng, v = b.dataset.v;
  ng.err = '';
  if (a === 'close') { ngClose(); return; }
  if (a === 'sex') ng.captain.playerSex = v;
  else if (a === 'comp') { ng.comp = v; if (v === 'preset') ng.preset = b.dataset.p; }
  else if (a === 'diff') ng.difficulty = v;
  else if (a === 'stage') ng.stage = v;
  else if (a === 'go') { const i = +b.dataset.i; if (i > ng.step && ng.step === 0 && ngValid()) ng.err = ngValid(); else ng.step = i; }
  else if (a === 'back') { if (!ng.step) { ngClose(); return; } ng.step--; }
  else if (a === 'next') {
    const bad = ngValid(); if (bad) { ng.err = bad; renderNewGame(); return; }
    if (ng.step < NG_STEPS.length - 1) ng.step++;
    else {
      const r = startNewGame({ comp: ng.comp, preset: ng.preset, captain: ngCaptain(), difficulty: ng.difficulty, stage: ng.stage, shipName: ng.shipName });
      if (r) { ng.err = r; renderNewGame(); return; }
      ngClose(); return;
    }
  }
  renderNewGame();
  const body = document.querySelector('#newgame .ngbody'); if (body && ['go', 'next', 'back'].includes(a)) body.scrollTop = 0;
});
