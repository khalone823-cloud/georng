// 광물 RNG 온라인 서버 — 게임 페이지를 내려주고, 웹소켓으로 전시장과 희귀 뽑기 알림을 공유합니다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));

// 게임과 똑같은 표 (이름, 분모). 서버가 확률을 다시 계산해 조작을 막습니다.
const M = [['석영',2],['방해석',3],['장석',4],['형석',7],['황철석',12],['자수정',25],['공작석',50],['청금석',100],['토파즈',250],['오팔',500],
  ['에메랄드',1000],['루비',2500],['사파이어',5000],['다이아몬드',10000],['알렉산드라이트',30000],['타파이트',100000],['페인나이트',400000],['레드 베릴',1000000],['캬우투아이트',5000000],['그랜디디에라이트',20000000],['제레메예바이트',80000000],['머스그라바이트',300000000]];
const SZ = [['',1],['큰',4],['거대한',20],['초거대',150],['HUGE',2000]];
const CO = [['',1],['장밋빛',10],['황금빛',35],['심연의',120],['무지개빛',600],['공허의',4000],['프리즘',25000]];
const TR = [['',1],['반짝이는',6],['형광',40],['쌍정',250],['성운 깃든',2500]];
const AU = [['',1],['빛나는',50],['저주받은',2000],['천상의',100000],['태초의',10000000]];

const UK = ['prism','prism8','tab','cube','rhomb','octa','brill','step','cab','beryl','oval'], UF = ['','rain','opal','metal','prism'];
function uitem(g) {
  const h = Number(g.h), s = Number(g.s), l = Number(g.l);
  if (!(h >= 0 && h <= 360 && s >= 0 && s <= 100 && l >= 0 && l <= 100) || !UK.includes(g.k) || !UF.includes(g.f || '')) return null;
  const n = cleanName(g.n).slice(0, 12);
  return { g: { u: 1, id: Math.floor(Number(g.id)) || 0, n, h: Math.round(h), s: Math.round(s), l: Math.round(l), k: g.k, f: g.f || '' }, N: 1000, n: '★ ' + n, u: 1 };
}
function item(g) {
  if (g && typeof g === 'object' && !Array.isArray(g) && g.u) return uitem(g);
  if (!Array.isArray(g) || (g.length !== 4 && g.length !== 5)) return null;
  const [a, b, c, d, e = 0] = g;
  if (![a, b, c, d, e].every(Number.isInteger)) return null;
  if (a < 0 || a >= M.length || b < 0 || b >= SZ.length || c < 0 || c >= CO.length || d < 0 || d >= TR.length || e < 0 || e >= AU.length) return null;
  const n = [AU[e][0], b < 4 ? SZ[b][0] : '', CO[c][0], TR[d][0], M[a][0]].filter(Boolean).join(' ');
  return { g: [a, b, c, d, e], N: M[a][1] * SZ[b][1] * CO[c][1] * TR[d][1] * AU[e][1], n: (b === 4 ? 'HUGE ' : '') + n };
}
const cleanName = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || '광부';
const cleanSc = a => (Array.isArray(a) ? a : []).slice(0, 12).map(item).filter(Boolean);

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/' || url === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
    res.end(html);
  } else if (url === '/health') {
    res.end('ok');
  } else {
    res.writeHead(404); res.end('not found');
  }
});

const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
const players = new Map(); // id -> { id, name, sc, best, on, ws, la, seen, vb, vbn, rolls }
const DATA = path.join(__dirname, 'ranking.json');
try {
  for (const p of JSON.parse(fs.readFileSync(DATA, 'utf8'))) players.set(p.id, { ...p, on: false, ws: null, la: 0, sc: cleanSc((p.sc || []).map(o => o.g)) });
} catch {}
let dirty = false;
setInterval(() => {
  if (!dirty) return; dirty = false;
  const out = [...players.values()].map(p => ({ id: p.id, name: p.name, sc: p.sc, best: p.best, vb: p.vb || 0, vbn: p.vbn || '', rolls: p.rolls || 0, seen: p.seen }));
  fs.writeFile(DATA, JSON.stringify(out), () => {});
}, 15000);

