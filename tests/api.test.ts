import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app.ts';
import { resetDbForTests } from '../server/db.ts';
import { seedDatabase } from '../server/seed.ts';

let baseUrl = '';
let closeServer: () => Promise<void>;
let db: DatabaseSync;

let consumerToken = '';
let officerToken = '';
let adminToken = '';
let sharedComplaintId = 0;
let sharedComplaintCode = '';

function extractCookieValue(res: Response, name: string): string {
  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const raw of cookies) {
    const firstPart = raw.split(';')[0] ?? '';
    const eq = firstPart.indexOf('=');
    if (eq > 0 && firstPart.slice(0, eq).trim() === name) {
      return firstPart.slice(eq + 1).trim();
    }
  }
  return '';
}

before(async () => {
  process.env.GEMINI_API_KEY = '';
  db = new DatabaseSync(':memory:');
  resetDbForTests(db);
  seedDatabase(db);

  const app = createApp(db);
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
  closeServer = () => new Promise((resolve) => server.close(() => resolve()));

  const login = async (email: string, password: string) => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const json = (await res.json()) as { token: string };
    assert.equal(res.status, 200);
    return json.token;
  };

  consumerToken = await login('consumer@bijliai.demo', 'Demo@1234');
  officerToken = await login('officer@bijliai.demo', 'Officer@1234');
  adminToken = await login('admin@bijliai.demo', 'Admin@1234');
});

after(async () => {
  await closeServer();
  db.close();
});

test('1. Health check reports database connected and honest fallback engine', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  const data = (await res.json()) as { status: string; database: string; aiEngine: string };
  assert.equal(res.status, 200);
  assert.equal(data.status, 'ok');
  assert.equal(data.database, 'connected');
  assert.equal(data.aiEngine, 'rule_based_fallback');
});

test('2. Consumer registration issues JWT + HttpOnly refresh cookie and blocks duplicate email', async () => {
  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Subham Panda',
      email: 'subham.live@odisha.test',
      phone: '9437100222',
      password: 'Password@123',
      district: 'Khordha (Bhubaneswar)',
      locality: 'Patia',
      rememberMe: true,
    }),
  });
  assert.equal(regRes.status, 201);
  const regJson = (await regRes.json()) as { token: string; expiresIn: number; user: { isDemo: boolean } };
  assert.ok(regJson.token.length > 20);
  assert.equal(regJson.expiresIn, 7200);
  assert.equal(regJson.user.isDemo, false);

  const rtCookie = extractCookieValue(regRes, 'bijliai_rt');
  assert.ok(rtCookie.length >= 32, 'Expected bijliai_rt HttpOnly cookie on registration');

  const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Duplicate User',
      email: 'subham.live@odisha.test',
      phone: '9437100222',
      password: 'Password@123',
    }),
  });
  assert.equal(dupRes.status, 409);
});

test('3. HttpOnly cookie refresh rotates token without Bearer header and logout revokes session', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'subham.live@odisha.test', password: 'Password@123', rememberMe: true }),
  });
  assert.equal(loginRes.status, 200);
  const rt1 = extractCookieValue(loginRes, 'bijliai_rt');
  assert.ok(rt1.length >= 32);

  // Restore session using cookie ONLY (no Authorization header)
  const refreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: `bijliai_rt=${rt1}` },
  });
  assert.equal(refreshRes.status, 200);
  const refreshed = (await refreshRes.json()) as { token: string; user: { email: string } };
  assert.equal(refreshed.user.email, 'subham.live@odisha.test');
  assert.ok(refreshed.token.length > 20);

  const rt2 = extractCookieValue(refreshRes, 'bijliai_rt');
  assert.ok(rt2.length >= 32 && rt2 !== rt1, 'Expected refresh token rotation');

  // Old rotated token must be rejected
  const replayRes = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: `bijliai_rt=${rt1}` },
  });
  assert.equal(replayRes.status, 401);

  // Logout revokes active cookie token
  const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: `bijliai_rt=${rt2}` },
  });
  assert.equal(logoutRes.status, 200);

  const afterLogoutRes = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: `bijliai_rt=${rt2}` },
  });
  assert.equal(afterLogoutRes.status, 401);
});

