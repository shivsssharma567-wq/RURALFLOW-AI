import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import {
  db,
  initDatabase,
  newId,
  logAudit,
  addNotification,
  loadSampleDatasetForBusiness,
  clearSampleDatasetForBusiness,
} from './server/db.ts';
import {
  hashPassword,
  verifyPassword,
  createSession,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireRole,
  requirePlatformAdmin,
  hasAnyPlatformAdmin,
  safeDeleteUserAndData,
  generateOtpCode,
  createBusinessForUser,
  type AuthedRequest,
} from './server/auth.ts';
import {
  clusterOrders,
  optimizeStopSequence,
  parseRuralAddressRuleBased,
  type OptimizationGoal,
  type BusinessCostSettings,
  type OrderPoint,
  type VehicleOption,
} from './server/logisticsEngine.ts';
import {
  askRuralFlowCopilot,
  askRuralFlowCopilotWithSnapshot,
  getLiveTrackingMapsContext,
  getLiveTrackingSearchAdvisory,
  streamRuralFlowCopilot,
  streamRuralFlowCopilotWithSnapshot,
  structureRuralAddressWithAI,
} from './server/aiService.ts';

initDatabase();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

// Simple in-memory sliding-window rate limiter for auth & AI endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    bucket.count += 1;
    next();
  };
}

function getBusinessSettings(businessId: string): BusinessCostSettings {
  const row = db.prepare(`SELECT * FROM business_settings WHERE business_id = ?`).get(businessId) as any;
  return (
    row || {
      fuel_price_per_liter: 98.5,
      default_mileage_kmpl: 16.0,
      driver_cost_per_trip: 350.0,
      driver_cost_per_hour: 120.0,
      co2_kg_per_liter: 2.31,
      avg_rural_speed_kmph: 28.0,
      stop_dwell_min: 10.0,
    }
  );
}

function getVillageDelaysMap(businessId: string): Record<string, number> {
  const rows = db.prepare(`SELECT name, avg_delay_min FROM villages WHERE business_id = ?`).all(businessId) as any[];
  const map: Record<string, number> = {};
  for (const r of rows) {
    map[String(r.name).toLowerCase()] = Number(r.avg_delay_min || 0);
  }
  return map;
}

// ==========================================
// PUBLIC ROUTES
// ==========================================

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'RuralFlow AI', timestamp: new Date().toISOString() });
});

app.get('/api/public/pricing', (_req, res) => {
  const row = db.prepare(`SELECT value FROM platform_config WHERE key = 'pricing_plans'`).get() as { value: string } | undefined;
  const plans = row ? JSON.parse(row.value) : [];
  res.json({
    plans,
    paymentIntegrationConfigured: false,
    billingNotice: 'Subscription billing gateway is architecturally supported and disabled in this deployment.',
  });
});

app.post('/api/public/contact', rateLimit(10, 60_000), (req, res) => {
  const { name, email, businessName, message } = req.body || {};
  if (!name || !email || !message) {
    return res.status(400).json({ error: 'Please provide your name, email, and message.' });
  }
  db.prepare(`
    INSERT INTO support_requests (id, business_id, user_id, category, subject, message, status)
    VALUES (?, NULL, NULL, 'Public Inquiry', ?, ?, 'open')
  `).run(newId('sup'), `${String(businessName || name).slice(0, 80)} (${String(email).slice(0, 80)})`, String(message).slice(0, 2000));
  res.json({ success: true, message: 'Thank you. Our team has received your inquiry.' });
});

// ==========================================
// AUTHENTICATION ROUTES
// ==========================================

app.get('/api/auth/google-status', (_req, res) => {
  const configured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  res.json({
    configured,
    message: configured
      ? 'Google OAuth is enabled.'
      : 'Google Sign-In architecture is ready. Configure GOOGLE_CLIENT_ID in environment variables to activate social sign-in.',
  });
});

app.post('/api/auth/register', rateLimit(15, 60_000), (req, res) => {
  const {
    fullName,
    businessName,
    email,
    mobile,
    password,
    confirmPassword,
    businessType,
    businessLocation,
    gstin,
    businessAddress,
    termsAccepted,
  } = req.body || {};

  if (!fullName || !businessName || !email || !mobile || !password || !businessType || !businessLocation) {
    return res.status(400).json({ error: 'Please complete all required registration fields.' });
  }
  if (!termsAccepted) {
    return res.status(400).json({ error: 'You must accept the Terms of Service and Privacy Policy.' });
  }
  if (String(password).length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }
  if (confirmPassword !== undefined && password !== confirmPassword) {
    return res.status(400).json({ error: 'Passwords do not match.' });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(normalizedEmail);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const userId = newId('usr');
  const verificationCode = generateOtpCode();
  const passwordHash = hashPassword(String(password));

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO users (id, full_name, email, mobile, password_hash, role, is_platform_admin, email_verified, verification_code)
      VALUES (?, ?, ?, ?, ?, 'owner', 0, 0, ?)
    `).run(userId, String(fullName).trim(), normalizedEmail, String(mobile).trim(), passwordHash, verificationCode);

    const businessId = createBusinessForUser({
      userId,
      businessName: String(businessName).trim(),
      businessType: String(businessType).trim(),
      location: String(businessLocation).trim(),
      gstin: gstin ? String(gstin).trim() : '',
      address: businessAddress ? String(businessAddress).trim() : '',
    });

    logAudit(businessId, userId, 'user_registered', 'business', businessId, `Registered business ${businessName}`);
    addNotification(
      businessId,
      'owner',
      'Welcome to RuralFlow AI',
      'Complete the 7-step setup wizard to add your vehicles, drivers, and first delivery route.',
      'info'
    );

    return businessId;
  });

  const businessId = tx();
  const session = createSession(userId, businessId, false);
  setSessionCookie(res, session.token, session.expiresAt - Date.now());

  res.status(201).json({
    token: session.token,
    emailVerificationRequired: true,
    devVerificationCode: process.env.NODE_ENV === 'production' ? undefined : verificationCode,
    user: {
      id: userId,
      fullName: String(fullName).trim(),
      email: normalizedEmail,
      mobile: String(mobile).trim(),
      role: 'owner',
      isPlatformAdmin: false,
      emailVerified: false,
      phoneVerified: false,
      businessId,
    },
  });
});

app.post('/api/auth/login', rateLimit(20, 60_000), (req, res) => {
  const { identifier, password, rememberMe } = req.body || {};
  if (!identifier || !password) {
    return res.status(400).json({ error: 'Please enter your email or mobile number and password.' });
  }

  const clean = String(identifier).trim().toLowerCase();
  const user = db.prepare(`
    SELECT * FROM users WHERE lower(email) = ? OR mobile = ? LIMIT 1
  `).get(clean, String(identifier).trim()) as any;

  if (!user || !verifyPassword(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials. Please check your email/mobile and password.' });
  }

  const membership = db.prepare(`
    SELECT business_id, role, status FROM business_members WHERE user_id = ? AND status = 'active' LIMIT 1
  `).get(user.id) as any;

  const businessId = membership?.business_id || null;
  const role = membership?.role || user.role || 'owner';

  const session = createSession(user.id, businessId, Boolean(rememberMe));
  setSessionCookie(res, session.token, session.expiresAt - Date.now());
  logAudit(businessId, user.id, 'user_login', 'user', user.id, 'Signed in');

  res.json({
    token: session.token,
    user: {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      mobile: user.mobile,
      role,
      isPlatformAdmin: Boolean(user.is_platform_admin),
      emailVerified: Boolean(user.email_verified),
      phoneVerified: Boolean(user.phone_verified),
      businessId,
    },
  });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.sessionToken) {
    db.prepare(`DELETE FROM sessions WHERE token = ?`).run(req.sessionToken);
  }
  clearSessionCookie(res);
  res.json({ success: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

app.post('/api/auth/verify-email', requireAuth, (req: AuthedRequest, res) => {
  const { code } = req.body || {};
  const user = db.prepare(`SELECT verification_code, email_verified FROM users WHERE id = ?`).get(req.user!.id) as any;
  if (!user) return res.status(404).json({ error: 'User not found.' });
  if (user.email_verified) return res.json({ verified: true });

  if (!code || String(code).trim() !== user.verification_code) {
    return res.status(400).json({ error: 'Invalid verification code.' });
  }
  db.prepare(`UPDATE users SET email_verified = 1, verification_code = NULL WHERE id = ?`).run(req.user!.id);
  res.json({ verified: true });
});

app.post('/api/auth/resend-email-code', requireAuth, (req: AuthedRequest, res) => {
  const code = generateOtpCode();
  db.prepare(`UPDATE users SET verification_code = ? WHERE id = ?`).run(code, req.user!.id);
  res.json({
    sent: true,
    devVerificationCode: process.env.NODE_ENV === 'production' ? undefined : code,
  });
});

app.post('/api/auth/phone-otp/request', requireAuth, rateLimit(5, 60_000), (req: AuthedRequest, res) => {
  const otp = generateOtpCode();
  const expiresAt = Date.now() + 10 * 60 * 1000;
  db.prepare(`UPDATE users SET phone_otp = ?, phone_otp_expires = ? WHERE id = ?`).run(otp, expiresAt, req.user!.id);
  res.json({
    sent: true,
    smsProviderConfigured: Boolean(process.env.SMS_PROVIDER_KEY),
    devOtpPreview: process.env.SMS_PROVIDER_KEY ? undefined : otp,
    message: process.env.SMS_PROVIDER_KEY
      ? 'OTP sent to your registered mobile number.'
      : 'SMS provider hook ready (use verification code preview in development).',
  });
});

app.post('/api/auth/phone-otp/verify', requireAuth, (req: AuthedRequest, res) => {
  const { otp } = req.body || {};
  const user = db.prepare(`SELECT phone_otp, phone_otp_expires FROM users WHERE id = ?`).get(req.user!.id) as any;
  if (!user || !user.phone_otp || user.phone_otp_expires < Date.now()) {
    return res.status(400).json({ error: 'OTP expired. Please request a new code.' });
  }
  if (String(otp).trim() !== user.phone_otp) {
    return res.status(400).json({ error: 'Incorrect OTP.' });
  }
  db.prepare(`UPDATE users SET phone_verified = 1, phone_otp = NULL WHERE id = ?`).run(req.user!.id);
  res.json({ phoneVerified: true });
});

app.post('/api/auth/forgot-password', rateLimit(10, 60_000), (req, res) => {
  const { email } = req.body || {};
  if (!email) return res.status(400).json({ error: 'Please provide your email address.' });
  const user = db.prepare(`SELECT id FROM users WHERE lower(email) = ?`).get(String(email).trim().toLowerCase()) as any;
  if (!user) {
    return res.json({ sent: true, message: 'If an account matches this email, a reset code has been generated.' });
  }
  const token = crypto.randomBytes(16).toString('hex');
  const code = generateOtpCode();
  db.prepare(`
    INSERT INTO password_resets (token, user_id, code, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(token, user.id, code, Date.now() + 20 * 60 * 1000);

  res.json({
    sent: true,
    resetToken: token,
    devResetCode: process.env.NODE_ENV === 'production' ? undefined : code,
    message: 'Password reset code generated.',
  });
});

app.post('/api/auth/reset-password', rateLimit(10, 60_000), (req, res) => {
  const { resetToken, code, newPassword } = req.body || {};
  if (!resetToken || !code || !newPassword || String(newPassword).length < 8) {
    return res.status(400).json({ error: 'Valid reset code and a password of at least 8 characters are required.' });
  }
  const row = db.prepare(`
    SELECT * FROM password_resets WHERE token = ? AND used = 0 AND expires_at > ?
  `).get(String(resetToken), Date.now()) as any;

  if (!row || row.code !== String(code).trim()) {
    return res.status(400).json({ error: 'Invalid or expired reset code.' });
  }
  const hash = hashPassword(String(newPassword));
  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hash, row.user_id);
    db.prepare(`UPDATE password_resets SET used = 1 WHERE token = ?`).run(row.token);
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(row.user_id);
  })();
  res.json({ reset: true });
});

