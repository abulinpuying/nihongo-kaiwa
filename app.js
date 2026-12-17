{
const C = window.COURSE, LV = window.LEVELS;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const view = $('#view');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a, n) => shuffle(a).slice(0, n);
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return today(new Date(y, m - 1, d + n)); };
const PLAY = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1l7 4-7 4z"/></svg>';

/* ---------- 標記解析 ---------- */
const RUBY = /\{([^|}]+)\|([^}]+)\}/g;
function parse(src) {
  const chunks = src.split('/');
  const html = s => esc(s).replace(/\{([^|}]+)\|([^}]+)\}/g, '<ruby>$1<rt>$2</rt></ruby>');
  return {
    html: chunks.map(html).join(''),
    plain: src.replace(/\//g, '').replace(RUBY, '$1'),
    kana: src.replace(/\//g, '').replace(RUBY, '$2'),
    chunks: chunks.map(c => ({ html: html(c), plain: c.replace(RUBY, '$1') }))
  };
}

/* ---------- 資料池 ---------- */
const LINES = [], VOCAB = [];
C.forEach((t, ti) => t.levels.forEach((L, li) => {
  L.lines.forEach((x, i) => LINES.push({ ti, li, i, role: x[0], p: parse(x[1]), ro: x[2], zh: x[3], id: `s:${t.id}:${li}:${i}` }));
  L.vocab.forEach((v, i) => VOCAB.push({ ti, li, i, w: v[0], r: v[1], zh: v[2], id: `v:${t.id}:${li}:${i}` }));
}));
const lineOf = (ti, li, i) => LINES.find(x => x.ti === ti && x.li === li && x.i === i);
const byId = id => id[0] === 'v' ? VOCAB.find(v => v.id === id) : LINES.find(l => l.id === id);
const topicIdx = id => C.findIndex(t => t.id === id);

/* ---------- 狀態 ---------- */
const KEY = 'nihongo-kaiwa-v1';
const blank = () => ({ done: {}, srs: {}, wrong: {}, days: {}, types: {}, set: { furi: true, romaji: true, zh: true, rate: 0.9, goal: 20, scopeT: 'all', scopeL: 'all' }, last: null });
let S = blank();
try { const raw = localStorage.getItem(KEY); if (raw) S = Object.assign(blank(), JSON.parse(raw)); S.set = Object.assign(blank().set, S.set); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
const day = () => (S.days[today()] ||= { n: 0, c: 0, a: 0 });
function logAnswer(type, ok) {
  const d = day(); d.n++; if (ok) d.c++;
  const t = (S.types[type] ||= { n: 0, c: 0 }); t.n++; if (ok) t.c++;
  save();
}
function streak() {
  let n = 0, d = today();
  const act = k => S.days[k] && (S.days[k].n > 0 || S.days[k].a > 0);
  if (!act(d)) d = addDays(d, -1);
  while (act(d)) { n++; d = addDays(d, -1); }
  return n;
}
/* 間隔複習:盒子 0..6 對應天數 */
const GAP = [0, 1, 2, 4, 7, 15, 30];
function srsAdd(id) { if (!S.srs[id]) S.srs[id] = { b: 0, due: today() }; }
function srsRate(id, g) {
  const it = S.srs[id] || { b: 0, due: today() };
  if (g === 0) { it.b = 0; it.due = today(); }
  else if (g === 1) { it.b = Math.max(1, it.b); it.due = addDays(today(), 1); }
  else { it.b = Math.min(6, it.b + 1); it.due = addDays(today(), GAP[it.b]); }
  S.srs[id] = it; save();
}
const dueList = () => Object.keys(S.srs).filter(id => S.srs[id].due <= today() && byId(id));

/* ---------- 聲音 ---------- */
let jaVoice = null, tts = null, dict = null;
const inFrame = window.self !== window.top;
function loadVoices() {
  if (!('speechSynthesis' in window)) return;
  const vs = speechSynthesis.getVoices();
  jaVoice = vs.find(v => /^ja/i.test(v.lang) && /Kyoko|Otoya|O-ren|Google/i.test(v.name)) || vs.find(v => /^ja/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
if (window.claude?.use) {
  window.claude.use('tts').then(t => { tts = t; }).catch(() => {});
  window.claude.use('dictation').then(d => { dict = d; d?.onFinal?.(({ text }) => dictBuf.push(text)); d?.onState?.(({ state }) => { if (state === 'idle' && dictDone) { const f = dictDone; dictDone = null; f(dictBuf.join('')); } }); }).catch(() => {});
}
let stopFlag = false;
function speak(text, opt = {}) {
  const rate = opt.rate ?? S.set.rate;
  if (jaVoice) {
    return new Promise(res => {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = jaVoice; u.lang = jaVoice.lang; u.rate = rate; u.pitch = opt.alt ? 1.15 : 0.95;
      u.onend = u.onerror = () => res();
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    });
  }
  if (tts) return tts.speak(text, { language: 'ja', rate: Math.min(1.5, Math.max(0.7, rate)), voice: opt.alt ? 'glassy' : 'rounded' }).catch(() => {});
  if ('speechSynthesis' in window && speechSynthesis.getVoices().length === 0) {
    return new Promise(res => { const u = new SpeechSynthesisUtterance(text); u.lang = 'ja-JP'; u.rate = rate; u.onend = u.onerror = () => res(); speechSynthesis.speak(u); });
  }
  toast('這個瀏覽器沒有日文語音。可以換用 Safari、Chrome,或在系統設定裡加裝日文語音。');
  return Promise.resolve();
}
function hush() { stopFlag = true; try { speechSynthesis.cancel(); } catch (e) {} try { tts?.stop(); } catch (e) {} }

/* 語音辨識:一般瀏覽器用 Web Speech,在 Claude 裡改用聽寫功能 */
let dictBuf = [], dictDone = null;
function listen() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (inFrame && dict) {
    dictBuf = [];
    const p = new Promise(res => { dictDone = res; });
    dict.start().catch(e => { dictDone = null; toast(e?.code === 'not_granted' ? '麥克風沒有開放,這一句可以先按「看答案」。' : '沒辦法開始聽寫,請再試一次。'); });
    setTimeout(() => dict.stop().catch(() => {}), 6000);
    return p;
  }
  if (!SR) { toast('這個瀏覽器不支援語音辨識。手機請用 Safari 或 Chrome 開啟。'); return Promise.resolve(null); }
  return new Promise(res => {
    const r = new SR(); r.lang = 'ja-JP'; r.interimResults = false; r.maxAlternatives = 3;
    let got = null;
    r.onresult = e => { got = [...e.results[0]].map(a => a.transcript); };
    r.onerror = e => { if (/not-allowed|service-not-allowed|audio-capture/.test(e.error)) toast('沒辦法使用麥克風。請允許麥克風權限,或改用一般瀏覽器開啟網頁。'); };
    r.onend = () => res(got);
    try { r.start(); } catch (e) { res(null); }
  });
}
const kataToHira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const norm = s => kataToHira(String(s || '')).replace(/[\s、。!?!?…「」・,.ー〜~]/g, '').toLowerCase();
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
function score(said, line) {
  const alts = Array.isArray(said) ? said : [said];
  let best = 0;
  for (const s of alts) for (const t of [line.p.plain, line.p.kana]) {
    const a = norm(s), b = norm(t);
    if (!a) continue;
    best = Math.max(best, Math.round((1 - lev(a, b) / Math.max(a.length, b.length)) * 100));
  }
  return best;
}
function verdict(n) {
  if (n >= 85) return ['good', `${n} 分,說得很好。`];
  if (n >= 60) return ['mid', `${n} 分,差不多了,注意沒對上的地方再說一次。`];
  return ['bad', `${n} 分,先聽一次原音再試試。`];
}

/* 跟讀錄音 */
let rec = null;
const myTakes = {};
async function record(id, btn, done) {
  if (rec) { rec.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { toast('這個環境不能錄音。用手機或電腦的瀏覽器直接開網頁就可以錄。'); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) { toast(inFrame ? '在 Claude 裡預覽時不能用麥克風。用瀏覽器直接開網頁就可以錄音。' : '沒有取得麥克風權限。'); return; }
  const parts = []; rec = new MediaRecorder(stream);
  rec.ondataavailable = e => parts.push(e.data);
  rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); myTakes[id] = URL.createObjectURL(new Blob(parts, { type: rec.mimeType })); rec = null; btn.textContent = '重錄'; btn.setAttribute('aria-pressed', 'false'); done(); };
  rec.start(); btn.textContent = '停止錄音'; btn.setAttribute('aria-pressed', 'true');
  setTimeout(() => rec?.state === 'recording' && rec.stop(), 10000);
}
function playTake(id) { return new Promise(res => { const a = new Audio(myTakes[id]); a.onended = a.onerror = res; a.play().catch(res); }); }

/* ---------- 共用 ---------- */
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 4200); }
const lvTag = li => `<span class="lv lv-${li + 1}">${LV[li]}</span>`;
const doneCount = () => Object.keys(S.done).length;
const TYPES = { card: '單字卡', listen: '聽力選擇', fill: '填空', order: '句子重組', respond: '情境應答' };

