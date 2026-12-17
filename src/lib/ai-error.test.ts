import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aiUnavailable } from './ai-error.ts';

test('a rejected key: plain words on the screen, the cause in the log', (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const e = Object.assign(new Error('401 {"type":"error","message":"invalid x-api-key"}'), {
    status: 401,
  });
  assert.equal(
    aiUnavailable('check', e, false),
    'Inverse შემოწმება დროებით მიუწვდომელია. მიმართეთ მენეჯერს.',
  );
  assert.equal(
    aiUnavailable('check', e, true),
    'Inverse შემოწმება დროებით მიუწვდომელია. სცადეთ მოგვიანებით.',
  );
  assert.equal(log.mock.callCount(), 2);
  assert.match(String(log.mock.calls[0].arguments[0]), /check failed \(401\).*invalid x-api-key/);
});
