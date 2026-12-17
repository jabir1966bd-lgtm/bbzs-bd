import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { DbInstance } from './db.ts';
import {
  calculateBankBalances,
  calculateFundSummary,
  canApproveTransaction,
  parseAmountToPoisha,
} from './accounting.ts';
import {
  createNotification,
  hasPermission,
  loadMemberAuthContext,
  requireAuth,
  requirePermission,
  writeAuditLog,
  type AuthedRequest,
} from './rbac.ts';
import {
  createRateLimiter,
  hashPassword,
  hasPrototypePollutionKey,
  maskBankAccountNumber,
  signSessionToken,
  validateSafeImageOrDocUrl,
  verifyPassword,
} from './security.ts';

function nextSequentialCode(
  db: DbInstance,
  table: string,
  column: string,
  prefix: string
): string {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM ${table}`)
    .get() as { cnt: number };
  const num = (row?.cnt || 0) + 1;
  return `${prefix}-${String(num).padStart(4, '0')}`;
}

export function createApp(db: DbInstance) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    }
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  app.use((req, res, next) => {
    if (req.body && hasPrototypePollutionKey(req.body)) {
      res.status(400).json({ error: 'Invalid payload structure' });
      return;
    }
    next();
  });

  const authRateLimiter = createRateLimiter(5 * 60 * 1000, 20);
  const auth = requireAuth(db);

  const isAdminClaimNeeded = (): boolean => {
    if (process.env.ADMIN_PASSWORD?.trim()) {
      return false;
    }
    const adminWithHash = db
      .prepare(
        `SELECT m.id FROM members m
         JOIN member_positions mp ON mp.member_id = m.id AND mp.ended_at IS NULL
         JOIN roles r ON r.id = mp.role_id
         WHERE r.is_admin = 1 AND m.status = 'active' AND m.password_hash IS NOT NULL
         LIMIT 1`
      )
      .get() as { id: number } | undefined;
    return !adminWithHash;
  };

  // ==================== PUBLIC / AUTH ROUTES ====================

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/public/bootstrap', (_req, res) => {
    const settings = db
      .prepare(
        `SELECT org_name_bn, org_name_en, org_type, logo_url, address, phone, email,
                establishment_year, default_language, default_theme,
                monthly_contribution_poisha, initial_deposit_poisha, membership_rules, contribution_rules
         FROM organization_settings WHERE id = 1`
      )
      .get();
    const positions = db
      .prepare('SELECT id, slug, name_bn, name_en FROM roles ORDER BY sort_order ASC, id ASC')
      .all();

    res.json({
      settings,
      needsAdminClaim: isAdminClaimNeeded(),
      positions,
    });
  });

  app.post('/api/auth/claim-admin', (req, res) => {
    const rate = authRateLimiter.check(`claim:${req.ip || 'unknown'}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: 'Too many requests. Please wait before trying again.' });
      return;
    }
    if (!isAdminClaimNeeded()) {
      res.status(403).json({ error: 'Admin account is already initialized' });
      return;
    }
    const { fullName, mobile, email, password } = req.body || {};
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long' });
      return;
    }

    const adminMember = db
      .prepare(
        `SELECT m.id, m.username FROM members m
         JOIN member_positions mp ON mp.member_id = m.id AND mp.ended_at IS NULL
         JOIN roles r ON r.id = mp.role_id
         WHERE r.is_admin = 1
         ORDER BY m.id ASC LIMIT 1`
      )
      .get() as { id: number; username: string } | undefined;

    if (!adminMember) {
      res.status(500).json({ error: 'Initial admin slot missing' });
      return;
    }

    const passwordHash = hashPassword(password);
    db.prepare(
      `UPDATE members
       SET password_hash = ?,
           full_name = COALESCE(NULLIF(?, ''), full_name),
           mobile = COALESCE(NULLIF(?, ''), mobile),
           email = COALESCE(?, email),
           status = 'active',
           must_change_password = 0,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      passwordHash,
      typeof fullName === 'string' ? fullName.trim() : '',
      typeof mobile === 'string' ? mobile.trim() : '',
      typeof email === 'string' ? email.trim() : '',
      adminMember.id
    );

    const ctx = loadMemberAuthContext(db, adminMember.id);
    if (!ctx) {
      res.status(500).json({ error: 'Failed to load admin profile' });
      return;
    }

    writeAuditLog(db, {
      actorMemberId: ctx.id,
      actorName: ctx.fullName,
      action: 'ADMIN_ACCOUNT_CLAIMED',
      entityType: 'member',
      recordId: ctx.id,
      newValue: { username: ctx.username },
      ipAddress: req.ip,
    });

    const token = signSessionToken(ctx.id, ctx.username, ctx.tokenVersion);
    res.json({ token, user: ctx });
  });

  app.post('/api/auth/login', (req, res) => {
    const { identifier, password } = req.body || {};
    if (typeof identifier !== 'string' || typeof password !== 'string' || !identifier.trim() || !password) {
      res.status(400).json({ error: 'Username/Mobile/Member ID and password are required' });
      return;
    }
    const cleanId = identifier.trim();
    const rate = authRateLimiter.check(`login:${req.ip || 'unknown'}:${cleanId.toLowerCase()}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: 'Too many login attempts. Please try again in a few minutes.' });
      return;
    }
    const member = db
      .prepare(
        `SELECT id, username, full_name, password_hash, status
         FROM members
         WHERE LOWER(username) = LOWER(?)
            OR LOWER(member_code) = LOWER(?)
            OR mobile = ?
         LIMIT 1`
      )
      .get(cleanId, cleanId, cleanId) as
      | { id: number; username: string; full_name: string; password_hash: string | null; status: string }
      | undefined;

    if (!member || !verifyPassword(password, member.password_hash)) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }
    if (member.status !== 'active') {
      res.status(403).json({ error: `Account is currently ${member.status}. Administrator approval required.` });
      return;
    }

    const ctx = loadMemberAuthContext(db, member.id);
    if (!ctx) {
      res.status(403).json({ error: 'Unable to authenticate active member role' });
      return;
    }

    writeAuditLog(db, {
      actorMemberId: ctx.id,
      actorName: ctx.fullName,
      action: 'USER_LOGIN',
      entityType: 'auth',
      recordId: ctx.id,
      ipAddress: req.ip,
    });

    const token = signSessionToken(ctx.id, ctx.username, ctx.tokenVersion);
    res.json({ token, user: ctx });
  });

  // Public membership application (always saved as pending; never auto-activated)
  app.post('/api/auth/apply', (req, res) => {
    const rate = authRateLimiter.check(`apply:${req.ip || 'unknown'}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: 'Too many applications submitted. Please wait before trying again.' });
      return;
    }
    const {
      fullName,
      mobile,
      email = '',
      address = '',
      photoUrl = '',
      nomineeName = '',
      nomineeRelation = '',
      nomineeMobile = '',
      password,
    } = req.body || {};

    if (typeof fullName !== 'string' || fullName.trim().length < 2) {
      res.status(400).json({ error: 'Full name is required' });
      return;
    }
    if (typeof mobile !== 'string' || mobile.trim().length < 6) {
      res.status(400).json({ error: 'Valid mobile number is required' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters' });
      return;
    }

    let safePhoto = '';
    try {
      safePhoto = validateSafeImageOrDocUrl(photoUrl);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM members WHERE mobile = ?')
      .get(mobile.trim()) as { id: number } | undefined;
    if (existing) {
      res.status(409).json({ error: 'A member or application with this mobile number already exists' });
      return;
    }

    const year = new Date().getFullYear();
    const memberCode = nextSequentialCode(db, 'members', 'member_code', `BBZS-${year}`);
    const username = `m_${mobile.trim().replace(/\D+/g, '').slice(-8)}_${Math.floor(100 + Math.random() * 900)}`;
    const hash = hashPassword(password);

    const insertRes = db
      .prepare(
        `INSERT INTO members (
          member_code, username, password_hash, full_name, mobile, email, address, photo_url,
          nominee_name, nominee_relation, nominee_mobile, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
      )
      .run(
        memberCode,
        username,
        hash,
        fullName.trim(),
        mobile.trim(),
        String(email || '').trim(),
        String(address || '').trim(),
        safePhoto,
        String(nomineeName || '').trim(),
        String(nomineeRelation || '').trim(),
        String(nomineeMobile || '').trim()
      );

    const newMemberId = Number(insertRes.lastInsertRowid);
    const generalRole = db.prepare("SELECT id FROM roles WHERE slug = 'general_member'").get() as { id: number } | undefined;
    if (generalRole) {
      db.prepare('INSERT INTO member_positions (member_id, role_id, is_primary) VALUES (?, ?, 1)').run(
        newMemberId,
        generalRole.id
      );
    }

    createNotification(db, {
      requiredPermission: 'approve_members',
      title: 'নতুন সদস্যপদের আবেদন',
      message: `${fullName.trim()} (${mobile.trim()}) সদস্যপদের জন্য আবেদন করেছেন।`,
      category: 'membership',
      relatedEntityType: 'member',
      relatedEntityId: newMemberId,
    });

    writeAuditLog(db, {
      actorMemberId: null,
      actorName: fullName.trim(),
      action: 'MEMBERSHIP_APPLICATION_SUBMITTED',
      entityType: 'member',
      recordId: newMemberId,
      newValue: { memberCode, fullName: fullName.trim(), status: 'pending' },
      ipAddress: req.ip,
    });

    res.status(201).json({
      message: 'Application submitted and pending administrator approval',
      memberCode,
      username,
    });
  });

  app.get('/api/auth/me', auth, (req: AuthedRequest, res) => {
    res.json({ user: req.authMember });
  });

  app.post('/api/auth/logout', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const payload = req.authTokenPayload;
    if (payload?.jti) {
      db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(Math.floor(Date.now() / 1000));
      db.prepare('INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)').run(
        payload.jti,
        payload.exp
      );
    }
    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'USER_LOGOUT',
      entityType: 'auth',
      recordId: actor.id,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  app.post('/api/auth/logout-all', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    db.prepare("UPDATE members SET token_version = token_version + 1, updated_at = datetime('now') WHERE id = ?").run(
      actor.id
    );
    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'ALL_SESSIONS_REVOKED',
      entityType: 'auth',
      recordId: actor.id,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const rate = authRateLimiter.check(`chpwd:${actor.id}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: 'Too many password change attempts. Please wait.' });
      return;
    }
    const { currentPassword, newPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters' });
      return;
    }
    const row = db.prepare('SELECT password_hash FROM members WHERE id = ?').get(actor.id) as {
      password_hash: string | null;
    };
    if (!verifyPassword(String(currentPassword || ''), row.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect' });
      return;
    }
    db.prepare(
      "UPDATE members SET password_hash = ?, must_change_password = 0, token_version = token_version + 1, updated_at = datetime('now') WHERE id = ?"
    ).run(hashPassword(newPassword), actor.id);

    const updatedCtx = loadMemberAuthContext(db, actor.id);
    const freshToken = updatedCtx ? signSessionToken(updatedCtx.id, updatedCtx.username, updatedCtx.tokenVersion) : undefined;

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'PASSWORD_CHANGED',
      entityType: 'member',
      recordId: actor.id,
      ipAddress: req.ip,
    });

    res.json({ ok: true, token: freshToken, user: updatedCtx });
  });

  app.put('/api/auth/preferences', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const { preferredLanguage, preferredTheme } = req.body || {};
    const lang = preferredLanguage === 'en' ? 'en' : preferredLanguage === 'bn' ? 'bn' : actor.preferredLanguage;
    const theme = preferredTheme === 'dark' ? 'dark' : preferredTheme === 'light' ? 'light' : actor.preferredTheme;
    db.prepare("UPDATE members SET preferred_language = ?, preferred_theme = ?, updated_at = datetime('now') WHERE id = ?").run(
      lang,
      theme,
      actor.id
    );
    res.json({ user: loadMemberAuthContext(db, actor.id) });
  });

  app.put('/api/auth/me/photo', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const { photoUrl = '' } = req.body || {};
    let safePhoto = '';
    try {
      safePhoto = validateSafeImageOrDocUrl(photoUrl);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }

    db.prepare("UPDATE members SET photo_url = ?, updated_at = datetime('now') WHERE id = ?").run(
      safePhoto,
      actor.id
    );

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'MEMBER_PHOTO_UPDATED',
      entityType: 'member',
      recordId: actor.id,
      newValue: { hasPhoto: Boolean(safePhoto) },
      ipAddress: req.ip,
    });

    res.json({ user: loadMemberAuthContext(db, actor.id) });
  });

  // ==================== DASHBOARD ====================

  app.get('/api/dashboard', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const canViewFinancials = hasPermission(actor, 'view_financials');
    const canViewMembers = hasPermission(actor, 'view_members');

    const memberStats = db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
          SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) AS suspended
         FROM members`
      )
      .get() as { total: number; active: number; pending: number; suspended: number };

    const summary = canViewFinancials ? calculateFundSummary(db) : null;

    const myStats = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN status = 'approved' AND entry_kind = 'income' THEN amount_poisha ELSE 0 END), 0) AS approved_contributions_poisha,
          COALESCE(SUM(CASE WHEN status = 'pending' AND entry_kind = 'income' THEN amount_poisha ELSE 0 END), 0) AS pending_contributions_poisha
         FROM transactions WHERE member_id = ?`
      )
      .get(actor.id) as { approved_contributions_poisha: number; pending_contributions_poisha: number };

    const monthlySeries = canViewFinancials
      ? (db
          .prepare(
            `SELECT
              substr(tx_date, 1, 7) AS month,
              COALESCE(SUM(CASE WHEN entry_kind = 'income' THEN amount_poisha ELSE 0 END), 0) AS income_poisha,
              COALESCE(SUM(CASE WHEN entry_kind = 'expense' THEN amount_poisha ELSE 0 END), 0) AS expense_poisha
             FROM transactions
             WHERE status = 'approved'
             GROUP BY substr(tx_date, 1, 7)
             ORDER BY month DESC
             LIMIT 6`
          )
          .all() as Array<{ month: string; income_poisha: number; expense_poisha: number }>).reverse()
      : [];

    const recentTransactions = db
      .prepare(
        `SELECT t.id, t.transaction_code, t.tx_date, t.tx_type, t.entry_kind, t.amount_poisha,
                t.description, t.status, t.submitted_by, t.created_at,
                m.full_name AS member_name, s.full_name AS submitted_by_name,
                c.name_bn AS category_name_bn, c.name_en AS category_name_en
         FROM transactions t
         LEFT JOIN members m ON m.id = t.member_id
         LEFT JOIN members s ON s.id = t.submitted_by
         LEFT JOIN expense_categories c ON c.id = t.category_id
         ${canViewFinancials ? '' : 'WHERE t.member_id = ? OR t.submitted_by = ?'}
         ORDER BY t.id DESC
         LIMIT 8`
      )
      .all(...(canViewFinancials ? [] : [actor.id, actor.id]));

    const announcements = db
      .prepare(
        `SELECT a.*, m.full_name AS author_name
         FROM announcements a
         LEFT JOIN members m ON m.id = a.published_by
         WHERE a.is_active = 1
         ORDER BY a.id DESC LIMIT 5`
      )
      .all();

    res.json({
      memberStats: canViewMembers ? memberStats : null,
      financialSummary: summary,
      myStats,
      monthlySeries,
      recentTransactions,
      announcements,
    });
  });

  // ==================== MEMBERS ====================

  app.get('/api/members', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const canViewAll = hasPermission(actor, 'view_members');
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const roleFilter = typeof req.query.roleId === 'string' ? Number(req.query.roleId) : 0;

    let sql = `
      SELECT m.id, m.member_code, m.username, m.full_name, m.mobile, m.email, m.address,
             m.photo_url, m.nominee_name, m.nominee_relation, m.nominee_mobile, m.nominee_nid,
             m.membership_date, m.status, m.notes, m.created_at,
             r.id AS role_id, r.slug AS role_slug, r.name_bn AS role_name_bn, r.name_en AS role_name_en,
             COALESCE((
               SELECT SUM(t.amount_poisha) FROM transactions t
               WHERE t.member_id = m.id AND t.status = 'approved' AND t.entry_kind = 'income'
             ), 0) AS total_contribution_poisha
      FROM members m
      LEFT JOIN member_positions mp ON mp.member_id = m.id AND mp.ended_at IS NULL AND mp.is_primary = 1
      LEFT JOIN roles r ON r.id = mp.role_id
      WHERE 1=1
    `;
    const params: Array<string | number> = [];

    if (!canViewAll) {
      sql += ' AND m.id = ?';
      params.push(actor.id);
    }
    if (statusFilter && statusFilter !== 'all') {
      sql += ' AND m.status = ?';
      params.push(statusFilter);
    }
    if (roleFilter > 0) {
      sql += ' AND r.id = ?';
      params.push(roleFilter);
    }
    if (search) {
      sql += ' AND (LOWER(m.full_name) LIKE ? OR LOWER(m.member_code) LIKE ? OR LOWER(m.mobile) LIKE ? OR LOWER(m.username) LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }

    sql += ' ORDER BY m.id ASC';
    const members = db.prepare(sql).all(...params);
    res.json({ members });
  });

  app.get('/api/members/:id', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const targetId = Number(req.params.id);
    if (!hasPermission(actor, 'view_members') && actor.id !== targetId) {
      res.status(403).json({ error: 'Permission denied' });
      return;
    }

    const member = db
      .prepare(
        `SELECT m.id, m.member_code, m.username, m.full_name, m.mobile, m.email, m.address,
                m.photo_url, m.nominee_name, m.nominee_relation, m.nominee_mobile, m.nominee_nid,
                m.membership_date, m.status, m.notes, m.created_at,
                r.id AS role_id, r.slug AS role_slug, r.name_bn AS role_name_bn, r.name_en AS role_name_en
         FROM members m
         LEFT JOIN member_positions mp ON mp.member_id = m.id AND mp.ended_at IS NULL AND mp.is_primary = 1
         LEFT JOIN roles r ON r.id = mp.role_id
         WHERE m.id = ?`
      )
      .get(targetId);

    if (!member) {
      res.status(404).json({ error: 'Member not found' });
      return;
    }

    const transactions = db
      .prepare(
        `SELECT t.id, t.transaction_code, t.tx_date, t.tx_type, t.entry_kind, t.amount_poisha,
                t.description, t.status, t.created_at, c.name_bn AS category_name_bn, c.name_en AS category_name_en
         FROM transactions t
         LEFT JOIN expense_categories c ON c.id = t.category_id
         WHERE t.member_id = ?
         ORDER BY t.tx_date DESC, t.id DESC`
      )
      .all(targetId);

    res.json({ member, transactions });
  });

  app.post('/api/members', auth, requirePermission('add_members'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const {
      fullName,
      mobile,
      email = '',
      address = '',
      photoUrl = '',
      nomineeName = '',
      nomineeRelation = '',
      nomineeMobile = '',
      nomineeNid = '',
      membershipDate,
      roleId,
      username,
      password,
      status = 'active',
      notes = '',
    } = req.body || {};

    if (typeof fullName !== 'string' || fullName.trim().length < 2) {
      res.status(400).json({ error: 'Full name is required' });
      return;
    }
    if (typeof mobile !== 'string' || mobile.trim().length < 6) {
      res.status(400).json({ error: 'Mobile number is required' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Initial password must be at least 8 characters' });
      return;
    }

    let safePhoto = '';
    try {
      safePhoto = validateSafeImageOrDocUrl(photoUrl);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }

    const allowedStatuses = ['pending', 'active'];
    const targetStatus =
      allowedStatuses.includes(status) && (status === 'pending' || hasPermission(actor, 'approve_members'))
        ? status
        : 'pending';

    const year = new Date().getFullYear();
    const memberCode = nextSequentialCode(db, 'members', 'member_code', `BBZS-${year}`);
    const cleanUsername =
      typeof username === 'string' && username.trim().length >= 3
        ? username.trim().toLowerCase()
        : `m_${mobile.trim().replace(/\D+/g, '').slice(-8)}_${Math.floor(10 + Math.random() * 89)}`;

    try {
      const insertRes = db
        .prepare(
          `INSERT INTO members (
            member_code, username, password_hash, full_name, mobile, email, address,
            photo_url, nominee_name, nominee_relation, nominee_mobile, nominee_nid,
            membership_date, status, must_change_password, notes,
            approved_by, approved_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .run(
          memberCode,
          cleanUsername,
          hashPassword(password),
          fullName.trim(),
          mobile.trim(),
          String(email || '').trim(),
          String(address || '').trim(),
          safePhoto,
          String(nomineeName || '').trim(),
          String(nomineeRelation || '').trim(),
          String(nomineeMobile || '').trim(),
          String(nomineeNid || '').trim(),
          membershipDate || new Date().toISOString().slice(0, 10),
          targetStatus,
          String(notes || '').trim(),
          targetStatus === 'active' ? actor.id : null,
          targetStatus === 'active' ? new Date().toISOString() : null
        );

      const newId = Number(insertRes.lastInsertRowid);
      const assignedRoleId =
        Number(roleId) > 0
          ? Number(roleId)
          : ((db.prepare("SELECT id FROM roles WHERE slug = 'general_member'").get() as { id: number })?.id || 1);

      db.prepare('INSERT INTO member_positions (member_id, role_id, is_primary, assigned_by) VALUES (?, ?, 1, ?)').run(
        newId,
        assignedRoleId,
        actor.id
      );

      writeAuditLog(db, {
        actorMemberId: actor.id,
        actorName: actor.fullName,
        action: 'MEMBER_CREATED',
        entityType: 'member',
        recordId: newId,
        newValue: { memberCode, fullName: fullName.trim(), roleId: assignedRoleId, status: targetStatus },
        ipAddress: req.ip,
      });

      res.status(201).json({ id: newId, memberCode, username: cleanUsername, status: targetStatus });
    } catch (err) {
      res.status(409).json({ error: (err as Error).message });
    }
  });

  app.put('/api/members/:id', auth, requirePermission('edit_members'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const targetId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM members WHERE id = ?').get(targetId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Member not found' });
      return;
    }

    const {
      fullName,
      mobile,
      email,
      address,
      photoUrl,
      nomineeName,
      nomineeRelation,
      nomineeMobile,
      nomineeNid,
      membershipDate,
      roleId,
      notes,
    } = req.body || {};

    let safePhoto = existing.photo_url as string;
    if (photoUrl !== undefined) {
      try {
        safePhoto = validateSafeImageOrDocUrl(photoUrl);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
        return;
      }
    }

    db.prepare(
      `UPDATE members SET
        full_name = ?, mobile = ?, email = ?, address = ?, photo_url = ?,
        nominee_name = ?, nominee_relation = ?, nominee_mobile = ?, nominee_nid = ?,
        membership_date = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      typeof fullName === 'string' && fullName.trim() ? fullName.trim() : String(existing.full_name || ''),
      typeof mobile === 'string' && mobile.trim() ? mobile.trim() : String(existing.mobile || ''),
      email !== undefined ? String(email).trim() : String(existing.email || ''),
      address !== undefined ? String(address).trim() : String(existing.address || ''),
      safePhoto,
      nomineeName !== undefined ? String(nomineeName).trim() : String(existing.nominee_name || ''),
      nomineeRelation !== undefined ? String(nomineeRelation).trim() : String(existing.nominee_relation || ''),
      nomineeMobile !== undefined ? String(nomineeMobile).trim() : String(existing.nominee_mobile || ''),
      nomineeNid !== undefined ? String(nomineeNid).trim() : String(existing.nominee_nid || ''),
      membershipDate ? String(membershipDate) : String(existing.membership_date || ''),
      notes !== undefined ? String(notes).trim() : String(existing.notes || ''),
      targetId
    );

    if (Number(roleId) > 0 && (hasPermission(actor, 'manage_roles') || actor.isAdmin)) {
      const currentPos = db
        .prepare('SELECT id, role_id FROM member_positions WHERE member_id = ? AND ended_at IS NULL AND is_primary = 1')
        .get(targetId) as { id: number; role_id: number } | undefined;

      if (!currentPos || currentPos.role_id !== Number(roleId)) {
        if (currentPos) {
          db.prepare("UPDATE member_positions SET ended_at = datetime('now') WHERE id = ?").run(currentPos.id);
        }
        db.prepare('INSERT INTO member_positions (member_id, role_id, is_primary, assigned_by) VALUES (?, ?, 1, ?)').run(
          targetId,
          Number(roleId),
          actor.id
        );
      }
    }

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'MEMBER_UPDATED',
      entityType: 'member',
      recordId: targetId,
      previousValue: { fullName: existing.full_name, mobile: existing.mobile },
      newValue: { fullName, mobile, roleId },
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  });

  app.post('/api/members/:id/status', auth, requirePermission('approve_members', 'edit_members'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const targetId = Number(req.params.id);
    const { status, notes = '' } = req.body || {};
    const valid = ['pending', 'active', 'suspended', 'resigned', 'expelled'];
    if (!valid.includes(status)) {
      res.status(400).json({ error: 'Invalid membership status' });
      return;
    }
    if (targetId === actor.id && status !== 'active') {
      res.status(400).json({ error: 'You cannot deactivate your own active session account' });
      return;
    }

    const existing = db.prepare('SELECT id, full_name, status FROM members WHERE id = ?').get(targetId) as
      | { id: number; full_name: string; status: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Member not found' });
      return;
    }

    db.prepare(
      `UPDATE members
       SET status = ?, notes = CASE WHEN ? != '' THEN ? ELSE notes END,
           approved_by = CASE WHEN ? = 'active' THEN ? ELSE approved_by END,
           approved_at = CASE WHEN ? = 'active' THEN datetime('now') ELSE approved_at END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(status, String(notes), String(notes), status, actor.id, status, targetId);

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'MEMBER_STATUS_CHANGED',
      entityType: 'member',
      recordId: targetId,
      previousValue: { status: existing.status },
      newValue: { status, notes },
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  });

  app.post('/api/members/:id/reset-password', auth, requirePermission('edit_members', 'manage_roles'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const targetId = Number(req.params.id);
    const { newPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters' });
      return;
    }
    db.prepare(
      "UPDATE members SET password_hash = ?, must_change_password = 1, token_version = token_version + 1, updated_at = datetime('now') WHERE id = ?"
    ).run(
      hashPassword(newPassword),
      targetId
    );
    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'MEMBER_PASSWORD_RESET',
      entityType: 'member',
      recordId: targetId,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  // ==================== ROLES & PERMISSIONS ====================

  app.get('/api/roles', auth, (_req, res) => {
    const roles = db.prepare('SELECT * FROM roles ORDER BY sort_order ASC, id ASC').all() as unknown as Array<{
      id: number;
      slug: string;
      name_bn: string;
      name_en: string;
      description: string;
      is_admin: number;
      is_system: number;
      sort_order: number;
    }>;
    const permissions = db.prepare('SELECT * FROM permissions ORDER BY id ASC').all();
    const rolePerms = db.prepare('SELECT role_id, permission_id FROM role_permissions').all() as unknown as Array<{
      role_id: number;
      permission_id: number;
    }>;

    const permsByRole = new Map<number, number[]>();
    for (const rp of rolePerms) {
      const list = permsByRole.get(rp.role_id) || [];
      list.push(rp.permission_id);
      permsByRole.set(rp.role_id, list);
    }

    res.json({
      roles: roles.map((r) => ({ ...r, permissionIds: permsByRole.get(r.id) || [] })),
      permissions,
    });
  });

  app.post('/api/roles', auth, requirePermission('manage_roles'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const { nameBn, nameEn, description = '', permissionIds = [] } = req.body || {};
    if (typeof nameBn !== 'string' || !nameBn.trim() || typeof nameEn !== 'string' || !nameEn.trim()) {
      res.status(400).json({ error: 'Both Bangla and English role names are required' });
      return;
    }
    const slug = `${nameEn.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString().slice(-4)}`;
    const insertRes = db
      .prepare('INSERT INTO roles (slug, name_bn, name_en, description, is_admin, is_system, sort_order) VALUES (?, ?, ?, ?, 0, 0, 50)')
      .run(slug, nameBn.trim(), nameEn.trim(), String(description || '').trim());
    const roleId = Number(insertRes.lastInsertRowid);

    if (Array.isArray(permissionIds)) {
      const ins = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
      for (const pid of permissionIds) {
        if (Number(pid) > 0) ins.run(roleId, Number(pid));
      }
    }

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'ROLE_CREATED',
      entityType: 'role',
      recordId: roleId,
      newValue: { nameBn, nameEn, permissionIds },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: roleId, slug });
  });

  app.put('/api/roles/:id', auth, requirePermission('manage_roles'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const roleId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM roles WHERE id = ?').get(roleId) as
      | { id: number; name_bn: string; name_en: string; is_admin: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Role not found' });
      return;
    }

    const { nameBn, nameEn, description, permissionIds } = req.body || {};
    db.prepare(
      `UPDATE roles SET
        name_bn = COALESCE(NULLIF(?, ''), name_bn),
        name_en = COALESCE(NULLIF(?, ''), name_en),
        description = COALESCE(?, description),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      typeof nameBn === 'string' ? nameBn.trim() : '',
      typeof nameEn === 'string' ? nameEn.trim() : '',
      description !== undefined ? String(description).trim() : null,
      roleId
    );

    if (Array.isArray(permissionIds) && existing.is_admin === 0) {
      db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(roleId);
      const ins = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
      for (const pid of permissionIds) {
        if (Number(pid) > 0) ins.run(roleId, Number(pid));
      }
    }

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'ROLE_PERMISSIONS_UPDATED',
      entityType: 'role',
      recordId: roleId,
      previousValue: { nameBn: existing.name_bn, nameEn: existing.name_en },
      newValue: { nameBn, nameEn, permissionIds },
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  });

  // ==================== FINANCIAL TRANSACTIONS & APPROVALS ====================

  app.get('/api/categories', auth, (_req, res) => {
    const categories = db.prepare('SELECT * FROM expense_categories ORDER BY kind ASC, id ASC').all();
    res.json({ categories });
  });

  app.post('/api/categories', auth, requirePermission('manage_settings'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const { nameBn, nameEn, kind } = req.body || {};
    if (!nameBn?.trim() || !nameEn?.trim() || !['income', 'expense'].includes(kind)) {
      res.status(400).json({ error: 'Category Bangla name, English name, and valid kind required' });
      return;
    }
    const code = `${kind === 'income' ? 'inc' : 'exp'}_${Date.now().toString().slice(-6)}`;
    const result = db
      .prepare('INSERT INTO expense_categories (code, name_bn, name_en, kind) VALUES (?, ?, ?, ?)')
      .run(code, nameBn.trim(), nameEn.trim(), kind);

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'CATEGORY_CREATED',
      entityType: 'category',
      recordId: Number(result.lastInsertRowid),
      newValue: { nameBn, nameEn, kind },
      ipAddress: req.ip,
    });
    res.status(201).json({ id: Number(result.lastInsertRowid), code });
  });

  app.get('/api/transactions', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const canViewAll = hasPermission(actor, 'view_financials');
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const entryKind = typeof req.query.entryKind === 'string' ? req.query.entryKind.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    let sql = `
      SELECT t.*,
             m.full_name AS member_name, m.member_code,
             s.full_name AS submitted_by_name,
             a.full_name AS approved_by_name,
             c.name_bn AS category_name_bn, c.name_en AS category_name_en,
             b.bank_name AS bank_name,
             tb.bank_name AS target_bank_name,
             p.name AS project_name
      FROM transactions t
      LEFT JOIN members m ON m.id = t.member_id
      LEFT JOIN members s ON s.id = t.submitted_by
      LEFT JOIN members a ON a.id = t.approved_by
      LEFT JOIN expense_categories c ON c.id = t.category_id
      LEFT JOIN bank_accounts b ON b.id = t.bank_account_id
      LEFT JOIN bank_accounts tb ON tb.id = t.target_bank_account_id
      LEFT JOIN projects p ON p.id = t.project_id
      WHERE 1=1
    `;
    const params: Array<string | number> = [];

    if (!canViewAll) {
      sql += ' AND (t.member_id = ? OR t.submitted_by = ?)';
      params.push(actor.id, actor.id);
    }
    if (status && status !== 'all') {
      sql += ' AND t.status = ?';
      params.push(status);
    }
    if (entryKind && entryKind !== 'all') {
      sql += ' AND t.entry_kind = ?';
      params.push(entryKind);
    }
    if (search) {
      sql += ' AND (LOWER(t.transaction_code) LIKE ? OR LOWER(t.description) LIKE ? OR LOWER(COALESCE(m.full_name, \'\')) LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    sql += ' ORDER BY t.tx_date DESC, t.id DESC';
    const transactions = db.prepare(sql).all(...params);
    const summary = canViewAll ? calculateFundSummary(db) : null;
    res.json({ transactions, summary });
  });

  app.post('/api/transactions', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const {
      txDate,
      txType,
      amount,
      categoryId = null,
      memberId = null,
      bankAccountId = null,
      targetBankAccountId = null,
      projectId = null,
      description,
      receiptName = '',
      receiptDataUrl = '',
      idempotencyKey = null,
    } = req.body || {};

    const incomeTypes = ['member_contribution', 'initial_deposit', 'monthly_contribution', 'donation', 'other_income'];
    const transferTypes = ['bank_deposit', 'bank_withdrawal', 'bank_transfer'];

    let entryKind: 'income' | 'expense' | 'transfer';
    if (incomeTypes.includes(txType)) {
      if (!hasPermission(actor, 'record_deposits')) {
        res.status(403).json({ error: 'Permission denied to record deposits' });
        return;
      }
      entryKind = 'income';
    } else if (txType === 'expense') {
      if (!hasPermission(actor, 'record_expenses')) {
        res.status(403).json({ error: 'Permission denied to record expenses' });
        return;
      }
      entryKind = 'expense';
    } else if (transferTypes.includes(txType)) {
      if (!hasPermission(actor, 'manage_banks')) {
        res.status(403).json({ error: 'Permission denied to record bank transfers' });
        return;
      }
      entryKind = 'transfer';
    } else {
      res.status(400).json({ error: 'Unsupported transaction type' });
      return;
    }

    let amountPoisha: number;
    try {
      amountPoisha = parseAmountToPoisha(amount);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }

    if (typeof description !== 'string' || description.trim().length < 2) {
      res.status(400).json({ error: 'Transaction description is required' });
      return;
    }

    if (txType === 'bank_transfer') {
      if (!bankAccountId || !targetBankAccountId || Number(bankAccountId) === Number(targetBankAccountId)) {
        res.status(400).json({ error: 'Different source and destination bank accounts are required for transfer' });
        return;
      }
    } else if ((txType === 'bank_deposit' || txType === 'bank_withdrawal') && !bankAccountId) {
      res.status(400).json({ error: 'Bank account is required' });
      return;
    }

    let safeReceipt = '';
    try {
      safeReceipt = validateSafeImageOrDocUrl(receiptDataUrl);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }

    // Duplicate prevention via idempotencyKey
    if (typeof idempotencyKey === 'string' && idempotencyKey.trim()) {
      const dup = db.prepare('SELECT id, transaction_code, status FROM transactions WHERE idempotency_key = ?').get(idempotencyKey.trim()) as
        | { id: number; transaction_code: string; status: string }
        | undefined;
      if (dup) {
        res.status(409).json({ error: 'Duplicate submission prevented', existing: dup });
        return;
      }
    }

    const txCode = nextSequentialCode(db, 'transactions', 'transaction_code', `TX-${new Date().getFullYear()}`);
    const cleanDate = typeof txDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(txDate) ? txDate : new Date().toISOString().slice(0, 10);

    const insertRes = db
      .prepare(
        `INSERT INTO transactions (
          transaction_code, idempotency_key, tx_date, tx_type, entry_kind, amount_poisha,
          category_id, member_id, bank_account_id, target_bank_account_id, project_id,
          description, receipt_name, receipt_data_url, status, submitted_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .run(
        txCode,
        typeof idempotencyKey === 'string' && idempotencyKey.trim() ? idempotencyKey.trim() : null,
        cleanDate,
        txType,
        entryKind,
        amountPoisha,
        categoryId ? Number(categoryId) : null,
        memberId ? Number(memberId) : null,
        bankAccountId ? Number(bankAccountId) : null,
        targetBankAccountId ? Number(targetBankAccountId) : null,
        projectId ? Number(projectId) : null,
        description.trim(),
        String(receiptName || '').trim(),
        safeReceipt,
        actor.id
      );

    const txId = Number(insertRes.lastInsertRowid);
    if (projectId && entryKind === 'expense') {
      db.prepare('INSERT OR IGNORE INTO project_expenses (project_id, transaction_id, notes) VALUES (?, ?, ?)').run(
        Number(projectId),
        txId,
        description.trim()
      );
    }

    db.prepare(
      'INSERT INTO transaction_approvals (transaction_id, action, actor_member_id, remarks) VALUES (?, ?, ?, ?)'
    ).run(txId, 'submitted', actor.id, description.trim());

    createNotification(db, {
      requiredPermission: 'approve_transactions',
      title: 'নতুন লেনদেন অনুমোদনের অপেক্ষায়',
      message: `${actor.fullName} ৳${(amountPoisha / 100).toFixed(2)} মূল্যের একটি লেনদেন (${txCode}) জমা দিয়েছেন।`,
      category: 'transaction',
      relatedEntityType: 'transaction',
      relatedEntityId: txId,
    });

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'TRANSACTION_SUBMITTED',
      entityType: 'transaction',
      recordId: txId,
      newValue: { txCode, txType, entryKind, amountPoisha, status: 'pending' },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: txId, transactionCode: txCode, status: 'pending' });
  });

  app.post('/api/transactions/:id/approve', auth, requirePermission('approve_transactions'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const txId = Number(req.params.id);
    const { remarks = '' } = req.body || {};

    const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as
      | { id: number; transaction_code: string; status: string; submitted_by: number; amount_poisha: number }
      | undefined;

    if (!tx) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }
    if (tx.status !== 'pending') {
      res.status(400).json({ error: `Only pending transactions can be approved (current: ${tx.status})` });
      return;
    }

    const settings = db.prepare('SELECT allow_self_approval FROM organization_settings WHERE id = 1').get() as {
      allow_self_approval: number;
    };
    if (!canApproveTransaction(tx.submitted_by, actor.id, settings.allow_self_approval === 1)) {
      res.status(403).json({ error: 'Approvers cannot approve their own submitted transaction' });
      return;
    }

    db.prepare(
      `UPDATE transactions
       SET status = 'approved', approved_by = ?, approved_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ? AND status = 'pending'`
    ).run(actor.id, txId);

    db.prepare(
      'INSERT INTO transaction_approvals (transaction_id, action, actor_member_id, remarks) VALUES (?, ?, ?, ?)'
    ).run(txId, 'approved', actor.id, String(remarks || '').trim());

    createNotification(db, {
      recipientMemberId: tx.submitted_by,
      title: 'লেনদেন অনুমোদিত হয়েছে',
      message: `আপনার দাখিলকৃত লেনদেন ${tx.transaction_code} (৳${(tx.amount_poisha / 100).toFixed(2)}) অনুমোদিত হয়েছে।`,
      category: 'approval',
      relatedEntityType: 'transaction',
      relatedEntityId: txId,
    });

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'TRANSACTION_APPROVED',
      entityType: 'transaction',
      recordId: txId,
      previousValue: { status: 'pending' },
      newValue: { status: 'approved', remarks },
      ipAddress: req.ip,
    });

    res.json({ ok: true, status: 'approved' });
  });

  app.post('/api/transactions/:id/reject', auth, requirePermission('approve_transactions'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const txId = Number(req.params.id);
    const { reason = '' } = req.body || {};
    if (typeof reason !== 'string' || reason.trim().length < 2) {
      res.status(400).json({ error: 'Rejection reason is required' });
      return;
    }

    const tx = db.prepare('SELECT id, transaction_code, status, submitted_by FROM transactions WHERE id = ?').get(txId) as
      | { id: number; transaction_code: string; status: string; submitted_by: number }
      | undefined;

    if (!tx) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }
    if (tx.status !== 'pending') {
      res.status(400).json({ error: 'Only pending transactions can be rejected' });
      return;
    }

    db.prepare(
      `UPDATE transactions
       SET status = 'rejected', rejection_reason = ?, approved_by = ?, approved_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ? AND status = 'pending'`
    ).run(reason.trim(), actor.id, txId);

    db.prepare(
      'INSERT INTO transaction_approvals (transaction_id, action, actor_member_id, remarks) VALUES (?, ?, ?, ?)'
    ).run(txId, 'rejected', actor.id, reason.trim());

    createNotification(db, {
      recipientMemberId: tx.submitted_by,
      title: 'লেনদেন প্রত্যাখ্যাত হয়েছে',
      message: `লেনদেন ${tx.transaction_code} প্রত্যাখ্যান করা হয়েছে। কারণ: ${reason.trim()}`,
      category: 'rejection',
      relatedEntityType: 'transaction',
      relatedEntityId: txId,
    });

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'TRANSACTION_REJECTED',
      entityType: 'transaction',
      recordId: txId,
      previousValue: { status: 'pending' },
      newValue: { status: 'rejected', reason: reason.trim() },
      ipAddress: req.ip,
    });

    res.json({ ok: true, status: 'rejected' });
  });

  app.post('/api/transactions/:id/cancel', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const txId = Number(req.params.id);
    const tx = db.prepare('SELECT id, status, submitted_by FROM transactions WHERE id = ?').get(txId) as
      | { id: number; status: string; submitted_by: number }
      | undefined;
    if (!tx) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }
    if (tx.status !== 'pending') {
      res.status(400).json({ error: 'Only pending transactions can be cancelled' });
      return;
    }
    if (tx.submitted_by !== actor.id && !actor.isAdmin) {
      res.status(403).json({ error: 'Only the submitter or admin can cancel a pending transaction' });
      return;
    }

    db.prepare("UPDATE transactions SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").run(txId);
    db.prepare(
      'INSERT INTO transaction_approvals (transaction_id, action, actor_member_id, remarks) VALUES (?, ?, ?, ?)'
    ).run(txId, 'cancelled', actor.id, 'Cancelled before approval');

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'TRANSACTION_CANCELLED',
      entityType: 'transaction',
      recordId: txId,
      previousValue: { status: 'pending' },
      newValue: { status: 'cancelled' },
      ipAddress: req.ip,
    });

    res.json({ ok: true, status: 'cancelled' });
  });

  // Auditable reversal entry for approved transactions
  app.post('/api/transactions/:id/reverse', auth, requirePermission('reverse_transactions'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const origId = Number(req.params.id);
    const { reason = '' } = req.body || {};
    if (typeof reason !== 'string' || reason.trim().length < 3) {
      res.status(400).json({ error: 'Reversal reason is required' });
      return;
    }

    const orig = db.prepare('SELECT * FROM transactions WHERE id = ?').get(origId) as
      | {
          id: number;
          transaction_code: string;
          status: string;
          entry_kind: string;
          amount_poisha: number;
          category_id: number | null;
          member_id: number | null;
          bank_account_id: number | null;
          target_bank_account_id: number | null;
          project_id: number | null;
        }
      | undefined;

    if (!orig) {
      res.status(404).json({ error: 'Original transaction not found' });
      return;
    }
    if (orig.status !== 'approved' || orig.entry_kind === 'reversal') {
      res.status(400).json({ error: 'Only non-reversal approved transactions can be reversed' });
      return;
    }

    const existingRev = db
      .prepare(
        `SELECT id FROM transactions
         WHERE reversed_transaction_id = ? AND status IN ('pending', 'approved')`
      )
      .get(origId);
    if (existingRev) {
      res.status(409).json({ error: 'A pending or approved reversal already exists for this transaction' });
      return;
    }

    const revCode = nextSequentialCode(db, 'transactions', 'transaction_code', `REV-${new Date().getFullYear()}`);
    const insertRes = db
      .prepare(
        `INSERT INTO transactions (
          transaction_code, tx_date, tx_type, entry_kind, amount_poisha,
          category_id, member_id, bank_account_id, target_bank_account_id, project_id,
          reversed_transaction_id, description, status, submitted_by
        ) VALUES (?, date('now'), 'reversal', 'reversal', ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .run(
        revCode,
        orig.amount_poisha,
        orig.category_id,
        orig.member_id,
        orig.bank_account_id,
        orig.target_bank_account_id,
        orig.project_id,
        orig.id,
        `Reversal of ${orig.transaction_code}: ${reason.trim()}`,
        actor.id
      );

    const revId = Number(insertRes.lastInsertRowid);
    db.prepare(
      'INSERT INTO transaction_approvals (transaction_id, action, actor_member_id, remarks) VALUES (?, ?, ?, ?)'
    ).run(revId, 'reversed', actor.id, reason.trim());

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'TRANSACTION_REVERSAL_SUBMITTED',
      entityType: 'transaction',
      recordId: revId,
      newValue: { reversedTransactionId: origId, revCode, reason: reason.trim() },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: revId, transactionCode: revCode, status: 'pending' });
  });

  // ==================== BANK ACCOUNTS ====================

  app.get('/api/banks', auth, requirePermission('view_financials', 'manage_banks'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const canSeeFullAccount = hasPermission(actor, 'manage_banks');
    const balances = calculateBankBalances(db);
    res.json({
      banks: balances.map((b) => ({
        ...b,
        account_number_masked: maskBankAccountNumber(b.account_number),
        account_number: canSeeFullAccount ? b.account_number : maskBankAccountNumber(b.account_number),
      })),
    });
  });

  app.post('/api/banks', auth, requirePermission('manage_banks'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const { bankName, branchName, accountHolder, accountNumber, openingBalance = 0 } = req.body || {};
    if (!bankName?.trim() || !branchName?.trim() || !accountHolder?.trim() || !accountNumber?.trim()) {
      res.status(400).json({ error: 'All bank account fields are required' });
      return;
    }

    let openingPoisha = 0;
    if (Number(openingBalance) > 0) {
      try {
        openingPoisha = parseAmountToPoisha(openingBalance);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
        return;
      }
    }

    const code = nextSequentialCode(db, 'bank_accounts', 'account_code', 'BNK');
    const result = db
      .prepare(
        `INSERT INTO bank_accounts (
          account_code, bank_name, branch_name, account_holder, account_number, opening_balance_poisha, status
        ) VALUES (?, ?, ?, ?, ?, ?, 'active')`
      )
      .run(code, bankName.trim(), branchName.trim(), accountHolder.trim(), accountNumber.trim(), openingPoisha);

    const newId = Number(result.lastInsertRowid);
    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'BANK_ACCOUNT_CREATED',
      entityType: 'bank_account',
      recordId: newId,
      newValue: { code, bankName, branchName, openingPoisha },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: newId, accountCode: code });
  });

  app.put('/api/banks/:id', auth, requirePermission('manage_banks'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const bankId = Number(req.params.id);
    const { status, branchName, accountHolder } = req.body || {};
    if (status && !['active', 'inactive', 'closed'].includes(status)) {
      res.status(400).json({ error: 'Invalid bank status' });
      return;
    }
    db.prepare(
      `UPDATE bank_accounts
       SET status = COALESCE(?, status),
           branch_name = COALESCE(NULLIF(?, ''), branch_name),
           account_holder = COALESCE(NULLIF(?, ''), account_holder),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(status || null, branchName?.trim() || '', accountHolder?.trim() || '', bankId);

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'BANK_ACCOUNT_UPDATED',
      entityType: 'bank_account',
      recordId: bankId,
      newValue: { status, branchName, accountHolder },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  // ==================== ORGANIZATIONAL DEVELOPMENT PROJECTS ====================

  app.get('/api/projects', auth, (_req, res) => {
    const projects = db
      .prepare(
        `SELECT p.*,
                m.full_name AS responsible_name,
                COALESCE((
                  SELECT SUM(
                    CASE
                      WHEN t.entry_kind = 'expense' THEN t.amount_poisha
                      WHEN t.entry_kind = 'reversal' THEN -t.amount_poisha
                      ELSE 0
                    END
                  )
                  FROM transactions t
                  WHERE t.project_id = p.id AND t.status = 'approved'
                ), 0) AS actual_expense_poisha
         FROM projects p
         LEFT JOIN members m ON m.id = p.responsible_member_id
         ORDER BY p.id DESC`
      )
      .all();
    res.json({ projects });
  });

  app.post('/api/projects', auth, requirePermission('manage_projects'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const {
      name,
      description = '',
      estimatedBudget = 0,
      approvedBudget = 0,
      startDate = '',
      completionDate = '',
      status = 'planned',
      responsibleMemberId = null,
    } = req.body || {};

    if (!name?.trim()) {
      res.status(400).json({ error: 'Project name is required' });
      return;
    }

    const estPoisha = Number(estimatedBudget) > 0 ? parseAmountToPoisha(estimatedBudget) : 0;
    const appPoisha = Number(approvedBudget) > 0 ? parseAmountToPoisha(approvedBudget) : 0;
    const code = nextSequentialCode(db, 'projects', 'project_code', `PRJ-${new Date().getFullYear()}`);

    const result = db
      .prepare(
        `INSERT INTO projects (
          project_code, name, description, estimated_budget_poisha, approved_budget_poisha,
          start_date, completion_date, status, responsible_member_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        name.trim(),
        String(description || '').trim(),
        estPoisha,
        appPoisha,
        String(startDate || ''),
        String(completionDate || ''),
        ['planned', 'in_progress', 'completed', 'on_hold', 'cancelled'].includes(status) ? status : 'planned',
        responsibleMemberId ? Number(responsibleMemberId) : null,
        actor.id
      );

    const id = Number(result.lastInsertRowid);
    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'PROJECT_CREATED',
      entityType: 'project',
      recordId: id,
      newValue: { code, name, estPoisha, appPoisha },
      ipAddress: req.ip,
    });

    res.status(201).json({ id, projectCode: code });
  });

  app.put('/api/projects/:id', auth, requirePermission('manage_projects'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const projectId = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const { name, description, estimatedBudget, approvedBudget, startDate, completionDate, status, responsibleMemberId } =
      req.body || {};
    const estPoisha =
      estimatedBudget !== undefined && Number(estimatedBudget) > 0
        ? parseAmountToPoisha(estimatedBudget)
        : estimatedBudget === 0 || estimatedBudget === '0'
        ? 0
        : existing.estimated_budget_poisha;
    const appPoisha =
      approvedBudget !== undefined && Number(approvedBudget) > 0
        ? parseAmountToPoisha(approvedBudget)
        : approvedBudget === 0 || approvedBudget === '0'
        ? 0
        : existing.approved_budget_poisha;

    db.prepare(
      `UPDATE projects SET
        name = COALESCE(NULLIF(?, ''), name),
        description = COALESCE(?, description),
        estimated_budget_poisha = ?,
        approved_budget_poisha = ?,
        start_date = COALESCE(?, start_date),
        completion_date = COALESCE(?, completion_date),
        status = COALESCE(?, status),
        responsible_member_id = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      typeof name === 'string' ? name.trim() : '',
      description !== undefined ? String(description).trim() : null,
      estPoisha as number,
      appPoisha as number,
      startDate !== undefined ? String(startDate) : null,
      completionDate !== undefined ? String(completionDate) : null,
      ['planned', 'in_progress', 'completed', 'on_hold', 'cancelled'].includes(status) ? status : null,
      responsibleMemberId !== undefined
        ? responsibleMemberId
          ? Number(responsibleMemberId)
          : null
        : existing.responsible_member_id
        ? Number(existing.responsible_member_id)
        : null,
      projectId
    );

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'PROJECT_UPDATED',
      entityType: 'project',
      recordId: projectId,
      newValue: { name, status, approvedBudget },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  // ==================== REPORTS ====================

  app.get('/api/reports', auth, requirePermission('generate_reports'), (req: AuthedRequest, res) => {
    const type = typeof req.query.type === 'string' ? req.query.type : 'fund_balance';
    const date = typeof req.query.date === 'string' ? req.query.date : new Date().toISOString().slice(0, 10);
    const month = typeof req.query.month === 'string' ? req.query.month : new Date().toISOString().slice(0, 7);
    const year = typeof req.query.year === 'string' ? req.query.year : String(new Date().getFullYear());

    const summary = calculateFundSummary(db);
    const banks = calculateBankBalances(db).map((b) => ({
      ...b,
      account_number: maskBankAccountNumber(b.account_number),
    }));

    let rows: unknown[] = [];
    if (type === 'daily') {
      rows = db
        .prepare(
          `SELECT t.transaction_code, t.tx_date, t.tx_type, t.entry_kind, t.amount_poisha, t.description, t.status,
                  m.full_name AS member_name, c.name_bn AS category_name_bn, c.name_en AS category_name_en
           FROM transactions t
           LEFT JOIN members m ON m.id = t.member_id
           LEFT JOIN expense_categories c ON c.id = t.category_id
           WHERE t.status = 'approved' AND t.tx_date = ?
           ORDER BY t.id DESC`
        )
        .all(date);
    } else if (type === 'monthly') {
      rows = db
        .prepare(
          `SELECT t.transaction_code, t.tx_date, t.tx_type, t.entry_kind, t.amount_poisha, t.description, t.status,
                  m.full_name AS member_name, c.name_bn AS category_name_bn, c.name_en AS category_name_en
           FROM transactions t
           LEFT JOIN members m ON m.id = t.member_id
           LEFT JOIN expense_categories c ON c.id = t.category_id
           WHERE t.status = 'approved' AND substr(t.tx_date, 1, 7) = ?
           ORDER BY t.tx_date DESC, t.id DESC`
        )
        .all(month);
    } else if (type === 'yearly') {
      rows = db
        .prepare(
          `SELECT substr(t.tx_date, 1, 7) AS month,
                  COALESCE(SUM(CASE WHEN t.entry_kind = 'income' THEN t.amount_poisha ELSE 0 END), 0) AS income_poisha,
                  COALESCE(SUM(CASE WHEN t.entry_kind = 'expense' THEN t.amount_poisha ELSE 0 END), 0) AS expense_poisha,
                  COUNT(*) AS tx_count
           FROM transactions t
           WHERE t.status = 'approved' AND substr(t.tx_date, 1, 4) = ?
           GROUP BY substr(t.tx_date, 1, 7)
           ORDER BY month ASC`
        )
        .all(year);
    } else if (type === 'member_contributions') {
      rows = db
        .prepare(
          `SELECT m.member_code, m.full_name, m.mobile, m.status, r.name_bn AS role_name_bn, r.name_en AS role_name_en,
                  COALESCE(SUM(CASE WHEN t.status = 'approved' AND t.entry_kind = 'income' THEN t.amount_poisha ELSE 0 END), 0) AS total_contributed_poisha,
                  COUNT(CASE WHEN t.status = 'approved' AND t.entry_kind = 'income' THEN 1 END) AS contribution_count
           FROM members m
           LEFT JOIN member_positions mp ON mp.member_id = m.id AND mp.ended_at IS NULL AND mp.is_primary = 1
           LEFT JOIN roles r ON r.id = mp.role_id
           LEFT JOIN transactions t ON t.member_id = m.id
           GROUP BY m.id
           ORDER BY total_contributed_poisha DESC, m.id ASC`
        )
        .all();
    } else if (type === 'expenses') {
      rows = db
        .prepare(
          `SELECT t.transaction_code, t.tx_date, t.amount_poisha, t.description,
                  c.name_bn AS category_name_bn, c.name_en AS category_name_en,
                  p.name AS project_name, s.full_name AS submitted_by_name, a.full_name AS approved_by_name
           FROM transactions t
           LEFT JOIN expense_categories c ON c.id = t.category_id
           LEFT JOIN projects p ON p.id = t.project_id
           LEFT JOIN members s ON s.id = t.submitted_by
           LEFT JOIN members a ON a.id = t.approved_by
           WHERE t.status = 'approved' AND t.entry_kind = 'expense'
           ORDER BY t.tx_date DESC, t.id DESC`
        )
        .all();
    } else if (type === 'income') {
      rows = db
        .prepare(
          `SELECT t.transaction_code, t.tx_date, t.tx_type, t.amount_poisha, t.description,
                  m.full_name AS member_name, c.name_bn AS category_name_bn, c.name_en AS category_name_en,
                  a.full_name AS approved_by_name
           FROM transactions t
           LEFT JOIN members m ON m.id = t.member_id
           LEFT JOIN expense_categories c ON c.id = t.category_id
           LEFT JOIN members a ON a.id = t.approved_by
           WHERE t.status = 'approved' AND t.entry_kind = 'income'
           ORDER BY t.tx_date DESC, t.id DESC`
        )
        .all();
    } else if (type === 'approvals') {
      rows = db
        .prepare(
          `SELECT ta.created_at, ta.action, ta.remarks,
                  t.transaction_code, t.tx_type, t.amount_poisha, t.status,
                  m.full_name AS actor_name
           FROM transaction_approvals ta
           JOIN transactions t ON t.id = ta.transaction_id
           JOIN members m ON m.id = ta.actor_member_id
           ORDER BY ta.id DESC LIMIT 200`
        )
        .all();
    } else if (type === 'projects') {
      rows = db
        .prepare(
          `SELECT p.project_code, p.name, p.status, p.estimated_budget_poisha, p.approved_budget_poisha,
                  p.start_date, p.completion_date, m.full_name AS responsible_name,
                  COALESCE((
                    SELECT SUM(t.amount_poisha) FROM transactions t
                    WHERE t.project_id = p.id AND t.status = 'approved' AND t.entry_kind = 'expense'
                  ), 0) AS actual_expense_poisha
           FROM projects p
           LEFT JOIN members m ON m.id = p.responsible_member_id
           ORDER BY p.id DESC`
        )
        .all();
    } else {
      // fund_balance
      rows = banks;
    }

    res.json({ type, date, month, year, summary, banks, rows });
  });

  // ==================== AUDIT LOGS & NOTIFICATIONS ====================

  app.get('/api/audit-logs', auth, requirePermission('view_audit_logs'), (_req, res) => {
    const logs = db
      .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 250')
      .all();
    res.json({ logs });
  });

  app.get('/api/notifications', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const rows = db
      .prepare(
        `SELECT n.*,
                CASE WHEN nr.notification_id IS NOT NULL THEN 1 ELSE 0 END AS is_read
         FROM notifications n
         LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.member_id = ?
         WHERE n.recipient_member_id = ?
            OR n.recipient_member_id IS NULL AND n.required_permission IS NULL
            OR n.required_permission IS NOT NULL
         ORDER BY n.id DESC LIMIT 60`
      )
      .all(actor.id, actor.id) as unknown as Array<{
      id: number;
      recipient_member_id: number | null;
      required_permission: string | null;
      title: string;
      message: string;
      category: string;
      is_read: number;
      created_at: string;
    }>;

    const filtered = rows.filter((n) => {
      if (n.recipient_member_id === actor.id) return true;
      if (n.required_permission) return hasPermission(actor, n.required_permission);
      return n.recipient_member_id === null;
    });

    const announcements = db
      .prepare(
        `SELECT a.*, m.full_name AS author_name
         FROM announcements a
         LEFT JOIN members m ON m.id = a.published_by
         WHERE a.is_active = 1 ORDER BY a.id DESC LIMIT 20`
      )
      .all();

    res.json({
      notifications: filtered,
      unreadCount: filtered.filter((n) => n.is_read === 0).length,
      announcements,
    });
  });

  app.post('/api/notifications/:id/read', auth, (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    db.prepare('INSERT OR IGNORE INTO notification_reads (notification_id, member_id) VALUES (?, ?)').run(
      Number(req.params.id),
      actor.id
    );
    res.json({ ok: true });
  });

  app.post('/api/announcements', auth, requirePermission('publish_announcements'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const { title, body, priority = 'normal' } = req.body || {};
    if (!title?.trim() || !body?.trim()) {
      res.status(400).json({ error: 'Announcement title and body are required' });
      return;
    }
    const prio = ['normal', 'important', 'urgent'].includes(priority) ? priority : 'normal';
    const result = db
      .prepare('INSERT INTO announcements (title, body, priority, published_by) VALUES (?, ?, ?, ?)')
      .run(title.trim(), body.trim(), prio, actor.id);

    const annId = Number(result.lastInsertRowid);
    createNotification(db, {
      recipientMemberId: null,
      requiredPermission: null,
      title: `বিজ্ঞপ্তি: ${title.trim()}`,
      message: body.trim().slice(0, 140),
      category: 'announcement',
      relatedEntityType: 'announcement',
      relatedEntityId: annId,
    });

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'ANNOUNCEMENT_PUBLISHED',
      entityType: 'announcement',
      recordId: annId,
      newValue: { title, priority: prio },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: annId });
  });

  // ==================== ADMIN SETTINGS & BACKUP ====================

  app.get('/api/settings', auth, (_req, res) => {
    const settings = db.prepare('SELECT * FROM organization_settings WHERE id = 1').get();
    res.json({ settings });
  });

  app.put('/api/settings', auth, requirePermission('manage_settings'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const existing = db.prepare('SELECT * FROM organization_settings WHERE id = 1').get() as Record<string, unknown>;
    const body = req.body || {};

    let safeLogo = existing.logo_url as string;
    if (body.logoUrl !== undefined) {
      try {
        safeLogo = validateSafeImageOrDocUrl(body.logoUrl);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
        return;
      }
    }

    const monthlyPoisha =
      body.monthlyContributionAmount !== undefined
        ? parseAmountToPoisha(body.monthlyContributionAmount)
        : (existing.monthly_contribution_poisha as number);
    const initialPoisha =
      body.initialDepositAmount !== undefined
        ? parseAmountToPoisha(body.initialDepositAmount)
        : (existing.initial_deposit_poisha as number);

    db.prepare(
      `UPDATE organization_settings SET
        org_name_bn = COALESCE(NULLIF(?, ''), org_name_bn),
        org_name_en = COALESCE(NULLIF(?, ''), org_name_en),
        org_type = COALESCE(NULLIF(?, ''), org_type),
        logo_url = ?,
        address = COALESCE(?, address),
        phone = COALESCE(?, phone),
        email = COALESCE(?, email),
        establishment_year = COALESCE(?, establishment_year),
        financial_year_start_month = COALESCE(?, financial_year_start_month),
        monthly_contribution_poisha = ?,
        initial_deposit_poisha = ?,
        membership_rules = COALESCE(?, membership_rules),
        contribution_rules = COALESCE(?, contribution_rules),
        allow_self_approval = ?,
        default_language = COALESCE(?, default_language),
        default_theme = COALESCE(?, default_theme),
        updated_at = datetime('now')
       WHERE id = 1`
    ).run(
      typeof body.orgNameBn === 'string' ? body.orgNameBn.trim() : '',
      typeof body.orgNameEn === 'string' ? body.orgNameEn.trim() : '',
      typeof body.orgType === 'string' ? body.orgType.trim() : '',
      safeLogo,
      body.address !== undefined ? String(body.address) : null,
      body.phone !== undefined ? String(body.phone) : null,
      body.email !== undefined ? String(body.email) : null,
      Number(body.establishmentYear) > 1900 ? Number(body.establishmentYear) : null,
      Number(body.financialYearStartMonth) >= 1 && Number(body.financialYearStartMonth) <= 12
        ? Number(body.financialYearStartMonth)
        : null,
      monthlyPoisha,
      initialPoisha,
      body.membershipRules !== undefined ? String(body.membershipRules) : null,
      body.contributionRules !== undefined ? String(body.contributionRules) : null,
      body.allowSelfApproval ? 1 : 0,
      ['bn', 'en'].includes(body.defaultLanguage) ? body.defaultLanguage : null,
      ['light', 'dark'].includes(body.defaultTheme) ? body.defaultTheme : null
    );

    const updated = db.prepare('SELECT * FROM organization_settings WHERE id = 1').get();
    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'ORGANIZATION_SETTINGS_UPDATED',
      entityType: 'organization_settings',
      recordId: 1,
      previousValue: { org_name_bn: existing.org_name_bn, allow_self_approval: existing.allow_self_approval },
      newValue: { org_name_bn: body.orgNameBn, allow_self_approval: body.allowSelfApproval },
      ipAddress: req.ip,
    });

    res.json({ settings: updated });
  });

  app.get('/api/backup/export', auth, requirePermission('manage_settings'), (req: AuthedRequest, res) => {
    const actor = req.authMember!;
    const payload = {
      exportedAt: new Date().toISOString(),
      exportedBy: actor.memberCode,
      organizationSettings: db.prepare('SELECT * FROM organization_settings WHERE id = 1').get(),
      roles: db.prepare('SELECT * FROM roles').all(),
      permissions: db.prepare('SELECT * FROM permissions').all(),
      rolePermissions: db.prepare('SELECT * FROM role_permissions').all(),
      members: db
        .prepare(
          `SELECT id, member_code, username, full_name, mobile, email, address,
                  nominee_name, nominee_relation, nominee_mobile, membership_date, status, created_at
           FROM members`
        )
        .all(),
      bankAccounts: db.prepare('SELECT * FROM bank_accounts').all(),
      expenseCategories: db.prepare('SELECT * FROM expense_categories').all(),
      projects: db.prepare('SELECT * FROM projects').all(),
      transactions: db.prepare('SELECT * FROM transactions').all(),
      transactionApprovals: db.prepare('SELECT * FROM transaction_approvals').all(),
      auditLogs: db.prepare('SELECT * FROM audit_logs').all(),
    };

    writeAuditLog(db, {
      actorMemberId: actor.id,
      actorName: actor.fullName,
      action: 'DATABASE_BACKUP_EXPORTED',
      entityType: 'backup',
      recordId: 'full',
      ipAddress: req.ip,
    });

    res.json(payload);
  });

  app.get('/api/settings/environment', auth, requirePermission('manage_settings'), (_req: AuthedRequest, res) => {
    const isSet = (name: string): boolean => {
      const val = process.env[name]?.trim();
      if (!val) return false;
      if (val === 'MY_GEMINI_API_KEY' || val === 'MY_APP_URL') return false;
      return true;
    };

    const variables = [
      {
        key: 'ADMIN_PASSWORD',
        scope: 'server',
        isConfigured: isSet('ADMIN_PASSWORD'),
        required: false,
        titleBn: 'অ্যাডমিন পাসওয়ার্ড (ঐচ্ছিক ওভাররাইড)',
        titleEn: 'Admin Password Override',
        descBn: 'না দিলে প্রথমবার লগইনের সময় UI থেকেই অ্যাডমিন পাসওয়ার্ড সেট করা যাবে।',
        descEn: 'Optional override; if unset, the first-run setup form in the UI claims the admin password.',
      },
      {
        key: 'SESSION_SECRET',
        scope: 'server',
        isConfigured: isSet('SESSION_SECRET'),
        required: false,
        titleBn: 'সেশন সাইনিং সিক্রেট',
        titleEn: 'Session Signing Secret',
        descBn: 'রিস্টার্টের পরেও লগইন সেশন সচল রাখতে প্রোডাকশনে ৩২+ অক্ষরের র‍্যান্ডম কী ব্যবহার করুন।',
        descEn: 'Optional in preview (auto-generated in memory); set a 32+ char random string in production.',
      },
      {
        key: 'VITE_SUPABASE_URL',
        scope: 'client',
        isConfigured: isSet('VITE_SUPABASE_URL'),
        required: true,
        titleBn: 'সুপাবেজ প্রজেক্ট ইউআরএল',
        titleEn: 'Supabase Project URL',
        descBn: 'সুপাবেজ ড্যাশবোর্ডের Project Settings → API থেকে প্রাপ্ত Project URL।',
        descEn: 'Your Supabase Project URL from Project Settings → API.',
      },
      {
        key: 'VITE_SUPABASE_ANON_KEY',
        scope: 'client',
        isConfigured: isSet('VITE_SUPABASE_ANON_KEY'),
        required: true,
        titleBn: 'সুপাবেজ পাবলিক অ্যানন কী',
        titleEn: 'Supabase Public Anon Key',
        descBn: 'ব্রাউজার ক্লায়েন্টের জন্য নিরাপদ পাবলিক anon key (RLS দ্বারা সুরক্ষিত)।',
        descEn: 'Public client anon key safe for browser usage with Row Level Security.',
      },
      {
        key: 'SUPABASE_SERVICE_ROLE_KEY',
        scope: 'server',
        isConfigured: isSet('SUPABASE_SERVICE_ROLE_KEY'),
        required: true,
        titleBn: 'সুপাবেজ সার্ভিস রোল কী (সার্ভার-অনলি)',
        titleEn: 'Supabase Service Role Key (Server-Only)',
        descBn: 'শুধুমাত্র সার্ভার-সাইড Secrets / Environment Variables-এ রাখুন; কখনোই ক্লায়েন্ট কোডে নয়।',
        descEn: 'Server-only administrative key; store exclusively in Settings → Secrets or Vercel Env Vars.',
      },
      {
        key: 'APP_URL',
        scope: 'server',
        isConfigured: isSet('APP_URL'),
        required: false,
        titleBn: 'অ্যাপ্লিকেশন ইউআরএল',
        titleEn: 'Application URL',
        descBn: 'হোস্টেড ওয়েব অ্যাপের পূর্ণ URL (AI Studio ও Vercel স্বয়ংক্রিয়ভাবে যুক্ত করে)।',
        descEn: 'Hosted application URL (automatically injected by AI Studio and Vercel).',
      },
    ];

    let firebaseProjectId = '';
    let firestoreDatabaseId = '';
    let firebaseConfigured = false;
    try {
      const fbPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
      if (fs.existsSync(fbPath)) {
        const fbRaw = JSON.parse(fs.readFileSync(fbPath, 'utf8')) as {
          projectId?: string;
          firestoreDatabaseId?: string;
          apiKey?: string;
        };
        if (fbRaw.projectId && fbRaw.firestoreDatabaseId && fbRaw.apiKey) {
          firebaseConfigured = true;
          firebaseProjectId = fbRaw.projectId;
          firestoreDatabaseId = fbRaw.firestoreDatabaseId;
        }
      }
    } catch {
      firebaseConfigured = false;
    }

    res.json({
      activeStorage: firebaseConfigured ? 'sqlite+firebase' : 'sqlite',
      firebaseConfigured,
      firebaseProjectId,
      firestoreDatabaseId,
      supabaseConfigured: isSet('VITE_SUPABASE_URL') && isSet('VITE_SUPABASE_ANON_KEY'),
      migrationFiles: [
        'firestore.rules',
        'firebase-blueprint.json',
        'supabase/migrations/001_safe_cooperative_schema.sql',
        'supabase/migrations/002_rls_and_security_functions.sql',
        'supabase/migrations/003_initial_seed.sql',
      ],
      variables,
    });
  });

  return app;
}
