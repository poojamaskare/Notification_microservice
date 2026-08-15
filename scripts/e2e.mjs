#!/usr/bin/env node
/**
 * End-to-end check against a running stack (`docker compose up --build`).
 *
 * Exercises the full asynchronous path and the failure modes that matter:
 *
 *   login → create user → user persisted → user.created published →
 *   consumed from JetStream → notification created → delivered → SENT
 *
 * plus: duplicate email → 409, invalid JWT → 401, unauthenticated → 401.
 *
 * Run with:  npm run test:e2e
 * Options:   API_URL, ADMIN_EMAIL, ADMIN_PASSWORD (default to the .env values)
 */

const API_URL = process.env.API_URL ?? 'http://localhost:4000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'Admin123!';
const TIMEOUT_MS = Number(process.env.E2E_TIMEOUT_MS ?? 90_000);

let passed = 0;
let failed = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function check(label, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function api(path, { method = 'GET', body, token, expectStatus } = {}) {
  const response = await fetch(`${API_URL}/api${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (expectStatus !== undefined && response.status !== expectStatus) {
    throw new Error(`${method} ${path} expected ${expectStatus}, got ${response.status}: ${JSON.stringify(payload)}`);
  }
  return { status: response.status, payload };
}

async function waitForGateway() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${API_URL}/api/system/health`);
      if (response.ok) return;
    } catch {
      /* still starting */
    }
    await sleep(2000);
  }
  throw new Error(`API Gateway never became healthy at ${API_URL}`);
}

/** Polls until the notification for this user reaches a terminal state. */
async function waitForNotification(userId, token) {
  const deadline = Date.now() + TIMEOUT_MS;
  let last = null;
  while (Date.now() < deadline) {
    const { payload } = await api(`/users/${userId}/notifications`, { token });
    last = payload?.data?.[0] ?? null;
    if (last && (last.status === 'SENT' || last.status === 'FAILED')) return last;
    await sleep(1500);
  }
  return last;
}

async function main() {
  console.log(`\nEnd-to-end test against ${API_URL}\n`);

  console.log('Waiting for the API Gateway…');
  await waitForGateway();

  console.log('\n1. Authentication');
  const login = await api('/auth/login', {
    method: 'POST',
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    expectStatus: 200,
  });
  const token = login.payload.data.accessToken;
  check('login returns a JWT', typeof token === 'string' && token.split('.').length === 3);
  check('login returns the authenticated user', login.payload.data.user?.email === ADMIN_EMAIL);

  const badLogin = await api('/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: 'wrong-password' } });
  check('wrong password is rejected with 401', badLogin.status === 401, `got ${badLogin.status}`);

  const noAuth = await api('/users');
  check('unauthenticated request is rejected with 401', noAuth.status === 401, `got ${noAuth.status}`);

  const badToken = await api('/users', { token: 'not.a.valid.jwt' });
  check('invalid JWT is rejected with 401', badToken.status === 401, `got ${badToken.status}`);

  console.log('\n2. User creation');
  const email = `e2e-${Date.now()}@example.com`;
  const created = await api('/users', {
    method: 'POST',
    body: { name: 'Pooja', email, password: 'Str0ngPassw0rd!' },
    token,
    expectStatus: 201,
  });
  const userId = created.payload.data.id;
  check('user is created and returned', !!userId);
  check('password is never echoed back', !('password' in created.payload.data) && !('passwordHash' in created.payload.data));

  const fetched = await api(`/users/${userId}`, { token, expectStatus: 200 });
  check('user is persisted and retrievable', fetched.payload.data.email === email);

  const duplicate = await api('/users', {
    method: 'POST',
    body: { name: 'Pooja', email, password: 'Str0ngPassw0rd!' },
    token,
  });
  check('duplicate email returns 409 CONFLICT', duplicate.status === 409, `got ${duplicate.status}`);
  check('duplicate error carries USER_ALREADY_EXISTS', duplicate.payload?.error?.code === 'USER_ALREADY_EXISTS');

  const invalid = await api('/users', { method: 'POST', body: { name: 'x', email: 'nope', password: '123' }, token });
  check('invalid payload returns 400 VALIDATION_ERROR', invalid.status === 400, `got ${invalid.status}`);

  console.log('\n3. Asynchronous notification delivery (via NATS JetStream)');
  const notification = await waitForNotification(userId, token);
  check('a notification was created from the user.created event', !!notification);
  if (notification) {
    check(`notification reached a terminal state (${notification.status})`, ['SENT', 'FAILED'].includes(notification.status));
    check('notification is a WELCOME notification for the new user', notification.type === 'WELCOME' && notification.userId === userId);
    check('at least one delivery attempt was recorded', notification.attemptCount >= 1);

    const detail = await api(`/notifications/${notification.id}`, { token, expectStatus: 200 });
    const attempts = detail.payload.data.attempts ?? [];
    check('attempt history is recorded', attempts.length === notification.attemptCount);
    check(
      'attempt count never exceeds the configured maximum',
      notification.attemptCount <= Number(process.env.NOTIFICATION_MAX_ATTEMPTS ?? 3),
    );
    if (notification.status === 'SENT') {
      check('the final attempt succeeded', attempts.at(-1)?.status === 'SUCCESS');
    } else {
      check('a failed notification records the last error', !!notification.lastError);
    }
  }

  console.log('\n4. Idempotency');
  const all = await api(`/users/${userId}/notifications`, { token, expectStatus: 200 });
  check('exactly one notification exists for this user (no duplicates)', all.payload.data.length === 1, `found ${all.payload.data.length}`);

  console.log('\n5. System status');
  const services = await api('/system/services', { token, expectStatus: 200 });
  const names = services.payload.data.map((component) => component.name);
  for (const expected of ['API Gateway', 'User Service', 'Notification Service', 'NATS', 'NATS JetStream', 'User Database', 'Notification Database']) {
    check(`${expected} is reported`, names.includes(expected));
  }
  const offline = services.payload.data.filter((component) => component.status === 'OFFLINE');
  check('no component is offline', offline.length === 0, offline.map((c) => c.name).join(', '));

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(`\nE2E run aborted: ${error.message}\n`);
  process.exit(1);
});
