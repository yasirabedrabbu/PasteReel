# GitHub Actions rendering

The workflow is `.github/workflows/render.yml`.

Run it from:

```text
GitHub → Actions → PasteReel Render → Run workflow
```

Inputs:

- width
- height
- fps
- duration

The workflow installs Node.js dependencies, starts the PasteReel renderer,
submits a render job, validates the MP4 with `ffprobe`, and uploads
`pastereel-output.mp4` as an artifact.

For production use, protect workflow dispatch permissions and avoid accepting
untrusted code in public repositories.
