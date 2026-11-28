import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { db, newId, logAudit } from './db.ts';

export type UserRole = 'owner' | 'dispatcher' | 'driver' | 'staff';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: UserRole;
  isPlatformAdmin: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  businessId: string | null;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionToken?: string;
}

const SESSION_COOKIE = 'rf_session';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

export function setSessionCookie(res: Response, token: string, maxAgeMs: number) {
  const maxAgeSec = Math.floor(maxAgeMs / 1000);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: Response) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function createSession(userId: string, businessId: string | null, rememberMe = false): { token: string; expiresAt: number } {
  const token = crypto.randomBytes(32).toString('hex');
  const ttlMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  const expiresAt = Date.now() + ttlMs;
  db.prepare(`
    INSERT INTO sessions (token, user_id, business_id, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(token, userId, businessId, expiresAt);
  return { token, expiresAt };
}

export function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE] || null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  // CSRF defense for cookie-based mutations when Authorization Bearer is not present
  const hasBearer = req.headers.authorization?.startsWith('Bearer ');
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
  if (!hasBearer && isMutation) {
    const customHeader = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    let originAllowed = false;
    if (origin && host) {
      try {
        originAllowed = new URL(origin).host === host;
      } catch {
        originAllowed = false;
      }
    }
    if (customHeader !== 'RuralFlow' && !originAllowed) {
      return res.status(403).json({ error: 'Cross-origin request rejected.' });
    }
  }

  const row = db.prepare(`
    SELECT s.token, s.expires_at, s.business_id,
           u.id, u.full_name, u.email, u.mobile, u.role, u.is_platform_admin, u.email_verified, u.phone_verified
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token) as any;

  if (!row || row.expires_at < Date.now()) {
    if (row) {
      db.prepare(`DELETE FROM sessions WHERE token = ?`).run(token);
    }
    return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
  }

  // Check business membership role if linked to a business
  let effectiveRole: UserRole = (row.role || 'owner') as UserRole;
  let businessId: string | null = row.business_id || null;
  if (businessId) {
    const member = db.prepare(`SELECT role, status FROM business_members WHERE business_id = ? AND user_id = ?`).get(businessId, row.id) as any;
    if (member) {
      if (member.status !== 'active') {
        return res.status(403).json({ error: 'Your workspace membership is suspended.' });
      }
      effectiveRole = member.role as UserRole;
    }
  } else {
    const firstBiz = db.prepare(`SELECT business_id, role FROM business_members WHERE user_id = ? AND status = 'active' LIMIT 1`).get(row.id) as any;
    if (firstBiz) {
      businessId = firstBiz.business_id;
      effectiveRole = firstBiz.role as UserRole;
    }
  }

  req.sessionToken = token;
  req.user = {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    mobile: row.mobile,
    role: effectiveRole,
    isPlatformAdmin: Boolean(row.is_platform_admin),
    emailVerified: Boolean(row.email_verified),
    phoneVerified: Boolean(row.phone_verified),
    businessId,
  };
  next();
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role) && !req.user.isPlatformAdmin) {
      return res.status(403).json({ error: 'You do not have permission for this action.' });
    }
    next();
  };
}

export function requirePlatformAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (!req.user.isPlatformAdmin) {
    return res.status(403).json({ error: 'Platform administrator access required.' });
  }
  next();
}

export function hasAnyPlatformAdmin(): boolean {
  const row = db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE is_platform_admin = 1`).get() as { cnt: number };
  return row.cnt > 0;
}

export function safeDeleteUserAndData(userId: string) {
  const tx = db.transaction(() => {
    const ownedBusinesses = db.prepare(`SELECT id FROM businesses WHERE owner_id = ?`).all(userId) as { id: string }[];
    for (const biz of ownedBusinesses) {
      db.prepare(`DELETE FROM businesses WHERE id = ?`).run(biz.id);
    }
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM users WHERE id = ?`).run(userId);
    logAudit(null, userId, 'account_deleted', 'user', userId, 'User requested full account and data deletion');
  });
  tx();
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

export function createBusinessForUser(params: {
  userId: string;
  businessName: string;
  businessType: string;
  location: string;
  gstin?: string;
  address?: string;
}) {
  const businessId = newId('biz');
  db.prepare(`
    INSERT INTO businesses (id, name, business_type, location, gstin, address, owner_id, onboarding_completed, onboarding_step)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1)
  `).run(
    businessId,
    params.businessName,
    params.businessType,
    params.location,
    params.gstin || '',
    params.address || '',
    params.userId
  );

  db.prepare(`
    INSERT INTO business_members (id, business_id, user_id, role, status)
    VALUES (?, ?, ?, 'owner', 'active')
  `).run(newId('mem'), businessId, params.userId);

  db.prepare(`
    INSERT INTO business_settings (business_id) VALUES (?)
  `).run(businessId);

  return businessId;
}
