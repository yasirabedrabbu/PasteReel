# Setup

## Requirements

- Node.js 22+
- Python 3.11+
- npm
- Chromium (Remotion downloads it on first render)

## Install

```bash
npm ci
npm run doctor
npm start
```

Open `http://localhost:3200`.

## Useful commands

```bash
npm run health
npm run presets
npm run smoke
npm run linecheck
```

## Configuration

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port, default `3200` |
| `PASTEREEL_TOKEN` | Protects agent project routes |
| `PASTEREEL_URL` | MCP/API base URL |
| `OPENAI_API_KEY` | Optional direct Copilot provider |
| `OPENAI_MODEL` | Optional model name |
| `OPENROUTER_API_KEY` | Optional OpenRouter provider |
| `OPENROUTER_MODEL` | OpenRouter model name |

For OAuth setup, see [AI-CONNECT.md](AI-CONNECT.md).
