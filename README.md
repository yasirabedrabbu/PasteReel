# PasteReel

**Paste your video code. Get an MP4.**

PasteReel is a Remotion video workspace with a browser editor, AI agent
connection, project timeline, asset library, and GitHub Actions rendering.

## Quick start

```bash
npm ci
npm run doctor
npm start
```

Open `http://localhost:3200`.

## Website

| Route | Purpose |
|---|---|
| `/` | Product landing page |
| `/app` | Video studio |
| `/about` | About page |
| `/faq` | Frequently asked questions |

## Commands

```bash
npm run health
npm run presets
npm run smoke
npm run doctor
npm run linecheck
npm run typecheck
```

## Documentation

- [Setup](docs/SETUP.md)
- [API](docs/API.md)
- [AI connections](docs/AI-CONNECT.md)
- [GitHub rendering](docs/GITHUB-ACTIONS.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)
- [Changelog](CHANGELOG.md)

## Agent tools

Claude Desktop, Cursor, or another MCP client can use:

```text
create_project
update_video_code
render_video
render_status
```

The REST API supports the same workflow:

```text
POST /api/projects
PUT  /api/projects/:id/code
POST /api/projects/:id/render
GET  /api/jobs/:id
GET  /api/jobs/:id/video
```

See [AI-CONNECT.md](docs/AI-CONNECT.md) for the MCP configuration.

## Render presets

- YouTube 1080p
- Shorts / TikTok
- Square Social
- Cinema 4K

GitHub Actions is available at `.github/workflows/render.yml`.

## Security

Pasted code is untrusted. Keep the local renderer private. Set
`PASTEREEL_TOKEN` for agent routes. Use isolated containers for public
multi-user deployment. Never commit `.env`, provider tokens, or user media.
