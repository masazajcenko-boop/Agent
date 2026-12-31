'use strict';

/*
 * Aurora Gateway <-> BOOMERANG panel adapter.
 * The panel claims queued tasks only while visible and idle, then submits them
 * through the existing task input/button. The crawler engine remains unchanged.
 */
(() => {
  if (globalThis.__auroraBridgePanelAdapter) return;
  globalThis.__auroraBridgePanelAdapter = true;

  const GATEWAY = 'http://127.0.0.1:8787';
  const MAX_TASK_LENGTH = 4000;
  const recent = new Set();
  let activeTask = null;
  let token = '';
  let polling = false;
  let heartbeatTimer = null;
  let warnedNoToken = false;

  function validEnvelope(task) {
    return !!task &&
      typeof task === 'object' &&
      task.schema === 'aurora.task.v1' &&
      typeof task.task_id === 'string' &&
      /^[a-zA-Z0-9._:-]{8,128}$/.test(task.task_id) &&
      ((typeof task.instruction === 'string' && task.instruction.trim().length > 0) ||
       (typeof task.action === 'string' && task.action.length > 0 &&
        task.payload && typeof task.payload === 'object' && !Array.isArray(task.payload)));
  }

  async function loadToken() {
    const stored = await chrome.storage.local.get({ auroraBridgeToken: '' });
    token = String(stored.auroraBridgeToken || '').trim();
    if (!token && !warnedNoToken) {
      warnedNoToken = true;
      console.warn('[Aurora Gateway] Token not configured. Set chrome.storage.local.auroraBridgeToken to the token shown by START_MCP.bat.');
    }
    return token;
  }

  async function gatewayRequest(path, options = {}) {
    if (!token) await loadToken();
    if (!token) throw new Error('BRIDGE_TOKEN_NOT_CONFIGURED');
    const response = await fetch(GATEWAY + path, {
      ...options,
      headers: {
        'Authorization': 'Bearer ' + token,
        ...(options.headers || {})
      }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || ('GATEWAY_HTTP_' + response.status));
    return data;
  }

  function taskInstruction(task) {
    const instruction = typeof task.instruction === 'string' && task.instruction.trim()
      ? task.instruction.trim()
      : 'Выполни действие "' + task.action + '" со следующими параметрами:\n' +
        JSON.stringify(task.payload, null, 2);
    if (instruction.length > MAX_TASK_LENGTH) throw new Error('TASK_TOO_LARGE');
    return instruction;
  }

  function submitToCrawler(task) {
    if (!validEnvelope(task)) throw new Error('INVALID_TASK_ENVELOPE');
    if (recent.has(task.task_id)) return { accepted: true, duplicate: true };
    if (document.visibilityState === 'hidden') throw new Error('BOOMERANG_PANEL_NOT_VISIBLE');
    if (document.body.classList.contains('running') || activeTask) throw new Error('BOOMERANG_BUSY');

    const input = document.getElementById('task');
    const run = document.getElementById('run');
    if (!input || !run) throw new Error('BOOMERANG_TASK_CONTROLS_NOT_FOUND');

    input.value = taskInstruction(task);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    recent.add(task.task_id);
    activeTask = task;
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => {
      gatewayRequest('/bridge/tasks/' + encodeURIComponent(task.task_id) + '/heartbeat', { method: 'POST' })
        .catch((e) => console.warn('[Aurora Gateway] Lease heartbeat failed:', e.message || e));
    }, 20000);
    run.click();
    return { accepted: true, task_id: task.task_id, state: 'submitted_to_existing_ui' };
  }

  async function sendResult(task, status, result = {}, error = '') {
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    try {
      await gatewayRequest('/bridge/tasks/' + encodeURIComponent(task.task_id) + '/result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, result, error })
      });
      console.info('[Aurora Gateway] Task result reported:', task.task_id, status);
    } catch (e) {
      console.error('[Aurora Gateway] Could not report task result:', e);
    }
  }

  async function pollQueue() {
    if (polling || activeTask || document.visibilityState === 'hidden' ||
        document.body.classList.contains('running')) return;
    polling = true;
    try {
      const data = await gatewayRequest('/bridge/tasks/claim');
      if (!data.task) return;
      const task = data.task;
      if (task.requires_confirmation) {
        await sendResult(task, 'cancelled', {}, 'REQUIRES_USER_CONFIRMATION');
        console.warn('[Aurora Gateway] Task requires explicit user confirmation and was not auto-executed:', task.task_id);
        return;
      }
      try {
        submitToCrawler(task);
        console.info('[Aurora Gateway] Task delivered to BOOMERANG:', task.task_id);
      } catch (e) {
        await sendResult(task, 'error', {}, String(e.message || e));
      }
    } catch (e) {
      if (e.message !== 'BRIDGE_TOKEN_NOT_CONFIGURED') {
        console.warn('[Aurora Gateway] Queue poll failed:', e.message || e);
      }
    } finally {
      polling = false;
    }
  }

  window.addEventListener('aurora:task-finished', async (event) => {
    if (!activeTask) return;
    const detail = event.detail || {};
    const status = detail.status === 'error' ? 'error' : 'done';
    await sendResult(activeTask, status, detail.result || {}, detail.error || '');
    activeTask = null;
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== 'AURORA_BRIDGE_EXECUTE_TASK') return;
    try {
      sendResponse({ ok: true, ...submitToCrawler(message.task) });
    } catch (error) {
      sendResponse({ ok: false, error: String(error?.message || error) });
    }
    return false;
  });

  void loadToken();
  setInterval(pollQueue, 2500);
  console.info('[Aurora Gateway] BOOMERANG queue consumer ready.');
})();
