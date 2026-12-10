import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TEST_PORT = 4199;
const BASE = `http://127.0.0.1:${TEST_PORT}`;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartroute-test-'));
const tempDb = path.join(tempDir, 'test.db');

async function req(urlPath, opts = {}, cookie = '') {
  const headers = { ...(opts.headers || {}) };
  if (cookie) headers.Cookie = cookie;
  if (!(opts.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${BASE}${urlPath}`, { ...opts, headers });
  const setCookie = res.headers.get('set-cookie');
  const nextCookie = setCookie ? setCookie.split(';')[0] : cookie;
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, data, cookie: nextCookie, headers: res.headers };
}

async function waitForHealth() {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await req('/api/health');
      if (r.status === 200) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Test server failed to start');
}

async function runTests() {
  // 1. Setup status before any Super Admin exists
  const st0 = await req('/api/setup/status');
  assert.equal(st0.status, 200);
  assert.equal(st0.data.needsSetup, true);

  // Unauthenticated session check returns 200 with user: null (no 401 console spam)
  const sess0 = await req('/api/auth/session');
  assert.equal(sess0.status, 200);
  assert.equal(sess0.data.user, null);

  // Create initial Super Admin
  const setupRes = await req('/api/setup/super-admin', {
    method: 'POST',
    body: JSON.stringify({
      name: 'First Super Admin',
      email: 'super@test.local',
      password: 'SuperPassword#123',
    }),
  });
  assert.equal(setupRes.status, 201);
  const adminCookie = setupRes.cookie;
  assert.equal(setupRes.data.user.role, 'super_admin');

  // Setup must now lock permanently (403)
  const setupLocked = await req('/api/setup/super-admin', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Second Admin',
      email: 'second@test.local',
      password: 'SuperPassword#123',
    }),
  });
  assert.equal(setupLocked.status, 403);

  // 2. Super Admin creates Office Team account
  const officeCreate = await req(
    '/api/admin/office-users',
    {
      method: 'POST',
      body: JSON.stringify({
        name: 'Office Staff',
        email: 'office@test.local',
        password: 'OfficePassword#123',
      }),
    },
    adminCookie
  );
  assert.equal(officeCreate.status, 201);

  const officeLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'office@test.local', password: 'OfficePassword#123' }),
  });
  assert.equal(officeLogin.status, 200);
  const officeCookie = officeLogin.cookie;

  // Office Team cannot create other Office Team users (403)
  const officeForbidden = await req(
    '/api/admin/office-users',
    {
      method: 'POST',
      body: JSON.stringify({
        name: 'Unauthorized',
        email: 'unauth@test.local',
        password: 'Password#123',
      }),
    },
    officeCookie
  );
  assert.equal(officeForbidden.status, 403);

  // 3. Register Ambulance 1 with valid PNG document
  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const form1 = new FormData();
  form1.append('vehicleNumber', 'TN 01 AB 1111');
  form1.append('serviceName', 'Alpha Care');
  form1.append('operatingArea', 'Red Hills');
  form1.append('driverName', 'Driver One');
  form1.append('contactNumber', '+91-98400-11111');
  form1.append('email', 'amb1@test.local');
  form1.append('password', 'Operator#123');
  form1.append('document', new Blob([pngBytes], { type: 'image/png' }), 'rc.png');

  const reg1 = await req('/api/auth/register-ambulance', { method: 'POST', body: form1 });
  assert.equal(reg1.status, 201);
  assert.equal(reg1.data.ambulance.vehicleNumber, 'TN-01-AB-1111');
  const amb1Id = reg1.data.ambulance.id;

  // Reject invalid upload type (.exe)
  const badForm = new FormData();
  badForm.append('vehicleNumber', 'TN-01-AB-9999');
  badForm.append('serviceName', 'Bad Care');
  badForm.append('operatingArea', 'Area');
  badForm.append('driverName', 'Driver Bad');
  badForm.append('contactNumber', '+91-98400-99999');
  badForm.append('email', 'bad@test.local');
  badForm.append('password', 'Operator#123');
  badForm.append('document', new Blob(['bad'], { type: 'application/x-msdownload' }), 'bad.exe');
  const badReg = await req('/api/auth/register-ambulance', { method: 'POST', body: badForm });
  assert.equal(badReg.status, 400);

  // Duplicate vehicle blocked (409)
  const dupForm = new FormData();
  dupForm.append('vehicleNumber', 'TN-01-AB-1111');
  dupForm.append('serviceName', 'Dup');
  dupForm.append('operatingArea', 'Dup');
  dupForm.append('driverName', 'Dup');
  dupForm.append('contactNumber', '+91-98400-11112');
  dupForm.append('email', 'dup@test.local');
  dupForm.append('password', 'Operator#123');
  const dupRes = await req('/api/auth/register-ambulance', { method: 'POST', body: dupForm });
  assert.equal(dupRes.status, 409);

  // Admin downloads supporting document
  const docRes = await req(`/api/admin/ambulances/${amb1Id}/document`, {}, officeCookie);
  assert.equal(docRes.status, 200);

  // 4. Register Ambulance 2 and test Rejection with reason
  const form2 = new FormData();
  form2.append('vehicleNumber', 'TN-01-AB-2222');
  form2.append('serviceName', 'Beta Care');
  form2.append('operatingArea', 'Avadi');
  form2.append('driverName', 'Driver Two');
  form2.append('contactNumber', '+91-98400-22222');
  form2.append('email', 'amb2@test.local');
  form2.append('password', 'Operator#123');
  const reg2 = await req('/api/auth/register-ambulance', { method: 'POST', body: form2 });
  assert.equal(reg2.status, 201);
  const amb2Id = reg2.data.ambulance.id;

  const rej = await req(
    `/api/admin/ambulances/${amb2Id}/reject`,
    { method: 'POST', body: JSON.stringify({ reason: 'Missing hospital authorization certificate.' }) },
    officeCookie
  );
  assert.equal(rej.status, 200);

  const amb2Login = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'amb2@test.local', password: 'Operator#123' }),
  });
  assert.equal(amb2Login.data.user.ambulanceStatus, 'rejected');
  assert.equal(amb2Login.data.user.rejectionReason, 'Missing hospital authorization certificate.');
  const blockedStart = await req(
    '/api/emergencies/start',
    {
      method: 'POST',
      body: JSON.stringify({ startLat: 13.1955, startLng: 80.181, startLabel: 'Test', hospitalId: 'hosp-kmc' }),
    },
    amb2Login.cookie
  );
  assert.equal(blockedStart.status, 403);

  // 5. Approve Amb 1, test deactivate/reactivate, then run emergency + GPS auto-clear
  const app1 = await req(`/api/admin/ambulances/${amb1Id}/approve`, { method: 'POST' }, officeCookie);
  assert.equal(app1.status, 200);

  const deact = await req(`/api/admin/ambulances/${amb1Id}/toggle-active`, { method: 'POST' }, officeCookie);
  assert.equal(deact.data.isActive, false);

  const amb1Login = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'amb1@test.local', password: 'Operator#123' }),
  });
  const blockedWhileInactive = await req(
    '/api/emergencies/calculate-route',
    {
      method: 'POST',
      body: JSON.stringify({ startLat: 13.1955, startLng: 80.181, startLabel: 'Test', hospitalId: 'hosp-kmc' }),
    },
    amb1Login.cookie
  );
  assert.equal(blockedWhileInactive.status, 403);

  const react = await req(`/api/admin/ambulances/${amb1Id}/toggle-active`, { method: 'POST' }, officeCookie);
  assert.equal(react.data.isActive, true);

  // 6. Provision hardware ESP32 token for ESP32-JNC-001 (Super Admin only)
  const officeTokenTry = await req('/api/iot/devices/ESP32-JNC-001/provision-token', { method: 'POST' }, officeCookie);
  assert.equal(officeTokenTry.status, 403);

  const provRes = await req('/api/iot/devices/ESP32-JNC-001/provision-token', { method: 'POST' }, adminCookie);
  assert.equal(provRes.status, 200);
  const devToken = provRes.data.deviceToken;

  const hbRes = await req('/api/iot/esp32/heartbeat', {
    method: 'POST',
    headers: { 'X-Device-Id': 'ESP32-JNC-001', 'X-Device-Token': devToken },
    body: JSON.stringify({ firmwareVersion: 'esp32-sr-1.0.0' }),
  });
  assert.equal(hbRes.status, 200);

  // Start emergency and check ESP32 poll + ack + GPS proximity auto-clear
  const emgStart = await req(
    '/api/emergencies/start',
    {
      method: 'POST',
      body: JSON.stringify({
        startLat: 13.1955,
        startLng: 80.181,
        startLabel: 'Red Hills Test',
        hospitalId: 'hosp-kmc',
      }),
    },
    amb1Login.cookie
  );
  assert.equal(emgStart.status, 201);
  const journeyId = emgStart.data.journey.id;
  const journeyCode = emgStart.data.journey.journeyCode;
  const firstAlert = emgStart.data.journey.junctionAlerts[0];
  assert.equal(firstAlert.junctionCode, 'JNC-001');
  assert.equal(firstAlert.deliveryMode, 'hardware_http');

  const pollRes = await req('/api/iot/esp32/alerts/poll', {
    headers: { 'X-Device-Id': 'ESP32-JNC-001', 'X-Device-Token': devToken },
  });
  assert.equal(pollRes.status, 200);
  assert.equal(pollRes.data.alertActive, true);
  assert.equal(pollRes.data.message, 'EMERGENCY AMBULANCE APPROACHING');

  const ackRes = await req('/api/iot/esp32/ack', {
    method: 'POST',
    headers: { 'X-Device-Id': 'ESP32-JNC-001', 'X-Device-Token': devToken },
    body: JSON.stringify({ journeyCode }),
  });
  assert.equal(ackRes.status, 200);

  // GPS update right at JNC-001 (13.192, 80.1842) should auto-clear JNC-001
  const gpsRes = await req(
    `/api/emergencies/${journeyId}/gps-update`,
    { method: 'POST', body: JSON.stringify({ lat: 13.192, lng: 80.1842 }) },
    amb1Login.cookie
  );
  assert.equal(gpsRes.status, 200);
  assert.equal(gpsRes.data.autoClearedJunctionId, 'jnc-001');

  // End emergency & verify all alerts cleared
  const endRes = await req(`/api/emergencies/${journeyId}/end`, { method: 'POST' }, amb1Login.cookie);
  assert.equal(endRes.status, 200);
  assert.equal(endRes.data.journey.status, 'completed');

  const pollAfterEnd = await req('/api/iot/esp32/alerts/poll', {
    headers: { 'X-Device-Id': 'ESP32-JNC-001', 'X-Device-Token': devToken },
  });
  assert.equal(pollAfterEnd.data.alertActive, false);

  // Start a second emergency and verify Super Admin can end it
  const emg2 = await req(
    '/api/emergencies/start',
    {
      method: 'POST',
      body: JSON.stringify({
        startLat: 13.1955,
        startLng: 80.181,
        startLabel: 'Admin Override Test',
        hospitalId: 'hosp-kmc',
      }),
    },
    amb1Login.cookie
  );
  assert.equal(emg2.status, 201);
  const adminEnd = await req(`/api/emergencies/${emg2.data.journey.id}/end`, { method: 'POST' }, adminCookie);
  assert.equal(adminEnd.status, 200);
  assert.equal(adminEnd.data.journey.status, 'completed');

  // Audit logs & CSV export
  const auditRes = await req('/api/admin/audit-logs', {}, adminCookie);
  assert.equal(auditRes.status, 200);
  assert.ok(auditRes.data.logs.length >= 6);

  const csvRes = await req('/api/emergencies/export/csv', {}, officeCookie);
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.data.includes(journeyCode));

  console.log('ALL INTEGRATION TESTS PASSED (Setup, RBAC, Uploads, Rejection, Approval, Deactivation, ESP32 IoT, GPS Auto-Clear, CSV, Audit)');
}

const serverProc = spawn('node', ['dist-server/server/index.js'], {
  env: {
    ...process.env,
    PORT: String(TEST_PORT),
    SQLITE_PATH: tempDb,
    DEMO_MODE: 'true',
    OSRM_BASE_URL: 'http://127.0.0.1:9', // force fast offline fallback in isolated test
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

try {
  await waitForHealth();
  await runTests();
} finally {
  const exited = new Promise((resolve) => serverProc.once('exit', resolve));
  serverProc.kill();
  await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
  try {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  } catch {
    // ignore Windows temp file lock
  }
}