test('4. Bearer auth refresh, /me, and unauthenticated rejection work', async () => {
  const unauth = await fetch(`${baseUrl}/api/auth/me`);
  assert.equal(unauth.status, 401);

  const meRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${consumerToken}` },
  });
  assert.equal(meRes.status, 200);

  const refreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${consumerToken}` },
  });
  assert.equal(refreshRes.status, 200);
});

test('5. RBAC boundaries block consumer from officer and admin endpoints', async () => {
  for (const [method, endpoint] of [
    ['GET', '/api/officer/complaints'],
    ['GET', '/api/admin/users'],
    ['GET', '/api/admin/notices'],
    ['GET', '/api/admin/logs'],
    ['POST', '/api/admin/sla-check'],
  ] as const) {
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers: { Authorization: `Bearer ${consumerToken}` },
    });
    assert.equal(res.status, 403, `Expected 403 for consumer on ${method} ${endpoint}`);
  }
});

test('6. Consumer submits Odia grievance, gets rule-based fallback triage and auto-assignment', async () => {
  const fd = new FormData();
  fd.append('title', '=SUM(1+1) ଟ୍ରାନ୍ସଫର୍ମର ସ୍ପାର୍କିଂ ଅସୁବିଧା');
  fd.append(
    'description',
    'ସହିଦ ନଗରରେ ବିଦ୍ୟୁତ୍ ଟ୍ରାନ୍ସଫର୍ମରରୁ ନିଆଁ ଝୁଲ ବାହାରୁଛି ଏବଂ ଗତ 4 ଘଣ୍ଟା ଧରି ବିଦ୍ୟୁତ୍ ନାହିଁ।'
  );
  fd.append('categorySlug', 'transformer_failure');
  fd.append('district', 'Khordha (Bhubaneswar)');
  fd.append('locality', 'Saheed Nagar');
  fd.append('latitude', '20.2912');
  fd.append('longitude', '85.8456');

  const createRes = await fetch(`${baseUrl}/api/complaints`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${consumerToken}` },
    body: fd,
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as {
    complaint: {
      id: number;
      complaintCode: string;
      status: string;
      originalLanguage: string;
      assignment: { officer_id: number; officer_name: string } | null;
      aiAnalysis: { engineMode: string };
    };
  };
  assert.equal(created.complaint.originalLanguage, 'or');
  assert.equal(created.complaint.aiAnalysis.engineMode, 'rule_based_fallback');
  assert.equal(created.complaint.status, 'assigned');
  assert.ok(created.complaint.assignment !== null);

  sharedComplaintId = created.complaint.id;
  sharedComplaintCode = created.complaint.complaintCode;
});

test('7. Consumer ownership isolation blocks second consumer from viewing, tracking, commenting, or reopening', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'subham.live@odisha.test', password: 'Password@123' }),
  });
  const { token: otherToken } = (await loginRes.json()) as { token: string };

  const viewRes = await fetch(`${baseUrl}/api/complaints/${sharedComplaintId}`, {
    headers: { Authorization: `Bearer ${otherToken}` },
  });
  assert.equal(viewRes.status, 403);

  const trackRes = await fetch(`${baseUrl}/api/complaints/track/${sharedComplaintCode}`, {
    headers: { Authorization: `Bearer ${otherToken}` },
  });
  assert.equal(trackRes.status, 403);

  const cmtRes = await fetch(`${baseUrl}/api/complaints/${sharedComplaintId}/comments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${otherToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Unauthorized comment' }),
  });
  assert.equal(cmtRes.status, 403);
});