let pending = null;
function broadcastRoster() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    const list = [...players.values()]
      .sort((a, b) => (b.on - a.on) || ((b.vb || 0) - (a.vb || 0)))
      .slice(0, 100)
      .map(p => ({ id: p.id, name: p.name, on: p.on, sc: p.sc, best: p.vb || 0 }));
    sendAll({ t: 'roster', list });
    sendAll({ t: 'rank', ...ranking() });
    dirty = true;
  }, 250);
}
// 랭킹: 최고 확률은 서버가 직접 계산한 뽑기·전시품만 인정합니다.
function ranking() {
  const all = [...players.values()];
  const row = (p, v, extra) => ({ id: p.id, name: p.name, on: !!p.on, v, ...extra });
  const scv = p => p.sc.reduce((a, o) => a + o.N, 0);
  return {
    best: all.filter(p => p.vb > 0).sort((a, b) => b.vb - a.vb).slice(0, 30).map(p => row(p, p.vb, { n: p.vbn })),
    rolls: all.filter(p => p.rolls > 0).sort((a, b) => b.rolls - a.rolls).slice(0, 30).map(p => row(p, p.rolls)),
    sc: all.filter(p => p.sc.length).sort((a, b) => scv(b) - scv(a)).slice(0, 30).map(p => row(p, scv(p), { k: p.sc.length }))
  };
}
function bumpBest(p, it) { if (it && it.N > (p.vb || 0)) { p.vb = it.N; p.vbn = it.n; return true; } return false; }
function sendAll(o) {
  const m = JSON.stringify(o);
  for (const c of wss.clients) if (c.readyState === 1) c.send(m);
}
function prune() {
  if (players.size <= 500) return;
  const off = [...players.values()].filter(p => !p.on).sort((a, b) => a.seen - b.seen);
  for (const p of off.slice(0, players.size - 500)) players.delete(p.id);
}

wss.on('connection', ws => {
  let me = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    let d; try { d = JSON.parse(raw); } catch { return; }
    if (!d || typeof d !== 'object') return;
    if (d.t === 'hello') {
      const id = String(d.id || '').slice(0, 40);
      if (!id) return;
      me = players.get(id) || { id, best: 0, sc: [], la: 0 };
      if (me.ws && me.ws !== ws) try { me.ws.close(); } catch {}
      me.name = cleanName(d.name);
      me.sc = cleanSc(d.sc);
      me.best = Math.max(me.best, Math.min(1e24, Math.max(0, Number(d.best) || 0)));
      me.on = true; me.ws = ws; me.seen = Date.now();
      for (const it of me.sc) bumpBest(me, it);
      me.rolls = Math.max(me.rolls || 0, Math.min(Number(d.rolls) || 0, 1e9));
      players.set(id, me); prune(); broadcastRoster();
      return;
    }
    if (!me) return;
    me.seen = Date.now();
    if (d.t === 'sc') { me.sc = cleanSc(d.sc); for (const it of me.sc) bumpBest(me, it); broadcastRoster(); }
    else if (d.t === 'stat') {
      const r = Math.floor(Number(d.rolls) || 0), now = Date.now(), cap = (me.rolls || 0) + Math.ceil((now - (me.rt || me.seen || now)) / 1000 * 20) + 20;
      me.rt = now; if (r > (me.rolls || 0)) { me.rolls = Math.min(r, cap); broadcastRoster(); }
    }
    else if (d.t === 'name') { me.name = cleanName(d.name); broadcastRoster(); }
    else if (d.t === 'roll') {
      const it = item(d.g);
      if (!it) return;
      if (bumpBest(me, it)) broadcastRoster();
      if (it.N < 100000 && !it.u) return;
      if (it.N > me.best) { me.best = it.N; broadcastRoster(); }
      if (Date.now() - me.la < 3000) return;
      me.la = Date.now();
      sendAll({ t: 'ann', name: me.name, n: it.n, N: it.N });
    }
  });
  ws.on('close', () => {
    if (me && me.ws === ws) { me.on = false; me.ws = null; me.seen = Date.now(); broadcastRoster(); }
  });
});

// Render는 놀고 있는 연결을 끊으므로 주기적으로 핑을 보냅니다.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
}, 25000);

server.listen(PORT, () => console.log('광물 RNG 서버 실행 중: ' + PORT));
