// Emails to customers through Resend: sent only with a key, in the shape Resend expects, never throwing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMailer, siteLiveEmail, deployFailedEmail } from '../src/email.mjs';

test('without a key nothing is sent', async () => {
  let called = false;
  const mailer = createMailer({ apiKey: '', fetchImpl: async () => { called = true; } });
  assert.equal(mailer.enabled, false);
  assert.equal(await mailer.send({ to: 'ana@test.dev', subject: 'x', text: 'x', html: 'x' }), false);
  assert.equal(called, false);
});

test('with a key the email goes to Resend from FBNEX', async () => {
  const calls = [];
  const mailer = createMailer({ apiKey: 're_test_123', fetchImpl: async (url, init) => { calls.push({ url, init }); return { ok: true }; } });
  assert.equal(await mailer.send({ to: 'ana@test.dev', subject: 'Olá', text: 't', html: '<p>h</p>' }), true);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer re_test_123');
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body.to, ['ana@test.dev']);
  assert.equal(body.from, 'FBNEX <avisos@fbnex.com>');
  assert.equal(body.subject, 'Olá');
});

test('a refused or failed email is logged and never throws', async () => {
  const errors = [];
  const log = { error: (m) => errors.push(m) };
  assert.equal(await createMailer({ apiKey: 're_x', log, fetchImpl: async () => ({ ok: false, status: 422 }) }).send({ to: 'a@b.pt', subject: 's' }), false);
  assert.equal(await createMailer({ apiKey: 're_x', log, fetchImpl: async () => { throw new Error('network down'); } }).send({ to: 'a@b.pt', subject: 's' }), false);
  assert.equal(errors.length, 2);
  assert.ok(!errors.join(' ').includes('re_x'), 'the key is never logged');
});

test('the emails are in Portuguese and escape what customers typed', () => {
  const live = siteLiveEmail({ name: 'Ana', site: '<b>loja</b>', url: 'https://loja.fbnex.com' });
  assert.match(live.subject, /está no ar/);
  assert.ok(live.html.includes('&lt;b&gt;loja&lt;/b&gt;') && !live.html.includes('<b>loja</b>'));
  assert.ok(live.text.includes('https://loja.fbnex.com'));
  assert.ok(live.html.includes('https://fbnex.com/apps/dashboard/#/support') && live.text.includes('#/support'), 'customers are sent to the Help page, not to an email address');
  const failed = deployFailedEmail({ name: '', site: 'api', reason: 'The build failed', deploymentId: 'dep-1', stillLive: true });
  assert.match(failed.subject, /falhou/);
  assert.ok(failed.html.includes('#/logs/dep-1') && failed.text.includes('A versão anterior continua no ar'));
});