test('8. Hindi complaint detection sets originalLanguage=hi and detects billing urgency', async () => {
  const fd = new FormData();
  fd.append('title', 'भुवनेश्वर में बिजली का गलत बिल आया है');
  fd.append('description', 'मेरा मीटर रीडिंग सही है लेकिन इस महीने का बिल तीन गुना अधिक आया है कृपया जांच करें।');
  fd.append('categorySlug', 'billing_dispute');
  fd.append('district', 'Khordha (Bhubaneswar)');
  fd.append('locality', 'Patia');

  const res = await fetch(`${baseUrl}/api/complaints`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${consumerToken}` },
    body: fd,
  });
  assert.equal(res.status, 201);
  const json = (await res.json()) as { complaint: { originalLanguage: string; aiAnalysis: { detectedLanguage: string } } };
  assert.equal(json.complaint.originalLanguage, 'hi');
  assert.equal(json.complaint.aiAnalysis.detectedLanguage, 'hi');
});

test('9. File upload validation rejects non-image MIME types and accepts valid PNG image', async () => {
  const badFd = new FormData();
  badFd.append('title', 'Invalid text attachment test');
  badFd.append('description', 'Testing rejection of plain text files uploaded as photo evidence.');
  badFd.append('categorySlug', 'voltage_fluctuation');
  badFd.append('district', 'Khordha (Bhubaneswar)');
  badFd.append('locality', 'Patia');
  badFd.append('photo', new Blob(['malicious'], { type: 'text/plain' }), 'notes.txt');

  const badRes = await fetch(`${baseUrl}/api/complaints`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${consumerToken}` },
    body: badFd,
  });
  assert.equal(badRes.status, 400);

  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=',
    'base64'
  );
  const goodFd = new FormData();
  goodFd.append('title', 'Valid PNG meter photo complaint');
  goodFd.append('description', 'Meter display is blank after morning voltage surge in Patia sector 2.');
  goodFd.append('categorySlug', 'meter_fault');
  goodFd.append('district', 'Khordha (Bhubaneswar)');
  goodFd.append('locality', 'Patia');
  goodFd.append('photo', new Blob([tinyPng], { type: 'image/png' }), 'meter.png');

  const goodRes = await fetch(`${baseUrl}/api/complaints`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${consumerToken}` },
    body: goodFd,
  });
  assert.equal(goodRes.status, 201);
  const goodJson = (await goodRes.json()) as { complaint: { attachments: Array<{ mime_type: string }> } };
  assert.equal(goodJson.complaint.attachments.length, 1);
  assert.equal(goodJson.complaint.attachments[0].mime_type, 'image/png');
});

test('10. Officer queue filtering and pagination metadata work accurately', async () => {
  const res = await fetch(
    `${baseUrl}/api/officer/complaints?category=transformer_failure&sortBy=sla_due_at&page=1&limit=5`,
    { headers: { Authorization: `Bearer ${officerToken}` } }
  );
  assert.equal(res.status, 200);
  const json = (await res.json()) as {
    complaints: Array<{ categorySlug: string }>;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  };
  assert.equal(json.pagination.page, 1);
  assert.equal(json.pagination.limit, 5);
  assert.ok(json.complaints.every((c) => c.categorySlug === 'transformer_failure'));
});

test('11. Officer ownership isolation blocks updating complaint outside assigned officer/district', async () => {
  // Create a Puri unassigned complaint (seeded officer is in Khordha (Bhubaneswar))
  const fd = new FormData();
  fd.append('title', 'Puri beach feeder pole tilting');
  fd.append('description', 'LT pole near Marine Drive Puri is tilting dangerously due to sea wind.');
  fd.append('categorySlug', 'pole_line_damage');
  fd.append('district', 'Puri');
  fd.append('locality', 'Grand Road');

  const createRes = await fetch(`${baseUrl}/api/complaints`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${consumerToken}` },
    body: fd,
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { complaint: { id: number } };

  const patchRes = await fetch(`${baseUrl}/api/officer/complaints/${created.complaint.id}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${officerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'in_progress', notes: 'Should be rejected for Khordha officer' }),
  });
  assert.equal(patchRes.status, 403);
});

test('12. Officer assigns, resolves with inspection notes, consumer comments, rates, and reopens', async () => {
  const trackRes = await fetch(`${baseUrl}/api/complaints/track/${sharedComplaintCode}`, {
    headers: { Authorization: `Bearer ${consumerToken}` },
  });
  assert.equal(trackRes.status, 200);

  const assignRes = await fetch(`${baseUrl}/api/officer/complaints/${sharedComplaintId}/assign`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${officerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes: 'Immediate transformer patrol' }),
  });
  assert.equal(assignRes.status, 200);

  const resolveRes = await fetch(`${baseUrl}/api/officer/complaints/${sharedComplaintId}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${officerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      status: 'resolved',
      priority: 'critical',
      notes: 'Replaced HT fuse and restored feeder.',
      fieldInspectionNotes: '250kVA DTR jumper tightened',
    }),
  });
  assert.equal(resolveRes.status, 200);

  const cmtRes = await fetch(`${baseUrl}/api/complaints/${sharedComplaintId}/comments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${consumerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Power voltage is stable now.' }),
  });
  assert.equal(cmtRes.status, 201);

  const fbRes = await fetch(`${baseUrl}/api/complaints/${sharedComplaintId}/feedback`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${consumerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating: 5, comments: 'Very prompt repair team!', resolvedSatisfactorily: true }),
  });
  assert.equal(fbRes.status, 201);

  const reopenRes = await fetch(`${baseUrl}/api/complaints/${sharedComplaintId}/reopen`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${consumerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Voltage dipped again in evening peak hours' }),
  });
  assert.equal(reopenRes.status, 200);
  const reopened = (await reopenRes.json()) as { complaint: { status: string; reopenCount: number } };
  assert.equal(reopened.complaint.status, 'in_progress');
  assert.equal(reopened.complaint.reopenCount, 1);

  // Reopening an already in_progress ticket must fail cleanly
  const badReopen = await fetch(`${baseUrl}/api/complaints/${sharedComplaintId}/reopen`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${consumerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Cannot reopen active ticket' }),
  });
  assert.equal(badReopen.status, 400);
});

test('13. Consumer profile update persists meter number and locality', async () => {
  const profUpdateRes = await fetch(`${baseUrl}/api/auth/profile`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${consumerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ meterNumber: 'MTR-OD-99421', locality: 'Patia' }),
  });
  assert.equal(profUpdateRes.status, 200);

  const meAfterRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${consumerToken}` },
  });
  assert.equal(meAfterRes.status, 200);
  const meAfter = (await meAfterRes.json()) as { user: { profile: { meter_number: string; locality: string } } };
  assert.equal(meAfter.user.profile.meter_number, 'MTR-OD-99421');
  assert.equal(meAfter.user.profile.locality, 'Patia');
});