/* ---------- 課表(首頁) ---------- */
function home() {
  const d = S.days[today()] || { n: 0 };
  const goal = S.set.goal, pct = Math.min(100, Math.round(d.n / goal * 100));
  const due = dueList().length;
  const last = S.last && S.last.split('-');
  const lastBtn = last ? `<a class="btn sm" href="#lesson-${S.last}">繼續上次:${esc(C[topicIdx(last[0])].zh)} ${LV[last[1] - 1]}</a>` : '';
  view.innerHTML = `
    <h1>日文生活會話課表</h1>
    <p class="lede">八個生活主題,每個主題分初級、中級、進階三段會話。點格子進入一課,先聽、再跟讀、最後做練習。</p>
    <div class="today">
      <div><span class="sub">連續學習</span><span class="fig">${streak()}<small>天</small></span></div>
      <div><span class="sub">今日目標:做 ${goal} 題</span><span class="fig">${d.n}<small>/ ${goal}</small></span><div class="meter" role="img" aria-label="完成 ${pct}%"><i style="width:${pct}%"></i></div></div>
      <div><span class="sub">今天該複習</span><span class="fig">${due}<small>項</small></span><div class="row">${due ? '<a class="btn sm pri" href="#review">開始複習</a>' : ''}${lastBtn}</div></div>
    </div>
    <div class="tt" role="table" aria-label="課表">
      <div class="tt-row tt-head" role="row"><div role="columnheader">主題</div>${LV.map(l => `<div role="columnheader">${l}</div>`).join('')}</div>
      ${C.map(t => `<div class="tt-row" role="row">
        <div class="tt-topic" role="rowheader"><b>${esc(t.zh)}</b><span lang="ja">${esc(t.jp)}</span></div>
        ${t.levels.map((L, li) => { const k = `${t.id}-${li + 1}`, ok = S.done[k];
          return `<a role="cell" class="cell l${li + 1}${ok ? ' done' : ''}" href="#lesson-${k}" aria-label="${esc(t.zh)} ${LV[li]}:${esc(L.title)}${ok ? ',已完成' : ''}">
            <span class="t">${esc(L.title)}</span><span class="s">${ok ? '已完成' : LV[li]}</span><span class="bar"></span></a>`; }).join('')}
      </div>`).join('')}
    </div>
    <p class="note">顏色代表程度:藍色是初級,紅色是中級,黃色是進階。完成的課會加上同色外框。</p>`;
}

