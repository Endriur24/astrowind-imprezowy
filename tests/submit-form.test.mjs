// Wymaga Node >= 22.18 (import .ts i registerHooks). Uruchom: npm test
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:email') {
      return {
        url: 'data:text/javascript,export class EmailMessage{constructor(f,t,raw){this.raw=raw}}',
        shortCircuit: true,
      };
    }
    if (specifier.startsWith('~/')) {
      return next(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
    }
    return next(specifier, context);
  },
});
globalThis.fetch = async () => Response.json({ success: true });
for (const method of ['log', 'warn', 'error']) console[method] = () => {};

const { POST } = await import('../src/pages/api/submit-form.ts');

const submit = async ({ email = 'jan@example.com', formName = 'test', dbFails = false, mailFails = false } = {}) => {
  const body = new FormData();
  body.set('cf-turnstile-response', 'token');
  body.set('form_name', formName);
  body.set('Email', email);
  const sent = [];
  const run = async () => {
    if (dbFails) throw new Error('D1 down');
    return { success: true };
  };
  const env = {
    TURNSTILE_SECRET_KEY: 'x',
    DB: { prepare: () => ({ bind: () => ({ run }) }) },
    SEND_EMAIL: {
      send: async (message) => {
        if (mailFails) throw new Error('mail down');
        sent.push(message.raw);
      },
    },
  };
  const request = new Request('https://example.com/api/submit-form', { method: 'POST', body });
  const response = await POST({ request, locals: { runtime: { env } } });
  return { status: response.status, result: await response.json(), headers: sent[0]?.split('\r\n\r\n')[0] };
};

test('mail ma Reply-To klienta', async () => {
  const { status, headers } = await submit();
  assert.equal(status, 200);
  assert.match(headers, /^Reply-To: jan@example\.com$/m);
});

test('awaria bazy nie blokuje maila', async () => {
  const { status, headers } = await submit({ dbFails: true });
  assert.equal(status, 200);
  assert.ok(headers);
});

test('awaria maila daje klientowi błąd z telefonem', async () => {
  const { status, result } = await submit({ mailFails: true });
  assert.equal(status, 500);
  assert.equal(result.success, false);
  assert.match(result.message, /\+48/);
});

test('dane z formularza nie dodają nagłówków', async () => {
  const { headers } = await submit({ email: 'a@b.pl\r\nBcc: x@y.pl', formName: 'test\r\nBcc: x@y.pl' });
  assert.doesNotMatch(headers, /^Bcc:/m);
  assert.doesNotMatch(headers, /^Reply-To:/m);
});
