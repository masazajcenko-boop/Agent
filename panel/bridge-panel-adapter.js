'use strict';

/*
 * Aurora Bridge -> BOOMERANG panel ingress.
 * Receives structured tasks from the extension runtime and submits them
 * through the existing task input/button. It does not invoke model internals
 * or change the crawler execution engine.
 *
 * This is a first local integration step. A Gateway producer/consumer route
 * and authenticated background transport are still required for end-to-end use.
 */
(() => {
  if (globalThis.__auroraBridgePanelAdapter) return;
  globalThis.__auroraBridgePanelAdapter = true;

  const MAX_TASK_LENGTH = 4000;
  const recent = new Set();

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

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== 'AURORA_BRIDGE_EXECUTE_TASK') return;

    (async () => {
      const task = message.task;
      if (!validEnvelope(task)) throw new Error('INVALID_TASK_ENVELOPE');
      if (recent.has(task.task_id)) return { accepted: true, duplicate: true };
      if (document.visibilityState === 'hidden') throw new Error('BOOMERANG_PANEL_NOT_VISIBLE');

      const input = document.getElementById('task');
      const run = document.getElementById('run');
      if (!input || !run) throw new Error('BOOMERANG_TASK_CONTROLS_NOT_FOUND');

      // The task enters through the same UI path as a user-submitted instruction.
      const instruction = typeof task.instruction === 'string' && task.instruction.trim()
        ? task.instruction.trim()
        : `Выполни действие "${task.action}" со следующими параметрами:\\n${JSON.stringify(task.payload, null, 2)}`;
      if (instruction.length > MAX_TASK_LENGTH) throw new Error('TASK_TOO_LARGE');
      input.value = instruction;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      recent.add(task.task_id);
      run.click();

      return { accepted: true, task_id: task.task_id, state: 'submitted_to_existing_ui' };
    })().then(
      (result) => sendResponse({ ok: true, ...result }),
      (error) => sendResponse({ ok: false, error: String(error?.message || error) })
    );

    return true;
  });

  console.info('[Aurora Bridge] BOOMERANG panel ingress ready.');
})();