app.post('/api/auth/delete-account', requireAuth, (req: AuthedRequest, res) => {
  const { confirmText } = req.body || {};
  if (confirmText !== 'DELETE') {
    return res.status(400).json({ error: 'Please type DELETE to confirm permanent account and data removal.' });
  }
  safeDeleteUserAndData(req.user!.id);
  clearSessionCookie(res);
  res.json({ deleted: true });
});

// ==========================================
// BUSINESS, ONBOARDING, TEAM & SETTINGS
// ==========================================

app.get('/api/business', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId;
  if (!bizId) return res.status(404).json({ error: 'No business workspace linked.' });
  const business = db.prepare(`SELECT * FROM businesses WHERE id = ?`).get(bizId);
  const settings = getBusinessSettings(bizId);
  res.json({ business, settings });
});

app.put('/api/business', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const { name, business_type, location, district, state, gstin, address, depot_lat, depot_lng } = req.body || {};
  db.prepare(`
    UPDATE businesses
    SET name = COALESCE(?, name),
        business_type = COALESCE(?, business_type),
        location = COALESCE(?, location),
        district = COALESCE(?, district),
        state = COALESCE(?, state),
        gstin = COALESCE(?, gstin),
        address = COALESCE(?, address),
        depot_lat = COALESCE(?, depot_lat),
        depot_lng = COALESCE(?, depot_lng)
    WHERE id = ?
  `).run(
    name || null,
    business_type || null,
    location || null,
    district ?? null,
    state ?? null,
    gstin ?? null,
    address ?? null,
    depot_lat !== undefined ? Number(depot_lat) : null,
    depot_lng !== undefined ? Number(depot_lng) : null,
    bizId
  );
  logAudit(bizId, req.user!.id, 'business_updated', 'business', bizId);
  res.json({ business: db.prepare(`SELECT * FROM businesses WHERE id = ?`).get(bizId) });
});

app.put('/api/business/onboarding', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const { step, completed, name, business_type, location, district, state, depot_lat, depot_lng } = req.body || {};
  db.prepare(`
    UPDATE businesses
    SET onboarding_step = COALESCE(?, onboarding_step),
        onboarding_completed = COALESCE(?, onboarding_completed),
        name = COALESCE(?, name),
        business_type = COALESCE(?, business_type),
        location = COALESCE(?, location),
        district = COALESCE(?, district),
        state = COALESCE(?, state),
        depot_lat = COALESCE(?, depot_lat),
        depot_lng = COALESCE(?, depot_lng)
    WHERE id = ?
  `).run(
    step ?? null,
    completed !== undefined ? (completed ? 1 : 0) : null,
    name || null,
    business_type || null,
    location || null,
    district ?? null,
    state ?? null,
    depot_lat !== undefined ? Number(depot_lat) : null,
    depot_lng !== undefined ? Number(depot_lng) : null,
    bizId
  );
  res.json({ business: db.prepare(`SELECT * FROM businesses WHERE id = ?`).get(bizId) });
});

app.get('/api/settings', requireAuth, (req: AuthedRequest, res) => {
  const settings = getBusinessSettings(req.user!.businessId!);
  res.json({ settings });
});

app.put('/api/settings', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const {
    fuel_price_per_liter,
    default_mileage_kmpl,
    driver_cost_per_trip,
    driver_cost_per_hour,
    co2_kg_per_liter,
    avg_rural_speed_kmph,
    stop_dwell_min,
    whatsapp_enabled,
  } = req.body || {};

  db.prepare(`
    UPDATE business_settings
    SET fuel_price_per_liter = COALESCE(?, fuel_price_per_liter),
        default_mileage_kmpl = COALESCE(?, default_mileage_kmpl),
        driver_cost_per_trip = COALESCE(?, driver_cost_per_trip),
        driver_cost_per_hour = COALESCE(?, driver_cost_per_hour),
        co2_kg_per_liter = COALESCE(?, co2_kg_per_liter),
        avg_rural_speed_kmph = COALESCE(?, avg_rural_speed_kmph),
        stop_dwell_min = COALESCE(?, stop_dwell_min),
        whatsapp_enabled = COALESCE(?, whatsapp_enabled)
    WHERE business_id = ?
  `).run(
    fuel_price_per_liter !== undefined ? Number(fuel_price_per_liter) : null,
    default_mileage_kmpl !== undefined ? Number(default_mileage_kmpl) : null,
    driver_cost_per_trip !== undefined ? Number(driver_cost_per_trip) : null,
    driver_cost_per_hour !== undefined ? Number(driver_cost_per_hour) : null,
    co2_kg_per_liter !== undefined ? Number(co2_kg_per_liter) : null,
    avg_rural_speed_kmph !== undefined ? Number(avg_rural_speed_kmph) : null,
    stop_dwell_min !== undefined ? Number(stop_dwell_min) : null,
    whatsapp_enabled !== undefined ? (whatsapp_enabled ? 1 : 0) : null,
    bizId
  );

  logAudit(bizId, req.user!.id, 'settings_updated', 'business_settings', bizId);
  res.json({ settings: getBusinessSettings(bizId) });
});

app.post('/api/sample-data/load', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const biz = db.prepare(`SELECT depot_lat, depot_lng FROM businesses WHERE id = ?`).get(bizId) as any;
  const result = loadSampleDatasetForBusiness(bizId, biz?.depot_lat || 26.9255, biz?.depot_lng || 81.1965);
  logAudit(bizId, req.user!.id, 'sample_data_loaded', 'business', bizId);
  res.json(result);
});

app.delete('/api/sample-data', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  clearSampleDatasetForBusiness(bizId);
  logAudit(bizId, req.user!.id, 'sample_data_cleared', 'business', bizId);
  res.json({ cleared: true });
});

app.get('/api/team', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const members = db.prepare(`
    SELECT bm.id, bm.role, bm.status, bm.created_at, u.id as user_id, u.full_name, u.email, u.mobile
    FROM business_members bm
    JOIN users u ON u.id = bm.user_id
    WHERE bm.business_id = ?
    ORDER BY bm.created_at ASC
  `).all(bizId);
  res.json({ members });
});

