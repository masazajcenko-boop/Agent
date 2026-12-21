# Tor Browser Agent

## Goal

Port the existing Chrome Crawler Agent to Tor Browser while preserving the existing agent logic and UI where technically possible. This is a separate browser target; it must not change the Chrome build or the A-RAG database.

## Base

- Source branch: `feature/chrome-crawler-floating-window`
- Work branch: `feature/tor-browser-agent`
- Existing shared logic to preserve: agent loop, provider/model selection, A-RAG bridge, prompt assembly, memory controls and UI.
- Browser-specific layer to adapt: manifest, background lifecycle, tab/window APIs, active-tab context capture, permissions and packaging.

## Important compatibility facts

Tor Browser is based on Firefox and supports Firefox-compatible WebExtensions. Chrome-specific APIs such as `sidePanel` are not portable. Firefox MV3 uses background scripts/event pages; Firefox does not implement Chrome extension service workers. The port should use Firefox-compatible APIs and a small compatibility adapter rather than copying the Chrome manifest unchanged.

## Proposed UX

- Keep the familiar separate floating agent window, opened by the extension toolbar button or a keyboard shortcut.
- The floating window receives the active tab ID only after an explicit user action.
- Do not assume a Chrome-style side panel exists in Tor Browser.
- Preserve the agent's existing conversation UI and model selector where possible.

## Privacy and Tor safety requirements

The Tor Project strongly discourages installing additional add-ons because extensions can alter browser fingerprinting, weaken privacy and add attack surface. This agent is therefore an optional experimental add-on, not a claim that Tor Browser remains equivalent to an unmodified Tor Browser after installation.

- Do not add broad `<all_urls>` access by default.
- Prefer `activeTab` and temporary host access granted by explicit user action.
- Do not inspect tabs in the background or collect browsing history.
- Do not automatically capture page text, screenshots, cookies, credentials or form contents.
- Show exactly what page context will be sent to an external model; require an explicit send action.
- Make cloud-model use opt-in and clearly identify the provider receiving content.
- Keep A-RAG local at `127.0.0.1`; do not expose it to the network. Add authentication to the local bridge before treating it as production-safe.
- Never change Tor proxy, circuit, identity, NoScript or security-level settings.
- Never add a direct networking path that bypasses Tor for browsing traffic.
- No automatic updates or remote code loading in the private build.
- Do not promise anonymity: a cloud provider may receive prompts/page content, and extension installation itself may make the browser fingerprint more distinctive.

## Porting checklist

1. Create a Firefox/Tor-specific manifest and validate it against the installed Tor Browser version.
2. Replace Chrome-only APIs with a browser API adapter (prefer `browser.*`, with a controlled compatibility wrapper if needed).
3. Replace `sidePanel` behavior with a toolbar action that opens the extension's floating window.
4. Adapt background event handling to Firefox MV3 background scripts/event pages.
5. Audit every `tabs`, `scripting`, `debugger`, `declarativeNetRequest`, storage and host-permission use.
6. Remove unnecessary broad permissions and make page capture user-initiated.
7. Test on a clean Tor Browser profile, first with a local/mock model endpoint, then with explicit cloud opt-in.
8. Verify that the agent does not modify Tor settings, leak browsing context unexpectedly, or contact unrelated endpoints.
9. Package separately from the Chrome build and document installation/removal and privacy trade-offs.

## Non-goals

- No attempt to bypass Tor Browser protections or change its anonymity configuration.
- No hidden background monitoring, automatic collection, credential access or arbitrary remote control.
- No changes to the Chrome branch, `main`, or the user's A-RAG database during this port.

## Acceptance criteria

- Agent opens in a separate floating window from Tor Browser.
- User can explicitly attach the current tab to a task.
- Existing model selection and A-RAG memory functions work when enabled.
- No page content is sent to a model until the user explicitly sends it.
- The extension works without changing Tor Browser's proxy/security settings.
- The Chrome build remains unchanged.
