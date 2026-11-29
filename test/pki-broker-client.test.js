'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { PkiBrokerClient, PkiBrokerError } = require('../lib/pki-broker-client');

async function withMockHttpRequest(responder, run) {
  const originalRequest = http.request;
  http.request = (options) => {
    const request = new EventEmitter();
    request.setTimeout = () => request;
    request.destroy = (error) => {
      queueMicrotask(() => request.emit('error', error));
      return request;
    };
    request.end = (body) => {
      const responseSpec = responder({ options, body });
      const response = new EventEmitter();
      response.statusCode = responseSpec.statusCode || 200;
      queueMicrotask(() => {
        request.emit('response', response);
        queueMicrotask(() => {
          const payload = typeof responseSpec.body === 'string'
            ? responseSpec.body
            : JSON.stringify(responseSpec.body || {});
          if (payload) response.emit('data', Buffer.from(payload));
          response.emit('end');
        });
      });
    };
    return request;
  };
  try {
    await run();
  } finally {
    http.request = originalRequest;
  }
}

async function withUnixSocketServer(handler, run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pki-client-'));
  const socketPath = path.join(dir, 'broker.sock');
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, resolve);
  });
  try {
    await run(socketPath);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('health sends the portable broker contract through the configured socket', async () => {
  await withMockHttpRequest(({ options, body }) => {
    assert.equal(options.socketPath, '/test/pki-broker.sock');
    assert.equal(options.method, 'GET');
    assert.equal(options.path, '/v1/health');
    assert.equal(body, undefined);
    return { body: { status: 'ok' } };
  }, async () => {
    const result = await new PkiBrokerClient({ socketPath: '/test/pki-broker.sock' }).health();
    assert.deepEqual(result, { status: 'ok' });
  });
});

test('issueCertificate sends the portable contract and validates PEM fields', async () => {
  await withMockHttpRequest(({ options, body }) => {
    assert.equal(options.socketPath, '/test/pki-broker.sock');
    assert.equal(options.method, 'POST');
    assert.equal(options.path, '/v1/certificates');
    assert.equal(JSON.parse(body.toString()).pki_name, 'shelly-a-20261129');
    return {
      statusCode: 201,
      body: {
        request_id: 'req-1',
        pki_name: 'shelly-a-20261129',
        certificate_pem: '-----BEGIN CERTIFICATE-----\nX\n-----END CERTIFICATE-----',
        private_key_pem: '-----BEGIN PRIVATE KEY-----\nX\n-----END PRIVATE KEY-----',
        ca_certificate_pem: '-----BEGIN CERTIFICATE-----\nCA\n-----END CERTIFICATE-----',
        sha256_fingerprint: 'AA:BB',
        not_after: 'Nov 29 12:00:00 2027 GMT',
      },
    };
  }, async () => {
    const result = await new PkiBrokerClient({ socketPath: '/test/pki-broker.sock' }).issueCertificate({
      request_id: 'req-1', pki_name: 'shelly-a-20261129',
      dns_sans: ['shelly-a.home.arpa'], ip_sans: [], valid_days: 365,
    });
    assert.equal(result.sha256_fingerprint, 'AA:BB');
  });
});

test('portable broker errors are typed and preserve HTTP status', async () => {
  await withMockHttpRequest(({ options }) => {
    assert.equal(options.socketPath, '/test/pki-broker.sock');
    return { statusCode: 409, body: { error: 'pki_name already exists' } };
  }, async () => {
    await assert.rejects(
      new PkiBrokerClient({ socketPath: '/test/pki-broker.sock' }).issueCertificate({}),
      (error) => error instanceof PkiBrokerError && error.statusCode === 409,
    );
  });
});

test('health integrates with a real Unix-domain socket', {
  skip: process.platform === 'win32' ? 'Unix-domain socket integration is not supported on native Windows' : false,
}, async () => {
  await withUnixSocketServer((req, res) => {
    assert.equal(req.url, '/v1/health');
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ status: 'ok' }));
  }, async (socketPath) => {
    const result = await new PkiBrokerClient({ socketPath }).health();
    assert.deepEqual(result, { status: 'ok' });
  });
});