app.post('/api/team/invite', requireAuth, requireRole(['owner']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const { fullName, email, mobile, role, password } = req.body || {};
  if (!fullName || !email || !mobile || !role) {
    return res.status(400).json({ error: 'Name, email, mobile, and role are required.' });
  }
  const validRoles = ['owner', 'dispatcher', 'driver', 'staff'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({ error: 'Invalid role selected.' });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  let user = db.prepare(`SELECT id FROM users WHERE email = ?`).get(normalizedEmail) as any;

  if (!user) {
    if (!password || String(password).length < 8) {
      return res.status(400).json({ error: 'Temporary password (8+ chars) is required for new team members.' });
    }
    const uid = newId('usr');
    db.prepare(`
      INSERT INTO users (id, full_name, email, mobile, password_hash, role, email_verified)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run(uid, String(fullName).trim(), normalizedEmail, String(mobile).trim(), hashPassword(String(password)), role);
    user = { id: uid };
  }

  const existingMember = db.prepare(`SELECT id FROM business_members WHERE business_id = ? AND user_id = ?`).get(bizId, user.id);
  if (existingMember) {
    return res.status(409).json({ error: 'This user is already a member of your business.' });
  }

  const memberId = newId('mem');
  db.prepare(`
    INSERT INTO business_members (id, business_id, user_id, role, status)
    VALUES (?, ?, ?, ?, 'active')
  `).run(memberId, bizId, user.id, role);

  if (role === 'driver') {
    db.prepare(`
      INSERT INTO drivers (id, business_id, user_id, name, phone, status)
      VALUES (?, ?, ?, ?, ?, 'available')
    `).run(newId('drv'), bizId, user.id, String(fullName).trim(), String(mobile).trim());
  }

  logAudit(bizId, req.user!.id, 'team_member_added', 'business_member', memberId, `Added ${normalizedEmail} as ${role}`);
  res.status(201).json({ success: true, memberId });
});

app.patch('/api/team/:memberId', requireAuth, requireRole(['owner']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const { role, status } = req.body || {};
  db.prepare(`
    UPDATE business_members
    SET role = COALESCE(?, role),
        status = COALESCE(?, status)
    WHERE id = ? AND business_id = ?
  `).run(role || null, status || null, req.params.memberId, bizId);
  res.json({ updated: true });
});

// ==========================================
// DASHBOARD & ANALYTICS (100% REAL DB DATA)
// ==========================================

app.get('/api/dashboard', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const business = db.prepare(`SELECT * FROM businesses WHERE id = ?`).get(bizId) as any;
  const settings = getBusinessSettings(bizId);

  const orders = db.prepare(`SELECT * FROM orders WHERE business_id = ?`).all(bizId) as any[];
  const routes = db.prepare(`SELECT * FROM routes WHERE business_id = ?`).all(bizId) as any[];
  const vehicles = db.prepare(`SELECT * FROM vehicles WHERE business_id = ?`).all(bizId) as any[];
  const drivers = db.prepare(`SELECT * FROM drivers WHERE business_id = ?`).all(bizId) as any[];

  const pendingOrders = orders.filter((o) => o.status === 'pending' || o.status === 'confirmed');
  const activeOrders = orders.filter((o) => o.status === 'assigned' || o.status === 'in_transit');
  const completedOrders = orders.filter((o) => o.status === 'delivered');
  const delayedOrders = orders.filter((o) => o.status === 'delayed' || (o.delay_risk === 'high' && o.status !== 'delivered'));
  const failedOrders = orders.filter((o) => o.status === 'failed' || o.status === 'returned');

  const totalDistanceKm = Number(routes.reduce((s, r) => s + (r.total_distance_km || 0), 0).toFixed(1));
  const baselineDistanceKm = Number(routes.reduce((s, r) => s + (r.baseline_distance_km || 0), 0).toFixed(1));
  const aiOptimizedCostInr = Math.round(routes.reduce((s, r) => s + (r.estimated_cost_inr || 0), 0));
  const baselineCostInr = Math.round(routes.reduce((s, r) => s + (r.baseline_cost_inr || 0), 0));
  const estimatedSavingsInr = Math.max(0, baselineCostInr - aiOptimizedCostInr);

  const finishedCount = completedOrders.length + failedOrders.length;
  const deliverySuccessRate = finishedCount > 0 ? Math.round((completedOrders.length / finishedCount) * 100) : orders.length > 0 ? 100 : 0;

  const avgUtilization =
    routes.length > 0 ? Math.round(routes.reduce((s, r) => s + (r.utilization_pct || 0), 0) / routes.length) : 0;

  const distanceSavedKm = Math.max(0, Number((baselineDistanceKm - totalDistanceKm).toFixed(1)));
  const fuelSavedLiters = Number((distanceSavedKm / settings.default_mileage_kmpl).toFixed(2));
  const co2SavedKg = Number((fuelSavedLiters * settings.co2_kg_per_liter).toFixed(2));

  // Real clustering preview on pending orders
  const clusterPreview = clusterOrders(
    pendingOrders.map((o) => ({
      id: o.id,
      order_code: o.order_code,
      customer_name: o.customer_name,
      village: o.village,
      panchayat: o.panchayat,
      landmark: o.landmark,
      lat: o.lat,
      lng: o.lng,
      weight_kg: o.weight_kg,
      quantity: o.quantity,
      priority: o.priority,
      deadline: o.deadline,
    })),
    vehicles,
    business.depot_lat,
    business.depot_lng,
    settings
  );

  // RuralFlow Efficiency Score (0-100) derived strictly from live metrics
  let efficiencyScore = 0;
  if (orders.length > 0 || routes.length > 0) {
    const utilComponent = Math.min(25, Math.round((avgUtilization / 85) * 25));
    const successComponent = Math.round((deliverySuccessRate / 100) * 25);
    const consolidationRatio =
      routes.length > 0
        ? Math.min(1, routes.reduce((s, r) => s + (r.stops_count || 1), 0) / Math.max(1, routes.length * 3.5))
        : 0;
    const consolidationComponent = Math.round(consolidationRatio * 25);
    const costSavingPct = baselineCostInr > 0 ? estimatedSavingsInr / baselineCostInr : 0;
    const costComponent = Math.min(25, Math.round((costSavingPct / 0.45) * 25));
    efficiencyScore = Math.min(100, utilComponent + successComponent + consolidationComponent + costComponent);
  }

  const suggestions: string[] = [];
  if (pendingOrders.length >= 2 && clusterPreview.summary.tripsReduced > 0) {
    suggestions.push(
      `Group ${pendingOrders.length} pending orders into ${clusterPreview.summary.recommendedRoutes} consolidated routes to save ~₹${clusterPreview.summary.totalCostSavedInr} and ${clusterPreview.summary.tripsReduced} trips.`
    );
  }
  if (delayedOrders.length > 0) {
    suggestions.push(`${delayedOrders.length} active or pending order(s) carry delay risk. Review stop sequence in AI Optimization.`);
  }
  if (vehicles.length === 0) {
    suggestions.push('Add your delivery vehicles to enable load capacity optimization.');
  }
  if (drivers.length === 0) {
    suggestions.push('Add drivers to dispatch routes and track deliveries.');
  }

  res.json({
    business,
    kpis: {
      todaysOrders: orders.length,
      pendingDeliveries: pendingOrders.length,
      activeDeliveries: activeOrders.length,
      completedDeliveries: completedOrders.length,
      totalDistanceKm,
      estimatedDeliveryCostInr: baselineCostInr,
      aiOptimizedCostInr,
      estimatedSavingsInr,
      deliverySuccessRate,
      delayedDeliveries: delayedOrders.length,
      vehicleUtilizationPct: avgUtilization,
      fuelSavedLiters,
      distanceSavedKm,
      co2SavedKg,
      efficiencyScore,
      hasSampleData: orders.some((o) => o.is_sample === 1) || vehicles.some((v) => v.is_sample === 1),
    },
    suggestions,
    atRiskOrders: delayedOrders.slice(0, 5),
    recentRoutes: routes.slice(0, 5),
    clusterSummary: clusterPreview.summary,
  });
});

app.get('/api/analytics', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const settings = getBusinessSettings(bizId);
  const routes = db.prepare(`SELECT * FROM routes WHERE business_id = ? ORDER BY created_at ASC`).all(bizId) as any[];
  const orders = db.prepare(`SELECT * FROM orders WHERE business_id = ?`).all(bizId) as any[];
  const drivers = db.prepare(`
    SELECT d.*, v.name as vehicle_name FROM drivers d LEFT JOIN vehicles v ON v.id = d.vehicle_id WHERE d.business_id = ?
  `).all(bizId) as any[];
  const vehicles = db.prepare(`SELECT * FROM vehicles WHERE business_id = ?`).all(bizId) as any[];
  const villages = db.prepare(`SELECT * FROM villages WHERE business_id = ?`).all(bizId) as any[];

  const totalCost = Math.round(routes.reduce((s, r) => s + (r.estimated_cost_inr || 0), 0));
  const baselineCost = Math.round(routes.reduce((s, r) => s + (r.baseline_cost_inr || 0), 0));
  const totalDist = Number(routes.reduce((s, r) => s + (r.total_distance_km || 0), 0).toFixed(1));
  const baselineDist = Number(routes.reduce((s, r) => s + (r.baseline_distance_km || 0), 0).toFixed(1));
  const totalStops = routes.reduce((s, r) => s + (r.stops_count || 0), 0);
  const tripsAvoided = Math.max(0, totalStops - routes.length);
  const distSaved = Math.max(0, Number((baselineDist - totalDist).toFixed(1)));
  const fuelSavedL = Number((distSaved / settings.default_mileage_kmpl).toFixed(2));
  const co2AvoidedKg = Number((fuelSavedL * settings.co2_kg_per_liter).toFixed(2));

  // Route cost comparison chart data
  const routeChartData = routes.map((r) => ({
    name: r.route_code,
    baselineCost: Math.round(r.baseline_cost_inr || 0),
    optimizedCost: Math.round(r.estimated_cost_inr || 0),
    distanceKm: Number(r.total_distance_km || 0),
    utilizationPct: Math.round(r.utilization_pct || 0),
  }));

  // Village distribution from real orders
  const villageCountsMap = new Map<string, { village: string; orders: number; weightKg: number; delivered: number }>();
  for (const o of orders) {
    const key = o.village || 'Unassigned';
    const cur = villageCountsMap.get(key) || { village: key, orders: 0, weightKg: 0, delivered: 0 };
    cur.orders += 1;
    cur.weightKg += Number(o.weight_kg || 0);
    if (o.status === 'delivered') cur.delivered += 1;
    villageCountsMap.set(key, cur);
  }

  res.json({
    costSummary: {
      costPerDeliveryInr: totalStops > 0 ? Math.round(totalCost / totalStops) : 0,
      costPerKmInr: totalDist > 0 ? Number((totalCost / totalDist).toFixed(1)) : 0,
      totalCostInr: totalCost,
      baselineCostInr: baselineCost,
      totalSavingsInr: Math.max(0, baselineCost - totalCost),
    },
    sustainability: {
      tripsAvoided,
      distanceSavedKm: distSaved,
      estimatedFuelSavedLiters: fuelSavedL,
      estimatedCo2AvoidedKg: co2AvoidedKg,
      assumptionsNote: `Estimates based on configured mileage (${settings.default_mileage_kmpl} km/L) and emission factor (${settings.co2_kg_per_liter} kg CO2/L).`,
    },
    routeChartData,
    villageBreakdown: Array.from(villageCountsMap.values()),
    driverPerformance: drivers,
    vehicleAnalytics: vehicles.map((v) => {
      const vehRoutes = routes.filter((r) => r.vehicle_id === v.id);
      return {
        ...v,
        routesCount: vehRoutes.length,
        avgUtilizationPct:
          vehRoutes.length > 0
            ? Math.round(vehRoutes.reduce((s, r) => s + (r.utilization_pct || 0), 0) / vehRoutes.length)
            : 0,
      };
    }),
    villages,
  });
});

app.get('/api/search', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ orders: [], customers: [], drivers: [], vehicles: [], routes: [], villages: [] });
  const like = `%${q}%`;

  const orders = db.prepare(`
    SELECT id, order_code, customer_name, village, status, phone FROM orders
    WHERE business_id = ? AND (order_code LIKE ? OR customer_name LIKE ? OR phone LIKE ? OR village LIKE ?)
    LIMIT 8
  `).all(bizId, like, like, like, like);

  const customers = db.prepare(`
    SELECT id, name, phone, village, reliability_score FROM customers
    WHERE business_id = ? AND (name LIKE ? OR phone LIKE ? OR village LIKE ?)
    LIMIT 6
  `).all(bizId, like, like, like);

  const drivers = db.prepare(`
    SELECT id, name, phone, status FROM drivers WHERE business_id = ? AND (name LIKE ? OR phone LIKE ?) LIMIT 5
  `).all(bizId, like, like);

  const vehicles = db.prepare(`
    SELECT id, name, registration_number, status FROM vehicles WHERE business_id = ? AND (name LIKE ? OR registration_number LIKE ?) LIMIT 5
  `).all(bizId, like, like);

  const routes = db.prepare(`
    SELECT id, route_code, name, status FROM routes WHERE business_id = ? AND (route_code LIKE ? OR name LIKE ?) LIMIT 5
  `).all(bizId, like, like);

  const villages = db.prepare(`
    SELECT id, name, gram_panchayat, district FROM villages WHERE business_id = ? AND (name LIKE ? OR gram_panchayat LIKE ?) LIMIT 5
  `).all(bizId, like, like);

  res.json({ orders, customers, drivers, vehicles, routes, villages });
});

// ==========================================
// ORDERS MANAGEMENT + CSV IMPORT / EXPORT
// ==========================================

app.get('/api/orders', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const status = req.query.status ? String(req.query.status) : '';
  const search = req.query.search ? String(req.query.search).trim() : '';

  let sql = `SELECT * FROM orders WHERE business_id = ?`;
  const params: any[] = [bizId];

  if (status && status !== 'all') {
    if (status === 'failed_returned') {
      sql += ` AND status IN ('failed', 'returned')`;
    } else {
      sql += ` AND status = ?`;
      params.push(status);
    }
  }
  if (search) {
    sql += ` AND (order_code LIKE ? OR customer_name LIKE ? OR phone LIKE ? OR village LIKE ? OR landmark LIKE ?)`;
    const like = `%${search}%`;
    params.push(like, like, like, like, like);
  }

  sql += ` ORDER BY created_at DESC LIMIT 200`;
  const orders = db.prepare(sql).all(...params);
  res.json({ orders });
});

app.get('/api/orders/export', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const orders = db.prepare(`SELECT * FROM orders WHERE business_id = ? ORDER BY created_at DESC`).all(bizId) as any[];
  const header = [
    'OrderID',
    'CustomerName',
    'Phone',
    'Village',
    'Panchayat',
    'Tehsil',
    'District',
    'Landmark',
    'PackageType',
    'WeightKg',
    'Quantity',
    'Priority',
    'Deadline',
    'PaymentStatus',
    'Status',
  ].join(',');

  const escapeCsv = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const rows = orders.map((o) =>
    [
      o.order_code,
      o.customer_name,
      o.phone,
      o.village,
      o.panchayat,
      o.tehsil,
      o.district,
      o.landmark,
      o.package_type,
      o.weight_kg,
      o.quantity,
      o.priority,
      o.deadline,
      o.payment_status,
      o.status,
    ]
      .map(escapeCsv)
      .join(',')
  );

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="ruralflow-orders.csv"');
  res.send([header, ...rows].join('\n'));
});

app.post('/api/orders', requireAuth, requireRole(['owner', 'dispatcher', 'staff']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const biz = db.prepare(`SELECT depot_lat, depot_lng FROM businesses WHERE id = ?`).get(bizId) as any;
  const body = req.body || {};

  if (!body.customer_name || !body.phone || !body.village) {
    return res.status(400).json({ error: 'Customer name, phone number, and village are required.' });
  }

  const orderId = newId('ord');
  const countRow = db.prepare(`SELECT COUNT(*) as cnt FROM orders WHERE business_id = ?`).get(bizId) as { cnt: number };
  const orderCode = body.order_code || `RF-${1001 + countRow.cnt}`;
  const lat = body.lat !== undefined && body.lat !== '' ? Number(body.lat) : (biz?.depot_lat || 26.9255) + (Math.random() - 0.5) * 0.08;
  const lng = body.lng !== undefined && body.lng !== '' ? Number(body.lng) : (biz?.depot_lng || 81.1965) + (Math.random() - 0.5) * 0.08;
  const deliveryLocation =
    body.delivery_location || [body.landmark, body.village, body.panchayat].filter(Boolean).join(', ');

  db.prepare(`
    INSERT INTO orders (
      id, order_code, business_id, customer_id, customer_name, phone,
      pickup_location, delivery_location, village, panchayat, tehsil, district,
      landmark, nearby_location, lat, lng, instructions, package_type,
      weight_kg, quantity, priority, deadline, preferred_time, payment_status, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    orderId,
    orderCode,
    bizId,
    body.customer_id || null,
    String(body.customer_name).trim(),
    String(body.phone).trim(),
    body.pickup_location || 'Main Dispatch Hub',
    deliveryLocation,
    String(body.village).trim(),
    body.panchayat || '',
    body.tehsil || '',
    body.district || '',
    body.landmark || '',
    body.nearby_location || '',
    lat,
    lng,
    body.instructions || '',
    body.package_type || 'General Goods',
    Number(body.weight_kg || 10),
    Number(body.quantity || 1),
    body.priority || 'normal',
    body.deadline || '17:00',
    body.preferred_time || 'Afternoon',
    body.payment_status || 'pending',
    body.status || 'pending'
  );

  // Upsert village intelligence record if new
  const existingVil = db.prepare(`SELECT id FROM villages WHERE business_id = ? AND lower(name) = ?`).get(bizId, String(body.village).trim().toLowerCase());
  if (!existingVil) {
    db.prepare(`
      INSERT INTO villages (id, business_id, name, gram_panchayat, tehsil, district, landmark, lat, lng)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(newId('vil'), bizId, String(body.village).trim(), body.panchayat || '', body.tehsil || '', body.district || '', body.landmark || '', lat, lng);
  }

  addNotification(bizId, 'owner', 'New Order Added', `Order ${orderCode} for ${body.customer_name} (${body.village}) is ready for grouping.`, 'info');
  logAudit(bizId, req.user!.id, 'order_created', 'order', orderId, orderCode);

  const created = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId);
  res.status(201).json({ order: created });
});

app.post('/api/orders/bulk', requireAuth, requireRole(['owner', 'dispatcher', 'staff']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const biz = db.prepare(`SELECT depot_lat, depot_lng FROM businesses WHERE id = ?`).get(bizId) as any;
  const { rows } = req.body || {};
  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ error: 'Provide at least one parsed CSV order row.' });
  }

  const countRow = db.prepare(`SELECT COUNT(*) as cnt FROM orders WHERE business_id = ?`).get(bizId) as { cnt: number };
  let offset = countRow.cnt;
  const insert = db.prepare(`
    INSERT INTO orders (
      id, order_code, business_id, customer_name, phone, delivery_location,
      village, panchayat, tehsil, district, landmark, lat, lng,
      package_type, weight_kg, quantity, priority, deadline, payment_status, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
  `);

  const tx = db.transaction(() => {
    for (const r of rows.slice(0, 100)) {
      if (!r.customer_name || !r.village) continue;
      offset += 1;
      const lat = r.lat ? Number(r.lat) : (biz?.depot_lat || 26.9255) + (Math.random() - 0.5) * 0.09;
      const lng = r.lng ? Number(r.lng) : (biz?.depot_lng || 81.1965) + (Math.random() - 0.5) * 0.09;
      insert.run(
        newId('ord'),
        r.order_code || `RF-${1000 + offset}`,
        bizId,
        String(r.customer_name).trim(),
        String(r.phone || 'N/A').trim(),
        [r.landmark, r.village, r.panchayat].filter(Boolean).join(', '),
        String(r.village).trim(),
        r.panchayat || '',
        r.tehsil || '',
        r.district || '',
        r.landmark || '',
        lat,
        lng,
        r.package_type || 'General Goods',
        Number(r.weight_kg || 15),
        Number(r.quantity || 1),
        ['normal', 'high', 'urgent'].includes(r.priority) ? r.priority : 'normal',
        r.deadline || '17:00',
        r.payment_status || 'pending'
      );
    }
  });
  tx();
  logAudit(bizId, req.user!.id, 'orders_bulk_imported', 'order', null, `Imported ${rows.length} orders`);
  res.status(201).json({ imported: rows.length });
});

app.patch('/api/orders/:id', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const body = req.body || {};
  const existing = db.prepare(`SELECT * FROM orders WHERE id = ? AND business_id = ?`).get(req.params.id, bizId) as any;
  if (!existing) return res.status(404).json({ error: 'Order not found.' });

  const deliveryLocation =
    body.delivery_location ||
    [body.landmark ?? existing.landmark, body.village ?? existing.village, body.panchayat ?? existing.panchayat]
      .filter(Boolean)
      .join(', ');

  db.prepare(`
    UPDATE orders
    SET customer_name = COALESCE(?, customer_name),
        phone = COALESCE(?, phone),
        village = COALESCE(?, village),
        panchayat = COALESCE(?, panchayat),
        tehsil = COALESCE(?, tehsil),
        district = COALESCE(?, district),
        landmark = COALESCE(?, landmark),
        delivery_location = ?,
        instructions = COALESCE(?, instructions),
        package_type = COALESCE(?, package_type),
        weight_kg = COALESCE(?, weight_kg),
        quantity = COALESCE(?, quantity),
        priority = COALESCE(?, priority),
        deadline = COALESCE(?, deadline),
        payment_status = COALESCE(?, payment_status),
        status = COALESCE(?, status),
        delivered_at = CASE WHEN ? = 'delivered' THEN COALESCE(delivered_at, datetime('now')) ELSE delivered_at END,
        updated_at = datetime('now')
    WHERE id = ? AND business_id = ?
  `).run(
    body.customer_name ?? null,
    body.phone ?? null,
    body.village ?? null,
    body.panchayat ?? null,
    body.tehsil ?? null,
    body.district ?? null,
    body.landmark ?? null,
    deliveryLocation,
    body.instructions ?? null,
    body.package_type ?? null,
    body.weight_kg !== undefined ? Number(body.weight_kg) : null,
    body.quantity !== undefined ? Number(body.quantity) : null,
    body.priority ?? null,
    body.deadline ?? null,
    body.payment_status ?? null,
    body.status ?? null,
    body.status ?? null,
    req.params.id,
    bizId
  );

  if (body.status) {
    db.prepare(`
      UPDATE route_stops
      SET status = ?,
          completed_at = CASE WHEN ? = 'delivered' THEN COALESCE(completed_at, datetime('now')) ELSE completed_at END
      WHERE order_id = ?
    `).run(body.status, body.status, req.params.id);
  }

  if (body.status === 'delayed') {
    addNotification(bizId, 'owner', 'Delivery Delayed', `Order ${existing.order_code} (${existing.village}) marked as delayed.`, 'warning');
  } else if (body.status === 'delivered') {
    addNotification(bizId, 'owner', 'Delivery Completed', `Order ${existing.order_code} delivered to ${existing.customer_name}.`, 'success');
  }

  logAudit(bizId, req.user!.id, 'order_updated', 'order', req.params.id, `Status: ${body.status || existing.status}`);
  res.json({ order: db.prepare(`SELECT * FROM orders WHERE id = ?`).get(req.params.id) });
});

app.delete('/api/orders/:id', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  db.prepare(`DELETE FROM orders WHERE id = ? AND business_id = ?`).run(req.params.id, bizId);
  logAudit(bizId, req.user!.id, 'order_deleted', 'order', req.params.id);
  res.json({ deleted: true });
});

// ==========================================
// CUSTOMERS & RURAL ADDRESS INTELLIGENCE
// ==========================================

app.get('/api/customers', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const customers = db.prepare(`SELECT * FROM customers WHERE business_id = ? ORDER BY created_at DESC`).all(bizId);
  res.json({ customers });
});

app.post('/api/customers', requireAuth, requireRole(['owner', 'dispatcher', 'staff']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const biz = db.prepare(`SELECT depot_lat, depot_lng FROM businesses WHERE id = ?`).get(bizId) as any;
  const b = req.body || {};
  if (!b.name || !b.phone || !b.village) {
    return res.status(400).json({ error: 'Customer name, phone, and village are required.' });
  }
  const id = newId('cus');
  const lat = b.lat ? Number(b.lat) : (biz?.depot_lat || 26.9255) + (Math.random() - 0.5) * 0.08;
  const lng = b.lng ? Number(b.lng) : (biz?.depot_lng || 81.1965) + (Math.random() - 0.5) * 0.08;

  db.prepare(`
    INSERT INTO customers (id, business_id, name, phone, address_line, village, panchayat, tehsil, district, landmark, nearby_location, instructions, lat, lng)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, bizId, b.name, b.phone, b.address_line || '', b.village, b.panchayat || '', b.tehsil || '', b.district || '', b.landmark || '', b.nearby_location || '', b.instructions || '', lat, lng);

  res.status(201).json({ customer: db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) });
});

app.delete('/api/customers/:id', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  db.prepare(`DELETE FROM customers WHERE id = ? AND business_id = ?`).run(req.params.id, req.user!.businessId!);
  res.json({ deleted: true });
});

app.get('/api/villages', requireAuth, (req: AuthedRequest, res) => {
  const villages = db.prepare(`SELECT * FROM villages WHERE business_id = ? ORDER BY name ASC`).all(req.user!.businessId!);
  res.json({ villages });
});

app.post('/api/villages', requireAuth, requireRole(['owner', 'dispatcher', 'staff']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const biz = db.prepare(`SELECT depot_lat, depot_lng FROM businesses WHERE id = ?`).get(bizId) as any;
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ error: 'Village name is required.' });
  const id = newId('vil');
  const lat = b.lat ? Number(b.lat) : (biz?.depot_lat || 26.9255) + (Math.random() - 0.5) * 0.09;
  const lng = b.lng ? Number(b.lng) : (biz?.depot_lng || 81.1965) + (Math.random() - 0.5) * 0.09;

  db.prepare(`
    INSERT INTO villages (id, business_id, name, gram_panchayat, tehsil, district, landmark, lat, lng, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, bizId, b.name, b.gram_panchayat || '', b.tehsil || '', b.district || '', b.landmark || '', lat, lng, b.notes || '');

  res.status(201).json({ village: db.prepare(`SELECT * FROM villages WHERE id = ?`).get(id) });
});

app.delete('/api/villages/:id', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  db.prepare(`DELETE FROM villages WHERE id = ? AND business_id = ?`).run(req.params.id, req.user!.businessId!);
  res.json({ deleted: true });
});

// ==========================================
// VEHICLES & DRIVERS
// ==========================================

app.get('/api/vehicles', requireAuth, (req: AuthedRequest, res) => {
  const vehicles = db.prepare(`SELECT * FROM vehicles WHERE business_id = ? ORDER BY created_at DESC`).all(req.user!.businessId!);
  res.json({ vehicles });
});

app.post('/api/vehicles', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const b = req.body || {};
  if (!b.name || !b.registration_number) {
    return res.status(400).json({ error: 'Vehicle name and registration number are required.' });
  }
  const id = newId('veh');
  db.prepare(`
    INSERT INTO vehicles (id, business_id, name, registration_number, vehicle_type, capacity_kg, mileage_kmpl, fuel_type, status, last_maintenance_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    req.user!.businessId!,
    b.name,
    b.registration_number,
    b.vehicle_type || 'Mini Truck',
    Number(b.capacity_kg || 500),
    Number(b.mileage_kmpl || 16),
    b.fuel_type || 'Diesel',
    b.status || 'available',
    b.last_maintenance_date || ''
  );
  res.status(201).json({ vehicle: db.prepare(`SELECT * FROM vehicles WHERE id = ?`).get(id) });
});

app.patch('/api/vehicles/:id', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const b = req.body || {};
  db.prepare(`
    UPDATE vehicles
    SET status = COALESCE(?, status),
        capacity_kg = COALESCE(?, capacity_kg),
        mileage_kmpl = COALESCE(?, mileage_kmpl),
        last_maintenance_date = COALESCE(?, last_maintenance_date)
    WHERE id = ? AND business_id = ?
  `).run(
    b.status ?? null,
    b.capacity_kg !== undefined ? Number(b.capacity_kg) : null,
    b.mileage_kmpl !== undefined ? Number(b.mileage_kmpl) : null,
    b.last_maintenance_date ?? null,
    req.params.id,
    req.user!.businessId!
  );
  res.json({ vehicle: db.prepare(`SELECT * FROM vehicles WHERE id = ?`).get(req.params.id) });
});

app.delete('/api/vehicles/:id', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  db.prepare(`DELETE FROM vehicles WHERE id = ? AND business_id = ?`).run(req.params.id, req.user!.businessId!);
  res.json({ deleted: true });
});

