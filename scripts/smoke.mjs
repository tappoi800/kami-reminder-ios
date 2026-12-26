import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const wrangler = resolve(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const common = ['--config', 'wrangler.local.jsonc'];
const logPath = resolve(root, '.wrangler', 'logs', 'smoke.log');
const environment = { ...process.env, WRANGLER_LOG_PATH: logPath };

const migration = spawnSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'DB', '--local', ...common], {
  cwd: root,
  env: environment,
  stdio: 'inherit',
});
if (migration.status !== 0) process.exit(migration.status ?? 1);

const server = spawn(process.execPath, [wrangler, 'dev', '--port', '8790', ...common], {
  cwd: root,
  env: environment,
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', (chunk) => process.stdout.write(chunk));
server.stderr.on('data', (chunk) => process.stderr.write(chunk));

async function waitFor(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch { /* Server is still starting. */ }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

try {
  const health = await waitFor('http://127.0.0.1:8790/api/health');
  const healthBody = await health.json();
  if (!healthBody.ok || healthBody.timeZone !== 'Asia/Tokyo') throw new Error('Health response was invalid');
  const home = await waitFor('http://127.0.0.1:8790/');
  if (!(await home.text()).includes('id="root"')) throw new Error('App shell was invalid');
  for (const path of ['/manifest.webmanifest', '/icons/icon-192.png']) {
    await waitFor(`http://127.0.0.1:8790${path}`);
  }
  const serviceWorker = await waitFor('http://127.0.0.1:8790/sw.js');
  const serviceWorkerText = await serviceWorker.text();
  if (!/kami-reminder-shell-[0-9a-f]{16}/.test(serviceWorkerText) || serviceWorkerText.includes('__CLIENT_BUILD_VERSION__')) {
    throw new Error('Service worker did not contain the generated client build version');
  }

  const firstInput = { content: 'Smoke reminder\ntemporary local data', scheduledAtText: '2日後15:10' };
  const create = await fetch('http://127.0.0.1:8790/api/reminders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `smoke-${Date.now()}` },
    body: JSON.stringify(firstInput),
  });
  if (create.status !== 201) throw new Error(`Create smoke request failed: ${create.status} ${await create.text()}`);
  const created = await create.json();
  const reminderUrl = `http://127.0.0.1:8790/api/reminders/${encodeURIComponent(created.reminder.id)}`;
  for (const input of [{ ...firstInput, scheduledAtText: '3日後15:10' }, firstInput]) {
    const update = await fetch(reminderUrl, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    if (!update.ok) throw new Error(`Update smoke request failed: ${update.status} ${await update.text()}`);
  }
  const complete = await fetch(`${reminderUrl}/complete`, { method: 'POST' });
  if (!complete.ok) throw new Error(`Complete smoke request failed: ${complete.status} ${await complete.text()}`);
  const duplicateComplete = await fetch(`${reminderUrl}/complete`, { method: 'POST' });
  if (duplicateComplete.status !== 404) throw new Error('Duplicate completion did not return 404');

  console.log('Smoke test passed: extended date-time input reached the Worker, D1 create/edit/regenerate/complete succeeded, and versioned PWA assets are available.');
} finally {
  server.kill('SIGTERM');
}
