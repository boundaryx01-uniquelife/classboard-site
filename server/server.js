'use strict';
// 모둠 활동 보드 실시간 서버 (WebSocket). 상태는 메모리에만 보관하며 서버를 재시작하면 수업 방이 사라집니다.
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '127.0.0.1';
const ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const originOk = o => !ORIGINS.length || ORIGINS.includes(o) || ORIGINS.some(a => {
  const m = a.match(/^https:\/\/([a-z0-9-]+)\.netlify\.app$/);
  return !!m && new RegExp('^https://[a-z0-9-]+--' + m[1] + '\\.netlify\\.app$').test(o);
});
const MAX_ROOMS = 300;
const IDLE_MS = 6 * 3600e3;
const MAX_FILE = 900000; // data URL 문자 수 (약 650KB 이미지)
const REPLIES = ['잘 되고 있어요', '조금 막혔어요', '거의 끝났어요'];
const MODES = ['task', 'debate', 'quiz'];
const rooms = new Map();

const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const int = (v, a, b, d) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : d; };
const safeUrl = u => { u = str(u, 500).trim(); return /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : ''; };
const DEFAULT_QUIZ = [{ q: '예시 문제: 1 + 1 = ?', o: ['1', '2', '3', '4'], a: 1 }];

function cleanCfg(c) {
  c = c && typeof c === 'object' ? c : {};
  const groups = (Array.isArray(c.groups) ? c.groups : []).slice(0, 10).map((n, i) => str(n, 12).trim() || `${i + 1}모둠`);
  while (groups.length < 2) groups.push(`${groups.length + 1}모둠`);
  const quiz = (Array.isArray(c.quiz) ? c.quiz : []).slice(0, 40).map(q => {
    q = q || {};
    const o = (Array.isArray(q.o) ? q.o : []).slice(0, 5).map(x => str(x, 120).trim()).filter(Boolean);
    return { q: str(q.q, 240).trim(), o, a: Math.min(int(q.a, 0, 4, 0), Math.max(0, o.length - 1)) };
  }).filter(q => q.q && q.o.length >= 2);
  const mats = (Array.isArray(c.mats) ? c.mats : []).slice(0, 30).map(m => ({ title: str(m && m.title, 120).trim(), url: safeUrl(m && m.url) })).filter(m => m.title);
  return {
    task: str(c.task, 120).trim() || '모둠 과제',
    dur: int(c.dur, 60, 7200, 900),
    topic: str(c.topic, 160).trim() || '찬반 토론',
    quiz: quiz.length ? quiz : DEFAULT_QUIZ,
    mats,
    groups,
  };
}

const blankG = n => ({ n, p: 0, done: null, x: 0, req: null, mats: [], ping: null, note: '', file: null, st: null, why: '', sw: 0, ans: null, sc: 0 });
const elMs = r => r.clock.base + (r.clock.since ? Date.now() - r.clock.since : 0);
const elS = r => Math.floor(elMs(r) / 1000);

function newRoom(cfg) {
  let code;
  do { code = String(crypto.randomInt(1000, 10000)); } while (rooms.has(code));
  const r = { code, key: crypto.randomBytes(18).toString('base64url'), touched: Date.now(), cfg, mode: 'task', clock: { base: 0, since: null }, dur: cfg.dur, vote: true, qi: 0, rev: false, g: cfg.groups.map(blankG), files: {}, socks: new Set() };
  rooms.set(code, r);
  return r;
}

