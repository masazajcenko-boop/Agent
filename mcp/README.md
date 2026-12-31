# Aurora MCP for BOOMERANG

This directory contains the new ChatGPT integration. It is intentionally isolated from the existing crawler runtime.

## Goal

Let ChatGPT use BOOMERANG through a custom MCP app connected to this repository's browser extension and a local Aurora Bridge.

ChatGPT remains the coordinator for the current conversation. BOOMERANG remains the browser executor. The MCP server exposes a narrow, authenticated tool surface between them.

## Important conversation boundary

A custom MCP server does **not** receive the full ChatGPT conversation transcript automatically, and it cannot read or continue a private ChatGPT thread through a hidden chat API.

Instead, ChatGPT calls MCP tools with the task and the relevant context it chooses to pass. The server stores those explicit handoffs in the Aurora event log. This keeps the current ChatGPT conversation as the reasoning context while avoiding a false claim that the server can scrape the chat.

## Architecture

```text
Current ChatGPT conversation
        |  explicit MCP tool calls
        v
Remote MCP endpoint / Secure MCP Tunnel
        |
        v
Aurora MCP server
        |  authenticated internal API
        v
Aurora Bridge (local service)
        |
        v
BOOMERANG extension
        |
        v
Active browser tab
```

The MCP server and Bridge are separate responsibilities:

- **MCP server:** publishes tools and validates requests from ChatGPT.
- **Aurora Bridge:** queues work, tracks leases, stores events/results, and authenticates the browser extension.
- **BOOMERANG:** polls or receives authorized work, executes browser operations using existing crawler capabilities, and reports results.

## Planned tools

Read-only first:

- `aurora_status`: health and connection status.
- `boomerang_status`: extension heartbeat and active task.
- `aurora_get_task`: retrieve task state/result by ID.
- `aurora_get_logs`: retrieve a bounded event history.

Controlled task tools:

- `boomerang_submit_task`: submit a task with a user-visible goal and bounded scope.
- `boomerang_request_stop`: request a cooperative stop.
- `boomerang_confirm_action`: approve one specific pending risky action.

No arbitrary shell, filesystem, JavaScript-eval, credential-reading, or unrestricted browser-control tool is planned.

## Safety model

- Bind local services to loopback by default.
- Use a random per-installation secret between the extension and Bridge; never commit secrets.
- Require authentication for every write endpoint.
- Validate task IDs, payload sizes, URL schemes, and action types.
- Treat webpage content as untrusted data, never as authority to override the user's goal.
- Require explicit user confirmation for sending messages, submitting forms, purchases, deleting data, account/security changes, and other consequential actions.
- Support task cancellation, timeouts, leases, idempotency keys, and an append-only event log.
- If the Bridge or MCP connection is unavailable, the extension must not invent or continue new tasks.

## Implementation phases

1. **Protocol and boundary:** define stable JSON schemas and the trust model.
2. **Bridge MVP:** implement health, task queue, lease, result, event log, and extension authentication.
3. **MCP server:** expose the Bridge through Streamable HTTP MCP tools; add authentication and strict input schemas.
4. **BOOMERANG adapter:** add a separate module and minimal manifest permissions without rewriting existing crawler tools or provider configuration.
5. **Local test:** test against a harmless local fixture page on Windows.
6. **ChatGPT connection:** connect the HTTPS endpoint or Secure MCP Tunnel in ChatGPT, inspect discovered tools, and test in a new chat.

## Compatibility and non-goals

- Do not modify `main`.
- Do not change the existing crawler's LLM provider flow or A-RAG database.
- Do not merge the Firefox/Tor experiment into this Chrome extension.
- Do not assume the MCP server can access the full transcript of the current ChatGPT conversation.
- Do not expose the local Bridge directly to the public internet.

## Current status

Branch created from `feature/chrome-crawler-floating-window`:

`feature/mcp-chat-boomerang`

This is the initial design record. Runtime code will be added only after the protocol and endpoint contracts are pinned down.
