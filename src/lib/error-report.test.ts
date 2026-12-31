import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanReport, cleanText, cleanUrl } from './error-report.ts';

const ID = '3611b3a8-042f-4d9c-8b8a-a2b9b890b5f5';

test('an error keeps its meaning and loses names, codes and ids', () => {
  assert.equal(
    cleanText(`duplicate key "${ID}" for მაგალითი წვენი 1 ლ, 4860001234567`),
    'duplicate key "…" for …, #',
  );
  assert.equal(cleanText('Minified React error #418'), 'Minified React error #418');
  assert.equal(cleanText('no user giorgi@example.com'), 'no user [mail]');
  assert.equal(
    cleanUrl(`https://app.inverse.ge/count/${ID}?q=abc#x`),
    'https://app.inverse.ge/count/[id]',
  );
});

test('only listed fields leave', () => {
  const out = cleanReport({
    event_id: 'e',
    level: 'error',
    user: { id: ID, email: 'a@b.ge' },
    extra: { quantity: 12 },
    tags: { company: 'secret' },
    breadcrumbs: [{ message: 'secret' }],
    server_name: 'secret',
    request: {
      url: `https://app.inverse.ge/count/${ID}?name=secret`,
      method: 'POST',
      headers: { Cookie: 'secret', 'User-Agent': 'iPhone' },
      data: 'secret',
      cookies: { a: 'secret' },
    } as never,
    contexts: { os: { name: 'iOS' }, state: { products: 'secret' } },
    exception: {
      values: [
        {
          type: 'TypeError',
          value: 'x is not a function',
          stacktrace: {
            frames: [
              {
                filename: 'a.js',
                lineno: 3,
                vars: { name: 'secret' },
                context_line: 'secret',
              } as never,
            ],
          },
        },
      ],
    },
  });
  const text = JSON.stringify(out);
  assert.ok(!text.includes('secret') && !text.includes(ID) && !text.includes('a@b.ge'));
  assert.ok(!('user' in out) && !('extra' in out) && !('breadcrumbs' in out));
  assert.equal(out.exception?.values?.[0].stacktrace?.frames?.[0].lineno, 3);
  assert.deepEqual(out.contexts, { os: { name: 'iOS' } });
});