app.get('/api/drivers', requireAuth, (req: AuthedRequest, res) => {
  const drivers = db.prepare(`
    SELECT d.*, v.name as vehicle_name, v.capacity_kg as vehicle_capacity_kg, v.registration_number as vehicle_reg
    FROM drivers d
    LEFT JOIN vehicles v ON v.id = d.vehicle_id
    WHERE d.business_id = ?
    ORDER BY d.created_at DESC
  `).all(req.user!.businessId!);
  res.json({ drivers });
});

app.post('/api/drivers', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const b = req.body || {};
  if (!b.name || !b.phone) {
    return res.status(400).json({ error: 'Driver name and phone number are required.' });
  }
  const id = newId('drv');
  db.prepare(`
    INSERT INTO drivers (id, business_id, name, phone, license_number, vehicle_id, status, consent_gps)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user!.businessId!, b.name, b.phone, b.license_number || '', b.vehicle_id || null, b.status || 'available', b.consent_gps ? 1 : 0);
  res.status(201).json({ driver: db.prepare(`SELECT * FROM drivers WHERE id = ?`).get(id) });
});

app.patch('/api/drivers/:id', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const b = req.body || {};
  db.prepare(`
    UPDATE drivers
    SET vehicle_id = COALESCE(?, vehicle_id),
        status = COALESCE(?, status),
        consent_gps = COALESCE(?, consent_gps)
    WHERE id = ? AND business_id = ?
  `).run(b.vehicle_id ?? null, b.status ?? null, b.consent_gps !== undefined ? (b.consent_gps ? 1 : 0) : null, req.params.id, req.user!.businessId!);
  res.json({ driver: db.prepare(`SELECT * FROM drivers WHERE id = ?`).get(req.params.id) });
});

app.delete('/api/drivers/:id', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  db.prepare(`DELETE FROM drivers WHERE id = ? AND business_id = ?`).run(req.params.id, req.user!.businessId!);
  res.json({ deleted: true });
});

app.post('/api/drivers/:id/location', requireAuth, (req: AuthedRequest, res) => {
  const { lat, lng, consent } = req.body || {};
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return res.status(400).json({ error: 'Valid GPS coordinates are required.' });
  }
  if (!consent) {
    return res.status(403).json({ error: 'Driver location sharing requires explicit consent.' });
  }
  db.prepare(`
    UPDATE drivers SET last_lat = ?, last_lng = ?, last_location_at = datetime('now'), consent_gps = 1
    WHERE id = ? AND business_id = ?
  `).run(lat, lng, req.params.id, req.user!.businessId!);
  res.json({ updated: true });
});

// ==========================================
// AI CLUSTERING, ROUTE OPTIMIZATION & WHAT-IF
// ==========================================

app.post('/api/optimize/cluster', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const business = db.prepare(`SELECT depot_lat, depot_lng FROM businesses WHERE id = ?`).get(bizId) as any;
  const settings = getBusinessSettings(bizId);
  const maxRadiusKm = Number(req.body?.maxRadiusKm || 12);

  const pendingOrders = db.prepare(`
    SELECT id, order_code, customer_name, village, panchayat, landmark, lat, lng, weight_kg, quantity, priority, deadline
    FROM orders
    WHERE business_id = ? AND status IN ('pending', 'confirmed')
  `).all(bizId) as OrderPoint[];

  const vehicles = db.prepare(`SELECT * FROM vehicles WHERE business_id = ?`).all(bizId) as VehicleOption[];
  const result = clusterOrders(pendingOrders, vehicles, business.depot_lat, business.depot_lng, settings, maxRadiusKm);

  res.json(result);
});

app.post('/api/optimize/what-if', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const business = db.prepare(`SELECT depot_lat, depot_lng FROM businesses WHERE id = ?`).get(bizId) as any;
  const settings = getBusinessSettings(bizId);
  const { orderIds, vehicleId, goal } = req.body || {};

  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    return res.status(400).json({ error: 'Select orders to evaluate a what-if plan.' });
  }

  const placeholders = orderIds.map(() => '?').join(',');
  const orders = db.prepare(`
    SELECT id, order_code, customer_name, village, panchayat, landmark, lat, lng, weight_kg, quantity, priority, deadline
    FROM orders WHERE business_id = ? AND id IN (${placeholders})
  `).all(bizId, ...orderIds) as OrderPoint[];

  const vehicle = vehicleId
    ? (db.prepare(`SELECT * FROM vehicles WHERE id = ? AND business_id = ?`).get(vehicleId, bizId) as VehicleOption | undefined)
    : undefined;

  const totalWeightKg = Number(orders.reduce((s, o) => s + o.weight_kg, 0).toFixed(1));
  const capacityKg = vehicle?.capacity_kg || 500;
  const exceedsCapacity = totalWeightKg > capacityKg;

  const plan = optimizeStopSequence(
    orders,
    business.depot_lat,
    business.depot_lng,
    (goal || 'balanced') as OptimizationGoal,
    settings,
    vehicle?.mileage_kmpl,
    9 * 60,
    getVillageDelaysMap(bizId)
  );

  const fuelLiters = Number((plan.totalDistanceKm / (vehicle?.mileage_kmpl || settings.default_mileage_kmpl)).toFixed(2));

  res.json({
    vehicle: vehicle || null,
    totalWeightKg,
    capacityKg,
    utilizationPct: Math.min(100, Math.round((totalWeightKg / capacityKg) * 100)),
    exceedsCapacity,
    fuelLiters,
    co2Kg: Number((fuelLiters * settings.co2_kg_per_liter).toFixed(2)),
    ...plan,
  });
});

app.post('/api/optimize/route', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const business = db.prepare(`SELECT depot_lat, depot_lng FROM businesses WHERE id = ?`).get(bizId) as any;
  const settings = getBusinessSettings(bizId);
  const { orderIds, vehicleId, driverId, goal, routeName } = req.body || {};

  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    return res.status(400).json({ error: 'Please select at least one order to build an optimized route.' });
  }

  const placeholders = orderIds.map(() => '?').join(',');
  const orders = db.prepare(`
    SELECT id, order_code, customer_name, village, panchayat, landmark, lat, lng, weight_kg, quantity, priority, deadline
    FROM orders WHERE business_id = ? AND id IN (${placeholders})
  `).all(bizId, ...orderIds) as OrderPoint[];

  if (orders.length === 0) {
    return res.status(404).json({ error: 'Selected orders were not found.' });
  }

  let vehicle: VehicleOption | undefined;
  if (vehicleId) {
    vehicle = db.prepare(`SELECT * FROM vehicles WHERE id = ? AND business_id = ?`).get(vehicleId, bizId) as VehicleOption | undefined;
  } else {
    const totalWeight = orders.reduce((s, o) => s + o.weight_kg, 0);
    vehicle = db.prepare(`
      SELECT * FROM vehicles WHERE business_id = ? AND status != 'maintenance' AND capacity_kg >= ?
      ORDER BY capacity_kg ASC LIMIT 1
    `).get(bizId, totalWeight) as VehicleOption | undefined;
  }

  const totalWeightKg = Number(orders.reduce((s, o) => s + o.weight_kg, 0).toFixed(1));
  if (vehicle && totalWeightKg > vehicle.capacity_kg) {
    return res.status(400).json({
      error: `Total order weight (${totalWeightKg} kg) exceeds ${vehicle.name}'s capacity (${vehicle.capacity_kg} kg). Choose a larger vehicle or split orders.`,
    });
  }

  const optimizationGoal: OptimizationGoal = ['cheapest', 'fastest', 'balanced', 'min_distance'].includes(goal)
    ? goal
    : 'balanced';

  const result = optimizeStopSequence(
    orders,
    business.depot_lat,
    business.depot_lng,
    optimizationGoal,
    settings,
    vehicle?.mileage_kmpl,
    9 * 60,
    getVillageDelaysMap(bizId)
  );

  const countRow = db.prepare(`SELECT COUNT(*) as cnt FROM routes WHERE business_id = ?`).get(bizId) as { cnt: number };
  const routeCode = `RT-${201 + countRow.cnt}`;
  const routeId = newId('rte');
  const capacityKg = vehicle?.capacity_kg || Math.max(totalWeightKg, 500);
  const utilizationPct = Math.min(100, Math.round((totalWeightKg / capacityKg) * 100));
  const effScore = Math.min(99, Math.max(55, Math.round(utilizationPct * 0.4 + result.costReductionPct * 0.6 + 22)));
  const villagesLabel = Array.from(new Set(orders.map((o) => o.village))).slice(0, 3).join(' · ');

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO routes (
        id, route_code, business_id, name, optimization_goal, vehicle_id, driver_id,
        status, total_distance_km, baseline_distance_km, estimated_duration_min,
        estimated_cost_inr, baseline_cost_inr, estimated_savings_inr,
        total_weight_kg, utilization_pct, stops_count, efficiency_score
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      routeId,
      routeCode,
      bizId,
      routeName || `${villagesLabel || 'Rural'} Route`,
      optimizationGoal,
      vehicle?.id || null,
      driverId || null,
      driverId ? 'active' : 'planned',
      result.totalDistanceKm,
      result.baselineDistanceKm,
      result.estimatedDurationMin,
      result.estimatedCostInr,
      result.baselineCostInr,
      result.estimatedSavingsInr,
      totalWeightKg,
      utilizationPct,
      result.orderedStops.length,
      effScore
    );

    const insertStop = db.prepare(`
      INSERT INTO route_stops (id, route_id, order_id, stop_sequence, village, landmark, lat, lng, distance_from_prev_km, estimated_arrival, eta_confidence, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `);
    const updateOrder = db.prepare(`
      UPDATE orders
      SET route_id = ?,
          status = ?,
          eta_predicted = ?,
          eta_confidence = ?,
          delay_risk = ?,
          delay_reasons = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `);

    for (const stop of result.orderedStops) {
      insertStop.run(
        newId('stp'),
        routeId,
        stop.order.id,
        stop.sequence,
        stop.order.village,
        stop.order.landmark || '',
        stop.order.lat,
        stop.order.lng,
        stop.distanceFromPrevKm,
        stop.estimatedArrival,
        stop.etaConfidence
      );
      updateOrder.run(
        routeId,
        driverId ? 'assigned' : 'confirmed',
        stop.estimatedArrival,
        stop.etaConfidence,
        stop.delayRisk,
        stop.delayReasons.join('; '),
        stop.order.id
      );
    }

    if (driverId) {
      db.prepare(`UPDATE drivers SET status = 'on_route' WHERE id = ?`).run(driverId);
      addNotification(bizId, 'driver', 'New Route Assigned', `Route ${routeCode} (${result.orderedStops.length} stops, ${result.totalDistanceKm} km) assigned to you.`, 'info');
    }
    addNotification(bizId, 'owner', 'Route Optimized', `Created ${routeCode}: saves ₹${result.estimatedSavingsInr} (${result.costReductionPct}%) across ${result.orderedStops.length} stops.`, 'success');
    logAudit(bizId, req.user!.id, 'route_optimized', 'route', routeId, `${routeCode} (${optimizationGoal})`);
  });

  tx();

  const savedRoute = db.prepare(`SELECT * FROM routes WHERE id = ?`).get(routeId);
  const stops = db.prepare(`SELECT * FROM route_stops WHERE route_id = ? ORDER BY stop_sequence ASC`).all(routeId);
  res.status(201).json({ route: savedRoute, stops, optimization: result });
});