/* ---------- 單課 ---------- */
let rp = null; // 角色扮演狀態
function lesson(tid, n) {
  const ti = topicIdx(tid), li = n - 1, t = C[ti], L = t?.levels[li];
  if (!L) return home();
  S.last = `${tid}-${n}`; save();
  const lines = LINES.filter(x => x.ti === ti && x.li === li);
  const cls = `${S.set.furi ? '' : 'no-furi '}${S.set.romaji ? '' : 'no-romaji '}${S.set.zh ? '' : 'no-zh'}`;
  view.innerHTML = `
    <p class="crumb"><a href="#home">課表</a> / ${esc(t.zh)}</p>
    <div class="lesson-head">
      <div class="row">${lvTag(li)}<span class="sub" lang="ja">${esc(t.jp)}</span></div>
      <h1>${esc(L.title)}</h1>
      <p class="lede">${esc(L.scene)}</p>
      <nav class="lvswitch" aria-label="切換程度">${t.levels.map((x, i) => `<a class="l${i + 1}" href="#lesson-${tid}-${i + 1}" ${i === li ? 'aria-current="page"' : ''}>${LV[i]}</a>`).join('')}</nav>
    </div>
    <div class="tools">
      <div class="row">
        <label class="chk"><input type="checkbox" id="opt-furi" ${S.set.furi ? 'checked' : ''}>假名</label>
        <label class="chk"><input type="checkbox" id="opt-romaji" ${S.set.romaji ? 'checked' : ''}>拼音</label>
        <label class="chk"><input type="checkbox" id="opt-zh" ${S.set.zh ? 'checked' : ''}>中文</label>
      </div>
      <div class="row">
        <span class="seg-label">語速</span>
        <div class="seg" role="group" aria-label="語速">${[[0.6, '慢'], [0.9, '正常'], [1.1, '快']].map(([r, l]) => `<button type="button" data-rate="${r}" aria-pressed="${S.set.rate === r}">${l}</button>`).join('')}</div>
      </div>
      <div class="row">
        <button class="btn pri" type="button" id="loop-go">${PLAY}循環播放</button>
        <button class="btn" type="button" id="rp-${'A'}" data-role="A">扮演${esc(L.roles.A)}</button>
        <button class="btn" type="button" id="rp-${'B'}" data-role="B">扮演${esc(L.roles.B)}</button>
      </div>
      ${loopPanel(lines)}
    </div>
    <div id="rpbox"></div>
    <ol class="lines ${cls}" id="lines">${lines.map((x, k) => lineHTML(x, L, k)).join('')}</ol>

    <h2>重點單字</h2>
    <table class="vt"><thead><tr><th>單字</th><th>讀音</th><th>意思</th><th><span class="visually-hidden">發音</span></th></tr></thead>
    <tbody id="vrows">${L.vocab.map((v, i) => `<tr><td class="w" lang="ja">${esc(v[0])}</td><td class="r" lang="ja">${esc(v[1])}</td><td>${esc(v[2])}</td><td><button class="btn icon sm" type="button" data-say="${esc(v[1])}" aria-label="播放 ${esc(v[0])}">${PLAY}</button></td></tr>`).join('')}</tbody></table>

    <h2>文法說明</h2>
    <ul class="gram">${L.grammar.map(g => `<li><b lang="ja">${esc(g[0])}</b>${esc(g[1])}</li>`).join('')}</ul>

    <h2>這個主題的常用句</h2>
    <ul class="phr ${cls}" id="phr">${t.phrases.map(p => { const q = parse(p[0]); return `<li><div><p class="ja" lang="ja">${q.html}</p><div class="ro">${esc(p[1])}</div><div class="zh">${esc(p[2])}</div></div><button class="btn icon" type="button" data-say="${esc(q.kana)}" aria-label="播放這一句">${PLAY}</button></li>`; }).join('')}</ul>

    <div class="finish">
      <span>${S.done[`${tid}-${n}`] ? '這一課已經完成,可以再練習。' : '聽完、跟讀過了?把這一課標成完成,單字和句子會加進複習。'}</span>
      <div class="row"><button class="btn pri" type="button" id="finish">完成並練習</button>${n < 3 ? `<a class="btn" href="#lesson-${tid}-${n + 1}">下一個程度</a>` : ''}</div>
    </div>`;

  const box = $('#lines');
  ['furi', 'romaji', 'zh'].forEach(k => $('#opt-' + k).addEventListener('change', e => {
    S.set[k] = e.target.checked; save();
    $$('.lines, .phr').forEach(el => el.classList.toggle('no-' + k, !e.target.checked));
  }));
  $$('[data-rate]').forEach(b => b.addEventListener('click', () => { S.set.rate = +b.dataset.rate; save(); $$('[data-rate]').forEach(x => x.setAttribute('aria-pressed', x === b)); }));
  $$('[data-say]').forEach(b => b.addEventListener('click', () => speak(b.dataset.say)));
  loopBind(t, L, lines);
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const x = lines[+b.closest('li').dataset.i];
    const out = b.closest('li').querySelector('.out');
    if (b.dataset.act === 'play') speak(x.p.kana, { alt: x.role === 'B' });
    if (b.dataset.act === 'slow') speak(x.p.kana, { rate: 0.6, alt: x.role === 'B' });
    if (b.dataset.act === 'rec') record(x.id, b, () => { out.innerHTML = `<div class="row"><button class="btn sm" type="button" data-act="mine">聽我的錄音</button><button class="btn sm" type="button" data-act="cmp">原音和我的連著聽</button></div>`; });
    if (b.dataset.act === 'mine') playTake(x.id);
    if (b.dataset.act === 'cmp') speak(x.p.kana, { alt: x.role === 'B' }).then(() => playTake(x.id));
    if (b.dataset.act === 'say') {
      b.textContent = '請說……'; b.disabled = true;
      listen().then(said => {
        b.textContent = '說說看'; b.disabled = false;
        if (!said || (Array.isArray(said) && !said.length) || said === '') { if (said !== null) out.innerHTML = '<div class="result bad">沒聽到聲音,再試一次。</div>'; return; }
        const n2 = score(said, x), [c, msg] = verdict(n2);
        out.innerHTML = `<div class="result ${c}">${esc(msg)}<br>聽到的是:<span lang="ja">${esc(Array.isArray(said) ? said[0] : said)}</span></div>`;
        logAnswer('speak', n2 >= 60);
      });
    }
  });
  $$('[data-role]').forEach(b => b.addEventListener('click', () => startRP(b.dataset.role, L, lines)));
  $('#finish').addEventListener('click', () => {
    S.done[`${tid}-${n}`] = today(); day().a++;
    L.vocab.forEach((v, i) => srsAdd(`v:${tid}:${li}:${i}`));
    lines.forEach(x => srsAdd(x.id));
    save();
    S.set.scopeT = tid; S.set.scopeL = String(li); save();
    location.hash = 'practice';
  });
}
function lineHTML(x, L, k) {
  return `<li class="ln" data-i="${k}">
    <span class="who" title="${esc(L.roles[x.role])}">${esc([...L.roles[x.role]][0])}</span>
    <div>
      <p class="ja" lang="ja">${x.p.html}</p>
      <div class="ro">${esc(x.ro)}</div>
      <div class="zh">${esc(x.zh)}</div>
      <div class="row">
        <button class="btn icon sm" type="button" data-act="play" aria-label="播放這一句">${PLAY}</button>
        <button class="btn sm" type="button" data-act="slow">慢速</button>
        <button class="btn sm" type="button" data-act="rec" aria-pressed="false">跟讀錄音</button>
        <button class="btn sm" type="button" data-act="say">說說看</button>
      </div>
      <div class="out"></div>
    </div></li>`;
}