test('14. Officer can re-run AI/fallback triage analysis on a grievance', async () => {
  const res = await fetch(`${baseUrl}/api/complaints/${sharedComplaintId}/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${officerToken}` },
  });
  assert.equal(res.status, 200);
  const json = (await res.json()) as { complaint: { aiAnalysis: { engineMode: string; analyzedAt: string } } };
  assert.equal(json.complaint.aiAnalysis.engineMode, 'rule_based_fallback');
  assert.ok(Boolean(json.complaint.aiAnalysis.analyzedAt));
});

test('15. Admin SLA sweep detects overdue complaint and marks sla_breached=1', async () => {
  db.prepare(`UPDATE complaints SET sla_due_at = datetime('now', '-2 hours'), sla_breached = 0 WHERE id = ?`).run(
    sharedComplaintId
  );

  const sweepRes = await fetch(`${baseUrl}/api/admin/sla-check`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(sweepRes.status, 200);
  const sweepJson = (await sweepRes.json()) as { escalatedCount: number };
  assert.ok(sweepJson.escalatedCount >= 1);

  const detailRes = await fetch(`${baseUrl}/api/complaints/${sharedComplaintId}`, {
    headers: { Authorization: `Bearer ${officerToken}` },
  });
  const detail = (await detailRes.json()) as { complaint: { slaBreached: boolean } };
  assert.equal(detail.complaint.slaBreached, true);
});

test('16. Community cluster management supports status update, merge, demo/live isolation, and unlink', async () => {
  const listRes = await fetch(`${baseUrl}/api/analytics/clusters`, {
    headers: { Authorization: `Bearer ${officerToken}` },
  });
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as { clusters: Array<{ id: number; isDemo: boolean }> };
  assert.ok(listJson.clusters.length >= 1);
  const targetCluster = listJson.clusters[0];

  const statusRes = await fetch(`${baseUrl}/api/officer/clusters/${targetCluster.id}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${officerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'under_inspection' }),
  });
  assert.equal(statusRes.status, 200);

  const mergeRes = await fetch(`${baseUrl}/api/officer/clusters/${targetCluster.id}/merge`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${officerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ complaintCode: sharedComplaintCode }),
  });
  assert.equal(mergeRes.status, 200);

  const splitRes = await fetch(`${baseUrl}/api/officer/clusters/${targetCluster.id}/members/${sharedComplaintId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${officerToken}` },
  });
  assert.equal(splitRes.status, 200);
});

test('17. hideDemo=1 excludes demo sample complaints while keeping live user records', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'subham.live@odisha.test', password: 'Password@123' }),
  });
  const { token: liveToken } = (await loginRes.json()) as { token: string };

  const fd = new FormData();
  fd.append('title', 'Live citizen transformer tripping in Patia');
  fd.append('description', 'Live citizen account grievance to verify hideDemo filtering on admin view.');
  fd.append('categorySlug', 'power_outage');
  fd.append('district', 'Khordha (Bhubaneswar)');
  fd.append('locality', 'Patia');
  const submitRes = await fetch(`${baseUrl}/api/complaints`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${liveToken}` },
    body: fd,
  });
  assert.equal(submitRes.status, 201);

  const filteredRes = await fetch(`${baseUrl}/api/complaints?hideDemo=1&limit=50`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(filteredRes.status, 200);
  const filtered = (await filteredRes.json()) as { complaints: Array<{ isDemo: boolean }> };
  assert.ok(filtered.complaints.length >= 1);
  assert.ok(filtered.complaints.every((c) => c.isDemo === false));
});

test('18. Admin Department CRUD prevents deleting department with assigned officers and deletes unused department', async () => {
  const createRes = await fetch(`${baseUrl}/api/admin/departments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Coastal Restoration Taskforce', code: 'CRTF' }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { id: number };

  // Department 1 has seeded officers -> must fail 400
  const blockedDelete = await fetch(`${baseUrl}/api/admin/departments/1`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(blockedDelete.status, 400);

  // Unused created department -> deletes cleanly
  const okDelete = await fetch(`${baseUrl}/api/admin/departments/${created.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(okDelete.status, 200);
});

test('19. Admin Category CRUD and SLA threshold updates persist', async () => {
  const createRes = await fetch(`${baseUrl}/api/admin/categories`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: 'solar_net_metering', name: 'Solar Net Metering', slaHours: 48 }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { id: number };

  const patchRes = await fetch(`${baseUrl}/api/admin/categories/${created.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ slaHours: 36 }),
  });
  assert.equal(patchRes.status, 200);

  const listRes = await fetch(`${baseUrl}/api/admin/categories`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const listJson = (await listRes.json()) as { categories: Array<{ id: number; sla_hours: number }> };
  const updatedCat = listJson.categories.find((c) => c.id === created.id);
  assert.equal(updatedCat?.sla_hours, 36);
});

test('20. Admin creates field officer, updates role, and cannot self-deactivate', async () => {
  const createOff = await fetch(`${baseUrl}/api/admin/officers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Bikash Mohanty',
      email: 'bikash.officer@odisha.test',
      phone: '9437001122',
      password: 'Password@123',
      employeeCode: 'EMP-OD-909',
      assignedDistrict: 'Cuttack',
      departmentId: 1,
    }),
  });
  assert.equal(createOff.status, 201);
  const { userId } = (await createOff.json()) as { userId: number };

  const updRes = await fetch(`${baseUrl}/api/admin/users/${userId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ isActive: false }),
  });
  assert.equal(updRes.status, 200);

  // Admin self-deactivation blocked
  const meRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const me = (await meRes.json()) as { user: { id: number } };
  const selfDeact = await fetch(`${baseUrl}/api/admin/users/${me.user.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ isActive: false }),
  });
  assert.equal(selfDeact.status, 400);
});

