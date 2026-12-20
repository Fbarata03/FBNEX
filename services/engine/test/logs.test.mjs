import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLogWriter, sanitizeSensitiveText } from '../src/logs.mjs';

test('PostgreSQL connection URLs are redacted from stored logs and deployment errors', async () => {
  const rows = [];
  const writer = createLogWriter({ insert: async (_table, batch) => rows.push(...batch) }, 'deployment-1');
  const connectionString = 'postgresql://alice:very-secret@db.example.net:5432/app?sslmode=require';
  writer.write('runtime', `DATABASE_URL=${connectionString}`);
  await writer.flush();

  assert.equal(rows[0].line, 'DATABASE_URL=postgres://[REDACTED]');
  assert.equal(sanitizeSensitiveText(`failed to connect ${connectionString}`), 'failed to connect postgres://[REDACTED]');
  assert.ok(!JSON.stringify(rows).includes('very-secret'));
});
