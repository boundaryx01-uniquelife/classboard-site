// 공통 도구: 서버 주소, 연결(자동 재접속), 표시 형식
window.CB = (() => {
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => { const a = Math.abs(n); return (n < 0 ? '-' : '') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0'); };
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

  function conn(url, h) {
    let ws = null, closed = false, back = 600, hb = null;
    function open() {
      try { ws = new WebSocket(url); } catch { h.status(false, 'bad'); return; }
      ws.onopen = () => { back = 600; h.status(true); h.hello(); clearInterval(hb); hb = setInterval(() => send({ t: 'hb' }), 25000); };
      ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t !== 'hb') h.msg(m); };
      ws.onclose = e => { clearInterval(hb); h.status(false, e.code); if (!closed) setTimeout(open, back = Math.min(back * 2, 8000)); };
      ws.onerror = () => {};
    }
    function send(o) { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(o)); return true; } return false; }
    open();
    return { send, stop() { closed = true; if (ws) ws.close(); } };
  }
  const probe = async u => { try { await fetch(u.replace(/^ws/, 'http') + '/health', { mode: 'no-cors', cache: 'no-store' }); return true; } catch { return false; } };
  return { probe, esc, fmt, get, set, norm, host, server, setServer, COL, guard, conn };
})();
