#!/usr/bin/env node
/**
 * PasteReel — paste your video code, get an MP4.
 *
 * POST /api/render  { code, width, height, fps, duration }
 *   -> writes the code into a throwaway Remotion project, bundles it,
 *      renders a poster frame, renders the MP4.
 *
 * The pasted code runs inside a headless Chromium (browser context), so it
 * cannot touch this machine's filesystem. It CAN stall the render or fetch
 * from the network; renders are time-boxed and serialised. Do not expose this
 * server to the public internet without a real sandbox (container/VM per job).
 */
import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {renderMedia, renderStill, selectComposition} from '@remotion/renderer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JOBS = path.join(ROOT, '.jobs');
const DATA = path.join(ROOT, '.data');
const ASSETS = path.join(ROOT, '.assets');
const WEB = path.join(ROOT, 'web');
const PORT = Number(process.env.PORT || 3200);

const LIMITS = {
  code: 200_000,
  duration: [1, 60],
  fps: [10, 60],
  size: [320, 1920],
  jobTimeoutMs: 15 * 60 * 1000,
  frameTimeoutMs: 30_000,
};

fs.mkdirSync(JOBS, { recursive: true });
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(ASSETS, { recursive: true });

// Never die without a trace: log fatal errors to .jobs/crash.log
const CRASH_LOG = path.join(JOBS, 'crash.log');
const logFatal = (label, err) => {
  const text = `[${new Date().toISOString()}] ${label}\n${err?.stack || err}\n\n`;
  try {
    fs.appendFileSync(CRASH_LOG, text);
  } catch {
    /* ignore */
  }
  console.error(text);
};
process.on('uncaughtException', (err) => logFatal('uncaughtException', err));
process.on('unhandledRejection', (err) => logFatal('unhandledRejection', err));

