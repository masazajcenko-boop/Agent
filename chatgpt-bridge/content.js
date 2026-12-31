'use strict';

/*
 * Aurora ChatGPT Web Bridge.
 * Deliberately narrow: only explicit assistant code blocks labelled
 * "aurora-task" are considered. Never forward the whole conversation.
 *
 * This file is an experimental scaffold and is not loaded by manifest.json yet.
 */
(() => {
  if (window.__auroraChatGPTBridgeInstalled) return;
  window.__auroraChatGPTBridgeInstalled = true;

  const sentTaskIds = new Set();
  const MAX_TASK_CHARS = 12000;

  function isAssistantMessage(node) {
    return !!node.closest?.('[data-message-author-role="assistant"]');
  }

  function parseTask(code) {
    const raw = (code.textContent || '').trim();
    if (!raw || raw.length > MAX_TASK_CHARS) return null;

    let task;
    try {
      task = JSON.parse(raw);
    } catch {
      console.warn('[Aurora Bridge] Invalid aurora-task JSON; ignored.');
      return null;
    }

    if (!task || typeof task !== 'object' || Array.isArray(task)) return null;
    if (task.schema !== 'aurora.task.v1') return null;
    if (typeof task.task_id !== 'string' || !/^[a-zA-Z0-9._:-]{8,128}$/.test(task.task_id)) return null;
    if (typeof task.action !== 'string' || task.action.length > 120) return null;
    if (!task.payload || typeof task.payload !== 'object' || Array.isArray(task.payload)) return null;
    if (typeof task.requires_confirmation !== 'boolean') return null;

    return {
      schema: task.schema,
      task_id: task.task_id,
      action: task.action,
      payload: task.payload,
      requires_confirmation: task.requires_confirmation
    };
  }

  function seedExistingMessages() {
    // Existing chat history is not a task queue. Mark already-rendered task IDs
    // as seen so reloading the tab cannot replay old assistant instructions.
    for (const code of document.querySelectorAll('pre code.language-aurora-task')) {
      if (!isAssistantMessage(code)) continue;
      const task = parseTask(code);
      if (task) sentTaskIds.add(task.task_id);
    }
  }

  async function inspect(root) {
    const candidates = [];
    if (root instanceof Element && root.matches('pre code.language-aurora-task')) {
      candidates.push(root);
    }
    if (root.querySelectorAll) {
      candidates.push(...root.querySelectorAll('pre code.language-aurora-task'));
    }

    for (const code of candidates) {
      if (!isAssistantMessage(code)) continue;
      const task = parseTask(code);
      if (!task || sentTaskIds.has(task.task_id)) continue;

      sentTaskIds.add(task.task_id);
      try {
        const result = await chrome.runtime.sendMessage({
          type: 'AURORA_CHATGPT_SUBMIT_TASK',
          task
        });
        if (!result?.ok) {
          console.warn('[Aurora Bridge] Task was not accepted:', result?.error || 'unknown error');
          sentTaskIds.delete(task.task_id);
        } else {
          console.info('[Aurora Bridge] Task accepted:', task.task_id);
        }
      } catch (error) {
        sentTaskIds.delete(task.task_id);
        console.warn('[Aurora Bridge] Extension worker unavailable:', error);
      }
    }
  }

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) void inspect(node);
        else if (node.nodeType === Node.TEXT_NODE && node.parentElement) {
          // ChatGPT may stream JSON into an already-created code element.
          void inspect(node.parentElement);
        }
      }
      if (mutation.type === 'characterData' && mutation.target.parentElement) {
        void inspect(mutation.target.parentElement);
      }
    }
  });

  function start() {
    seedExistingMessages();
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true
    });
    console.info('[Aurora Bridge] ChatGPT Web observer ready (explicit aurora-task blocks only).');
  }

  if (document.documentElement) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
