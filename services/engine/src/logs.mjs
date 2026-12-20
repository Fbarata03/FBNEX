// Buffers log lines of one deployment and writes them to deployment_logs in batches.

const MAX_LINE = 4000;
const FLUSH_MS = 1000;
const BATCH = 200;
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const POSTGRES_URL = /\bpostgres(?:ql)?:\/\/[^\s"'<>]+/gi;

/** Removes colour codes and carriage-return progress noise; returns null for blank lines. */
export function cleanLine(raw) {
  const line = raw.split('\r').pop().replace(ANSI, '').trimEnd();
  return line ? line.slice(0, MAX_LINE) : null;
}

export function sanitizeSensitiveText(value) {
  return String(value).replace(POSTGRES_URL, 'postgres://[REDACTED]');
}

export function createLogWriter(sb, deploymentId, { limit = 20000 } = {}) {
  let buffer = [];
  let written = 0;
  let timer = null;
  let pending = Promise.resolve();

  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (!buffer.length) return pending;
    const rows = buffer;
    buffer = [];
    pending = pending.then(() => sb.insert('deployment_logs', rows)).catch((error) => {
      console.error(`[logs ${deploymentId.slice(0, 8)}] ${error.message}`);
    });
    return pending;
  };

  const write = (stream, raw) => {
    for (const part of String(raw).split('\n')) {
      const line = cleanLine(part);
      if (line === null) continue;
      if (written >= limit) return;
      written += 1;
      buffer.push({
        deployment_id: deploymentId,
        stream,
        line: written === limit ? 'Log limit reached; later lines are not stored.' : sanitizeSensitiveText(line),
      });
    }
    if (buffer.length >= BATCH) flush();
    else timer ??= setTimeout(flush, FLUSH_MS);
  };

  return { write, flush, system: (line) => write('system', line) };
}
