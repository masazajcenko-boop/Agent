(() => {
  'use strict';
  if (window.__auroraBridgeLoaded) return;
  window.__auroraBridgeLoaded = true;
  const API = 'http://127.0.0.1:8766';
  let token = '', cursor = 0, busy = false;
  const store = chrome.storage.local;
  const host = document.createElement('div');
  host.id = 'aurora-bridge-host';
  document.documentElement.appendChild(host);
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>' +
    '.toggle{position:fixed;right:14px;top:50%;z-index:2147483000;border:1px solid #52617b;background:#17243a;color:#fff;border-radius:12px;padding:9px 11px;font:600 12px system-ui;cursor:pointer;box-shadow:0 4px 18px #0006}' +
    '.box{position:fixed;inset:8px 8px 8px auto;width:min(360px,calc(100vw - 24px));z-index:2147483001;background:#101722;color:#edf3ff;border:1px solid #42516a;border-radius:14px;box-shadow:0 12px 40px #0009;display:none;font:13px/1.45 system-ui;overflow:hidden}' +
    '.box.open{display:flex;flex-direction:column}header{padding:10px 12px;background:#19263a;display:flex;justify-content:space-between;align-items:center;font-weight:700}' +
    'button{cursor:pointer}header button{background:transparent;color:#fff;border:0;font-size:18px}.status{padding:5px 12px;color:#9eb3d1;font-size:11px;border-bottom:1px solid #334158}' +
    '.feed{flex:1;overflow:auto;padding:9px;display:flex;flex-direction:column;gap:8px}.msg{background:#1a2638;border:1px solid #34435a;border-radius:9px;padding:8px;overflow-wrap:anywhere}' +
    '.meta{font-size:10px;color:#9eb3d1;margin-bottom:4px}.body{white-space:pre-wrap}.send{padding:9px;border-top:1px solid #334158;display:grid;gap:7px}' +
    'textarea{resize:vertical;min-height:56px;max-height:140px;background:#0c121c;color:#fff;border:1px solid #42516a;border-radius:8px;padding:8px;font:13px system-ui}' +
    '.row{display:flex;gap:7px}.row button{flex:1;border:1px solid #52617b;border-radius:8px;background:#263b5c;color:#fff;padding:7px}.row button.secondary{background:#182334}.empty{color:#9eb3d1;text-align:center;padding:20px 8px}' +
    '</style><button class="toggle" type="button">Мост</button><section class="box" aria-label="Aurora Bridge">' +
    '<header><span>Aurora Bridge · общий чат</span><button class="close" aria-label="Закрыть">×</button></header>' +
    '<div class="status">Отключён</div><div class="feed"><div class="empty">Сообщений пока нет</div></div>' +
    '<div class="send"><textarea maxlength="8000" placeholder="Сообщение в общий канал..."></textarea>' +
    '<div class="row"><button class="post">Отправить</button><button class="secondary config">Токен / подключение</button></div></div></section>';
  const $ = (s) => root.querySelector(s);
  function status(s) { $('.status').textContent = s; }
  function addMessage(m) {
    const feed = $('.feed');
    const empty = feed.querySelector('.empty');
    if (empty) empty.remove();
    const card = document.createElement('article'); card.className = 'msg';
    const meta = document.createElement('div'); meta.className = 'meta';
    meta.textContent = String(m.from || 'unknown') + ' → ' + String(m.to || 'all') + ' · ' + String(m.type || 'message') + ' · ' + String(m.created_at || '');
    const body = document.createElement('div'); body.className = 'body'; body.textContent = String(m.text || '');
    card.append(meta, body); feed.appendChild(card); feed.scrollTop = feed.scrollHeight;
  }
  async function request(path, options) {
    options = options || {};
    const response = await fetch(API + path, { ...options, headers: { 'Content-Type':'application/json', 'X-Aurora-Token':token, ...(options.headers || {}) } });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || ('HTTP ' + response.status));
    return data;
  }
  async function poll() {
    if (!token || busy) return;
    busy = true;
    try {
      const data = await request('/messages?after=' + cursor);
      for (const m of data.messages || []) { addMessage(m); cursor = Math.max(cursor, Number(m._comment_id || 0)); }
      status('Подключено · GitHub Issue #3 · опрос раз в 15 секунд');
    } catch (e) { status('Ошибка связи: ' + e.message); }
    finally { busy = false; }
  }
  async function configure() {
    const value = prompt('Вставь локальный bridge_token из bridge/config.json. Не GitHub-токен!');
    if (!value) return;
    token = value.trim(); await store.set({ auroraBridgeToken: token }); cursor = 0; await poll();
  }
  async function send() {
    const input = $('.send textarea'), text = input.value.trim();
    if (!text) return;
    if (!token) return configure();
    try {
      await request('/messages', { method:'POST', body:JSON.stringify({ from:'artem', to:'all', type:'message', text }) });
      input.value = ''; await poll();
    } catch (e) { status('Не отправлено: ' + e.message); }
  }
  $('.toggle').addEventListener('click', () => $('.box').classList.toggle('open'));
  $('.close').addEventListener('click', () => $('.box').classList.remove('open'));
  $('.config').addEventListener('click', configure);
  $('.post').addEventListener('click', send);
  $('.send textarea').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  store.get('auroraBridgeToken', (data) => { token = data.auroraBridgeToken || ''; if (token) poll(); else status('Нужна настройка локального токена'); });
  setInterval(poll, 15000);
})();