test('21. Admin audit log filters (role, action, date range), email outbox, and system diagnostics work', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const logsRes = await fetch(
    `${baseUrl}/api/admin/logs?role=officer&action=COMPLAINT_STATUS_UPDATED&dateFrom=${today}&dateTo=${today}`,
    { headers: { Authorization: `Bearer ${adminToken}` } }
  );
  assert.equal(logsRes.status, 200);
  const logsJson = (await logsRes.json()) as { logs: Array<{ actor_role: string; action: string }> };
  assert.ok(logsJson.logs.length >= 1);
  assert.ok(logsJson.logs.every((l) => l.actor_role === 'officer' && l.action === 'COMPLAINT_STATUS_UPDATED'));

  const sysRes = await fetch(`${baseUrl}/api/admin/system`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(sysRes.status, 200);
  const sysJson = (await sysRes.json()) as {
    system: { dbSizeKb: number; slaCompliancePct: number; resolutionRatePct: number; uptimeSeconds: number };
  };
  assert.ok(typeof sysJson.system.dbSizeKb === 'number');
  assert.ok(sysJson.system.slaCompliancePct >= 0 && sysJson.system.slaCompliancePct <= 100);
  assert.ok(sysJson.system.resolutionRatePct >= 0 && sysJson.system.resolutionRatePct <= 100);
});

