const { spawn } = require('child_process');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const isWatch = process.argv.includes('--watch');

const launch = (label, scriptPath) => {
  const args = isWatch ? ['--watch', scriptPath] : [scriptPath];
  const child = spawn(process.execPath, args, {
    cwd: rootDir,
    stdio: ['inherit', 'pipe', 'pipe'],
    env: process.env
  });

  child.stdout.on('data', (data) => process.stdout.write(`[${label}] ${data}`));
  child.stderr.on('data', (data) => process.stderr.write(`[${label}] ${data}`));
  child.on('exit', (code) => {
    if (code !== null && code !== 0) {
      console.error(`[${label}] exited with code ${code}`);
    }
  });
  return child;
};

const backend = launch('BACKEND', path.join(rootDir, 'backend', 'server.js'));
const frontend = launch('FRONTEND', path.join(rootDir, 'frontend', 'server.js'));

const shutdown = () => {
  backend.kill();
  frontend.kill();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
