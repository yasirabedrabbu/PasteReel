# API

All JSON endpoints use `Content-Type: application/json`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Renderer health |
| GET | `/api/starter` | Starter Remotion code |
| POST | `/api/render` | Queue a direct code render |
| GET | `/api/jobs/:id` | Render status |
| GET | `/api/jobs/:id/poster` | Poster JPEG |
| GET | `/api/jobs/:id/video` | MP4 stream |
| POST | `/api/projects` | Create project |
| PUT | `/api/projects/:id/code` | Update code |
| POST | `/api/projects/:id/render` | Render a project |
| GET | `/api/projects/:id/timeline` | Read timeline |
| PUT | `/api/projects/:id/timeline` | Save timeline |
| GET | `/api/projects/:id/assets` | List assets |
| GET | `/api/render-presets` | Output presets |

## Render request

```json
{
  "code": "export default function Video() {}",
  "width": 1920,
  "height": 1080,
  "fps": 30,
  "duration": 8
}
```

Render responses return an `id`. Poll `/api/jobs/:id` until `state` is
`done` or `failed`.
