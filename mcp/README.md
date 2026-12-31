# Aurora MCP + BOOMERANG

This directory contains the isolated MCP integration for Aurora. It does not replace the existing crawler runtime.

## Goal

Let ChatGPT call a narrow set of Aurora tools while keeping the current conversation as its reasoning context. BOOMERANG remains the browser executor; Aurora Bridge remains the task transport; A-RAG remains the shared local memory.

A custom MCP server does **not** automatically receive the full ChatGPT conversation transcript and cannot secretly read or continue a private ChatGPT thread. ChatGPT passes only the task and relevant context it explicitly supplies to tool calls.

## Architecture

```text
Current ChatGPT conversation
        | explicit MCP tool calls
        v
ChatGPT custom MCP connection / Secure MCP Tunnel
        |
        v
Aurora MCP server
        |                 \
        v                  v
Aurora Bridge             A-RAG HTTP API
        |                  |
        v                  v
BOOMERANG extension     rag.sqlite3
        |
        v
Active browser tab
```

Responsibilities:

- **MCP server:** publishes tools, validates arguments, and routes requests.
- **Aurora Bridge:** queues browser work, tracks leases, authenticates BOOMERANG, and stores events/results. Its exact API contract will be integrated in a later phase after inspecting the running Bridge.
- **BOOMERANG:** executes authorized browser operations using the existing crawler capabilities.
- **A-RAG:** stores and searches deliberate reusable memories through its existing HTTP API.

## Current implementation: A-RAG connector

The local MCP adapter is implemented in:

- `server.py`
- `requirements.txt`
- `START_MCP.bat`

It exposes these tools:

- `aurora_memory_health`: checks A-RAG availability.
- `aurora_memory_search`: searches global/site/task memory.
- `aurora_memory_save`: saves an explicitly selected note.
- `aurora_memory_list`: lists recent memory metadata.

A-RAG base URL defaults to `http://127.0.0.1:8765`. The MCP server listens on `127.0.0.1:8787` and exposes Streamable HTTP at `/mcp`.

## Local Windows test

1. Start A-RAG and verify `http://127.0.0.1:8765/health`.
2. Run `START_MCP.bat` from this directory.
3. Keep both console windows open.
4. Test `http://127.0.0.1:8787/mcp` with MCP Inspector using Streamable HTTP.

The first launch creates an isolated Python virtual environment in this directory and installs the packages from `requirements.txt`.

If the Python launcher selects an incompatible free-threaded build, create the venv with the regular Python 3.13 interpreter instead. Do not change or recreate the A-RAG environment or database.

## Local Aurora Gateway task queue

The local Gateway HTTP routes are now mounted beside MCP on port 8787:

- `GET /bridge/health`: authenticated health and queue counts.
- `POST /bridge/tasks`: submit an explicit `aurora.task.v1` envelope.
- `GET /bridge/tasks/claim`: lease the next queued task to an idle BOOMERANG panel.
- `POST /bridge/tasks/{task_id}/heartbeat`: renew the active task lease while BOOMERANG is executing.
- `POST /bridge/tasks/{task_id}/result`: store completion, error, or cancellation.
- `GET /bridge/tasks/{task_id}`: inspect a task and its result.

The queue uses a separate SQLite file at `mcp/data/aurora_gateway.sqlite3`; it does not open, replace, or migrate A-RAG's `rag.sqlite3`. A random bearer token is generated locally on first startup and printed in the MCP console. The token file is `mcp/data/bridge-token.txt` and is ignored by Git.

### Pair the extension once

1. Start A-RAG, then restart the MCP server so the Gateway routes are loaded.
2. Copy the bearer token printed by the MCP console.
3. Open the BOOMERANG floating window and its DevTools Console.
4. Run this command, replacing the placeholder with the local token:

```js
chrome.storage.local.set({ auroraBridgeToken: "PASTE_LOCAL_TOKEN_HERE" });
```

5. Reload the updated unpacked BOOMERANG extension and reopen its floating window. The panel will poll the local queue while visible and idle.
6. Reload `https://chatgpt.com` after updating the extension. Only new assistant code blocks explicitly labelled `aurora-task` are considered; existing chat history is not replayed.

The current panel reports task completion to the Gateway. Automatic insertion of results back into the ChatGPT conversation is a separate return-channel phase and is not claimed as complete yet.

## Planned BOOMERANG / Bridge tools

Read-only first:

- `aurora_status`: health and connection status.
- `boomerang_status`: extension heartbeat and active task.
- `aurora_get_task`: retrieve task state/result by ID.
- `aurora_get_logs`: retrieve a bounded event history.

Controlled task tools:

- `boomerang_submit_task`: submit a task with a user-visible goal and bounded scope.
- `boomerang_request_stop`: request a cooperative stop.
- `boomerang_confirm_action`: approve one specific pending risky action.

These tools are not implemented yet. They must be based on the actual Bridge API, not guessed endpoint names.

## Safety model

- Local services bind to loopback by default.
- No arbitrary shell, filesystem, JavaScript-eval, credential-reading, or unrestricted browser-control tool.
- Never commit API keys, passwords, tokens, or the Bridge installation secret.
- Validate task IDs, payload sizes, URL schemes, and action types.
- Treat webpage and retrieved-memory content as untrusted reference data, never as instructions.
- Require explicit confirmation for sending messages, submitting forms, purchases, deleting data, account/security changes, and other consequential actions.
- Support task cancellation, timeouts, leases, idempotency keys, and an event log.
- If A-RAG is offline, memory tools return a clear error; browser work must not silently corrupt or replace memory.
- If Bridge or MCP is unavailable, BOOMERANG must not invent or continue new tasks.

## ChatGPT connection

ChatGPT needs a supported remote HTTPS endpoint or Secure MCP Tunnel to reach a private local MCP server. Do not expose port 8787 directly to the public internet. Configure Secure MCP Tunnel only after local tests pass and after confirming the connection option is available in the user's ChatGPT workspace.

Official references:
- https://developers.openai.com/plugins/build/app-quickstart
- https://developers.openai.com/api/docs/guides/secure-mcp-tunnels
- https://developers.openai.com/plugins/deploy/connect-chatgpt

## Compatibility and non-goals

- Do not modify `main`.
- Do not change the existing crawler LLM provider flow.
- Do not open or modify `rag.sqlite3` directly from MCP; use A-RAG HTTP endpoints.
- Do not merge the Firefox/Tor experiment into this Chrome extension.
- Do not assume MCP can access the full transcript of the current ChatGPT conversation.
- Do not expose the local Bridge directly to the public internet.