app.get('/api/routes', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const routes = db.prepare(`
    SELECT r.*, v.name as vehicle_name, v.registration_number as vehicle_reg, v.capacity_kg as vehicle_capacity_kg,
           d.name as driver_name, d.phone as driver_phone, d.last_lat as driver_lat, d.last_lng as driver_lng, d.last_location_at as driver_location_at
    FROM routes r
    LEFT JOIN vehicles v ON v.id = r.vehicle_id
    LEFT JOIN drivers d ON d.id = r.driver_id
    WHERE r.business_id = ?
    ORDER BY r.created_at DESC
  `).all(bizId) as any[];

  const stopsByRoute = new Map<string, any[]>();
  const allStops = db.prepare(`
    SELECT rs.*, o.order_code, o.customer_name, o.phone, o.weight_kg, o.priority, o.deadline, o.status as order_status, o.instructions, o.panchayat, o.delay_risk, o.delay_reasons, o.delivered_at, o.proof_otp, o.proof_notes
    FROM route_stops rs
    JOIN orders o ON o.id = rs.order_id
    JOIN routes r ON r.id = rs.route_id
    WHERE r.business_id = ?
    ORDER BY rs.stop_sequence ASC
  `).all(bizId) as any[];

  for (const s of allStops) {
    const arr = stopsByRoute.get(s.route_id) || [];
    arr.push(s);
    stopsByRoute.set(s.route_id, arr);
  }

  res.json({
    routes: routes.map((r) => ({ ...r, stops: stopsByRoute.get(r.id) || [] })),
  });
});