/* 循環播放:對話、單字、常用句一直輪流播放,直到按暫停 */
const PAUSE = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1h2v8H2zM6 1h2v8H6z"/></svg>';
const GAPS = [[0.6, '短'], [1.5, '中'], [3, '長']];
const MODES = [['all', '整段'], ['each', '逐句'], ['one', '單句']];
let LP = null, wakeLock = null, loopClickBound = false;
const TIMES = [[1, '1 輪'], [3, '3 輪'], [5, '5 輪'], [10, '10 輪'], [0, '不限']];
const loopSet = () => { const o = (S.set.loop ||= { d: true, v: true, p: true, mode: 'all', rep: 3, gap: 1.5, line: 0 }); o.times ??= 0; return o; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function loopPanel(lines) {
  const o = loopSet();
  if (o.line >= lines.length) o.line = 0;
  const seg = (attr, list, cur) => list.map(([v, l]) => `<button type="button" data-${attr}="${v}" aria-pressed="${String(cur) === String(v)}">${l}</button>`).join('');
  return `<details class="loopset">
    <summary>循環播放設定</summary>
    <div class="loopset-in">
      <div class="row"><span class="seg-label">播放內容</span>
        <label class="chk"><input type="checkbox" data-lc="d" ${o.d ? 'checked' : ''}>對話</label>
        <label class="chk"><input type="checkbox" data-lc="v" ${o.v ? 'checked' : ''}>單字</label>
        <label class="chk"><input type="checkbox" data-lc="p" ${o.p ? 'checked' : ''}>常用句</label>
      </div>
      <div class="row"><span class="seg-label">對話怎麼播</span><div class="seg" role="group" aria-label="對話播放方式">${seg('lmode', MODES, o.mode)}</div></div>
      <p class="sub" id="loop-help"></p>
      <div class="row" id="loop-rep"><span class="seg-label">每句重複</span><div class="seg" role="group" aria-label="每句重複次數">${seg('lrep', [[2, '2 次'], [3, '3 次'], [5, '5 次']], o.rep)}</div></div>
      <div class="row" id="loop-one"><label class="seg-label" for="loop-line">要循環的句子</label>
        <select id="loop-line">${lines.map((x, k) => `<option value="${k}" ${o.line === k ? 'selected' : ''} lang="ja">${k + 1}. ${esc(x.p.plain)}</option>`).join('')}</select></div>
      <div class="row"><span class="seg-label">循環次數</span><div class="seg" role="group" aria-label="循環幾輪">${seg('ltimes', TIMES, o.times)}</div></div>
      <div class="row"><span class="seg-label">句子之間停頓</span><div class="seg" role="group" aria-label="停頓長短">${seg('lgap', GAPS, o.gap)}</div></div>
    </div>
  </details>`;
}

function loopHelp() {
  const o = loopSet();
  const txt = { all: '整段:對話從第一句播到最後一句,再接單字和常用句,播完從頭再來。', each: '逐句:對話每一句連播幾次再換下一句,適合跟著唸。', one: '單句:只重複選定的那一句,單字和常用句先不播。' }[o.mode];
  $('#loop-help').textContent = txt;
  $('#loop-rep').hidden = o.mode !== 'each';
  $('#loop-one').hidden = o.mode !== 'one';
  $$('[data-lc="v"], [data-lc="p"]').forEach(c => { c.disabled = o.mode === 'one'; });
}

function loopItems(t, L, lines) {
  const o = loopSet(), out = [];
  const box = $('#lines'), vr = $('#vrows')?.children || [], pr = $('#phr')?.children || [];
  const ln = (x, k, extra = '') => ({ el: box.children[k], text: x.p.kana, alt: x.role === 'B', label: `對話第 ${k + 1} 句${extra}` });
  if (o.mode === 'one') return [ln(lines[o.line], o.line)];
  if (o.d) lines.forEach((x, k) => {
    if (o.mode === 'each') for (let r = 1; r <= o.rep; r++) out.push(ln(x, k, `,第 ${r}/${o.rep} 次`));
    else out.push(ln(x, k));
  });
  if (o.v) L.vocab.forEach((v, i) => out.push({ el: vr[i], text: v[1], label: `單字 ${i + 1}/${L.vocab.length}:${v[0]}` }));
  if (o.p) t.phrases.forEach((p, i) => out.push({ el: pr[i], text: parse(p[0]).kana, label: `常用句 ${i + 1}/${t.phrases.length}` }));
  return out;
}

function loopBar() {
  let bar = $('#loopbar');
  if (!LP) { bar?.remove(); document.body.classList.remove('looping'); return; }
  if (!bar) {
    bar = document.createElement('div'); bar.id = 'loopbar'; bar.className = 'loopbar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', '循環播放控制');
    bar.innerHTML = `<div class="loopbar-in">
      <div class="now"><span class="sub" id="lp-round"></span><b id="lp-now"></b></div>
      <div class="row">
        <button class="btn sm" type="button" id="lp-prev">上一句</button>
        <button class="btn sm pri" type="button" id="lp-toggle"></button>
        <button class="btn sm" type="button" id="lp-next">下一句</button>
        <button class="btn sm" type="button" id="lp-stop">停止</button>
      </div></div>`;
    view.appendChild(bar); document.body.classList.add('looping');
    $('#lp-toggle').addEventListener('click', () => LP?.playing ? loopPause() : loopPlay());
    $('#lp-stop').addEventListener('click', loopStop);
    $('#lp-prev').addEventListener('click', () => loopJump(-1));
    $('#lp-next').addEventListener('click', () => loopJump(1));
  }
  const it = LP.items[LP.i];
  const n = loopSet().times;
  $('#lp-round').textContent = n ? `第 ${LP.round} 輪,共 ${n} 輪` : `第 ${LP.round} 輪,不限次數`;
  $('#lp-now').textContent = it ? it.label : '';
  $('#lp-toggle').innerHTML = LP.playing ? `${PAUSE}暫停` : `${PLAY}繼續`;
  $('#lp-toggle').setAttribute('aria-label', LP.playing ? '暫停循環播放' : '繼續循環播放');
  const go = $('#loop-go'); if (go) { go.innerHTML = LP.playing ? `${PAUSE}暫停循環` : `${PLAY}繼續循環`; }
}

function loopMark(on) {
  $$('.lines .ln.on, #vrows tr.on, #phr li.on').forEach(e => e.classList.remove('on'));
  const el = on && LP?.items[LP.i]?.el;
  if (el) { el.classList.add('on'); el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
}

async function loopRun(tok) {
  while (LP && LP.tok === tok && LP.playing) {
    if (!LP.items.length) { loopStop(); toast('沒有勾選要播放的內容。打開「循環播放設定」勾選對話、單字或常用句。'); return; }
    loopMark(true); loopBar();
    const it = LP.items[LP.i];
    await speak(it.text, { alt: it.alt });
    if (!LP || LP.tok !== tok || !LP.playing) return;
    await sleep(loopSet().gap * 1000);
    if (!LP || LP.tok !== tok || !LP.playing) return;
    LP.i++;
    if (LP.i >= LP.items.length) {
      const n = loopSet().times;
      if (n && LP.round >= n) { loopStop(); toast(`${n} 輪播完了。`); return; }
      LP.i = 0; LP.round++;
    }
  }
}

function cancelSpeech() { try { speechSynthesis.cancel(); } catch (e) {} try { tts?.stop(); } catch (e) {} }
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) {}
}
function loopPlay() {
  if (!LP) return;
  LP.playing = true; LP.tok++; keepAwake(true);
  loopRun(LP.tok);
}
function loopPause() {
  if (!LP) return;
  LP.playing = false; LP.tok++; cancelSpeech(); keepAwake(false); loopBar();
}
function loopStop() {
  if (!LP) return;
  LP.playing = false; LP.tok++; cancelSpeech(); keepAwake(false); loopMark(false);
  LP = null; loopBar();
  const go = $('#loop-go'); if (go) go.innerHTML = `${PLAY}循環播放`;
}
function loopJump(d) {
  if (!LP) return;
  const o = loopSet();
  if (o.mode === 'one') {
    o.line = (o.line + d + LP.lines.length) % LP.lines.length; save();
    const sel = $('#loop-line'); if (sel) sel.value = o.line;
    LP.items = loopItems(LP.t, LP.L, LP.lines); LP.i = 0;
  } else {
    // 逐句模式下同一句的重複算一組,上一句/下一句以組為單位
    const starts = LP.items.map((x, k) => k).filter(k => k === 0 || LP.items[k].el !== LP.items[k - 1].el);
    let g = starts.length - 1; while (g > 0 && starts[g] > LP.i) g--;
    LP.i = starts[(g + d + starts.length) % starts.length];
  }
  LP.tok++; cancelSpeech();
  if (LP.playing) loopRun(LP.tok); else { loopMark(true); loopBar(); }
}
function loopRebuild() {
  if (!LP) return;
  LP.items = loopItems(LP.t, LP.L, LP.lines); LP.i = 0; LP.round = 1; LP.tok++; cancelSpeech();
  if (LP.playing) loopRun(LP.tok); else loopBar();
}