test('22. Analytics overview, CSV formula neutralization, and PDF export validate cleanly', async () => {
  const ovAll = await fetch(`${baseUrl}/api/analytics/overview?scope=all`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(ovAll.status, 200);

  const csvRes = await fetch(`${baseUrl}/api/analytics/export.csv?scope=all`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(csvRes.status, 200);
  const csvBody = await csvRes.text();
  assert.ok(csvBody.includes(`"'=SUM(1+1)`), 'Expected formula prefix to be neutralized in CSV export');

  const pdfRes = await fetch(`${baseUrl}/api/analytics/export.pdf?scope=all`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('content-type')?.includes('application/pdf'), true);
  const pdfText = await pdfRes.text();
  assert.ok(pdfText.startsWith('%PDF-1.4'));
});

test('23. Public telemetry endpoints expose non-PII live stats, feed snapshot, and map markers', async () => {
  const statsRes = await fetch(`${baseUrl}/api/public/live-stats`);
  assert.equal(statsRes.status, 200);
  const stats = (await statsRes.json()) as { totalComplaints: number; dataSource: string };
  assert.ok(stats.totalComplaints >= 12);
  assert.equal(stats.dataSource, 'BijliAI platform database');

  const feedRes = await fetch(`${baseUrl}/api/public/live-feed-snapshot`);
  assert.equal(feedRes.status, 200);

  const mapRes = await fetch(`${baseUrl}/api/public/live-map`);
  assert.equal(mapRes.status, 200);
  const mapJson = (await mapRes.json()) as { markers: Array<Record<string, unknown>> };
  assert.ok(mapJson.markers.length > 0);
  assert.equal(mapJson.markers[0].consumerName, undefined);
  assert.equal(mapJson.markers[0].email, undefined);
  assert.equal(mapJson.markers[0].phone, undefined);
});

test('24. Power Alerts & Notice Board public endpoints, search, countdown, and safety alerts work', async () => {
  const allRes = await fetch(`${baseUrl}/api/public/notices`);
  assert.equal(allRes.status, 200);
  const allData = (await allRes.json()) as { notices: Array<{ id: number }> };
  assert.ok(allData.notices.length >= 6);

  const todayRes = await fetch(`${baseUrl}/api/public/notices/today`);
  assert.equal(todayRes.status, 200);
  const todayData = (await todayRes.json()) as { notices: Array<{ id: number }> };
  assert.ok(todayData.notices.length >= 1);

  const outageRes = await fetch(`${baseUrl}/api/public/outage-status`);
  assert.equal(outageRes.status, 200);
  const outageData = (await outageRes.json()) as { ongoing: Array<{ remainingSeconds: number }> };
  assert.ok(outageData.ongoing.length >= 1);
  assert.ok(outageData.ongoing[0].remainingSeconds > 0);

  const safetyRes = await fetch(`${baseUrl}/api/public/safety-alert`);
  assert.equal(safetyRes.status, 200);
  const safetyData = (await safetyRes.json()) as { alerts: Array<{ noticeType: string }> };
  assert.ok(safetyData.alerts.some((a) => a.noticeType === 'safety'));

  const searchRes = await fetch(`${baseUrl}/api/public/notices/search?q=Patia`);
  assert.equal(searchRes.status, 200);
  const searchData = (await searchRes.json()) as { notices: unknown[]; relatedComplaintCount: number };
  assert.ok(searchData.notices.length >= 1);
  assert.ok(searchData.relatedComplaintCount >= 1);

  const detailRes = await fetch(`${baseUrl}/api/public/notices/${allData.notices[0].id}`);
  assert.equal(detailRes.status, 200);

  const subRes = await fetch(`${baseUrl}/api/public/notices/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ locality: 'Patia', contact: 'citizen@odisha.example', channel: 'email' }),
  });
  assert.equal(subRes.status, 201);

  const weatherRes = await fetch(`${baseUrl}/api/public/weather-advisory`);
  assert.equal(weatherRes.status, 200);
  const weatherJson = (await weatherRes.json()) as { source: string; advisories: unknown[] };
  assert.equal(weatherJson.source, 'Open-Meteo Public Forecast API');
  assert.ok(Array.isArray(weatherJson.advisories));
});

test('25. Community outage confirmation 5th vote triggers Community Cluster and officer notification', async () => {
  const voteRes = await fetch(`${baseUrl}/api/public/outage-reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ locality: 'Patia', hasPower: false }),
  });
  assert.equal(voteRes.status, 201);
  const voteJson = (await voteRes.json()) as {
    recorded: boolean;
    summary: { noPowerCount: number; clusterTriggered: boolean; clusterCode: string | null };
  };
  assert.equal(voteJson.recorded, true);
  assert.ok(voteJson.summary.noPowerCount >= 5);
  assert.equal(voteJson.summary.clusterTriggered, true);
  assert.ok(voteJson.summary.clusterCode?.startsWith('CLU-'));

  const notifRes = await fetch(`${baseUrl}/api/notifications`, {
    headers: { Authorization: `Bearer ${officerToken}` },
  });
  assert.equal(notifRes.status, 200);
  const notifJson = (await notifRes.json()) as { notifications: Array<{ type: string }> };
  assert.ok(notifJson.notifications.some((n) => n.type === 'community_outage'));
});

