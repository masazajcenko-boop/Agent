# Aurora Multi-Agent Bridge

**Status:** Architecture proposal / not implemented yet  
**Date:** 2026-12-11  
**Related components:** Chrome Crawler Agent Edition 0.9.0, A-RAG Server 0.2.0, Aurora Core Skills

## 1. Goal

Allow several independent Chrome Crawler Agent instances to cooperate even though each running instance can use only one LLM at a time.

Instead of forcing multiple models into one agent window, run separate agent instances and connect them through an Aurora bridge. Each instance keeps its own model connection and execution context, while Aurora provides shared coordination, skills, and memory.

**Core principle:** one agent instance = one active model; multiple agent instances = one cooperating system.

## 2. High-level architecture

```text
                         AURORA CORE
                              |
                    MULTI-AGENT BRIDGE
                     /        |        \
               Agent 01   Agent 02   Agent 03
                Gemini       GPT       Claude
                     \        |        /
                      TASK COORDINATOR
                              |
                         A-RAG MEMORY
                              |
                       SHARED CORE SKILLS
```

The diagram is conceptual. The bridge, registry, and coordinator are proposed components, not claims about existing functionality.

## 3. Agent instance model

Each running agent instance should have:

- A stable `agent_id`.
- A declared provider and model identifier.
- Its own provider/API configuration and secrets.
- Its own active browser window and local execution state.
- A task/session identifier (`task_id`) for context isolation.
- A capability declaration, such as browser navigation, code review, research, or tool use.
- A health/heartbeat status when connected to the bridge.

An agent instance should not need to know the internal API details of other agents.

## 4. Aurora Multi-Agent Bridge

The bridge is an intermediary API/service between agent instances and Aurora Core.

Proposed responsibilities:

1. Register and track connected agents (Agent Registry).
2. Accept tasks and assign them to suitable agents (Task Coordinator).
3. Deliver task messages and collect results.
4. Track task state, ownership, timeouts, retries, and completion.
5. Provide controlled access to shared A-RAG memory and Core Skills.
6. Preserve agent identity and task provenance in logs and memory metadata.
7. Allow an agent to become unavailable without stopping unrelated agents.

Prefer an API/message interface over direct window-to-window communication. This reduces coupling to browser UI and allows a window to close without taking down the coordinator.

## 5. Collaboration modes

Both modes should be supported.

### Mode A: Parallel task execution

A user gives Aurora one larger task. The coordinator divides it into independent subtasks and assigns them to different agents. It then gathers the results and produces a consolidated response.

Example:
- Gemini researches the topic.
- GPT reviews the proposed architecture.
- Claude checks edge cases and documentation.
- Coordinator reconciles the findings.

### Mode B: Independent agents with knowledge exchange

Agents work on separate tasks but can publish useful findings to shared memory or send messages to other agents when relevant.

Shared memory is not a substitute for explicit task messaging: agents should not be expected to discover every live coordination event by searching RAG.

## 6. Shared memory and context isolation

A-RAG remains the shared memory backend.

Use the existing memory scopes as intended:

- `global`: verified knowledge shared across agents.
- `site`: knowledge associated with a website/domain.
- `task`: context restricted to one task.

Every write should retain provenance where possible:

- `agent_id`
- provider/model identifier
- `task_id`
- source
- scope and site
- timestamp
- verification status

Task-scoped retrieval and writes must be filtered by the correct `task_id`. Site-scoped memory must be filtered by the correct domain. Global memory should contain only information intended for broad reuse.

### Knowledge confidence

Distinguish at least these states:

- `proposed`: an unverified claim or suggestion.
- `verified`: checked against evidence or an agreed validation process.
- `rejected`: disproven or superseded.

Do not automatically promote a model's unverified output to verified global knowledge. Preserve source and provenance so conflicting claims can be reviewed.

## 7. Model independence

The architecture should not depend on Gemini, GPT, Claude, or any single provider.

Each agent instance may use a different supported model/provider. The bridge should work with capability declarations rather than assuming all models have identical context windows, tool calling, multimodal support, rate limits, or response formats.

Provider credentials should remain isolated per agent/provider configuration and must never be written into shared memory or logs.

## 8. Reliability and safety requirements

Initial requirements for implementation:

- Heartbeats and stale-agent detection.
- Reconnect with bounded exponential backoff.
- Timeouts and cancellation for stuck tasks.
- Retry policies with idempotency keys to avoid duplicate writes or task execution.
- Graceful degradation if A-RAG or one agent is unavailable.
- Structured logs for task assignment, agent messages, RAG reads/writes, errors, and retries.
- Strict task/site context validation to prevent cross-task or cross-site leakage.
- Explicit permissions for memory writes and tool execution.
- Human approval for destructive or externally consequential actions.
- No secrets, API keys, or private provider configuration in shared memory.

If A-RAG is unavailable, an agent may continue only with clearly marked temporary/local context; it must not pretend that memory writes succeeded. Pending writes should be queued safely if that capability is implemented.

## 9. Suggested implementation roadmap

1. **Bridge contract:** define agent registration, task, message, result, heartbeat, and error schemas.
2. **Agent Registry:** register instances and expose their model/provider and capabilities.
3. **Task Coordinator:** support assigning one task to one agent and collecting the result.
4. **A-RAG integration:** attach `agent_id`, `task_id`, scope, and provenance to memory operations.
5. **Reliability:** add timeouts, reconnect, idempotency, fallback, and structured logging.
6. **Parallel collaboration:** split a parent task into subtasks and combine independently produced results.
7. **Memory Manager UI:** show agents, active tasks, memory activity, and reviewable knowledge status.

Implement incrementally. Do not modify the working single-agent flow until the bridge has a tested contract and a working prototype.

## 10. Current understanding and open questions

- Chrome Crawler currently runs one selected LLM per active agent instance.
- Multiple independent agent windows with different models are the proposed way to enable multi-model collaboration.
- A-RAG Server 0.2.0 is running locally and has been tested for document creation and retrieval across global/site/task scopes in the current development setup.
- The exact bridge transport (local HTTP service, WebSocket, or another message channel) remains undecided.
- The exact task decomposition, conflict resolution, and memory approval policies need to be specified before implementation.

## 11. Definition of success

The first useful prototype is successful when two independent agent instances using different models can:

1. Register with Aurora.
2. Receive separate tasks from the coordinator.
3. Read only the memory permitted for their task/site/global scope.
4. Return results with agent and task provenance.
5. Share a reviewed result through A-RAG.
6. Continue operating independently if the other agent disconnects.