function loopBind(t, L, lines) {
  const o = loopSet();
  loopHelp();
  $$('[data-lc]').forEach(c => c.addEventListener('change', () => { o[c.dataset.lc] = c.checked; save(); loopRebuild(); }));
  const segBind = (attr, key, num) => $$(`[data-${attr}]`).forEach(b => b.addEventListener('click', () => {
    o[key] = num ? +b.dataset[attr] : b.dataset[attr]; save();
    $$(`[data-${attr}]`).forEach(x => x.setAttribute('aria-pressed', x === b));
    if (key === 'mode') loopHelp();
    if (key === 'times') loopBar();
    else if (key !== 'gap') loopRebuild();
  }));
  segBind('lmode', 'mode'); segBind('lrep', 'rep', true); segBind('lgap', 'gap', true); segBind('ltimes', 'times', true);
  $('#loop-line').addEventListener('change', e => { o.line = +e.target.value; save(); loopRebuild(); });
  $('#loop-go').addEventListener('click', () => {
    if (LP) return LP.playing ? loopPause() : loopPlay();
    LP = { t, L, lines, items: loopItems(t, L, lines), i: 0, round: 1, playing: false, tok: 0 };
    loopPlay();
  });
  if (loopClickBound) return; loopClickBound = true;
  // 按其他播放、錄音或說說看時,先暫停循環
  view.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !LP?.playing) return;
    if (b.closest('.loopbar') || b.id === 'loop-go' || b.closest('.loopset')) return;
    loopPause();
  }, true);
}

/* 角色扮演 */
function startRP(role, L, lines) {
  loopStop(); hush(); stopFlag = false;
  rp = { role, L, lines, i: 0 };
  $('#lines').hidden = true;
  rpStep();
}
function rpStep() {
  const box = $('#rpbox'); if (!box || !rp) return;
  const { role, L, lines, i } = rp;
  const shown = lines.slice(0, i).map(x => `<li class="ln"><span class="who${x.role === role ? ' me' : ''}">${esc([...L.roles[x.role]][0])}</span><div><p class="ja" lang="ja">${x.p.html}</p><div class="zh">${esc(x.zh)}</div></div></li>`).join('');
  const head = `<div class="row" style="justify-content:space-between"><b>角色扮演:你是${esc(L.roles[role])}</b><button class="btn sm" type="button" id="rp-end">結束扮演</button></div>`;
  if (i >= lines.length) {
    box.innerHTML = `<div class="dialog">${head}<ol class="lines">${shown}</ol><p>整段對話完成了。可以換另一個角色再練一次。</p></div>`;
    $('#rp-end').addEventListener('click', endRP); day().a++; save(); return;
  }
  const x = lines[i];
  if (x.role !== role) {
    box.innerHTML = `<div class="dialog">${head}<ol class="lines">${shown}<li class="ln on"><span class="who">${esc([...L.roles[x.role]][0])}</span><div><p class="ja" lang="ja">${x.p.html}</p><div class="zh">${esc(x.zh)}</div></div></li></ol><p class="sub">對方正在說……</p><div class="row"><button class="btn sm" type="button" id="rp-skip">下一句</button></div></div>`;
    $('#rp-end').addEventListener('click', endRP);
    let moved = false; const go = () => { if (moved || !rp) return; moved = true; rp.i++; rpStep(); };
    $('#rp-skip').addEventListener('click', () => { hush(); stopFlag = false; go(); });
    speak(x.p.kana, { alt: x.role === 'B' }).then(() => { if (!stopFlag) setTimeout(go, 400); });
    return;
  }
  box.innerHTML = `<div class="dialog">${head}<ol class="lines">${shown}</ol>
    <p><b>輪到你了。</b>用日文說:${esc(x.zh)}</p>
    <p class="hidden-line" lang="ja" aria-hidden="true">${'○'.repeat(Math.min(18, x.p.plain.length))}</p>
    <div class="row"><button class="btn pri" type="button" id="rp-say">開口說</button><button class="btn" type="button" id="rp-show">看答案</button></div>
    <div id="rp-out"></div></div>`;
  $('#rp-end').addEventListener('click', endRP);
  const reveal = (extra = '') => {
    $('#rp-out').innerHTML = `${extra}<div class="fb"><p class="ja" lang="ja">${x.p.html}</p><div class="ro">${esc(x.ro)}</div></div><div class="row" style="margin-top:8px"><button class="btn sm" type="button" id="rp-again">${PLAY}再聽一次</button><button class="btn sm pri" type="button" id="rp-next">下一句</button></div>`;
    speak(x.p.kana, { alt: x.role === 'B' });
    $('#rp-again').addEventListener('click', () => speak(x.p.kana, { alt: x.role === 'B' }));
    $('#rp-next').addEventListener('click', () => { hush(); stopFlag = false; rp.i++; rpStep(); });
  };
  $('#rp-show').addEventListener('click', () => reveal());
  $('#rp-say').addEventListener('click', e => {
    const b = e.currentTarget; b.textContent = '請說……'; b.disabled = true;
    listen().then(said => {
      b.textContent = '開口說'; b.disabled = false;
      if (!said || (Array.isArray(said) && !said.length)) return;
      const n = score(said, x), [c, msg] = verdict(n); logAnswer('speak', n >= 60);
      reveal(`<div class="result ${c}">${esc(msg)}<br>聽到的是:<span lang="ja">${esc(Array.isArray(said) ? said[0] : said)}</span></div>`);
    });
  });
}
function endRP() { hush(); rp = null; $('#rpbox').innerHTML = ''; $('#lines').hidden = false; }

