// The warnings that catch problems before a customer does (apps/dashboard/src/health.js).
// Run: node --test tests/dashboard/health.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceAlerts, autoUpdateState, explainLogs } from '../../apps/dashboard/src/health.js';

const web = { id: 's1', kind: 'web', repository: 'acme/shop' };
const live = { status: 'live', commit_sha: 'abc1234def', created_at: '2026-12-22T10:00:00Z' };
const ids = (alerts) => alerts.map((a) => a.id);

test('a variable saved after the last publish asks to publish again', () => {
  const alerts = serviceAlerts({ service: web, deployments: [live], variables: [{ updated_at: '2026-12-23T09:00:00Z', managed: false }], autoUpdates: 'on' });
  assert.deepEqual(ids(alerts), ['variables']);
  assert.equal(alerts[0].action, 'deploy');
});

test('variables older than the last publish, or managed ones, raise nothing', () => {
  assert.deepEqual(serviceAlerts({ service: web, deployments: [live], variables: [{ updated_at: '2026-12-21T09:00:00Z' }], autoUpdates: 'on' }), []);
  assert.deepEqual(serviceAlerts({ service: web, deployments: [live], variables: [{ updated_at: '2026-12-23T09:00:00Z', managed: true }], autoUpdates: 'on' }), []);
});

test('nothing is asked while a publish is already running', () => {
  const queued = { status: 'queued', created_at: '2026-12-22T09:00:00Z' };
  assert.deepEqual(serviceAlerts({ service: web, deployments: [queued, live], variables: [{ updated_at: '2026-12-23T09:00:00Z' }], githubHead: 'fff0000', autoUpdates: 'on' }), []);
});

test('newer code on GitHub than the live commit is reported; the same commit is not', () => {
  assert.deepEqual(ids(serviceAlerts({ service: web, deployments: [live], githubHead: 'fff0000aaa', autoUpdates: 'on' })), ['code']);
  assert.deepEqual(serviceAlerts({ service: web, deployments: [live], githubHead: 'ABC1234DEF0000', autoUpdates: 'on' }), []);
});

test('automatic updates that are off are reported, with the right action', () => {
  assert.equal(serviceAlerts({ service: web, deployments: [live], autoUpdates: 'connectable' })[0].action, 'auto-updates');
  assert.equal(serviceAlerts({ service: web, deployments: [live], autoUpdates: 'off' })[0].action, 'settings');
  assert.deepEqual(serviceAlerts({ service: web, deployments: [live], autoUpdates: 'unknown' }), []);
  assert.deepEqual(serviceAlerts({ service: { ...web, repository: null }, deployments: [live], autoUpdates: 'off' }), []);
});

test('databases never get these warnings', () => {
  assert.deepEqual(serviceAlerts({ service: { id: 'd', kind: 'postgres' }, deployments: [live], variables: [{ updated_at: '2030-01-01' }], autoUpdates: 'off' }), []);
});

test('the automatic update state follows the repositories the GitHub App sees', () => {
  assert.equal(autoUpdateState(web, [{ full_name: 'Acme/Shop', selected: true }]), 'on');
  assert.equal(autoUpdateState(web, [{ full_name: 'acme/shop', selected: false }]), 'connectable');
  assert.equal(autoUpdateState(web, [{ full_name: 'acme/other', selected: true }]), 'off');
  assert.equal(autoUpdateState(web, null), 'unknown');
});

test('known log errors are explained with their fix', () => {
  const lines = [
    'Server listening on port 10000',
    "ValidationError: The 'X-Forwarded-For' header is set but the Express 'trust proxy' setting is false. code: 'ERR_ERL_UNEXPECTED_X_FORWARDED_FOR'",
    'Error: connect ECONNREFUSED 127.0.0.1:5432',
    'StripeSignatureVerificationError: No signatures found matching the expected signature for payload',
    'Error: CORS: origem não permitida',
  ];
  assert.deepEqual(explainLogs(lines.map((line) => ({ line }))).map((h) => h.id), ['trust-proxy', 'localhost-db', 'stripe-webhook', 'cors']);
});

test('ordinary logs raise no hint, and a hint appears once', () => {
  assert.deepEqual(explainLogs(['GET / 200 3ms', 'Server listening on 0.0.0.0:3000', 'Connected to database']), []);
  assert.equal(explainLogs(['Error: getaddrinfo ENOTFOUND db.example', 'Error: getaddrinfo ENOTFOUND db.example']).length, 1);
  assert.deepEqual(explainLogs(['Server running at http://localhost:3000']).map((h) => h.id), ['localhost-listen']);
});
