'use strict';

/*
 * Aurora ChatGPT Web Bridge transport adapter.
 * Import this file from the MV3 background service worker only after
 * the local Gateway route and token setup are implemented.
 */
const AURORA_GATEWAY_BASE = 'http://127.0.0.1:8787';

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'AURORA_CHATGPT_SUBMIT_TASK') return;

  (async () => {
    const tabUrl = sender?.tab?.url || '';
    if (!/^https:\/\/chatgpt\.com\//i.test(tabUrl)) {
      throw new Error('UNTRUSTED_SENDER');
    }

    const task = message.task;
    if (!task || task.schema !== 'aurora.task.v1') {
      throw new Error('INVALID_TASK_ENVELOPE');
    }

    const { auroraBridgeToken = '' } = await chrome.storage.local.get({
      auroraBridgeToken: ''
    });
    if (!auroraBridgeToken) {
      throw new Error('BRIDGE_TOKEN_NOT_CONFIGURED');
    }

    const response = await fetch(`${AURORA_GATEWAY_BASE}/bridge/tasks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${auroraBridgeToken}`
      },
      body: JSON.stringify(task)
    });

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      throw new Error(`GATEWAY_HTTP_${response.status}: ${detail}`);
    }

    return await response.json();
  })().then((data) => {
    sendResponse({ ok: true, data });
  }).catch((error) => {
    sendResponse({ ok: false, error: String(error?.message || error) });
  });

  return true;
});