function common(r) {
  return { code: r.code, mode: r.mode, run: !!r.clock.since, el: elMs(r), dur: r.dur, vote: r.vote, qi: r.qi, qn: r.cfg.quiz.length, rev: r.rev, task: r.cfg.task, topic: r.cfg.topic };
}
function teacherView(r) {
  const online = r.g.map(() => 0);
  for (const s of r.socks) if (s.role === 'pad' && online[s.gi] !== undefined) online[s.gi]++;
  return { t: 'state', role: 'teacher', ...common(r), cfg: r.cfg, g: r.g.map((g, i) => ({ ...g, online: online[i] })) };
}
function padView(r, gi) {
  const q = r.cfg.quiz[r.qi];
  return { t: 'state', role: 'pad', ...common(r), gi, groups: r.g.map(g => g.n), q: { q: q.q, o: q.o, a: r.rev ? q.a : null }, me: r.g[gi] };
}
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
function broadcast(r) {
  r.touched = Date.now();
  let tv = null;
  for (const s of r.socks) {
    if (s.role === 'teacher') send(s, tv || (tv = teacherView(r)));
    else if (s.role === 'pad') send(s, padView(r, s.gi));
  }
}
function sendFiles(ws, r) {
  for (const [gi, f] of Object.entries(r.files)) send(ws, { t: 'file', g: Number(gi), name: f.name, data: f.data });
}
function closeRoom(r, why) {
  rooms.delete(r.code);
  for (const s of r.socks) { send(s, { t: 'closed', why }); s.room = null; s.role = null; }
  r.socks.clear();
}
function attach(ws, r, role, gi) {
  if (ws.room && ws.room !== r) ws.room.socks.delete(ws);
  ws.room = r; ws.role = role; ws.gi = gi;
  r.socks.add(ws);
}
function keyOk(a, b) {
  const x = Buffer.from(str(a, 64)), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function teacherAct(r, m) {
  const gi = int(m.g, 0, r.g.length - 1, -1), g = r.g[gi], s = elS(r);
  switch (m.a) {
    case 'mode': if (MODES.includes(m.v)) r.mode = m.v; break;
    case 'run': if (r.clock.since) { r.clock.base += Date.now() - r.clock.since; r.clock.since = null; } else r.clock.since = Date.now(); break;
    case 'plus': r.dur = Math.min(r.dur + 60, 4 * 3600); break;
    case 'reset': r.clock = { base: 0, since: null }; r.dur = r.cfg.dur; r.vote = true; r.rev = false; r.qi = 0; r.files = {}; r.g = r.cfg.groups.map(blankG); break;
    case 'ok': if (g && g.req && g.req.t === 'time') { g.x += g.req.m * 60; g.note = `${g.req.m}분 더 쓸 수 있어요`; g.req = null; } break;
    case 'no': if (g && g.req) { g.req = null; g.note = '지금 시간 안에 마무리해 봐요'; } break;
    case 'ping': if (g && g.done == null) g.ping = 'asked'; break;
    case 'give': {
      let item = null;
      if (m.text) item = { title: str(m.text, 200).trim(), url: safeUrl(m.url) };
      else { const k = int(m.i, 0, 99, -1); if (r.cfg.mats[k]) item = { ...r.cfg.mats[k] }; }
      if (!item || !item.title) break;
      const targets = m.g === 'all' ? r.g : g ? [g] : [];
      for (const x of targets) { x.mats = [...x.mats, item].slice(-30); x.note = '자료를 보냈어요: ' + item.title; if (x.req && x.req.t === 'help') x.req = null; }
      break;
    }
    case 'vote': r.vote = !r.vote; break;
    case 'reveal': if (!r.rev) { r.rev = true; const a = r.cfg.quiz[r.qi].a; for (const x of r.g) if (x.ans === a) x.sc += 10; } break;
    case 'next': r.qi = (r.qi + 1) % r.cfg.quiz.length; r.rev = false; for (const x of r.g) x.ans = null; break;
    case 'cfg': {
      const c = cleanCfg(m.cfg);
      const started = r.clock.since || r.clock.base > 0;
      r.cfg = c;
      if (!started) r.dur = c.dur;
      r.g = c.groups.map((n, i) => (r.g[i] ? { ...r.g[i], n } : blankG(n)));
      for (const k of Object.keys(r.files)) if (Number(k) >= r.g.length) delete r.files[k];
      r.qi = Math.min(r.qi, c.quiz.length - 1);
      for (const sock of r.socks) if (sock.role === 'pad' && sock.gi >= r.g.length) { send(sock, { t: 'error', e: 'group' }); r.socks.delete(sock); sock.room = null; sock.role = null; }
      break;
    }
    case 'close': closeRoom(r, 'teacher'); return false;
    default: return false;
  }
  void s;
  return true;
}

function padAct(r, gi, m, ws) {
  const g = r.g[gi]; if (!g) return false;
  const s = elS(r);
  switch (m.a) {
    case 'prog': g.p = int(m.v, 0, 100, g.p); if (g.p < 100) g.done = null; break;
    case 'done': g.done = s; g.p = 100; g.req = null; break;
    case 'undone': g.done = null; g.p = Math.min(g.p, 75); break;
    case 'more': if (g.done == null) g.req = { t: 'time', m: int(m.v, 1, 10, 3), at: s }; break;
    case 'help': g.req = { t: 'help', at: s }; break;
    case 'cancel': g.req = null; break;
    case 'reply': if (g.ping === 'asked' && REPLIES.includes(m.v)) g.ping = m.v; break;
    case 'nt': g.note = ''; break;
    case 'stance': if (r.vote && (m.v === '찬성' || m.v === '반대')) { if (g.st && g.st !== m.v) g.sw++; g.st = m.v; } break;
    case 'why': if (r.vote) g.why = str(m.v, 80).trim(); break;
    case 'ans': if (!r.rev && g.ans == null) { const q = r.cfg.quiz[r.qi]; const a = int(m.v, 0, q.o.length - 1, -1); if (a >= 0) g.ans = a; } break;
    case 'file': {
      const data = typeof m.data === 'string' ? m.data : '';
      if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > MAX_FILE) { send(ws, { t: 'error', e: 'file' }); return false; }
      const name = str(m.name, 80).trim() || '결과물';
      r.files[gi] = { name, data };
      g.file = { n: name, at: s };
      for (const sock of r.socks) if (sock.role === 'teacher') send(sock, { t: 'file', g: gi, name, data });
      break;
    }
    default: return false;
  }
  return true;
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok ' + rooms.size); return; }
  res.writeHead(404); res.end();
});
const wss = new WebSocketServer({ server, maxPayload: 1024 * 1024 });