// ---------------------------------------------------------------- helpers
const rid = () => crypto.randomBytes(6).toString('hex');
const even = (n) => Math.max(2, Math.round(Number(n) / 2) * 2);
const clampNum = (v, [lo, hi], fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** Strip markdown fences and common copy-paste noise. */
function cleanCode(raw) {
  let code = String(raw ?? '').replace(/^\uFEFF/, '');
  const fence = code.match(/```[a-zA-Z]*\s*\n([\s\S]*?)```/);
  if (fence) code = fence[1];
  return code.trim();
}

/** Friendly, specific validation before we spend 30s bundling. */
function checkCode(code) {
  if (!code) return 'paste some code first';
  if (code.length > LIMITS.code) return `code is too long (${code.length} chars, max ${LIMITS.code})`;
  if (!/export\s+default/.test(code)) {
    return 'the file must export a default React component — add `export default function Video() { ... }`';
  }
  if (!/from\s+['"]react['"]/.test(code) && !/from\s+['"]remotion['"]/.test(code)) {
    return 'no react/remotion import — start with `import {AbsoluteFill, useCurrentFrame} from "remotion";`';
  }
  // count braces outside strings/comments so JSX text and copy don't trip it
  const bare = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/`(?:\\[\s\S]|[^`\\])*`/g, '``')
    .replace(/'(?:\\[\s\S]|[^'\\\n])*'/g, "''")
    .replace(/"(?:\\[\s\S]|[^"\\\n])*"/g, '""');
  const opens = (bare.match(/{/g) || []).length;
  const closes = (bare.match(/}/g) || []).length;
  if (opens !== closes) return `unbalanced braces (${opens} "{" vs ${closes} "}") — check for a missing }`;
  return null;
}

async function prepareJob(id, code) {
  const dir = path.join(JOBS, id);
  await fsp.mkdir(path.join(dir, 'src'), { recursive: true });
  await fsp.mkdir(path.join(dir, 'public'), { recursive: true });
  await fsp.copyFile(path.join(ROOT, 'src', 'index.ts'), path.join(dir, 'src', 'index.ts'));
  await fsp.copyFile(path.join(ROOT, 'src', 'Root.tsx'), path.join(dir, 'src', 'Root.tsx'));
  await fsp.writeFile(path.join(dir, 'src', 'Video.tsx'), code);
  return dir;
}

async function cleanupOldJobs() {
  const cutoff = Date.now() - 12 * 3600 * 1000;
  for (const name of await fsp.readdir(JOBS).catch(() => [])) {
    const d = path.join(JOBS, name);
    try {
      const st = await fsp.stat(d);
      if (st.isDirectory() && st.mtimeMs < cutoff) await fsp.rm(d, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

// ---------------------------------------------------------------- job model
const jobs = new Map();
const projects = new Map();
const queue = [];
let busy = false;

function projectFile(id) { return path.join(DATA, `${id}.json`); }
function saveProject(project) {
  fs.writeFileSync(projectFile(project.id), JSON.stringify(project, null, 2));
}
function loadProjects() {
  for (const file of fs.readdirSync(DATA).filter((x) => x.endsWith('.json'))) {
    try {
      const project = JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'));
      projects.set(project.id, project);
    } catch { /* ignore damaged project files */ }
  }
}
loadProjects();

const patch = (id, p) => {
  const j = jobs.get(id) || { id, createdAt: Date.now() };
  Object.assign(j, p, { updatedAt: Date.now() });
  jobs.set(id, j);
};

const agentToken = process.env.PASTEREEL_TOKEN;
function requireAgent(req, res, next) {
  if (!agentToken || req.path === '/api/health') return next();
  const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (supplied !== agentToken) return res.status(401).json({error: 'PasteReel agent token required'});
  next();
}

async function runNext() {
  if (busy) return;
  const job = queue.shift();
  if (!job) return;
  busy = true;
  try {
    await render(job.id);
  } catch (e) {
    patch(job.id, { state: 'failed', error: String(e?.message || e).slice(0, 2000) });
  } finally {
    busy = false;
    runNext();
  }
}

async function render(id) {
  const job = jobs.get(id);
  const dir = job.dir;
  const entryPoint = path.join(dir, 'src', 'index.ts');
  const publicDir = path.join(dir, 'public');
  const poster = path.join(dir, 'poster.jpg');
  const video = path.join(dir, 'video.mp4');
  const props = job.props;

  patch(id, { state: 'compiling', progress: 0, startedAt: Date.now() });

  const serveUrl = await bundle({
    entryPoint,
    publicDir,
    // Remotion reports bundle progress as 0–100 in v4, 0–1 in older builds.
    onProgress: (p) => {
      const pct = p <= 1 ? p : p / 100;
      patch(id, { progress: Math.min(8, Math.round(pct * 8)) });
    },
  });

  const composition = await selectComposition({
    serveUrl,
    id: 'PasteReel',
    inputProps: props,
    timeoutInMilliseconds: 60_000,
  });
  patch(id, { composition: { width: composition.width, height: composition.height, fps: composition.fps, durationInFrames: composition.durationInFrames } });

  patch(id, { state: 'preview', progress: 10 });
  const frame = Math.max(0, Math.floor(composition.durationInFrames * 0.35));
  await renderStill({ composition, serveUrl, output: poster, frame, inputProps: props, imageFormat: 'jpeg', jpegQuality: 82 });
  patch(id, { poster: true, progress: 14 });

  patch(id, { state: 'rendering', progress: 15 });
  await renderMedia({
    composition,
    serveUrl,
    codec: 'h264',
    outputLocation: video,
    inputProps: props,
    concurrency: Math.max(1, os.cpus().length - 1),
    timeoutInMilliseconds: LIMITS.frameTimeoutMs,
    onProgress: ({ progress }) => patch(id, { progress: 15 + Math.round(progress * 84) }),
  });

  if (!fs.existsSync(video)) throw new Error('render finished but no MP4 was produced');
  patch(id, { state: 'done', progress: 100, video: true, bytes: fs.statSync(video).size, finishedAt: Date.now() });
}

// ---------------------------------------------------------------- http
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(WEB));
app.get('/', (_req, res) => res.sendFile(path.join(WEB, 'landing.html')));
app.get('/app', (_req, res) => res.sendFile(path.join(WEB, 'index.html')));
app.get('/about', (_req, res) => res.sendFile(path.join(WEB, 'about.html')));
app.get('/faq', (_req, res) => res.sendFile(path.join(WEB, 'faq.html')));
app.use('/api/projects', requireAgent);
app.use('/api/render', requireAgent);

const oauthStates = new Map();
const connections = new Map();
const OAUTH = {
  claude: {
    clientId: process.env.CLAUDE_CLIENT_ID,
    authorization: process.env.CLAUDE_AUTHORIZATION_URL,
    token: process.env.CLAUDE_TOKEN_URL,
    scope: process.env.CLAUDE_OAUTH_SCOPE || 'openid profile',
  },
  openai: {
    clientId: process.env.OPENAI_CLIENT_ID,
    authorization: process.env.OPENAI_AUTHORIZATION_URL,
    token: process.env.OPENAI_TOKEN_URL,
    scope: process.env.OPENAI_OAUTH_SCOPE || 'openid profile',
  },
};

app.get('/api/auth/:provider/start', (req, res) => {
  const provider = OAUTH[req.params.provider];
  if (!provider) return res.status(404).send('Unknown AI provider');
  if (!provider.clientId || !provider.authorization || !provider.token) {
    return res.status(503).send('This AI provider is not configured by the PasteReel owner yet.');
  }
  const state = crypto.randomBytes(24).toString('hex');
  oauthStates.set(state, {provider: req.params.provider, createdAt: Date.now()});
  const redirect = `${process.env.PASTEREEL_PUBLIC_URL || `http://localhost:${PORT}`}/api/auth/${req.params.provider}/callback`;
  const url = new URL(provider.authorization);
  url.searchParams.set('client_id', provider.clientId);
  url.searchParams.set('redirect_uri', redirect);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', provider.scope);
  url.searchParams.set('state', state);
  res.redirect(url.toString());
});

app.get('/api/auth/:provider/callback', async (req, res) => {
  const session = oauthStates.get(req.query.state);
  oauthStates.delete(req.query.state);
  const provider = OAUTH[req.params.provider];
  if (!session || session.provider !== req.params.provider) return res.status(400).send('Invalid or expired sign-in session.');
  if (req.query.error) return res.status(400).send(`Sign-in cancelled: ${req.query.error}`);
  try {
    const redirect = `${process.env.PASTEREEL_PUBLIC_URL || `http://localhost:${PORT}`}/api/auth/${req.params.provider}/callback`;
    const tokenResponse = await fetch(provider.token, {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({
      grant_type: 'authorization_code', code: req.query.code, client_id: provider.clientId, client_secret: process.env[`${req.params.provider.toUpperCase()}_CLIENT_SECRET`], redirect_uri: redirect,
    })});
    const tokens = await tokenResponse.json();
    if (!tokenResponse.ok) throw new Error(tokens.error_description || 'Token exchange failed');
    const connectionId = crypto.randomUUID();
    connections.set(connectionId, {provider: req.params.provider, tokens, connectedAt: Date.now()});
    res.redirect(`/?connected=${req.params.provider}`);
  } catch (error) {
    res.status(502).send(`Could not connect ${req.params.provider}: ${error.message}`);
  }
});

const AI_SYSTEM = `You write Remotion video components. Return only valid TSX code, no markdown fences.
The file must import from remotion and export default function Video().
Use only React and Remotion APIs, no filesystem, network, or external assets.
The component receives no props; use useCurrentFrame() and useVideoConfig().
Keep the result self-contained, polished, and renderable.`;

const LOCAL_AI = `import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';

