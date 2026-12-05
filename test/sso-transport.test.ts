import assert from 'node:assert/strict';
import dns from 'node:dns';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';

import { isDisallowedIp, safeFetch } from '@/lib/ssrf';
import {
  extractOidcIdentity,
  oidcDiscoveryUrl,
  oidcIssuer,
  parseOidcDiscovery,
} from '@/modules/identity/sso/sso.security';

test('OIDC requires explicit verified email and a stable subject unless trust is explicitly enabled', () => {
  const claims = { iss: 'https://idp.example.org', sub: 'stable', email: 'member@example.org' };
  for (const value of [undefined, false, 'true', 1, null])
    assert.throws(() => extractOidcIdentity({ ...claims, email_verified: value }));
  assert.equal(extractOidcIdentity({ ...claims, email_verified: true }).sub, 'stable');
  assert.equal(extractOidcIdentity(claims, true).email, claims.email);
  assert.throws(() => extractOidcIdentity({ ...claims, sub: '', email_verified: true }));
});

test('SSRF rejects metadata, CGNAT, benchmarking, documentation and IPv6 transition ranges', async () => {
  for (const address of [
    '10.0.0.1',
    '100.64.0.1',
    '169.254.169.254',
    '192.0.0.1',
    '192.0.2.1',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '::1',
    '::ffff:7f00:1',
    '64:ff9b::7f00:1',
    '2001:db8::1',
    '2001:0db8::1',
    '2001::1',
    '2002:7f00:1::',
  ]) {
    assert.equal(isDisallowedIp(address), true, address);
    await assert.rejects(safeFetch(`https://${address.includes(':') ? `[${address}]` : address}/`));
  }
  for (const address of ['8.8.8.8', '192.2.1.1', '198.51.99.1', '203.0.114.1'])
    assert.equal(isDisallowedIp(address), false, address);
  assert.equal(isDisallowedIp('2606:4700:4700::1111'), false);
});

test('safe fetch never follows redirects and caps the complete response body', async (t) => {
  let followed = false;
  const server = createServer((request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { location: '/private' });
      response.end();
      return;
    }
    if (request.url === '/large') {
      response.end('x'.repeat(1_048_577));
      return;
    }
    followed = true;
    response.end('private');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  await assert.rejects(safeFetch(base));
  assert.equal((await safeFetch(`${base}/redirect`, {}, { allowHttpInDev: true })).status, 302);
  assert.equal(followed, false);
  await assert.rejects(safeFetch(`${base}/large`, {}, { allowHttpInDev: true }), /size limit/);
});

test('connection-time DNS validation rejects a rebound hostname before connecting', async (t) => {
  let resolutions = 0;
  const mocked = t.mock.method(
    dns,
    'lookup',
    (
      _hostname: string,
      _options: unknown,
      callback: (
        error: Error | null,
        addresses: Array<{ address: string; family: number }>,
      ) => void,
    ) => {
      resolutions++;
      callback(null, [{ address: '127.0.0.1', family: 4 }]);
    },
  );
  syncBuiltinESMExports();
  try {
    await assert.rejects(safeFetch('https://rebound.example.org/'), /SSRF blocked/);
    assert.equal(resolutions, 1);
  } finally {
    mocked.mock.restore();
    syncBuiltinESMExports();
  }
});

test('OIDC accepts base or full discovery URLs and compares explicit issuer values exactly', () => {
  const issuer = 'https://idp.example.org/realm/';
  const full = 'https://idp.example.org/realm/.well-known/openid-configuration';
  assert.equal(oidcDiscoveryUrl(full), full);
  assert.equal(oidcDiscoveryUrl('https://idp.example.org/realm/'), full);
  assert.equal(oidcIssuer(full), 'https://idp.example.org/realm');
  const document = {
    issuer,
    authorization_endpoint: issuer + 'authorize',
    token_endpoint: issuer + 'token',
    jwks_uri: issuer + 'keys',
  };
  assert.equal(parseOidcDiscovery(document, issuer).issuer, issuer);
  assert.throws(() => parseOidcDiscovery(document, issuer.slice(0, -1)));
});
