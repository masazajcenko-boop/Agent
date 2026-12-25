# Aurora Bridge 0.1

Local relay between the Chrome Crawler extension and a shared GitHub Issue.

## Current scope

- Local Python HTTP service on `127.0.0.1:8766`, standard library only.
- GitHub Issue #3 stores messages as JSON comments.
- Extension clients can read messages and send new ones.
- GitHub token stays in local `config.json`, which is git-ignored.
- This is a message transport, not autonomous ChatGPT execution. ChatGPT can read/reply to the issue only when an active ChatGPT session or connected workflow invokes GitHub. It cannot continuously run in the background from an ordinary chat window.
- Messages are visible to repository collaborators. Never send API keys, passwords, private data, or secrets.

## Setup

1. Create a fine-grained GitHub token restricted to this repository, with **Issues: Read and write** only.
2. Run `START_BRIDGE.bat` once. It creates `config.json` from the example.
3. Fill `github_token` and set `bridge_token` to a long random value. Keep `config.json` private; it is git-ignored.
4. Run `START_BRIDGE.bat` again. Check `http://127.0.0.1:8766/health`.
5. Open the extension's Bridge panel and enter the same local bridge token.

## API

- `GET /health` no auth, status only.
- `GET /messages?after=COMMENT_ID` with `X-Aurora-Token`.
- `POST /messages` with `X-Aurora-Token` and JSON body `{"from":"artem","to":"all","type":"message","text":"..." }`.

## Safety

The relay never executes message text. It only transports messages. Any future task runner must treat remote messages as untrusted input, require explicit approval for destructive/external actions, and support pause/stop. Bind only to loopback, keep tokens local, and do not expose port 8766 to the LAN or internet.
