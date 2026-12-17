import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDatabase } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { calculateBankBalances, calculateFundSummary, parseAmountToPoisha } from '../server/accounting.ts';

async function startTestServer() {
  const db = createDatabase(':memory:');
  const app = createApp(db);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { db, server, baseUrl };
}

async function api(
  baseUrl: string,
  path: string,
  options: RequestInit = {},
  token?: string
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

test('Poisha precision parser rejects invalid/negative amounts and avoids float drift', () => {
  assert.equal(parseAmountToPoisha('1000.55'), 100055);
  assert.equal(parseAmountToPoisha(19.99), 1999);
  assert.throws(() => parseAmountToPoisha(-50));
  assert.throws(() => parseAmountToPoisha('10.123'));
  assert.throws(() => parseAmountToPoisha('0'));
});

test('End-to-end Cooperative Security, RBAC, Financial Ledger, Approvals, Banks, Reversals & Audit Immutability', async () => {
  const { db, server, baseUrl } = await startTestServer();

  try {
    // 1. Admin first-run claim & lock
    const boot1 = await api(baseUrl, '/api/public/bootstrap');
    assert.equal(boot1.status, 200);
    assert.equal(boot1.body.needsAdminClaim, true);

    const claim = await api(baseUrl, '/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'মোঃ রফিকুল ইসলাম',
        mobile: '01711000001',
        password: 'AdminPassword123',
      }),
    });
    assert.equal(claim.status, 200);
    const adminToken = claim.body.token as string;
    assert.ok(adminToken);

    // Re-claiming must be forbidden
    const claimAgain = await api(baseUrl, '/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify({ password: 'AnotherPassword123' }),
    });
    assert.equal(claimAgain.status, 403);

    // 2. Public membership application remains Pending and cannot log in until approved
    const samplePhoto = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const applyRes = await api(baseUrl, '/api/auth/apply', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'তানভীর আহমেদ',
        mobile: '01811223344',
        photoUrl: samplePhoto,
        password: 'MemberPassword123',
      }),
    });
    assert.equal(applyRes.status, 201);
    const applicantUsername = applyRes.body.username;

    const pendingLogin = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: applicantUsername, password: 'MemberPassword123' }),
    });
    assert.equal(pendingLogin.status, 403);

    // Admin approves applicant and verifies applicant photo persisted
    const membersList = await api(baseUrl, '/api/members?status=pending', {}, adminToken);
    assert.equal(membersList.body.members.length, 1);
    assert.equal(membersList.body.members[0].photo_url, samplePhoto);
    const applicantId = membersList.body.members[0].id;

    const approveMember = await api(
      baseUrl,
      `/api/members/${applicantId}/status`,
      { method: 'POST', body: JSON.stringify({ status: 'active' }) },
      adminToken
    );
    assert.equal(approveMember.status, 200);

    const memberLogin = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: applicantUsername, password: 'MemberPassword123' }),
    });
    assert.equal(memberLogin.status, 200);
    const memberToken = memberLogin.body.token as string;

    // 3. RBAC check: General Member cannot view audit logs or approve transactions
    const forbiddenAudit = await api(baseUrl, '/api/audit-logs', {}, memberToken);
    assert.equal(forbiddenAudit.status, 403);

    const forbiddenBank = await api(
      baseUrl,
      '/api/banks',
      {
        method: 'POST',
        body: JSON.stringify({
          bankName: 'Sonali Bank',
          branchName: 'Motijheel',
          accountHolder: 'Bondhutter-Bondhon',
          accountNumber: '1234567890',
          openingBalance: 1000,
        }),
      },
      memberToken
    );
    assert.equal(forbiddenBank.status, 403);

    // 4. Create 2 bank accounts as Admin
    const bank1 = await api(
      baseUrl,
      '/api/banks',
      {
        method: 'POST',
        body: JSON.stringify({
          bankName: 'সোনালী ব্যাংক',
          branchName: 'মতিঝিল',
          accountHolder: 'বন্ধুত্বের বন্ধন যুব সংঘ',
          accountNumber: '110022003344',
          openingBalance: 5000,
        }),
      },
      adminToken
    );
    assert.equal(bank1.status, 201);

    const bank2 = await api(
      baseUrl,
      '/api/banks',
      {
        method: 'POST',
        body: JSON.stringify({
          bankName: 'ইসলামী ব্যাংক',
          branchName: 'ধানমন্ডি',
          accountHolder: 'বন্ধুত্বের বন্ধন যুব সংঘ',
          accountNumber: '998877665544',
          openingBalance: 0,
        }),
      },
      adminToken
    );
    assert.equal(bank2.status, 201);

    // 5. Submit deposit as Admin -> must be Pending and NOT affect balance yet
    const depRes = await api(
      baseUrl,
      '/api/transactions',
      {
        method: 'POST',
        body: JSON.stringify({
          txDate: '2026-12-17',
          txType: 'monthly_contribution',
          amount: '1500.50',
          memberId: applicantId,
          bankAccountId: bank1.body.id,
          description: 'ডিসেম্বর মাসের চাঁদা',
          idempotencyKey: 'unique-dep-1',
        }),
      },
      adminToken
    );
    assert.equal(depRes.status, 201);
    assert.equal(depRes.body.status, 'pending');

    // Duplicate idempotencyKey blocked
    const dupRes = await api(
      baseUrl,
      '/api/transactions',
      {
        method: 'POST',
        body: JSON.stringify({
          txDate: '2026-12-17',
          txType: 'monthly_contribution',
          amount: '1500.50',
          description: 'ডিসেম্বর মাসের চাঁদা',
          idempotencyKey: 'unique-dep-1',
        }),
      },
      adminToken
    );
    assert.equal(dupRes.status, 409);

    let summary = calculateFundSummary(db);
    assert.equal(summary.totalApprovedIncomePoisha, 0);
    assert.equal(summary.totalAvailableFundPoisha, 500000); // Only bank1 opening 5000.00

    // 6. Anti-self-approval check: Admin cannot approve their own submitted deposit!
    const selfApprove = await api(
      baseUrl,
      `/api/transactions/${depRes.body.id}/approve`,
      { method: 'POST', body: JSON.stringify({}) },
      adminToken
    );
    assert.equal(selfApprove.status, 403);

    // Set up Treasurer (member #5) password so Treasurer can approve
    const treasurerRes = await api(baseUrl, '/api/members?search=treasurer', {}, adminToken);
    const treasurerId = treasurerRes.body.members[0].id;
    await api(
      baseUrl,
      `/api/members/${treasurerId}/reset-password`,
      { method: 'POST', body: JSON.stringify({ newPassword: 'TreasurerPassword123' }) },
      adminToken
    );
    const treasurerLogin = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'treasurer', password: 'TreasurerPassword123' }),
    });
    const treasurerToken = treasurerLogin.body.token as string;

    // Treasurer approves Admin's deposit
    const approveDep = await api(
      baseUrl,
      `/api/transactions/${depRes.body.id}/approve`,
      { method: 'POST', body: JSON.stringify({ remarks: 'Verified bank slip' }) },
      treasurerToken
    );
    assert.equal(approveDep.status, 200);

    summary = calculateFundSummary(db);
    assert.equal(summary.totalApprovedIncomePoisha, 150050);
    assert.equal(summary.totalAvailableFundPoisha, 650050);

    // 7. Expense submitted by Treasurer, rejected by Admin -> must NOT affect balance
    const rejExp = await api(
      baseUrl,
      '/api/transactions',
      {
        method: 'POST',
        body: JSON.stringify({
          txDate: '2026-12-17',
          txType: 'expense',
          amount: '500.00',
          description: 'অপ্রয়োজনীয় খরচ',
        }),
      },
      treasurerToken
    );
    await api(
      baseUrl,
      `/api/transactions/${rejExp.body.id}/reject`,
      { method: 'POST', body: JSON.stringify({ reason: 'Not budgeted' }) },
      adminToken
    );
    summary = calculateFundSummary(db);
    assert.equal(summary.totalApprovedExpensePoisha, 0);

    // 8. Valid Expense submitted by Treasurer, approved by Admin -> decreases balance
    const okExp = await api(
      baseUrl,
      '/api/transactions',
      {
        method: 'POST',
        body: JSON.stringify({
          txDate: '2026-12-17',
          txType: 'expense',
          amount: '250.25',
          bankAccountId: bank1.body.id,
          description: 'সভার আপ্যায়ন খরচ',
        }),
      },
      treasurerToken
    );
    await api(
      baseUrl,
      `/api/transactions/${okExp.body.id}/approve`,
      { method: 'POST', body: JSON.stringify({}) },
      adminToken
    );

    summary = calculateFundSummary(db);
    assert.equal(summary.totalApprovedExpensePoisha, 25025);
    assert.equal(summary.totalAvailableFundPoisha, 625025); // 5000 + 1500.50 - 250.25 = 6250.25

    // 9. Inter-bank transfer (bank1 -> bank2 of 1000.00): must NOT change income or expense!
    const xfer = await api(
      baseUrl,
      '/api/transactions',
      {
        method: 'POST',
        body: JSON.stringify({
          txDate: '2026-12-17',
          txType: 'bank_transfer',
          amount: '1000.00',
          bankAccountId: bank1.body.id,
          targetBankAccountId: bank2.body.id,
          description: 'আন্তঃব্যাংক তহবিল স্থানান্তর',
        }),
      },
      adminToken
    );
    await api(
      baseUrl,
      `/api/transactions/${xfer.body.id}/approve`,
      { method: 'POST', body: JSON.stringify({}) },
      treasurerToken
    );

    summary = calculateFundSummary(db);
    assert.equal(summary.totalApprovedIncomePoisha, 150050);
    assert.equal(summary.totalApprovedExpensePoisha, 25025);
    assert.equal(summary.totalAvailableFundPoisha, 625025);

    const banksAfter = calculateBankBalances(db);
    assert.equal(banksAfter[0].current_balance_poisha, 525025); // 5000 + 1500.50 - 250.25 - 1000 = 5250.25
    assert.equal(banksAfter[1].current_balance_poisha, 100000); // 0 + 1000 = 1000.00

    // 10. Approved transaction immutability + auditable reversal
    assert.throws(() => {
      db.prepare("UPDATE transactions SET amount_poisha = 1 WHERE id = ?").run(okExp.body.id);
    });

    const revRes = await api(
      baseUrl,
      `/api/transactions/${okExp.body.id}/reverse`,
      { method: 'POST', body: JSON.stringify({ reason: 'Wrong voucher amount entered' }) },
      treasurerToken
    );
    assert.equal(revRes.status, 201);
    await api(
      baseUrl,
      `/api/transactions/${revRes.body.id}/approve`,
      { method: 'POST', body: JSON.stringify({}) },
      adminToken
    );

    summary = calculateFundSummary(db);
    assert.equal(summary.totalApprovedExpensePoisha, 0);
    assert.equal(summary.totalAvailableFundPoisha, 650050);

    // 11. Audit log immutability trigger
    assert.throws(() => {
      db.prepare('DELETE FROM audit_logs').run();
    });
    assert.throws(() => {
      db.prepare("UPDATE audit_logs SET action = 'TAMPERED'").run();
    });

    // 12. Environment status endpoint: RBAC & zero raw secret exposure
    const unauthEnv = await api(baseUrl, '/api/settings/environment');
    assert.equal(unauthEnv.status, 401);

    const memberEnv = await api(baseUrl, '/api/settings/environment', {}, memberToken);
    assert.equal(memberEnv.status, 403);

    const adminEnv = await api(baseUrl, '/api/settings/environment', {}, adminToken);
    assert.equal(adminEnv.status, 200);
    assert.equal(adminEnv.body.activeStorage, 'sqlite+firebase');
    assert.equal(adminEnv.body.firebaseConfigured, true);
    assert.ok(Array.isArray(adminEnv.body.variables));
    const keys = adminEnv.body.variables.map((v: { key: string }) => v.key);
    assert.ok(keys.includes('VITE_SUPABASE_URL'));
    assert.ok(keys.includes('VITE_SUPABASE_ANON_KEY'));
    assert.ok(keys.includes('SUPABASE_SERVICE_ROLE_KEY'));
    assert.ok(keys.includes('ADMIN_PASSWORD'));
    assert.ok(keys.includes('SESSION_SECRET'));
    for (const v of adminEnv.body.variables) {
      assert.equal(typeof v.isConfigured, 'boolean');
      assert.equal('value' in v, false);
    }

    // 13. Member self-service photo update & security validation
    const badPhoto = await api(
      baseUrl,
      '/api/auth/me/photo',
      { method: 'PUT', body: JSON.stringify({ photoUrl: 'javascript:alert(1)' }) },
      memberToken
    );
    assert.equal(badPhoto.status, 400);

    const updatedPhoto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
    const selfPhoto = await api(
      baseUrl,
      '/api/auth/me/photo',
      { method: 'PUT', body: JSON.stringify({ photoUrl: updatedPhoto }) },
      memberToken
    );
    assert.equal(selfPhoto.status, 200);
    assert.equal(selfPhoto.body.user.photoUrl, updatedPhoto);

    // General member still cannot edit another member's profile or photo
    const forbiddenEditOther = await api(
      baseUrl,
      '/api/members/1',
      { method: 'PUT', body: JSON.stringify({ photoUrl: updatedPhoto }) },
      memberToken
    );
    assert.equal(forbiddenEditOther.status, 403);

    // 14. Admin branding & logo update persists & blocks non-admin
    const forbiddenSettings = await api(
      baseUrl,
      '/api/settings',
      { method: 'PUT', body: JSON.stringify({ orgNameEn: 'Hacked Name' }) },
      memberToken
    );
    assert.equal(forbiddenSettings.status, 403);

    const updateBranding = await api(
      baseUrl,
      '/api/settings',
      {
        method: 'PUT',
        body: JSON.stringify({
          orgNameBn: 'বন্ধুত্বের বন্ধন যুব সংঘ',
          orgNameEn: 'Bondhutter-Bondhon Updated',
          logoUrl: samplePhoto,
          address: 'মিরপুর, ঢাকা',
        }),
      },
      adminToken
    );
    assert.equal(updateBranding.status, 200);
    assert.equal(updateBranding.body.settings.logo_url, samplePhoto);
    assert.equal(updateBranding.body.settings.org_name_en, 'Bondhutter-Bondhon Updated');

    const bootAfter = await api(baseUrl, '/api/public/bootstrap');
    assert.equal(bootAfter.body.settings.logo_url, samplePhoto);

    // 15. Security headers & prototype pollution rejection
    const healthRaw = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRaw.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRaw.headers.get('x-powered-by'), null);
    assert.match(healthRaw.headers.get('cache-control') || '', /no-store/);

    const protoAttack = await api(
      baseUrl,
      '/api/settings',
      { method: 'PUT', body: '{"__proto__":{"polluted":true}}' },
      adminToken
    );
    assert.equal(protoAttack.status, 400);

    // 16. Server-side token revocation on logout & rate limiting on brute-force login
    const logoutRes = await api(
      baseUrl,
      '/api/auth/logout',
      { method: 'POST', body: JSON.stringify({}) },
      memberToken
    );
    assert.equal(logoutRes.status, 200);

    const reuseAfterLogout = await api(baseUrl, '/api/auth/me', {}, memberToken);
    assert.equal(reuseAfterLogout.status, 401);

    let got429 = false;
    for (let i = 0; i < 25; i++) {
      const attempt = await api(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'president', password: 'WrongPassword!' }),
      });
      if (attempt.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true);
  } finally {
    server.close();
    db.close();
  }
});