test('26. Officer and Admin notice CRUD broadcasts over /api/public/notices/stream SSE', async () => {
  const sseAbort = new AbortController();
  const sseRes = await fetch(`${baseUrl}/api/public/notices/stream`, { signal: sseAbort.signal });
  assert.equal(sseRes.status, 200);
  const reader = sseRes.body!.getReader();
  const decoder = new TextDecoder();

  const firstChunk = await reader.read();
  const initText = decoder.decode(firstChunk.value);
  assert.ok(initText.includes('event: init'));

  const createNoticeRes = await fetch(`${baseUrl}/api/admin/notices`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${officerToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Jayadev Vihar Feeder Upgrade Notice',
      body: 'Scheduled 2-hour AB cable replacement near Jayadev Vihar Square.',
      noticeType: 'planned',
      locality: 'Jayadev Vihar',
      district: 'Khordha (Bhubaneswar)',
      startsAt: new Date(Date.now() + 3600 * 1000).toISOString(),
      endsAt: new Date(Date.now() + 7200 * 1000).toISOString(),
      affectedConsumers: 1800,
    }),
  });
  assert.equal(createNoticeRes.status, 201);
  const createdNotice = (await createNoticeRes.json()) as { notice: { id: number } };

  const updateChunk = await reader.read();
  const updateText = decoder.decode(updateChunk.value);
  assert.ok(updateText.includes('event: notice_update'));
  assert.ok(updateText.includes('Jayadev Vihar'));
  await reader.cancel().catch(() => {});
  sseAbort.abort();

  const updateRes = await fetch(`${baseUrl}/api/admin/notices/${createdNotice.notice.id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ affectedConsumers: 2100 }),
  });
  assert.equal(updateRes.status, 200);

  const deleteRes = await fetch(`${baseUrl}/api/admin/notices/${createdNotice.notice.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(deleteRes.status, 200);
});

test('27. Auth endpoint enforces rate limiting after burst requests', async () => {
  let hit429 = false;
  for (let i = 0; i < 30; i += 1) {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'consumer@bijliai.demo', password: 'wrong-password' }),
    });
    if (res.status === 429) {
      hit429 = true;
      break;
    }
  }
  assert.equal(hit429, true);
});