app.patch('/api/routes/:id/status', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const { status, driver_id } = req.body || {};
  const route = db.prepare(`SELECT * FROM routes WHERE id = ? AND business_id = ?`).get(req.params.id, bizId) as any;
  if (!route) return res.status(404).json({ error: 'Route not found.' });

  db.prepare(`
    UPDATE routes
    SET status = COALESCE(?, status),
        driver_id = COALESCE(?, driver_id),
        completed_at = CASE WHEN ? = 'completed' THEN datetime('now') ELSE completed_at END
    WHERE id = ? AND business_id = ?
  `).run(status ?? null, driver_id !== undefined ? (driver_id || null) : null, status ?? null, req.params.id, bizId);

  if (driver_id) {
    db.prepare(`UPDATE drivers SET status = 'on_route' WHERE id = ? AND business_id = ?`).run(driver_id, bizId);
  }
  const activeDriverId = driver_id || route.driver_id;
  if (status === 'completed' && activeDriverId) {
    db.prepare(`UPDATE drivers SET status = 'available' WHERE id = ? AND business_id = ?`).run(activeDriverId, bizId);
  }
  res.json({ route: db.prepare(`SELECT * FROM routes WHERE id = ?`).get(req.params.id) });
});

app.delete('/api/routes/:id', requireAuth, requireRole(['owner', 'dispatcher']), (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  db.transaction(() => {
    db.prepare(`UPDATE orders SET route_id = NULL, status = 'pending' WHERE route_id = ? AND business_id = ? AND status != 'delivered'`).run(req.params.id, bizId);
    db.prepare(`DELETE FROM routes WHERE id = ? AND business_id = ?`).run(req.params.id, bizId);
  })();
  res.json({ deleted: true });
});

// ==========================================
// DRIVER MOBILE & OFFLINE-FIRST SYNC
// ==========================================

