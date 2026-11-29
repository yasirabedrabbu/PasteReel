// PasteReel smoke test: submit the starter component, poll to completion.
// Usage: node scripts/smoke.mjs [width] [height] [fps] [seconds]
const base = process.env.BASE || 'http://localhost:3200';
const [w = 1280, h = 720, fps = 30, secs = 4] = process.argv.slice(2).map(Number);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(pathname, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      return await fetch(base + pathname);
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(500);
    }
  }
}

const code = await (await get('/api/starter')).text();
console.log('starter', code.length, 'chars');
console.log('health', JSON.stringify(await (await get('/api/health')).json()));

const res = await fetch(base + '/api/render', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ code, width: w, height: h, fps, duration: secs }),
});
const job = await res.json();
console.log('submit', res.status, JSON.stringify(job));
if (!res.ok) process.exit(1);

let last = '';
for (let i = 0; i < 600; i++) {
  await sleep(1500);
  const s = await (await get(`/api/jobs/${job.id}`)).json();
  const line = `${s.state} ${s.progress ?? 0}%`;
  if (line !== last) {
    console.log(line);
    last = line;
  }
  if (s.state === 'done') {
    const bytes = s.bytes;
    console.log(`DONE ${job.id} ${(bytes / 1e6).toFixed(2)} MB`);
    process.exit(0);
  }
  if (s.state === 'failed') {
    console.log('FAILED', s.error);
    process.exit(2);
  }
}
console.log('TIMEOUT');
process.exit(3);