export default function Video() {
  const frame = useCurrentFrame();
  const {fps, durationInFrames} = useVideoConfig();
  const intro = spring({frame, fps, config: {damping: 18, stiffness: 90}});
  const fade = interpolate(frame, [durationInFrames - 24, durationInFrames - 1], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return (
    <AbsoluteFill style={{background: '#0A0D0C', color: '#F4F7F5', fontFamily: 'Inter, system-ui, sans-serif', justifyContent: 'center', padding: 100}}>
      <div style={{fontSize: 28, letterSpacing: 5, color: '#5DF2BE', opacity: intro}}>AI GENERATED</div>
      <div style={{fontSize: 112, fontWeight: 800, lineHeight: 1.02, marginTop: 22, transform: \`translateY(\${(1 - intro) * 35}px)\`, opacity: intro * fade}}>Your idea<br/>in motion.</div>
      <div style={{marginTop: 38, fontSize: 24, color: '#9AA9A4', opacity: intro * fade}}>PasteReel · Remotion</div>
    </AbsoluteFill>
  );
}`;

app.post('/api/ai/generate', async (req, res) => {
  const prompt = String(req.body?.prompt || '').trim();
  if (!prompt) return res.status(400).json({error: 'Describe the video you want first.'});
  if (prompt.length > 4000) return res.status(400).json({error: 'Prompt is too long (max 4000 characters).'});

  const key = process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY;
  if (!key) return res.json({code: LOCAL_AI, source: 'local', message: 'AI key not configured — loaded a polished local starter.'});

  try {
    const openRouter = Boolean(process.env.OPENROUTER_API_KEY);
    const endpoint = process.env.OPENROUTER_BASE_URL || process.env.OPENAI_BASE_URL ||
      (openRouter ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions');
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${key}`,
        ...(openRouter ? {'HTTP-Referer': process.env.PASTEREEL_PUBLIC_URL || 'http://localhost:3200', 'X-Title': 'PasteReel'} : {}),
      },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL || process.env.OPENAI_MODEL || 'openai/gpt-4o-mini',
        temperature: 0.7,
        messages: [{role: 'system', content: AI_SYSTEM}, {role: 'user', content: prompt}],
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || `AI request failed (${response.status})`);
    const code = String(data?.choices?.[0]?.message?.content || '').replace(/^```(?:tsx|typescript|jsx)?\s*/i, '').replace(/\s*```$/i, '').trim();
    if (!code) throw new Error('AI returned empty code');
    res.json({code, source: 'ai'});
  } catch (error) {
    res.status(502).json({error: error.message});
  }
});

app.get('/api/starter', (_req, res) => {
  res.type('text/plain; charset=utf-8').send(fs.readFileSync(path.join(ROOT, 'examples', 'starter.tsx'), 'utf8'));
});

// Legacy-friendly agent API. Claude/GPT integrations can use these without
// knowing anything about the browser UI.
app.post('/api/projects', async (req, res) => {
  const code = cleanCode(req.body?.code || '');
  const problem = checkCode(code);
  if (problem) return res.status(400).json({error: problem});
  const id = rid();
  projects.set(id, {id, name: String(req.body?.name || `Project ${id}`), code, timeline: [], assets: [], versions: [], createdAt: Date.now(), updatedAt: Date.now()});
  saveProject(projects.get(id));
  res.status(201).json({id, name: projects.get(id).name});
});

app.get('/api/projects/:id', (req, res) => {
  const project = projects.get(req.params.id);
  if (!project) return res.status(404).json({error: 'unknown project'});
  res.json({...project, codeLength: project.code.length, code: undefined});
});

app.put('/api/projects/:id/code', (req, res) => {
  const project = projects.get(req.params.id);
  if (!project) return res.status(404).json({error: 'unknown project'});
  const code = cleanCode(req.body?.code || '');
  const problem = checkCode(code);
  if (problem) return res.status(400).json({error: problem});
  project.code = code;
  project.versions ||= [];
  project.versions.push({id: rid(), code: project.code, createdAt: project.updatedAt, label: String(req.body?.label || 'Saved version')});
  project.versions = project.versions.slice(-30);
  project.updatedAt = Date.now();
  saveProject(project);
  res.json({id: project.id, codeLength: code.length, updatedAt: project.updatedAt});
});

app.get('/api/projects/:id/versions', (req, res) => {
  const project = projects.get(req.params.id);
  if (!project) return res.status(404).json({error: 'unknown project'});
  res.json((project.versions || []).map(({id, label, createdAt, code}) => ({id, label, createdAt, codeLength: code.length})));
});

app.get('/api/projects/:id/timeline', (req, res) => {
  const project = projects.get(req.params.id);
  if (!project) return res.status(404).json({error: 'unknown project'});
  res.json({projectId: project.id, timeline: project.timeline || []});
});

app.put('/api/projects/:id/timeline', (req, res) => {
  const project = projects.get(req.params.id);
  if (!project) return res.status(404).json({error: 'unknown project'});
  if (!Array.isArray(req.body?.timeline)) return res.status(400).json({error: 'timeline must be an array'});
  project.timeline = req.body.timeline.map((scene, index) => ({
    id: String(scene.id || `scene-${index + 1}`),
    name: String(scene.name || `Scene ${index + 1}`),
    start: Number(scene.start || 0),
    duration: Math.max(0.1, Number(scene.duration || 1)),
    type: String(scene.type || 'composition'),
  }));
  project.updatedAt = Date.now();
  saveProject(project);
  res.json({projectId: project.id, timeline: project.timeline});
});

app.get('/api/projects/:id/assets', (req, res) => {
  const project = projects.get(req.params.id);
  if (!project) return res.status(404).json({error: 'unknown project'});
  res.json(project.assets || []);
});

app.post('/api/projects/:id/assets', express.raw({type: ['application/octet-stream', 'image/*', 'audio/*', 'video/*'], limit: '250mb'}), async (req, res) => {
  const project = projects.get(req.params.id);
  if (!project) return res.status(404).json({error: 'unknown project'});
  const filename = path.basename(String(req.query.filename || `asset-${rid()}`)).replace(/[^\w.-]/g, '_');
  if (!req.body?.length) return res.status(400).json({error: 'empty asset'});
  const assetId = rid();
  const file = `${assetId}-${filename}`;
  await fsp.writeFile(path.join(ASSETS, file), req.body);
  const asset = {id: assetId, filename, bytes: req.body.length, url: `/api/assets/${file}`, createdAt: Date.now()};
  project.assets ||= [];
  project.assets.push(asset);
  project.updatedAt = Date.now();
  saveProject(project);
  res.status(201).json(asset);
});

app.get('/api/assets/:file', (req, res) => {
  const file = path.basename(req.params.file);
  const full = path.join(ASSETS, file);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full);
});

app.post('/api/projects/:id/versions/:versionId/restore', (req, res) => {
  const project = projects.get(req.params.id);
  const version = project?.versions?.find((item) => item.id === req.params.versionId);
  if (!project || !version) return res.status(404).json({error: 'unknown project or version'});
  project.code = version.code;
  project.updatedAt = Date.now();
  saveProject(project);
  res.json({id: project.id, restored: version.id, codeLength: project.code.length});
});

app.get('/api/render-presets', (_req, res) => res.json({
  youtube: {name: 'YouTube 1080p', width: 1920, height: 1080, fps: 30},
  shorts: {name: 'Shorts / TikTok', width: 1080, height: 1920, fps: 30},
  square: {name: 'Square Social', width: 1080, height: 1080, fps: 30},
  cinema: {name: 'Cinema 4K', width: 3840, height: 2160, fps: 24},
}));

app.post('/api/projects/:id/render', async (req, res) => {
  const project = projects.get(req.params.id);
  if (!project) return res.status(404).json({error: 'unknown project'});
  const width = even(clampNum(req.body?.width, LIMITS.size, 1920));
  const height = even(clampNum(req.body?.height, LIMITS.size, 1080));
  const fps = Math.round(clampNum(req.body?.fps, LIMITS.fps, 30));
  const seconds = clampNum(req.body?.duration, LIMITS.duration, 8);
  const id = rid();
  const durationInFrames = Math.max(1, Math.round(seconds * fps));
  try {
    const dir = await prepareJob(id, project.code);
    jobs.set(id, {id, projectId: project.id, dir, state: 'queued', progress: 0, createdAt: Date.now(), props: {width, height, fps, durationInFrames}, queuePosition: queue.length});
    queue.push({id});
    runNext();
    res.status(202).json({jobId: id, projectId: project.id, state: 'queued', width, height, fps, durationInFrames});
  } catch (error) {
    res.status(500).json({error: error.message});
  }
});

app.post('/api/render', async (req, res) => {
  const code = cleanCode(req.body?.code);
  const problem = checkCode(code);
  if (problem) return res.status(400).json({ error: problem });

  const width = even(clampNum(req.body?.width, LIMITS.size, 1920));
  const height = even(clampNum(req.body?.height, LIMITS.size, 1080));
  const fps = Math.round(clampNum(req.body?.fps, LIMITS.fps, 30));
  const seconds = clampNum(req.body?.duration, LIMITS.duration, 8);
  const durationInFrames = Math.max(1, Math.round(seconds * fps));

  const id = rid();
  try {
    const dir = await prepareJob(id, code);
    jobs.set(id, {
      id,
      dir,
      state: 'queued',
      progress: 0,
      createdAt: Date.now(),
      props: { width, height, fps, durationInFrames },
      queuePosition: queue.length,
    });
    queue.push({ id });
    runNext();
    res.json({ id, width, height, fps, durationInFrames, queuePosition: queue.length });
  } catch (e) {
    res.status(500).json({ error: String(e?.message || e) });
  }
});

app.get('/api/jobs/:id', (req, res) => {
  const j = jobs.get(req.params.id);
  if (!j) return res.status(404).json({ error: 'unknown job' });
  const { dir, ...safe } = j;
  res.json({ ...safe, busy, queue: queue.length });
});

app.get('/api/jobs/:id/poster', (req, res) => {
  const j = jobs.get(req.params.id);
  if (!j?.poster) return res.status(404).end();
  res.sendFile(path.join(j.dir, 'poster.jpg'), { headers: { 'cache-control': 'no-store' } });
});

app.get('/api/jobs/:id/video', (req, res) => {
  const j = jobs.get(req.params.id);
  if (!j?.video) return res.status(404).end();
  res.setHeader('content-type', 'video/mp4');
  fs.createReadStream(path.join(j.dir, 'video.mp4')).pipe(res);
});

app.get('/api/health', (_req, res) => res.json({ ok: true, busy, queue: queue.length, cores: os.cpus().length }));

// hard ceiling per job
setInterval(() => {
  for (const j of jobs.values()) {
    if (['queued', 'compiling', 'preview', 'rendering'].includes(j.state) && Date.now() - (j.startedAt || j.createdAt) > LIMITS.jobTimeoutMs) {
      patch(j.id, { state: 'failed', error: 'job exceeded 15 minutes and was abandoned' });
    }
  }
}, 30_000);

await cleanupOldJobs();
app.listen(PORT, () => {
  console.log(`\n  PasteReel — paste your video code, get an MP4.`);
  console.log(`  http://localhost:${PORT}\n`);
  console.log(`  jobs   ${JOBS}`);
  console.log(`  cores  ${os.cpus().length}\n`);
});
