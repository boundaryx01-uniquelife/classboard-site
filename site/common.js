// 공통 도구: 서버 주소, 연결(자동 재접속), 표시 형식
window.CB = (() => {
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => { const a = Math.abs(n); return (n < 0 ? '-' : '') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0'); };
  // 남은 시간 표시: 0 이하면 '초과 mm:ss'
  const left = n => n > 0 ? fmt(n) : '초과 ' + fmt(-n);
  // 이전 서버(req 한 칸)와도 화면이 깨지지 않게 timeReq/helpReq로 맞춤
  const normG = g => {
    if (g && g.timeReq === undefined) { const r = g.req; g.timeReq = r && r.t === 'time' ? r : null; g.helpReq = r && r.t === 'help' ? r : null; }
    return g;
  };
  const get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 불가 */ } };
  const norm = v => {
    v = String(v || '').trim();
    if (!v) return '';
    v = v.replace(/^https?:\/\//i, '').replace(/^wss?:\/\//i, '').split(/[\/?#\s]/)[0];
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(v);
    return (local ? 'ws://' : 'wss://') + v;
  };
  const host = u => String(u || '').replace(/^wss?:\/\//, '');
  function server() {
    const p = new URLSearchParams(location.search).get('s');
    if (p) { set('cb_server', norm(p)); return norm(p); }
    return get('cb_server') || norm(window.CB_SERVER || '');
  }
  function setServer(v) { set('cb_server', norm(v) || null); }
  const COL = ['#f2a900', '#2f9bea', '#ec4f8a', '#2bb673', '#8b5cf6', '#f2762e', '#14b8a6', '#e11d48', '#6366f1', '#84cc16'];

  // 화면을 누르는 도중에는 다시 그리지 않아 버튼 클릭이 사라지지 않게 함
  function guard(render) {
    let down = false, pend = false;
    const up = () => { down = false; if (pend) { pend = false; setTimeout(render, 0); } };
    addEventListener('pointerdown', () => { down = true; }, true);
    addEventListener('pointerup', up, true);
    addEventListener('pointercancel', up, true);
    return () => { if (down) pend = true; else render(); };
  }

  // 연결: 끊기면 자동 재접속. reconnect()=지금 바로 새 소켓. 화면 복귀·네트워크 복구 때 살아 있는지 확인 후 재연결.
  function conn(url, h) {
    let ws = null, closed = false, back = 600, hb = null, retry = null, chk = null, rx = 0;
    function open() {
      clearTimeout(retry); retry = null;
      let s;
      try { s = new WebSocket(url); } catch { h.status(false, 'bad'); return; }
      ws = s;
      s.onopen = () => { if (ws !== s) return; back = 600; rx = Date.now(); h.status(true); h.hello(); clearInterval(hb); hb = setInterval(() => send({ t: 'hb' }), 25000); };
      s.onmessage = e => { if (ws !== s) return; rx = Date.now(); let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t !== 'hb') h.msg(m); };
      s.onclose = e => { if (ws !== s) return; ws = null; clearInterval(hb); h.status(false, e.code); if (!closed) retry = setTimeout(open, back = Math.min(back * 2, 8000)); };
      s.onerror = () => {};
    }
    function drop() { const s = ws; ws = null; clearInterval(hb); clearTimeout(chk); if (s) { s.onclose = s.onmessage = s.onopen = null; try { s.close(); } catch { /* 무시 */ } } }
    function reconnect() { if (closed) return; drop(); back = 600; h.status(false); open(); }
    function check() {
      if (closed) return;
      if (!ws || ws.readyState > 1) { reconnect(); return; }
      if (ws.readyState === 0) return;
      const t = Date.now(); send({ t: 'hb' });
      clearTimeout(chk); chk = setTimeout(() => { if (rx < t) reconnect(); }, 1500);
    }
    function send(o) { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(o)); return true; } return false; }
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    addEventListener('online', reconnect);
    open();
    return { send, reconnect, check, get open() { return !!ws && ws.readyState === 1; }, stop() { closed = true; document.removeEventListener('visibilitychange', onVis); removeEventListener('online', reconnect); drop(); clearTimeout(retry); } };
  }
  const probe = async u => { try { await fetch(u.replace(/^ws/, 'http') + '/health', { mode: 'no-cors', cache: 'no-store' }); return true; } catch { return false; } };
  return { probe, esc, fmt, left, normG, get, set, norm, host, server, setServer, COL, guard, conn };
})();
