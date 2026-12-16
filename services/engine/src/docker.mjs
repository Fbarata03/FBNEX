// Thin wrapper around the docker CLI. Arguments are passed as an array (no shell), so names and
// paths from repositories are never interpreted as commands.
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

/** Runs docker and returns stdout (trimmed text, or a Buffer with { binary: true }); throws with stderr on failure. */
export async function docker(args, { timeout = 120000, binary = false, maxBuffer = 16 * 1024 * 1024 } = {}) {
  try {
    const { stdout } = await exec('docker', args, { timeout, maxBuffer, windowsHide: true, encoding: binary ? 'buffer' : 'utf8' });
    return binary ? stdout : stdout.trim();
  } catch (error) {
    throw new Error(`docker ${args[0]}: ${String(error.stderr || error.message).trim().slice(0, 500)}`);
  }
}

/** Runs docker, sending every output line to `onLine`; resolves with the exit code. */
export function dockerStream(args, onLine, { timeout = 30 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { windowsHide: true });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    let rest = '';
    const feed = (chunk) => {
      const text = rest + chunk.toString();
      const lines = text.split('\n');
      rest = lines.pop();
      lines.forEach(onLine);
    };
    child.stdout.on('data', feed);
    child.stderr.on('data', feed);
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => { clearTimeout(timer); if (rest) onLine(rest); resolve(code ?? 1); });
  });
}

/** Follows the logs of a container until it stops or `stop()` is called. */
export function followLogs(container, onLine) {
  const child = spawn('docker', ['logs', '--follow', '--tail', '0', container], { windowsHide: true });
  let rest = '';
  const feed = (chunk) => {
    const lines = (rest + chunk.toString()).split('\n');
    rest = lines.pop();
    lines.forEach(onLine);
  };
  child.stdout.on('data', feed);
  child.stderr.on('data', feed);
  child.on('error', () => {});
  return { stop: () => child.kill() };
}

export async function dockerAvailable() {
  try { await docker(['version', '--format', '{{.Server.Version}}'], { timeout: 15000 }); return true; } catch { return false; }
}