wss.on('connection', (ws, req) => {
  const origin = req.headers.origin || '';
  if (!originOk(origin)) { ws.close(1008, 'origin'); return; }
  ws.alive = true; ws.win = 0; ws.cnt = 0;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', buf => {
    const now = Date.now();
    if (now - ws.win > 5000) { ws.win = now; ws.cnt = 0; }
    if (++ws.cnt > 60) return;
    let m; try { m = JSON.parse(buf.toString()); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hb') return send(ws, { t: 'hb' });
    if (m.t === 'create') {
      if (rooms.size >= MAX_ROOMS) return send(ws, { t: 'error', e: 'full' });
      const r = newRoom(cleanCfg(m.cfg));
      attach(ws, r, 'teacher', -1);
      send(ws, { t: 'created', code: r.code, key: r.key });
      return broadcast(r);
    }
    if (m.t === 'teacher') {
      const r = rooms.get(str(m.code, 8));
      if (!r || !keyOk(m.key, r.key)) return send(ws, { t: 'error', e: 'room' });
      attach(ws, r, 'teacher', -1);
      broadcast(r); sendFiles(ws, r); return;
    }
    if (m.t === 'peek') {
      const r = rooms.get(str(m.code, 8));
      return send(ws, r ? { t: 'groups', code: r.code, names: r.g.map(g => g.n) } : { t: 'error', e: 'nocode' });
    }
    if (m.t === 'join') {
      const r = rooms.get(str(m.code, 8));
      if (!r) return send(ws, { t: 'error', e: 'nocode' });
      const gi = int(m.g, 0, r.g.length - 1, -1);
      if (gi < 0 || Number(m.g) !== gi) return send(ws, { t: 'error', e: 'group' });
      attach(ws, r, 'pad', gi);
      return broadcast(r);
    }
    const r = ws.room;
    if (!r || !rooms.has(r.code)) return send(ws, { t: 'error', e: 'room' });
    if (m.t === 'act' && ws.role === 'teacher') { if (teacherAct(r, m)) broadcast(r); return; }
    if (m.t === 'pad' && ws.role === 'pad') { if (padAct(r, ws.gi, m, ws)) broadcast(r); }
  });
  ws.on('close', () => { const r = ws.room; if (r) { r.socks.delete(ws); if (rooms.has(r.code)) broadcast(r); } });
});

setInterval(() => {
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; try { ws.ping(); } catch { /* ignore */ } }
}, 30000);
setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) if (now - r.touched > IDLE_MS) closeRoom(r, 'idle');
}, 10 * 60000);

server.listen(PORT, HOST, () => console.log(`classboard listening on ${HOST}:${PORT}; origins=${ORIGINS.join(',') || '(any)'}`));
