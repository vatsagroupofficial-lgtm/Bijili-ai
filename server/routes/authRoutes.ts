import { Router, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  type AuthRequest,
  createAuthMiddleware,
  generateRefreshToken,
  hashPassword,
  hashRefreshToken,
  logActivity,
  parseCookies,
  signJwt,
  verifyJwt,
  verifyPassword,
} from '../auth.ts';
import { ODISHA_DISTRICTS } from '../config.ts';
import { createRateLimiter } from '../rateLimit.ts';

const REFRESH_COOKIE_NAME = 'bijliai_rt';
const ACCESS_TTL_SECONDS = 2 * 3600; // 2 hours short-lived access token

function issueSessionRefreshCookie(
  db: DatabaseSync,
  res: Response,
  userId: number,
  rememberMe: boolean
): void {
  const rawToken = generateRefreshToken();
  const tokenHash = hashRefreshToken(rawToken);
  const ttlSeconds = rememberMe ? 7 * 24 * 3600 : 12 * 3600;
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  db.prepare(
    `INSERT INTO refresh_tokens (user_id, token_hash, remember_me, expires_at)
     VALUES (?, ?, ?, ?)`
  ).run(userId, tokenHash, rememberMe ? 1 : 0, expiresAt);

  const cookieParts = [
    `${REFRESH_COOKIE_NAME}=${rawToken}`,
    'HttpOnly',
    'Path=/api/auth',
    'SameSite=Lax',
    rememberMe ? `Max-Age=${ttlSeconds}` : `Max-Age=${ttlSeconds}`,
  ];
  if (process.env.NODE_ENV === 'production') {
    cookieParts.push('Secure');
  }
  res.setHeader('Set-Cookie', cookieParts.join('; '));
}

function clearSessionRefreshCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${REFRESH_COOKIE_NAME}=; HttpOnly; Path=/api/auth; SameSite=Lax; Max-Age=0`
  );
}

export function createAuthRoutes(db: DatabaseSync): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db);

  const authRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 25,
    message: 'Too many authentication attempts. Please wait a minute and try again.',
  });

  router.post('/register', authRateLimiter, (req, res) => {
    const {
      fullName,
      email,
      phone,
      password,
      consumerNumber,
      meterNumber,
      district,
      locality,
      address,
      rememberMe,
    } = req.body ?? {};

    if (
      typeof fullName !== 'string' ||
      fullName.trim().length < 2 ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      typeof phone !== 'string' ||
      phone.trim().length < 8 ||
      typeof password !== 'string' ||
      password.length < 6
    ) {
      res.status(400).json({ error: 'Valid full name, email, phone number, and password (min 6 chars) are required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const safeDistrict = ODISHA_DISTRICTS.some((d) => d.name === district)
      ? String(district)
      : ODISHA_DISTRICTS[0].name;

    const passwordHash = hashPassword(password);
    const result = db
      .prepare(
        `INSERT INTO users (full_name, email, phone, password_hash, role, is_active, is_demo)
         VALUES (?, ?, ?, ?, 'consumer', 1, 0)`
      )
      .run(fullName.trim(), normalizedEmail, phone.trim(), passwordHash);

    const userId = Number(result.lastInsertRowid);
    const assignedConsumerNo =
      typeof consumerNumber === 'string' && consumerNumber.trim()
        ? consumerNumber.trim()
        : `OD-LIVE-${String(100000 + userId)}`;

    db.prepare(
      `INSERT INTO consumer_profiles (user_id, consumer_number, meter_number, district, locality, address)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      assignedConsumerNo,
      typeof meterNumber === 'string' ? meterNumber.trim() : '',
      safeDistrict,
      typeof locality === 'string' && locality.trim() ? locality.trim() : 'Saheed Nagar',
      typeof address === 'string' ? address.trim() : ''
    );

    logActivity(db, userId, 'consumer', 'USER_REGISTERED', 'user', userId, `Registered consumer account ${normalizedEmail}`, req.ip);

    const token = signJwt(
      {
        userId,
        email: normalizedEmail,
        role: 'consumer',
        fullName: fullName.trim(),
      },
      ACCESS_TTL_SECONDS
    );
    issueSessionRefreshCookie(db, res, userId, Boolean(rememberMe));

    res.status(201).json({
      token,
      expiresIn: ACCESS_TTL_SECONDS,
      user: {
        id: userId,
        fullName: fullName.trim(),
        email: normalizedEmail,
        phone: phone.trim(),
        role: 'consumer',
        isDemo: false,
      },
    });
  });

  router.post('/login', authRateLimiter, (req, res) => {
    const { email, password, rememberMe } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = db
      .prepare('SELECT id, full_name, email, phone, password_hash, role, is_active, is_demo FROM users WHERE email = ?')
      .get(normalizedEmail) as
      | {
          id: number;
          full_name: string;
          email: string;
          phone: string;
          password_hash: string;
          role: 'consumer' | 'officer' | 'admin';
          is_active: number;
          is_demo: number;
        }
      | undefined;

    if (!user || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (user.is_active !== 1) {
      res.status(403).json({ error: 'Account has been deactivated by an administrator.' });
      return;
    }

    const token = signJwt(
      {
        userId: user.id,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
      },
      ACCESS_TTL_SECONDS
    );
    issueSessionRefreshCookie(db, res, user.id, Boolean(rememberMe));

    logActivity(db, user.id, user.role, 'USER_LOGIN', 'user', user.id, `Signed in (${user.email})`, req.ip);

    res.json({
      token,
      expiresIn: ACCESS_TTL_SECONDS,
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        isDemo: user.is_demo === 1,
      },
    });
  });

  router.post('/refresh', (req: AuthRequest, res) => {
    // Path 1: Bearer token refresh (API / non-cookie clients)
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const payload = verifyJwt(authHeader.slice(7).trim());
      if (!payload) {
        res.status(401).json({ error: 'Invalid or expired authentication token.' });
        return;
      }
      const userRow = db
        .prepare('SELECT id, full_name, email, phone, role, is_active, is_demo FROM users WHERE id = ?')
        .get(payload.userId) as
        | {
            id: number;
            full_name: string;
            email: string;
            phone: string;
            role: 'consumer' | 'officer' | 'admin';
            is_active: number;
            is_demo: number;
          }
        | undefined;
      if (!userRow || userRow.is_active !== 1) {
        res.status(403).json({ error: 'Account is inactive or unavailable.' });
        return;
      }
      const token = signJwt(
        { userId: userRow.id, email: userRow.email, role: userRow.role, fullName: userRow.full_name },
        ACCESS_TTL_SECONDS
      );
      res.json({
        token,
        expiresIn: ACCESS_TTL_SECONDS,
        user: {
          id: userRow.id,
          fullName: userRow.full_name,
          email: userRow.email,
          phone: userRow.phone,
          role: userRow.role,
          isDemo: userRow.is_demo === 1,
        },
      });
      return;
    }

    // Path 2: HttpOnly refresh cookie session restoration across page reloads
    const cookies = parseCookies(req);
    const rawRt = cookies[REFRESH_COOKIE_NAME];
    if (!rawRt) {
      res.status(401).json({ error: 'No active session cookie found.' });
      return;
    }

    const tokenHash = hashRefreshToken(rawRt);
    const rtRow = db
      .prepare(
        `SELECT id, user_id, remember_me, expires_at, revoked_at
         FROM refresh_tokens WHERE token_hash = ?`
      )
      .get(tokenHash) as
      | { id: number; user_id: number; remember_me: number; expires_at: string; revoked_at: string | null }
      | undefined;

    if (!rtRow || rtRow.revoked_at || Date.parse(rtRow.expires_at) <= Date.now()) {
      clearSessionRefreshCookie(res);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }

    const userRow = db
      .prepare('SELECT id, full_name, email, phone, role, is_active, is_demo FROM users WHERE id = ?')
      .get(rtRow.user_id) as
      | {
          id: number;
          full_name: string;
          email: string;
          phone: string;
          role: 'consumer' | 'officer' | 'admin';
          is_active: number;
          is_demo: number;
        }
      | undefined;

    if (!userRow || userRow.is_active !== 1) {
      clearSessionRefreshCookie(res);
      res.status(403).json({ error: 'Account is inactive or unavailable.' });
      return;
    }

    // Rotate refresh token cleanly
    db.prepare(`UPDATE refresh_tokens SET revoked_at = datetime('now') WHERE id = ?`).run(rtRow.id);
    issueSessionRefreshCookie(db, res, userRow.id, rtRow.remember_me === 1);

    const token = signJwt(
      { userId: userRow.id, email: userRow.email, role: userRow.role, fullName: userRow.full_name },
      ACCESS_TTL_SECONDS
    );

    res.json({
      token,
      expiresIn: ACCESS_TTL_SECONDS,
      user: {
        id: userRow.id,
        fullName: userRow.full_name,
        email: userRow.email,
        phone: userRow.phone,
        role: userRow.role,
        isDemo: userRow.is_demo === 1,
      },
    });
  });

  router.post('/logout', (req, res) => {
    const cookies = parseCookies(req);
    const rawRt = cookies[REFRESH_COOKIE_NAME];
    if (rawRt) {
      const tokenHash = hashRefreshToken(rawRt);
      db.prepare(`UPDATE refresh_tokens SET revoked_at = datetime('now') WHERE token_hash = ?`).run(tokenHash);
    }
    clearSessionRefreshCookie(res);
    res.json({ message: 'Signed out cleanly.' });
  });

  router.get('/me', requireAuth, (req: AuthRequest, res) => {
    const userRow = db
      .prepare('SELECT id, full_name, email, phone, role, is_active, is_demo, created_at FROM users WHERE id = ?')
      .get(req.user!.id) as
      | {
          id: number;
          full_name: string;
          email: string;
          phone: string;
          role: 'consumer' | 'officer' | 'admin';
          is_active: number;
          is_demo: number;
          created_at: string;
        }
      | undefined;

    if (!userRow) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    let profile: Record<string, unknown> | null = null;
    if (userRow.role === 'consumer') {
      profile =
        (db.prepare('SELECT * FROM consumer_profiles WHERE user_id = ?').get(userRow.id) as Record<string, unknown>) ||
        null;
    } else if (userRow.role === 'officer') {
      profile =
        (db
          .prepare(
            `SELECT op.*, d.name as department_name, d.code as department_code
             FROM officer_profiles op
             JOIN departments d ON d.id = op.department_id
             WHERE op.user_id = ?`
          )
          .get(userRow.id) as Record<string, unknown>) || null;
    }

    res.json({
      user: {
        id: userRow.id,
        fullName: userRow.full_name,
        email: userRow.email,
        phone: userRow.phone,
        role: userRow.role,
        isDemo: userRow.is_demo === 1,
        createdAt: userRow.created_at,
        profile,
      },
    });
  });

  router.put('/profile', requireAuth, (req: AuthRequest, res) => {
    const { fullName, phone, locality, address, district, meterNumber, consumerNumber } = req.body ?? {};
    if (typeof fullName === 'string' && fullName.trim().length >= 2) {
      db.prepare(`UPDATE users SET full_name = ?, updated_at = datetime('now') WHERE id = ?`).run(
        fullName.trim(),
        req.user!.id
      );
    }
    if (typeof phone === 'string' && phone.trim().length >= 8) {
      db.prepare(`UPDATE users SET phone = ?, updated_at = datetime('now') WHERE id = ?`).run(
        phone.trim(),
        req.user!.id
      );
    }
    if (req.user!.role === 'consumer') {
      db.prepare(
        `UPDATE consumer_profiles
         SET locality = COALESCE(NULLIF(?, ''), locality),
             address = COALESCE(NULLIF(?, ''), address),
             district = COALESCE(NULLIF(?, ''), district),
             meter_number = COALESCE(NULLIF(?, ''), meter_number),
             consumer_number = COALESCE(NULLIF(?, ''), consumer_number)
         WHERE user_id = ?`
      ).run(
        typeof locality === 'string' ? locality.trim() : '',
        typeof address === 'string' ? address.trim() : '',
        typeof district === 'string' ? district.trim() : '',
        typeof meterNumber === 'string' ? meterNumber.trim() : '',
        typeof consumerNumber === 'string' ? consumerNumber.trim() : '',
        req.user!.id
      );
    }
    logActivity(db, req.user!.id, req.user!.role, 'PROFILE_UPDATED', 'user', req.user!.id, 'Updated account profile', req.ip);
    res.json({ message: 'Profile updated successfully.' });
  });

  return router;
}