/* ---------- 練習 ---------- */
function scopeLines() {
  return LINES.filter(x => (S.set.scopeT === 'all' || C[x.ti].id === S.set.scopeT) && (S.set.scopeL === 'all' || x.li === +S.set.scopeL));
}
function scopeVocab() {
  return VOCAB.filter(x => (S.set.scopeT === 'all' || C[x.ti].id === S.set.scopeT) && (S.set.scopeL === 'all' || x.li === +S.set.scopeL));
}
function fillTarget(x) {
  const vs = VOCAB.filter(v => v.ti === x.ti && v.li === x.li && x.p.plain.includes(v.w));
  return vs.length ? vs[0] : null;
}
function makeQ(type, id) {
  const it = byId(id); if (!it) return null;
  if (type === 'card') return { type, id, v: it };
  const sameLv = LINES.filter(y => y.li === it.li && y.id !== it.id);
  if (type === 'listen') {
    const opts = shuffle([it.zh, ...pick(sameLv.filter(y => y.zh !== it.zh), 3).map(y => y.zh)]);
    return { type, id, line: it, opts, ans: opts.indexOf(it.zh) };
  }
  if (type === 'fill') {
    const v = fillTarget(it); if (!v) return null;
    const others = [...new Set(VOCAB.filter(w => w.w !== v.w && !it.p.plain.includes(w.w)).map(w => w.w))];
    const opts = shuffle([v.w, ...pick(others, 3)]);
    const [a, ...rest] = it.p.plain.split(v.w);
    return { type, id, line: it, v, before: a, after: rest.join(v.w), opts, ans: opts.indexOf(v.w) };
  }
  if (type === 'order') {
    if (it.p.chunks.length < 3) return null;
    let sh = shuffle(it.p.chunks.map((c, k) => k)); let guard = 0;
    while (sh.every((k, j) => k === j) && guard++ < 5) sh = shuffle(sh);
    return { type, id, line: it, order: sh, picked: [] };
  }
  if (type === 'respond') {
    if (it.i === 0) return null;
    const prev = lineOf(it.ti, it.li, it.i - 1);
    if (!prev || prev.role === it.role) return null;
    const pool = LINES.filter(y => y.ti !== it.ti && y.li === it.li && y.i > 0);
    const opts = shuffle([it, ...pick(pool, 3)]);
    return { type, id, line: it, prev, opts, ans: opts.indexOf(it) };
  }
  return null;
}
function buildSet(type, ids) {
  const out = [];
  for (const id of shuffle(ids)) { const q = makeQ(type, id); if (q) out.push(q); if (out.length >= 10) break; }
  return out;
}
let Q = null;
function practice() {
  const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`;
  const nL = scopeLines().length, nV = scopeVocab().length;
  view.innerHTML = `
    <h1>練習</h1>
    <p class="lede">先選範圍,再挑一種練習。每回合 10 題,答錯的題目會自動收進錯題本。</p>
    <div class="filters">
      <label>主題<select id="scope-t">${opt('all', '全部主題', S.set.scopeT)}${C.map(t => opt(t.id, t.zh, S.set.scopeT)).join('')}</select></label>
      <label>程度<select id="scope-l">${opt('all', '全部程度', S.set.scopeL)}${LV.map((l, i) => opt(i, l, S.set.scopeL)).join('')}</select></label>
    </div>
    <p class="sub">這個範圍有 ${nL} 句會話、${nV} 個單字。</p>
    <div class="modes" style="margin-top:12px">
      ${[['card', '單字卡', '看單字想意思,翻面對答案'], ['listen', '聽力選擇', '聽一句話,選出正確的中文'], ['fill', '填空', '會話裡挖空,選出正確的詞'], ['order', '句子重組', '把打散的詞排成正確的句子'], ['respond', '情境應答', '聽對方說的話,選最適合的回答']]
        .map(([k, b, s]) => `<button class="mode" type="button" data-mode="${k}"><b>${b}</b><span>${s}</span></button>`).join('')}
    </div>
    <div id="qarea"></div>`;
  $('#scope-t').addEventListener('change', e => { S.set.scopeT = e.target.value; save(); practice(); });
  $('#scope-l').addEventListener('change', e => { S.set.scopeL = e.target.value; save(); practice(); });
  $$('[data-mode]').forEach(b => b.addEventListener('click', () => {
    const type = b.dataset.mode;
    const ids = type === 'card' ? scopeVocab().map(v => v.id) : scopeLines().map(l => l.id);
    startQuiz(type, buildSet(type, ids), TYPES[type]);
  }));
}
function startQuiz(type, set, title, fromWrong = false) {
  if (!set.length) { toast('這個範圍沒有適合這種練習的題目,換個範圍試試。'); return; }
  Q = { type, set, k: 0, right: 0, title, fromWrong };
  const area = $('#qarea') || view;
  area.innerHTML = '<div class="quiz" id="quiz" style="margin-top:24px"></div>';
  renderQ(); $('#quiz').scrollIntoView({ block: 'start' });
}
function renderQ() {
  const box = $('#quiz'); if (!box || !Q) return;
  if (Q.k >= Q.set.length) {
    const pct = Math.round(Q.right / Q.set.length * 100);
    box.innerHTML = `<div class="qbar"><span>${esc(Q.title)}</span><span>完成</span></div><div class="qbody">
      <p class="fig">${Q.right}<small>/ ${Q.set.length} 題答對</small></p>
      <p>${pct >= 80 ? '很穩,可以換下一個程度或主題。' : pct >= 50 ? '還不錯,答錯的題目已經收進錯題本。' : '這個範圍還不熟,先回到課文多聽幾次,再來練習。'}</p>
      <div class="row"><button class="btn pri" type="button" id="again">再來一回</button><a class="btn" href="#review">看錯題本</a><a class="btn" href="#home">回課表</a></div></div>`;
    $('#again').addEventListener('click', () => {
      const ids = Q.set.map(q => q.id);
      const pool = Q.fromWrong ? ids : (Q.type === 'card' ? scopeVocab().map(v => v.id) : scopeLines().map(l => l.id));
      startQuiz(Q.type, buildSet(Q.type, pool), Q.title, Q.fromWrong);
    });
    return;
  }
  const q = Q.set[Q.k];
  const bar = `<div class="qbar"><span>${esc(Q.title)}</span><span>第 ${Q.k + 1} / ${Q.set.length} 題</span></div>`;
  const next = `<button class="btn pri" type="button" id="qnext">${Q.k + 1 < Q.set.length ? '下一題' : '看結果'}</button>`;
  const L = q.line && C[q.line.ti].levels[q.line.li];
  const src = q.line ? `<p class="sub">${esc(C[q.line.ti].zh)}・${LV[q.line.li]}:${esc(L.title)}</p>` : '';

  if (q.type === 'card') {
    box.innerHTML = `${bar}<div class="qbody">
      <button class="card" type="button" id="flip" aria-label="翻面"><div><div class="front" lang="ja">${esc(q.v.w)}</div><div class="back" id="back" hidden><span class="r" lang="ja">${esc(q.v.r)}</span><b>${esc(q.v.zh)}</b></div></div></button>
      <p class="sub">先在心裡想意思,再點卡片翻面。</p>
      <div class="rate" id="rate" hidden><button class="btn" type="button" data-g="0">不熟</button><button class="btn" type="button" data-g="1">還好</button><button class="btn pri" type="button" data-g="2">記住了</button></div></div>`;
    $('#flip').addEventListener('click', () => { $('#back').hidden = false; $('#rate').hidden = false; speak(q.v.r); });
    $$('[data-g]').forEach(b => b.addEventListener('click', () => {
      const g = +b.dataset.g; srsRate(q.id, g); logAnswer('card', g > 0); if (g > 0) Q.right++;
      markWrong('card', q.id, g > 0); Q.k++; renderQ();
    }));
    return;
  }
  if (q.type === 'order') {
    const draw = () => {
      const chosen = q.picked.map(k => `<button class="tile" type="button" data-un="${k}">${esc(q.line.p.chunks[k].plain)}</button>`).join('');
      const left = q.order.filter(k => !q.picked.includes(k)).map(k => `<button class="tile" type="button" data-k="${k}">${esc(q.line.p.chunks[k].plain)}</button>`).join('');
      box.innerHTML = `${bar}<div class="qbody">${src}
        <p class="qprompt">把詞排成這句話:</p><p><b>${esc(q.line.zh)}</b></p>
        <div class="tiles built" aria-label="你排的句子">${chosen || '<span class="sub">點下面的詞,依序排進來</span>'}</div>
        <div class="tiles" aria-label="可用的詞">${left}</div>
        <div class="row"><button class="btn pri" type="button" id="check" ${q.picked.length === q.order.length ? '' : 'disabled'}>對答案</button><button class="btn" type="button" id="reset">重排</button></div>
        <div id="qfb"></div></div>`;
      $$('[data-k]', box).forEach(b => b.addEventListener('click', () => { q.picked.push(+b.dataset.k); draw(); }));
      $$('[data-un]', box).forEach(b => b.addEventListener('click', () => { q.picked = q.picked.filter(k => k !== +b.dataset.un); draw(); }));
      $('#reset').addEventListener('click', () => { q.picked = []; draw(); });
      $('#check').addEventListener('click', () => {
        const ok = q.picked.map(k => q.line.p.chunks[k].plain).join('') === q.line.p.plain;
        finishQ(q, ok, `<p class="ja" lang="ja">${q.line.p.html}</p><div class="ro">${esc(q.line.ro)}</div>`, next);
        $$('.tile', box).forEach(b => b.disabled = true); $('#check').disabled = true; $('#reset').disabled = true;
      });
    };
    draw(); return;
  }
  let prompt = '', optCls = 'opt', opts = q.opts;
  if (q.type === 'listen') {
    prompt = `<p class="qprompt">聽這句話,選出正確的意思。</p><div class="row"><button class="btn pri" type="button" id="hear">${PLAY}播放</button><button class="btn" type="button" id="hear-slow">慢速</button></div>`;
  }
  if (q.type === 'fill') {
    prompt = `<p class="qprompt">選出空格裡的詞。</p><p class="qbig" lang="ja">${esc(q.before)}<span class="blank" aria-label="空格">&nbsp;</span>${esc(q.after)}</p><p>${esc(q.line.zh)}</p>`;
    optCls = 'opt ja-opt';
  }
  if (q.type === 'respond') {
    const P = C[q.line.ti].levels[q.line.li];
    prompt = `<p class="qprompt">情境:${esc(P.scene)}你是${esc(P.roles[q.line.role])}。對方說:</p><p class="qbig" lang="ja">${q.prev.p.html}</p><div class="row"><button class="btn sm" type="button" id="hear">${PLAY}播放</button></div><p class="qprompt">你要怎麼回答?</p>`;
    opts = q.opts.map(o => o.p.plain); optCls = 'opt ja-opt';
  }
  box.innerHTML = `${bar}<div class="qbody">${src}${prompt}<div class="opts">${opts.map((o, k) => `<button class="${optCls}" type="button" data-o="${k}" ${optCls.includes('ja') ? 'lang="ja"' : ''}>${esc(o)}</button>`).join('')}</div><div id="qfb"></div></div>`;
  const sayLine = q.type === 'respond' ? q.prev : q.line;
  $('#hear')?.addEventListener('click', () => speak(sayLine.p.kana, { alt: sayLine.role === 'B' }));
  $('#hear-slow')?.addEventListener('click', () => speak(sayLine.p.kana, { rate: 0.6 }));
  if (q.type === 'listen') speak(q.line.p.kana, { alt: q.line.role === 'B' });
  $$('[data-o]', box).forEach(b => b.addEventListener('click', () => {
    const k = +b.dataset.o, ok = k === q.ans;
    $$('[data-o]', box).forEach((x, j) => { x.disabled = true; if (j === q.ans) x.classList.add('right'); else if (j === k) x.classList.add('wrong'); });
    finishQ(q, ok, `<p class="ja" lang="ja">${q.line.p.html}</p><div class="ro">${esc(q.line.ro)}</div><div>${esc(q.line.zh)}</div>`, next);
  }));
}
function finishQ(q, ok, detail, next) {
  logAnswer(q.type, ok); if (ok) Q.right++;
  markWrong(q.type, q.id, ok);
  if (q.line) srsAdd(q.line.id);
  $('#qfb').innerHTML = `<div class="fb ${ok ? 'good' : 'bad'}"><b>${ok ? '答對了。' : '答錯了,正確答案是:'}</b>${detail}</div><div class="row" style="margin-top:12px"><button class="btn" type="button" id="qsay">${PLAY}聽正確句子</button>${next}</div>`;
  $('#qsay').addEventListener('click', () => speak(q.line.p.kana));
  $('#qnext').addEventListener('click', () => { hush(); Q.k++; renderQ(); });
  $('#qnext').focus();
}
function markWrong(type, id, ok) {
  const k = `${type}|${id}`;
  if (ok) { if (Q?.fromWrong) delete S.wrong[k]; }
  else S.wrong[k] = { type, id, at: today(), n: (S.wrong[k]?.n || 0) + 1 };
  save();
}

/* ---------- 複習 ---------- */
let R = null;
function review() {
  const due = dueList();
  const wrong = Object.values(S.wrong).filter(w => byId(w.id));
  const types = [...new Set(wrong.map(w => w.type))];
  view.innerHTML = `
    <h1>複習</h1>
    <p class="lede">依照遺忘曲線安排:記得越熟,下次複習隔得越久。完成一課後,那一課的單字和句子就會加進來。</p>
    <h2>今天該複習的</h2>
    ${due.length ? `<p>共 ${due.length} 項。</p><div class="row" style="margin-top:8px"><button class="btn pri" type="button" id="srs-go">開始複習</button></div><div id="srs"></div>`
      : `<div class="empty"><p>${Object.keys(S.srs).length ? '今天的複習都做完了,明天再來。' : '還沒有要複習的內容。先到課表完成一課。'}</p><a class="btn" href="#home">回課表</a></div>`}
    <h2>錯題本</h2>
    ${wrong.length ? `<div class="row">${types.map(t => `<button class="btn" type="button" data-wt="${t}">重做${TYPES[t]}(${wrong.filter(w => w.type === t).length})</button>`).join('')}</div>
      <div id="qarea"></div>
      <ul class="wrong-list" style="margin-top:16px">${wrong.slice(0, 40).map(w => { const it = byId(w.id); return `<li><span class="k">${TYPES[w.type]}</span><span lang="ja">${esc(it.w || it.p.plain)}<span class="sub">  ${esc(it.zh)}</span></span></li>`; }).join('')}</ul>
      <p class="note">重做時答對,題目就會從錯題本移除。</p>`
      : `<div class="empty"><p>錯題本是空的。做練習時答錯的題目會收在這裡。</p><a class="btn" href="#practice">去練習</a></div>`}`;
  $('#srs-go')?.addEventListener('click', () => { R = { ids: shuffle(due), k: 0 }; srsCard(); });
  $$('[data-wt]').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.wt;
    startQuiz(t, wrong.filter(w => w.type === t).map(w => makeQ(t, w.id)).filter(Boolean).slice(0, 10), '錯題重做:' + TYPES[t], true);
  }));
}
function srsCard() {
  const box = $('#srs'); if (!box || !R) return;
  if (R.k >= R.ids.length) { box.innerHTML = '<div class="fb good" style="margin-top:16px">今天的複習完成了。</div>'; day().a++; save(); return; }
  const it = byId(R.ids[R.k]), isV = R.ids[R.k][0] === 'v';
  const front = isV ? esc(it.w) : it.p.html, say = isV ? it.r : it.p.kana;
  box.innerHTML = `<div class="quiz" style="margin-top:16px"><div class="qbar"><span>${isV ? '單字' : '句子'}</span><span>${R.k + 1} / ${R.ids.length}</span></div><div class="qbody">
    <button class="card" type="button" id="flip" aria-label="翻面"><div><div class="front${isV ? '' : ' sent'}" lang="ja">${front}</div><div class="back" id="back" hidden>${isV ? `<span class="r" lang="ja">${esc(it.r)}</span>` : `<span class="r">${esc(it.ro)}</span>`}<b>${esc(it.zh)}</b></div></div></button>
    <div class="rate" id="rate" hidden><button class="btn" type="button" data-g="0">不熟</button><button class="btn" type="button" data-g="1">還好</button><button class="btn pri" type="button" data-g="2">記住了</button></div></div></div>`;
  $('#flip').addEventListener('click', () => { $('#back').hidden = false; $('#rate').hidden = false; speak(say); });
  $$('[data-g]', box).forEach(b => b.addEventListener('click', () => {
    const g = +b.dataset.g; srsRate(R.ids[R.k], g); logAnswer(isV ? 'card' : 'recall', g > 0);
    if (g === 0) R.ids.push(R.ids[R.k]);
    R.k++; srsCard();
  }));
}

/* ---------- 進度 ---------- */
function progress() {
  const st = streak(), dn = doneCount();
  const vIds = Object.keys(S.srs).filter(id => id[0] === 'v');
  const solid = vIds.filter(id => S.srs[id].b >= 3).length;
  const all = Object.values(S.days).reduce((a, d) => ({ n: a.n + d.n, c: a.c + d.c }), { n: 0, c: 0 });
  const acc = all.n ? Math.round(all.c / all.n * 100) + '%' : '—';
  const week = Array.from({ length: 7 }, (_, k) => addDays(today(), k - 6));
  const maxN = Math.max(S.set.goal, ...week.map(d => S.days[d]?.n || 0));
  const wd = ['日', '一', '二', '三', '四', '五', '六'];
  const label = d => { const [y, m, dd] = d.split('-').map(Number); const w = new Date(y, m - 1, dd).getDay(); return d === today() ? '今天' : `${m}/${dd} 週${wd[w]}`; };
  const typeRows = Object.entries({ ...TYPES, recall: '句子複習', speak: '口說' }).filter(([k]) => S.types[k]?.n);
  const topicFull = C.some(t => [1, 2, 3].every(n => S.done[`${t.id}-${n}`]));
  const totalC = Object.values(S.types).reduce((a, t) => a + t.c, 0);
  const badges = [
    ['第一課', '完成任何一課', dn >= 1], ['連續三天', '連續學習 3 天', st >= 3], ['一週不斷', '連續學習 7 天', st >= 7],
    ['主題通關', '一個主題三個程度都完成', topicFull], ['初級畢業', '8 個主題的初級都完成', C.every(t => S.done[`${t.id}-1`])],
    ['單字 50', '複習清單裡有 50 個單字', vIds.length >= 50], ['答對 100 題', '累計答對 100 題', totalC >= 100], ['全課完成', '24 課全部完成', dn >= 24]
  ];
  view.innerHTML = `
    <h1>學習進度</h1>
    <p class="lede">進度存在這台裝置的瀏覽器裡。換手機或清除瀏覽資料,記錄就不會跟著過去。</p>
    <div class="figs" style="margin-top:16px">
      <div><span class="lab">連續學習</span><span class="fig">${st}<small>天</small></span></div>
      <div><span class="lab">完成的課</span><span class="fig">${dn}<small>/ 24</small></span></div>
      <div><span class="lab">學過的單字</span><span class="fig">${vIds.length}<small>個,${solid} 個已記熟</small></span></div>
      <div><span class="lab">整體正確率</span><span class="fig">${acc}<small>${all.n ? `共 ${all.n} 題` : '還沒做題'}</small></span></div>
    </div>
    <h2>最近 7 天做題數</h2>
    <div class="bars">${week.map(d => { const n = S.days[d]?.n || 0; return `<div class="bar-row"><span>${label(d)}</span><div class="track"><div class="fill" style="width:${Math.round(n / maxN * 100)}%"></div></div><span class="v">${n} 題</span></div>`; }).join('')}</div>
    <h2>各種練習的正確率</h2>
    ${typeRows.length ? `<div class="bars">${typeRows.map(([k, l]) => { const t = S.types[k], p = Math.round(t.c / t.n * 100); return `<div class="bar-row"><span>${l}</span><div class="track"><div class="fill" style="width:${p}%"></div></div><span class="v">${p}%</span></div>`; }).join('')}</div>`
      : '<div class="empty"><p>還沒有練習記錄。做完一回練習,這裡就會出現各種題型的正確率。</p><a class="btn" href="#practice">去練習</a></div>'}
    <h2>徽章</h2>
    <div class="badges">${badges.map(([b, s, ok]) => `<div class="badge${ok ? ' got' : ''}"><b>${b}</b><span>${ok ? '已取得:' : '條件:'}${s}</span></div>`).join('')}</div>
    <h2>設定</h2>
    <div class="filters"><label>每日目標<select id="goal">${[10, 20, 30, 50].map(g => `<option value="${g}" ${S.set.goal === g ? 'selected' : ''}>每天 ${g} 題</option>`).join('')}</select></label></div>
    <div class="row"><button class="btn" type="button" id="reset">清除所有進度</button></div>
    <div id="confirm"></div>`;
  $('#goal').addEventListener('change', e => { S.set.goal = +e.target.value; save(); toast('每日目標已更新。'); });
  $('#reset').addEventListener('click', () => {
    $('#confirm').innerHTML = `<div class="dialog"><p>確定要清除所有進度嗎?完成記錄、複習排程和錯題本都會刪除,沒辦法復原。</p><div class="row"><button class="btn pri" type="button" id="yes">確定清除</button><button class="btn" type="button" id="no">取消</button></div></div>`;
    $('#no').addEventListener('click', () => $('#confirm').innerHTML = '');
    $('#yes').addEventListener('click', () => { const keep = S.set; S = blank(); S.set = keep; save(); progress(); toast('進度已清除。'); });
  });
}

/* ---------- 路由 ---------- */
function route() {
  loopStop();
  hush(); stopFlag = false; rp = null; Q = null; R = null;
  if (rec) try { rec.stop(); } catch (e) {}
  const h = location.hash.slice(1) || 'home';
  const m = h.match(/^lesson-([a-z]+)-([123])$/);
  const tab = m ? 'home' : h;
  $$('[data-nav]').forEach(a => a.dataset.nav === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (m) lesson(m[1], +m[2]);
  else if (h === 'practice') practice();
  else if (h === 'review') review();
  else if (h === 'progress') progress();
  else home();
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);
route();

/* 離線:放在一般網站上時註冊 service worker */
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !inFrame) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
}
