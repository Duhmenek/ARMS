import { spawn } from 'node:child_process';

const root = new URL('../', import.meta.url);
const apiPort = process.env.PORT || '3000';
let api;
let vite;
let ownsApi = false;
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  if (vite && vite.exitCode === null) vite.kill();
  if (ownsApi && api?.exitCode === null) api.kill();
  process.exitCode = code;
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

async function apiIsHealthy() {
  try { return (await fetch(`http://127.0.0.1:${apiPort}/api/health`)).ok; }
  catch { return false; }
}

async function waitForApi() {
  const deadline = Date.now() + 15000;
  while (!stopping && Date.now() < deadline) {
    if (await apiIsHealthy()) return;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`API server did not become healthy on port ${apiPort}`);
}

try {
  if (!(await apiIsHealthy())) {
    ownsApi = true;
    api = spawn(process.execPath, ['server/index.js'], {
      cwd: root,
      env: { ...process.env, PORT: apiPort },
      stdio: 'inherit',
    });
    api.on('error', error => { console.error('Could not start the API server:', error); stop(1); });
    api.on('exit', code => { if (!stopping) stop(code || 0); });
    await waitForApi();
  } else {
    console.log(`Reusing healthy ARMS API on port ${apiPort}`);
  }
  if (stopping) process.exit();
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
  });
  vite.on('error', error => { console.error('Could not start the Vite frontend:', error); stop(1); });
  vite.on('exit', code => { if (!stopping) stop(code || 0); });
} catch (error) {
  console.error(error.message);
  stop(1);
}
