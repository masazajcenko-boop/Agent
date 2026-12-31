# ChatGPT Web Bridge (experimental scaffold)

This module is an additive integration layer. It does not modify the crawler task engine in `panel/sidepanel.js`.

## Purpose

Detect only explicitly marked task envelopes in visible assistant messages on `chatgpt.com`, then pass the structured task to the local Aurora Gateway through the extension service worker.

The module must never scrape or forward the full conversation. It reads only code blocks with the language marker `aurora-task`.

## Task envelope

A message from the coordinator may contain:

```aurora-task
{
  "schema": "aurora.task.v1",
  "task_id": "unique-id",
  "action": "browser.navigate",
  "payload": {
    "url": "https://example.com"
  },
  "requires_confirmation": false
}
```

Only this explicitly labelled block is eligible for transport. Page content, ordinary code blocks, quoted user text and other assistant prose are ignored.

## Current endpoint contract (planned)

- `POST http://127.0.0.1:8787/bridge/tasks`
- JSON body: the validated task envelope
- Header: `Authorization: Bearer <AURORA_BRIDGE_TOKEN>`
- The token is read from `chrome.storage.local.auroraBridgeToken`.

The endpoint is not implemented in the current MCP server yet. The extension adapter will therefore report `GATEWAY_UNAVAILABLE` until the server-side route is added.

## Safety and rollout

1. The module is not wired into `manifest.json` yet.
2. No existing crawler/provider flow is changed.
3. Gateway authentication is mandatory; no token is embedded in source.
4. Task IDs must be idempotent on the Gateway.
5. Browser actions with external effects must require explicit confirmation.
6. Results must be returned through a separate, authenticated result channel before automatic chat reply is enabled.

## Files

- `content.js`: observes visible ChatGPT assistant messages and extracts only `aurora-task` blocks.
- `worker.js`: extension-service-worker adapter to the local Gateway.
