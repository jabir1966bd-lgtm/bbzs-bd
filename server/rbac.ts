import type { NextFunction, Request, Response } from 'express';
import type { DbInstance } from './db.ts';
import { verifySessionToken, type SessionPayload } from './security.ts';

export interface AuthMemberContext {
  id: number;
  memberCode: string;
  username: string;
  fullName: string;
  mobile: string;
  email: string;
  photoUrl: string;
  status: string;
  mustChangePassword: boolean;
  preferredLanguage: 'bn' | 'en';
  preferredTheme: 'light' | 'dark';
  tokenVersion: number;
  roleId: number | null;
  roleSlug: string;
  roleNameBn: string;
  roleNameEn: string;
  isAdmin: boolean;
  permissions: string[];
}

export interface AuthedRequest extends Request {
  authMember?: AuthMemberContext;
  authTokenPayload?: SessionPayload;
}

export function loadMemberAuthContext(db: DbInstance, memberId: number): AuthMemberContext | null {
  const member = db
    .prepare(
      `SELECT id, member_code, username, full_name, mobile, email, photo_url, status,
              must_change_password, preferred_language, preferred_theme, token_version
       FROM members WHERE id = ?`
    )
    .get(memberId) as
    | {
        id: number;
        member_code: string;
        username: string;
        full_name: string;
        mobile: string;
        email: string;
        photo_url: string;
        status: string;
        must_change_password: number;
        preferred_language: 'bn' | 'en';
        preferred_theme: 'light' | 'dark';
        token_version: number;
      }
    | undefined;

  if (!member || member.status !== 'active') {
    return null;
  }

  const positions = db
    .prepare(
      `SELECT r.id, r.slug, r.name_bn, r.name_en, r.is_admin, mp.is_primary
       FROM member_positions mp
       JOIN roles r ON r.id = mp.role_id
       WHERE mp.member_id = ? AND mp.ended_at IS NULL
       ORDER BY mp.is_primary DESC, mp.id DESC`
    )
    .all(member.id) as unknown as Array<{
    id: number;
    slug: string;
    name_bn: string;
    name_en: string;
    is_admin: number;
    is_primary: number;
  }>;

  const primary = positions[0] || null;
  const isAdmin = positions.some((p) => p.is_admin === 1);

  let permissions: string[] = [];
  if (isAdmin) {
    const allPerms = db.prepare('SELECT code FROM permissions').all() as unknown as Array<{ code: string }>;
    permissions = allPerms.map((p) => p.code);
  } else if (positions.length > 0) {
    const roleIds = positions.map((p) => p.id);
    const placeholders = roleIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT DISTINCT p.code
         FROM role_permissions rp
         JOIN permissions p ON p.id = rp.permission_id
         WHERE rp.role_id IN (${placeholders})`
      )
      .all(...roleIds) as unknown as Array<{ code: string }>;
    permissions = rows.map((r) => r.code);
  }

  return {
    id: member.id,
    memberCode: member.member_code,
    username: member.username,
    fullName: member.full_name,
    mobile: member.mobile,
    email: member.email || '',
    photoUrl: member.photo_url || '',
    status: member.status,
    mustChangePassword: member.must_change_password === 1,
    preferredLanguage: member.preferred_language || 'bn',
    preferredTheme: member.preferred_theme || 'light',
    tokenVersion: member.token_version || 1,
    roleId: primary ? primary.id : null,
    roleSlug: primary ? primary.slug : 'general_member',
    roleNameBn: primary ? primary.name_bn : 'সাধারণ সদস্য',
    roleNameEn: primary ? primary.name_en : 'General Member',
    isAdmin,
    permissions,
  };
}

export function hasPermission(ctx: AuthMemberContext, permissionCode: string): boolean {
  return ctx.isAdmin || ctx.permissions.includes(permissionCode);
}

export function requireAuth(db: DbInstance) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const token = header.slice(7).trim();
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Session expired or invalid' });
      return;
    }

    const revoked = db
      .prepare('SELECT jti FROM revoked_tokens WHERE jti = ?')
      .get(payload.jti) as { jti: string } | undefined;
    if (revoked) {
      res.status(401).json({ error: 'Session has been revoked' });
      return;
    }

    const ctx = loadMemberAuthContext(db, payload.memberId);
    if (!ctx) {
      res.status(401).json({ error: 'Account inactive or not found' });
      return;
    }

    if ((payload.tv || 1) !== ctx.tokenVersion) {
      res.status(401).json({ error: 'Session invalidated. Please sign in again.' });
      return;
    }

    req.authMember = ctx;
    req.authTokenPayload = payload;
    next();
  };
}

export function requirePermission(...allowedPermissions: string[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const ctx = req.authMember;
    if (!ctx) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (ctx.isAdmin || allowedPermissions.some((p) => ctx.permissions.includes(p))) {
      next();
      return;
    }
    res.status(403).json({ error: 'Permission denied for this operation' });
  };
}

export function writeAuditLog(
  db: DbInstance,
  params: {
    actorMemberId: number | null;
    actorName: string;
    action: string;
    entityType: string;
    recordId: string | number;
    previousValue?: unknown;
    newValue?: unknown;
    ipAddress?: string;
  }
): void {
  db.prepare(
    `INSERT INTO audit_logs (
      actor_member_id, actor_name, action, entity_type, record_id,
      previous_value, new_value, ip_address
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.actorMemberId,
    params.actorName,
    params.action,
    params.entityType,
    String(params.recordId),
    params.previousValue !== undefined ? JSON.stringify(params.previousValue) : null,
    params.newValue !== undefined ? JSON.stringify(params.newValue) : null,
    params.ipAddress || ''
  );
}

export function createNotification(
  db: DbInstance,
  params: {
    recipientMemberId?: number | null;
    requiredPermission?: string | null;
    title: string;
    message: string;
    category?: string;
    relatedEntityType?: string;
    relatedEntityId?: string | number;
  }
): void {
  db.prepare(
    `INSERT INTO notifications (
      recipient_member_id, required_permission, title, message,
      category, related_entity_type, related_entity_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.recipientMemberId ?? null,
    params.requiredPermission ?? null,
    params.title,
    params.message,
    params.category || 'system',
    params.relatedEntityType || null,
    params.relatedEntityId !== undefined ? String(params.relatedEntityId) : null
  );
}
