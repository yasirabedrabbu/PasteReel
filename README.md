# PasteReel

**Paste your video code, get an MP4.**

A local web app: paste a Remotion React component into the browser, pick a
size/fps/duration, and it renders a real H.264 MP4 on your machine. No CLI,
no project setup, no export steps.

PasteReel also has a public product site at `/`, a studio at `/app`, an About
page at `/about`, an FAQ at `/faq`, and a GitHub Actions renderer.

## Documentation

- [Setup](docs/SETUP.md)
- [API](docs/API.md)
- [AI connections](docs/AI-CONNECT.md)
- [GitHub rendering](docs/GITHUB-ACTIONS.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)

```bash
npm install
npm start        # http://localhost:3200
```

## AI Video Copilot

Describe a scene in the **AI Video Copilot** bar and PasteReel will generate
editable Remotion TSX directly into the editor. Without a key, it uses a
polished local starter. To connect an OpenAI-compatible model:

```powershell
$env:OPENAI_API_KEY="your-key"
$env:OPENAI_MODEL="gpt-4o-mini"       # optional
$env:OPENAI_BASE_URL="https://api.openai.com/v1/chat/completions" # optional
npm start
```

The generated code is still editable and must be reviewed before rendering.

## Connect Claude or GPT as a video agent

PasteReel also exposes an agent API. The AI can create a project, edit its
Remotion code, start a render, and check progress—without using the website.

```powershell
$env:PASTEREEL_TOKEN="local-secret"
$env:PASTEREEL_URL="http://localhost:3200"
npm start
```

Legacy REST flow:

```http
POST /api/projects
PUT  /api/projects/:id/code
POST /api/projects/:id/render
GET  /api/jobs/:jobId
GET  /api/jobs/:jobId/video
```

The MCP bridge is at `mcp/server.mjs`. Add it to Claude Desktop or Cursor:

```json
{
  "mcpServers": {
    "pastereel": {
      "command": "node",
      "args": ["C:/Users/yasir/Documents/PasteReel/mcp/server.mjs"],
      "env": {
        "PASTEREEL_URL": "http://localhost:3200",
        "PASTEREEL_TOKEN": "local-secret"
      }
    }
  }
}
```

The available agent tools are `create_project`, `update_video_code`,
`render_video`, and `render_status`. The AI writes the video; PasteReel remains
responsible for validation, rendering, and MP4 output.

Paste code (or hit **Load example**), press **Render MP4** (or `Ctrl+Enter`).
You get a poster frame in ~10s, the video follows, and a download link at the end.

## What the pasted file must look like

A single `.tsx` file with a **default-exported React component**:

```tsx
import {AbsoluteFill, useCurrentFrame} from 'remotion';

export default function Video() {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{background: '#000'}}>{frame}</AbsoluteFill>;
}
```

That's it. `remotion` and `react` are already available. Use
`useCurrentFrame()`, `useVideoConfig()`, `interpolate()`, `spring()`,
`Sequence`, `AbsoluteFill`, `<Img>`, and the rest of the Remotion API.

The pasted component replaces `src/Video.tsx` for that job only;
`src/Root.tsx` and `src/index.ts` come from this repo. `width`, `height`,
`fps`, and `durationInFrames` are passed as props and set the composition
via `calculateMetadata`.

## How it works

```
browser ──POST /api/render──▶ server
                               ├─ write pasted code to .jobs/<id>/src/Video.tsx
                               ├─ bundle()      → serveUrl
                               ├─ selectComposition()
                               ├─ renderStill() → poster.jpg (35% mark)
                               ├─ renderMedia() → video.mp4 (h264)
                               └─ poll /api/jobs/<id> every 900ms
```

| endpoint | |
|---|---|
| `GET  /api/starter` | the example component |
| `POST /api/render` | `{code, width, height, fps, duration}` → `{id}` |
| `GET  /api/jobs/:id` | state, progress %, bytes |
| `GET  /api/jobs/:id/poster` | JPEG poster frame |
| `GET  /api/jobs/:id/video` | the MP4 |
| `GET  /api/health` | cores, busy, queue |

Jobs are **serialised** — Remotion uses all cores, so parallel renders would
just fight each other. Extra submissions queue up.

## Limits

| | |
|---|---|
| code | 200,000 chars |
| duration | 1–60 s |
| fps | 10–60 |
| size | 320–1920 px per side (rounded to even) |
| job wall clock | 15 min |
| per-frame render | 30 s |

Jobs live in `.jobs/<id>/` and are swept after 12 hours.

## Security

Pasted code runs inside **headless Chromium**, not in Node, so it has no
filesystem or shell access. It can still make network requests and can stall a
render until the timeout fires.

**This is a local tool.** Do not put it on the public internet as-is; anyone
who reaches it can burn your CPU. For multi-user use, run each render in its own
container/VM with a hard CPU + wall-clock cap.

## Layout

```
PasteReel/
├─ server/server.mjs     express + render queue
├─ web/index.html        editor, preview, progress, download
├─ src/                  the template composition jobs are built from
│  ├─ index.ts           entry point (registerRoot)
│  ├─ Root.tsx           composition + calculateMetadata
│  └─ Video.tsx          replaced per job (fallback demo)
├─ examples/starter.tsx  content of "Load example"
└─ .jobs/                per-render scratch dirs (git-ignored)
```

## Troubleshooting

- **“no react/remotion import”** — the component must import from `remotion`
  or `react` at the top of the file.
- **“unbalanced braces”** — usually a missing `}` in JSX; braces inside strings
  and comments are ignored.
- **Render fails with a Chromium/headless error** — run once with
  `npx remotion browser ensure` (pulls Chrome Headless Shell).
- **First render is slow** — it bundles with webpack and boots a browser;
  later renders in the same server process reuse the warm cache.