app.get('/api/driver/assignments', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const driverProfile = db.prepare(`SELECT * FROM drivers WHERE business_id = ? AND user_id = ?`).get(bizId, req.user!.id) as any;

  let routes: any[];
  if (req.user!.role === 'driver' && driverProfile) {
    routes = db.prepare(`
      SELECT r.*, v.name as vehicle_name, v.registration_number as vehicle_reg
      FROM routes r
      LEFT JOIN vehicles v ON v.id = r.vehicle_id
      WHERE r.business_id = ? AND r.driver_id = ? AND r.status IN ('planned', 'active')
      ORDER BY r.created_at DESC
    `).all(bizId, driverProfile.id) as any[];
  } else {
    routes = db.prepare(`
      SELECT r.*, v.name as vehicle_name, v.registration_number as vehicle_reg, d.name as driver_name
      FROM routes r
      LEFT JOIN vehicles v ON v.id = r.vehicle_id
      LEFT JOIN drivers d ON d.id = r.driver_id
      WHERE r.business_id = ? AND r.status IN ('planned', 'active')
      ORDER BY r.created_at DESC
    `).all(bizId) as any[];
  }

  const assignedOrders = db.prepare(`
    SELECT o.*, rs.stop_sequence, rs.distance_from_prev_km, rs.estimated_arrival, r.route_code, r.name as route_name
    FROM orders o
    LEFT JOIN route_stops rs ON rs.order_id = o.id
    LEFT JOIN routes r ON r.id = o.route_id
    WHERE o.business_id = ? AND o.status IN ('assigned', 'in_transit', 'confirmed', 'pending', 'delayed')
    ORDER BY COALESCE(rs.stop_sequence, 999) ASC, o.created_at DESC
  `).all(bizId);

  const availableDrivers = db.prepare(`SELECT id, name, phone, status, last_lat, last_lng, last_location_at FROM drivers WHERE business_id = ? ORDER BY created_at DESC`).all(bizId);

  res.json({
    driverProfile: driverProfile || null,
    availableDrivers,
    routes,
    deliveries: assignedOrders,
    syncedAt: new Date().toISOString(),
  });
});

app.post('/api/driver/sync', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const { updates } = req.body || {};
  if (!Array.isArray(updates)) {
    return res.status(400).json({ error: 'Updates array is required.' });
  }

  let processed = 0;
  const tx = db.transaction(() => {
    for (const u of updates) {
      if (!u.orderId || !u.status) continue;
      const order = db.prepare(`SELECT * FROM orders WHERE id = ? AND business_id = ?`).get(u.orderId, bizId) as any;
      if (!order) continue;

      db.prepare(`
        UPDATE orders
        SET status = ?,
            proof_otp = COALESCE(?, proof_otp),
            proof_signature = COALESCE(?, proof_signature),
            proof_photo_url = COALESCE(?, proof_photo_url),
            proof_notes = COALESCE(?, proof_notes),
            delivered_at = CASE WHEN ? = 'delivered' THEN COALESCE(delivered_at, datetime('now')) ELSE delivered_at END,
            updated_at = datetime('now')
        WHERE id = ? AND business_id = ?
      `).run(
        u.status,
        u.proofOtp || null,
        u.proofSignature || null,
        u.proofPhotoData || null,
        u.notes || null,
        u.status,
        u.orderId,
        bizId
      );

      db.prepare(`
        UPDATE route_stops SET status = ?, completed_at = CASE WHEN ? = 'delivered' THEN datetime('now') ELSE completed_at END
        WHERE order_id = ?
      `).run(u.status, u.status, u.orderId);

      db.prepare(`
        INSERT INTO delivery_events (id, business_id, order_id, route_id, event_type, notes, lat, lng, offline_recorded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        newId('evt'),
        bizId,
        u.orderId,
        order.route_id || null,
        `status_${u.status}`,
        u.notes || '',
        u.lat || null,
        u.lng || null,
        u.recordedAt || null
      );

      if (u.status === 'delivered' && order.customer_id) {
        db.prepare(`
          UPDATE customers
          SET total_orders = total_orders + 1,
              successful_orders = successful_orders + 1,
              reliability_score = MIN(100, CAST(((successful_orders + 1) * 100.0) / (total_orders + 1) AS INTEGER))
          WHERE id = ?
        `).run(order.customer_id);
      }

      processed += 1;
    }
  });
  tx();

  if (processed > 0) {
    addNotification(bizId, 'owner', 'Driver Updates Synchronized', `${processed} delivery update(s) synced from driver field app.`, 'success');
  }

  res.json({ synced: processed, syncedAt: new Date().toISOString() });
});

// ==========================================
// NOTIFICATIONS, REPORTS, SUPPORT & AI
// ==========================================

app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const notifications = db.prepare(`
    SELECT * FROM notifications WHERE business_id = ? ORDER BY created_at DESC LIMIT 40
  `).all(req.user!.businessId!);
  res.json({ notifications });
});

app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND business_id = ?`).run(req.params.id, req.user!.businessId!);
  res.json({ read: true });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE business_id = ?`).run(req.user!.businessId!);
  res.json({ readAll: true });
});

app.get('/api/reports/data', requireAuth, (req: AuthedRequest, res) => {
  const bizId = req.user!.businessId!;
  const type = String(req.query.type || 'daily');
  const business = db.prepare(`SELECT name, location, gstin FROM businesses WHERE id = ?`).get(bizId);
  const orders = db.prepare(`SELECT * FROM orders WHERE business_id = ? ORDER BY created_at DESC`).all(bizId);
  const routes = db.prepare(`
    SELECT r.*, v.name as vehicle_name, d.name as driver_name
    FROM routes r LEFT JOIN vehicles v ON v.id = r.vehicle_id LEFT JOIN drivers d ON d.id = r.driver_id
    WHERE r.business_id = ? ORDER BY r.created_at DESC
  `).all(bizId);
  const drivers = db.prepare(`SELECT * FROM drivers WHERE business_id = ?`).all(bizId);
  const vehicles = db.prepare(`SELECT * FROM vehicles WHERE business_id = ?`).all(bizId);

  res.json({ reportType: type, generatedAt: new Date().toISOString(), business, orders, routes, drivers, vehicles });
});

app.get('/api/support', requireAuth, (req: AuthedRequest, res) => {
  const requests = db.prepare(`
    SELECT * FROM support_requests WHERE business_id = ? OR user_id = ? ORDER BY created_at DESC
  `).all(req.user!.businessId!, req.user!.id);
  res.json({ requests });
});

app.post('/api/support', requireAuth, (req: AuthedRequest, res) => {
  const { category, subject, message } = req.body || {};
  if (!category || !subject || !message) {
    return res.status(400).json({ error: 'Category, subject, and message are required.' });
  }
  const id = newId('sup');
  db.prepare(`
    INSERT INTO support_requests (id, business_id, user_id, category, subject, message)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, req.user!.businessId!, req.user!.id, category, subject, message);
  res.status(201).json({ request: db.prepare(`SELECT * FROM support_requests WHERE id = ?`).get(id) });
});

function formatAiRouteError(err: any, fallback: string): string {
  const raw = err?.message || '';
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.error?.message) return String(parsed.error.message);
    } catch {
      // Fall through
    }
  }
  return raw || fallback;
}

// Server-side Gemini AI Routes
app.post('/api/ai/copilot', requireAuth, rateLimit(20, 60_000), async (req: AuthedRequest, res) => {
  const { question } = req.body || {};
  if (!question || !String(question).trim()) {
    return res.status(400).json({ error: 'Please ask a question.' });
  }
  try {
    const answer = await askRuralFlowCopilot(req.user!.businessId!, String(question).trim());
    res.json({ answer });
  } catch (err: any) {
    res.status(502).json({ error: formatAiRouteError(err, 'Unable to reach RuralFlow AI Copilot.') });
  }
});

app.post('/api/ai/copilot/stream', requireAuth, rateLimit(25, 60_000), async (req: AuthedRequest, res) => {
  const { question } = req.body || {};
  if (!question || !String(question).trim()) {
    return res.status(400).json({ error: 'Please ask a question.' });
  }
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  try {
    await streamRuralFlowCopilot(req.user!.businessId!, String(question).trim(), (delta) => {
      res.write(`data: ${JSON.stringify({ delta })}\n\n`);
    });
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  } catch (err: any) {
    res.write(`data: ${JSON.stringify({ error: formatAiRouteError(err, 'Unable to reach RuralFlow AI Copilot.') })}\n\n`);
  } finally {
    res.end();
  }
});

app.post('/api/ai/structure-address', requireAuth, rateLimit(20, 60_000), async (req: AuthedRequest, res) => {
  const { rawAddress } = req.body || {};
  if (!rawAddress || !String(rawAddress).trim()) {
    return res.status(400).json({ error: 'Please enter a rural address description to structure.' });
  }
  try {
    if (process.env.GEMINI_API_KEY) {
      const structured = await structureRuralAddressWithAI(String(rawAddress).trim());
      return res.json({ structured, source: 'gemini' });
    }
    const structured = parseRuralAddressRuleBased(String(rawAddress).trim());
    return res.json({ structured, source: 'rule_parser' });
  } catch (err: any) {
    const structured = parseRuralAddressRuleBased(String(rawAddress).trim());
    return res.json({
      structured,
      source: 'rule_parser',
      warning: 'AI structuring unavailable right now; applied deterministic address parser.',
    });
  }
});

// ==========================================
// STATELESS COMPUTE ROUTES (FOR FIRESTORE CLIENT)
// ==========================================

function requireRuralFlowClient(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (req.headers['x-requested-with'] !== 'RuralFlow') {
    return res.status(403).json({ error: 'Missing required client header.' });
  }
  next();
}

app.post('/api/compute/copilot', requireRuralFlowClient, rateLimit(20, 60_000), async (req, res) => {
  const { question, snapshot } = req.body || {};
  if (!question || !String(question).trim()) {
    return res.status(400).json({ error: 'Please ask a question.' });
  }
  try {
    const answer = await askRuralFlowCopilotWithSnapshot(snapshot || {}, String(question).trim().slice(0, 1000));
    res.json({ answer });
  } catch (err: any) {
    res.status(502).json({ error: formatAiRouteError(err, 'Unable to reach RuralFlow AI Copilot.') });
  }
});

app.post('/api/compute/copilot/stream', requireRuralFlowClient, rateLimit(25, 60_000), async (req, res) => {
  const { question, snapshot } = req.body || {};
  if (!question || !String(question).trim()) {
    return res.status(400).json({ error: 'Please ask a question.' });
  }
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  try {
    await streamRuralFlowCopilotWithSnapshot(snapshot || {}, String(question).trim().slice(0, 1000), (delta) => {
      res.write(`data: ${JSON.stringify({ delta })}\n\n`);
    });
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  } catch (err: any) {
    res.write(`data: ${JSON.stringify({ error: formatAiRouteError(err, 'Unable to reach RuralFlow AI Copilot.') })}\n\n`);
  } finally {
    res.end();
  }
});

app.post('/api/compute/structure-address', requireRuralFlowClient, rateLimit(20, 60_000), async (req, res) => {
  const { rawAddress } = req.body || {};
  if (!rawAddress || !String(rawAddress).trim()) {
    return res.status(400).json({ error: 'Please enter a rural address description to structure.' });
  }
  const cleaned = String(rawAddress).trim().slice(0, 500);
  try {
    if (process.env.GEMINI_API_KEY) {
      const structured = await structureRuralAddressWithAI(cleaned);
      return res.json({ structured, source: 'gemini' });
    }
    const structured = parseRuralAddressRuleBased(cleaned);
    return res.json({ structured, source: 'rule_parser' });
  } catch {
    const structured = parseRuralAddressRuleBased(cleaned);
    return res.json({
      structured,
      source: 'rule_parser',
      warning: 'AI structuring unavailable right now; applied deterministic address parser.',
    });
  }
});

app.post('/api/compute/cluster', requireRuralFlowClient, rateLimit(40, 60_000), (req, res) => {
  const { orders, vehicles, depotLat, depotLng, settings, maxRadiusKm } = req.body || {};
  const result = clusterOrders(
    Array.isArray(orders) ? orders : [],
    Array.isArray(vehicles) ? vehicles : [],
    Number(depotLat || 26.9255),
    Number(depotLng || 81.1965),
    settings || getBusinessSettings('default'),
    Number(maxRadiusKm || 12)
  );
  res.json(result);
});

app.post('/api/compute/what-if', requireRuralFlowClient, rateLimit(40, 60_000), (req, res) => {
  const { orders, vehicle, depotLat, depotLng, settings, goal, villageDelays } = req.body || {};
  const orderList: OrderPoint[] = Array.isArray(orders) ? orders : [];
  if (orderList.length === 0) {
    return res.status(400).json({ error: 'Select orders to evaluate a what-if plan.' });
  }
  const activeSettings: BusinessCostSettings = settings || getBusinessSettings('default');
  const totalWeightKg = Number(orderList.reduce((s, o) => s + Number(o.weight_kg || 0), 0).toFixed(1));
  const capacityKg = Number(vehicle?.capacity_kg || 500);
  const exceedsCapacity = totalWeightKg > capacityKg;
  const optGoal: OptimizationGoal = ['cheapest', 'fastest', 'balanced', 'min_distance'].includes(goal)
    ? goal
    : 'balanced';

  const plan = optimizeStopSequence(
    orderList,
    Number(depotLat || 26.9255),
    Number(depotLng || 81.1965),
    optGoal,
    activeSettings,
    vehicle?.mileage_kmpl ? Number(vehicle.mileage_kmpl) : undefined,
    9 * 60,
    villageDelays || {}
  );
  const fuelLiters = Number(
    (plan.totalDistanceKm / Number(vehicle?.mileage_kmpl || activeSettings.default_mileage_kmpl)).toFixed(2)
  );

  res.json({
    vehicle: vehicle || null,
    totalWeightKg,
    capacityKg,
    utilizationPct: Math.min(100, Math.round((totalWeightKg / capacityKg) * 100)),
    exceedsCapacity,
    fuelLiters,
    co2Kg: Number((fuelLiters * activeSettings.co2_kg_per_liter).toFixed(2)),
    ...plan,
  });
});

app.post('/api/compute/optimize', requireRuralFlowClient, rateLimit(40, 60_000), (req, res) => {
  const { orders, vehicle, depotLat, depotLng, settings, goal, villageDelays } = req.body || {};
  const orderList: OrderPoint[] = Array.isArray(orders) ? orders : [];
  if (orderList.length === 0) {
    return res.status(400).json({ error: 'Please select at least one order to build an optimized route.' });
  }
  const activeSettings: BusinessCostSettings = settings || getBusinessSettings('default');
  const totalWeightKg = Number(orderList.reduce((s, o) => s + Number(o.weight_kg || 0), 0).toFixed(1));
  if (vehicle && totalWeightKg > Number(vehicle.capacity_kg || 0)) {
    return res.status(400).json({
      error: `Total order weight (${totalWeightKg} kg) exceeds ${vehicle.name}'s capacity (${vehicle.capacity_kg} kg). Choose a larger vehicle or split orders.`,
    });
  }
  const optGoal: OptimizationGoal = ['cheapest', 'fastest', 'balanced', 'min_distance'].includes(goal)
    ? goal
    : 'balanced';

  const result = optimizeStopSequence(
    orderList,
    Number(depotLat || 26.9255),
    Number(depotLng || 81.1965),
    optGoal,
    activeSettings,
    vehicle?.mileage_kmpl ? Number(vehicle.mileage_kmpl) : undefined,
    9 * 60,
    villageDelays || {}
  );

  res.json({ optimization: result, totalWeightKg });
});

app.post('/api/tracking/maps-context', requireRuralFlowClient, rateLimit(20, 60_000), async (req, res) => {
  const { locationLabel, village, district, lat, lng } = req.body || {};
  if (!locationLabel && !village) {
    return res.status(400).json({ error: 'Location or village is required.' });
  }
  try {
    const result = await getLiveTrackingMapsContext({
      locationLabel: String(locationLabel || village || '').slice(0, 200),
      village: village ? String(village).slice(0, 120) : undefined,
      district: district ? String(district).slice(0, 120) : undefined,
      lat: typeof lat === 'number' ? lat : undefined,
      lng: typeof lng === 'number' ? lng : undefined,
    });
    res.json(result);
  } catch (err: any) {
    res.status(502).json({ error: formatAiRouteError(err, 'Unable to fetch Google Maps location context.') });
  }
});

app.post('/api/tracking/search-advisory', requireRuralFlowClient, rateLimit(20, 60_000), async (req, res) => {
  const { village, district, state, routeName } = req.body || {};
  if (!village && !district && !routeName) {
    return res.status(400).json({ error: 'Village, district, or route name is required.' });
  }
  try {
    const result = await getLiveTrackingSearchAdvisory({
      village: village ? String(village).slice(0, 120) : undefined,
      district: district ? String(district).slice(0, 120) : undefined,
      state: state ? String(state).slice(0, 120) : undefined,
      routeName: routeName ? String(routeName).slice(0, 160) : undefined,
    });
    res.json(result);
  } catch (err: any) {
    res.status(502).json({ error: formatAiRouteError(err, 'Unable to fetch live search advisories.') });
  }
});

// ==========================================
// PROTECTED PLATFORM ADMIN PANEL
// ==========================================

app.get('/api/platform-admin/status', requireAuth, (req: AuthedRequest, res) => {
  res.json({
    isPlatformAdmin: req.user!.isPlatformAdmin,
    adminClaimed: hasAnyPlatformAdmin(),
    requiresEnvPasscode: Boolean(process.env.ADMIN_PASSCODE),
  });
});

app.post('/api/platform-admin/claim', requireAuth, rateLimit(10, 60_000), (req: AuthedRequest, res) => {
  const { passcode } = req.body || {};
  const envPass = process.env.ADMIN_PASSCODE;

  if (envPass) {
    if (String(passcode || '') !== envPass) {
      return res.status(403).json({ error: 'Invalid platform admin passcode.' });
    }
  } else if (hasAnyPlatformAdmin()) {
    return res.status(403).json({ error: 'Platform administrator has already been claimed.' });
  }

  db.prepare(`UPDATE users SET is_platform_admin = 1 WHERE id = ?`).run(req.user!.id);
  logAudit(null, req.user!.id, 'platform_admin_claimed', 'user', req.user!.id);
  res.json({ isPlatformAdmin: true });
});

app.get('/api/platform-admin/overview', requireAuth, requirePlatformAdmin, (_req: AuthedRequest, res) => {
  const businesses = db.prepare(`
    SELECT b.*, u.full_name as owner_name, u.email as owner_email,
           (SELECT COUNT(*) FROM orders o WHERE o.business_id = b.id) as orders_count,
           (SELECT COUNT(*) FROM routes r WHERE r.business_id = b.id) as routes_count
    FROM businesses b
    JOIN users u ON u.id = b.owner_id
    ORDER BY b.created_at DESC
  `).all();

  const users = db.prepare(`SELECT id, full_name, email, mobile, role, is_platform_admin, email_verified, created_at FROM users ORDER BY created_at DESC`).all();
  const supportRequests = db.prepare(`SELECT * FROM support_requests ORDER BY created_at DESC LIMIT 50`).all();
  const auditLogs = db.prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 50`).all();
  const pricingRow = db.prepare(`SELECT value FROM platform_config WHERE key = 'pricing_plans'`).get() as { value: string } | undefined;

  res.json({
    businesses,
    users,
    supportRequests,
    auditLogs,
    pricingPlans: pricingRow ? JSON.parse(pricingRow.value) : [],
    systemHealth: {
      uptimeSeconds: Math.round(process.uptime()),
      databaseStatus: 'connected',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    },
  });
});

app.put('/api/platform-admin/pricing', requireAuth, requirePlatformAdmin, (req: AuthedRequest, res) => {
  const { plans } = req.body || {};
  if (!Array.isArray(plans)) return res.status(400).json({ error: 'Plans array is required.' });
  db.prepare(`INSERT OR REPLACE INTO platform_config (key, value) VALUES ('pricing_plans', ?)`).run(JSON.stringify(plans));
  logAudit(null, req.user!.id, 'pricing_updated', 'platform_config', 'pricing_plans');
  res.json({ saved: true });
});

app.patch('/api/platform-admin/business/:id/plan', requireAuth, requirePlatformAdmin, (req: AuthedRequest, res) => {
  const { plan } = req.body || {};
  db.prepare(`UPDATE businesses SET plan = ? WHERE id = ?`).run(String(plan || 'free'), req.params.id);
  res.json({ updated: true });
});

app.patch('/api/platform-admin/support/:id', requireAuth, requirePlatformAdmin, (req: AuthedRequest, res) => {
  const { status } = req.body || {};
  db.prepare(`UPDATE support_requests SET status = ? WHERE id = ?`).run(String(status || 'resolved'), req.params.id);
  res.json({ updated: true });
});

// ==========================================
// SERVER STARTUP (VITE IN DEV, DIST IN PROD)
// ==========================================

async function startServer() {
  const PORT = 3000;
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RuralFlow AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
