import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'ruralflow.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      mobile TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
      is_platform_admin INTEGER NOT NULL DEFAULT 0,
      email_verified INTEGER NOT NULL DEFAULT 0,
      verification_code TEXT,
      phone_verified INTEGER NOT NULL DEFAULT 0,
      phone_otp TEXT,
      phone_otp_expires INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      business_id TEXT,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      code TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS businesses (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      business_type TEXT NOT NULL,
      location TEXT NOT NULL,
      district TEXT DEFAULT '',
      state TEXT DEFAULT '',
      gstin TEXT DEFAULT '',
      address TEXT DEFAULT '',
      depot_lat REAL NOT NULL DEFAULT 26.9255,
      depot_lng REAL NOT NULL DEFAULT 81.1965,
      plan TEXT NOT NULL DEFAULT 'free',
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      onboarding_step INTEGER NOT NULL DEFAULT 1,
      owner_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS business_members (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'staff',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(business_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS business_settings (
      business_id TEXT PRIMARY KEY,
      fuel_price_per_liter REAL NOT NULL DEFAULT 98.5,
      default_mileage_kmpl REAL NOT NULL DEFAULT 16.0,
      driver_cost_per_trip REAL NOT NULL DEFAULT 350.0,
      driver_cost_per_hour REAL NOT NULL DEFAULT 120.0,
      co2_kg_per_liter REAL NOT NULL DEFAULT 2.31,
      avg_rural_speed_kmph REAL NOT NULL DEFAULT 28.0,
      stop_dwell_min REAL NOT NULL DEFAULT 10.0,
      sms_provider_mode TEXT NOT NULL DEFAULT 'architecture_ready',
      whatsapp_enabled INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS villages (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL,
      name TEXT NOT NULL,
      gram_panchayat TEXT DEFAULT '',
      tehsil TEXT DEFAULT '',
      district TEXT DEFAULT '',
      landmark TEXT DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      avg_delay_min REAL NOT NULL DEFAULT 0,
      reliability_score INTEGER NOT NULL DEFAULT 85,
      notes TEXT DEFAULT '',
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      address_line TEXT DEFAULT '',
      village TEXT NOT NULL,
      panchayat TEXT DEFAULT '',
      tehsil TEXT DEFAULT '',
      district TEXT DEFAULT '',
      landmark TEXT DEFAULT '',
      nearby_location TEXT DEFAULT '',
      instructions TEXT DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      total_orders INTEGER NOT NULL DEFAULT 0,
      successful_orders INTEGER NOT NULL DEFAULT 0,
      reliability_score INTEGER NOT NULL DEFAULT 85,
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL,
      name TEXT NOT NULL,
      registration_number TEXT NOT NULL,
      vehicle_type TEXT NOT NULL DEFAULT 'Mini Truck',
      capacity_kg REAL NOT NULL DEFAULT 500,
      mileage_kmpl REAL NOT NULL DEFAULT 16.0,
      fuel_type TEXT NOT NULL DEFAULT 'Diesel',
      status TEXT NOT NULL DEFAULT 'available',
      last_maintenance_date TEXT DEFAULT '',
      next_maintenance_km REAL NOT NULL DEFAULT 5000,
      total_distance_km REAL NOT NULL DEFAULT 0,
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS drivers (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL,
      user_id TEXT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      license_number TEXT DEFAULT '',
      vehicle_id TEXT,
      status TEXT NOT NULL DEFAULT 'available',
      consent_gps INTEGER NOT NULL DEFAULT 0,
      last_lat REAL,
      last_lng REAL,
      last_location_at TEXT,
      completed_deliveries INTEGER NOT NULL DEFAULT 0,
      on_time_rate REAL NOT NULL DEFAULT 92.0,
      avg_delivery_min REAL NOT NULL DEFAULT 28.0,
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
      FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS routes (
      id TEXT PRIMARY KEY,
      route_code TEXT NOT NULL,
      business_id TEXT NOT NULL,
      name TEXT NOT NULL,
      optimization_goal TEXT NOT NULL DEFAULT 'balanced',
      vehicle_id TEXT,
      driver_id TEXT,
      status TEXT NOT NULL DEFAULT 'planned',
      total_distance_km REAL NOT NULL DEFAULT 0,
      baseline_distance_km REAL NOT NULL DEFAULT 0,
      estimated_duration_min REAL NOT NULL DEFAULT 0,
      estimated_cost_inr REAL NOT NULL DEFAULT 0,
      baseline_cost_inr REAL NOT NULL DEFAULT 0,
      estimated_savings_inr REAL NOT NULL DEFAULT 0,
      total_weight_kg REAL NOT NULL DEFAULT 0,
      utilization_pct REAL NOT NULL DEFAULT 0,
      stops_count INTEGER NOT NULL DEFAULT 0,
      efficiency_score INTEGER NOT NULL DEFAULT 0,
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
      FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL,
      FOREIGN KEY (driver_id) REFERENCES drivers(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      order_code TEXT NOT NULL,
      business_id TEXT NOT NULL,
      customer_id TEXT,
      customer_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      pickup_location TEXT NOT NULL DEFAULT 'Main Hub',
      delivery_location TEXT NOT NULL,
      village TEXT NOT NULL,
      panchayat TEXT DEFAULT '',
      tehsil TEXT DEFAULT '',
      district TEXT DEFAULT '',
      landmark TEXT DEFAULT '',
      nearby_location TEXT DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      instructions TEXT DEFAULT '',
      package_type TEXT NOT NULL DEFAULT 'General Goods',
      weight_kg REAL NOT NULL DEFAULT 10,
      quantity INTEGER NOT NULL DEFAULT 1,
      priority TEXT NOT NULL DEFAULT 'normal',
      deadline TEXT DEFAULT '',
      preferred_time TEXT DEFAULT '',
      payment_status TEXT NOT NULL DEFAULT 'pending',
      status TEXT NOT NULL DEFAULT 'pending',
      route_id TEXT,
      cluster_id TEXT,
      eta_predicted TEXT DEFAULT '',
      eta_confidence TEXT DEFAULT 'Medium',
      delay_risk TEXT NOT NULL DEFAULT 'low',
      delay_reasons TEXT DEFAULT '',
      proof_otp TEXT DEFAULT '',
      proof_signature TEXT DEFAULT '',
      proof_photo_url TEXT DEFAULT '',
      proof_notes TEXT DEFAULT '',
      delivered_at TEXT,
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
      FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS route_stops (
      id TEXT PRIMARY KEY,
      route_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      stop_sequence INTEGER NOT NULL,
      village TEXT NOT NULL,
      landmark TEXT DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      distance_from_prev_km REAL NOT NULL DEFAULT 0,
      estimated_arrival TEXT DEFAULT '',
      eta_confidence TEXT DEFAULT 'High',
      status TEXT NOT NULL DEFAULT 'pending',
      completed_at TEXT,
      FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS delivery_events (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      route_id TEXT,
      driver_id TEXT,
      event_type TEXT NOT NULL,
      notes TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      offline_recorded_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL,
      user_id TEXT,
      target_role TEXT NOT NULL DEFAULT 'owner',
      channel TEXT NOT NULL DEFAULT 'in_app',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      business_id TEXT,
      user_id TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_requests (
      id TEXT PRIMARY KEY,
      business_id TEXT,
      user_id TEXT,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS platform_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Seed default configurable SaaS plans in platform_config if empty
  const existingPlans = db.prepare(`SELECT key FROM platform_config WHERE key = 'pricing_plans'`).get();
  if (!existingPlans) {
    const defaultPlans = [
      {
        id: 'free',
        name: 'Starter Free',
        audience: 'For small rural shops & local farms',
        monthlyPriceInr: 0,
        billingNote: 'Free forever · Up to 75 orders/month',
        limits: { ordersPerMonth: 75, drivers: 2, vehicles: 2, aiCopilot: 'Basic' },
        features: [
          'Order & Rural Address Management',
          'Smart Village Order Grouping',
          'Basic Route Optimization',
          'Offline Driver Delivery View'
        ]
      },
      {
        id: 'growth',
        name: 'Growth',
        audience: 'For regional distributors & agro aggregators',
        monthlyPriceInr: 1499,
        billingNote: 'Configurable plan · Payment gateway ready',
        limits: { ordersPerMonth: 1500, drivers: 15, vehicles: 10, aiCopilot: 'Full' },
        features: [
          'Unlimited Multi-Village Route Optimization',
          'Cost-Aware & Load Capacity Planning',
          'ETA & Delay Risk Predictions',
          'RuralFlow AI Copilot & What-If Planner',
          'PDF & CSV Logistics Reports'
        ]
      },
      {
        id: 'business',
        name: 'Business Scale',
        audience: 'For multi-tehsil logistics & dairy/FMCG fleets',
        monthlyPriceInr: 4499,
        billingNote: 'Configurable plan · Custom onboarding',
        limits: { ordersPerMonth: 10000, drivers: 100, vehicles: 60, aiCopilot: 'Priority' },
        features: [
          'Multi-Hub & Multi-District Dispatch',
          'Role-Based Team & Fleet Governance',
          'SMS / WhatsApp Notification Hooks',
          'Environmental Impact & Sustainability Ledger',
          'Priority Support & Audit Logs'
        ]
      }
    ];
    db.prepare(`INSERT INTO platform_config (key, value) VALUES (?, ?)`).run('pricing_plans', JSON.stringify(defaultPlans));
  }
}

export function newId(prefix = ''): string {
  const rand = crypto.randomBytes(6).toString('hex');
  return prefix ? `${prefix}_${rand}` : rand;
}

export function logAudit(businessId: string | null, userId: string | null, action: string, entityType: string, entityId: string | null, details = '') {
  db.prepare(`
    INSERT INTO audit_logs (id, business_id, user_id, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(newId('aud'), businessId, userId, action, entityType, entityId, details);
}

export function addNotification(businessId: string, targetRole: string, title: string, message: string, severity: 'info' | 'warning' | 'success' = 'info', userId: string | null = null) {
  db.prepare(`
    INSERT INTO notifications (id, business_id, user_id, target_role, channel, title, message, severity)
    VALUES (?, ?, ?, ?, 'in_app', ?, ?, ?)
  `).run(newId('ntf'), businessId, userId, targetRole, title, message, severity);
}

/**
 * Loads a clearly labeled `[Sample]` dataset for a business so evaluators or new users
 * can test real clustering, VRP optimization, cost comparison, and maps immediately.
 * Stored as real DB rows with `is_sample = 1`, cleanly removable anytime.
 */
export function loadSampleDatasetForBusiness(businessId: string, depotLat = 26.9255, depotLng = 81.1965) {
  const existingSample = db.prepare(`SELECT COUNT(*) as cnt FROM orders WHERE business_id = ? AND is_sample = 1`).get(businessId) as { cnt: number };
  if (existingSample.cnt > 0) {
    return { alreadyLoaded: true, count: existingSample.cnt };
  }

  const tx = db.transaction(() => {
    const sampleVehicles = [
      { id: newId('veh'), name: '[Sample] Tata Ace Gold', reg: 'UP-41-T-4412', type: 'Mini Truck', cap: 750, mileage: 18.5, fuel: 'Diesel' },
      { id: newId('veh'), name: '[Sample] Mahindra Bolero Pik-Up', reg: 'UP-41-T-8920', type: 'Utility Pickup', cap: 1200, mileage: 14.0, fuel: 'Diesel' },
      { id: newId('veh'), name: '[Sample] Bajaj Maxima Cargo', reg: 'UP-41-C-1184', type: '3-Wheeler Cargo', cap: 400, mileage: 26.0, fuel: 'CNG' },
    ];

    const insertVeh = db.prepare(`
      INSERT INTO vehicles (id, business_id, name, registration_number, vehicle_type, capacity_kg, mileage_kmpl, fuel_type, status, last_maintenance_date, next_maintenance_km, total_distance_km, is_sample)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'available', '2026-10-15', 5000, 1240, 1)
    `);
    for (const v of sampleVehicles) {
      insertVeh.run(v.id, businessId, v.name, v.reg, v.type, v.cap, v.mileage, v.fuel);
    }

    const sampleDrivers = [
      { id: newId('drv'), name: '[Sample] Rajesh Verma', phone: '+91 98390 11201', license: 'UP41-2019004421', vehId: sampleVehicles[0].id, completed: 142, onTime: 94.5, avgMin: 24 },
      { id: newId('drv'), name: '[Sample] Mahendra Yadav', phone: '+91 98390 11202', license: 'UP41-2018007189', vehId: sampleVehicles[1].id, completed: 118, onTime: 91.0, avgMin: 29 },
      { id: newId('drv'), name: '[Sample] Sunil Kumar', phone: '+91 98390 11203', license: 'UP41-2021001955', vehId: sampleVehicles[2].id, completed: 86, onTime: 88.5, avgMin: 26 },
    ];

    const insertDrv = db.prepare(`
      INSERT INTO drivers (id, business_id, name, phone, license_number, vehicle_id, status, consent_gps, last_lat, last_lng, last_location_at, completed_deliveries, on_time_rate, avg_delivery_min, is_sample)
      VALUES (?, ?, ?, ?, ?, ?, 'available', 1, ?, ?, datetime('now', '-25 minutes'), ?, ?, ?, 1)
    `);
    for (const d of sampleDrivers) {
      insertDrv.run(d.id, businessId, d.name, d.phone, d.license, d.vehId, depotLat + 0.004, depotLng - 0.003, d.completed, d.onTime, d.avgMin);
    }

    // 8 surrounding villages around the business depot
    const villagesData = [
      { name: 'Rampur', panchayat: 'Rampur Kalan', tehsil: 'Nawabganj', district: 'Barabanki', landmark: 'Near Government Primary School', dLat: 0.042, dLng: 0.035, delay: 4, score: 93 },
      { name: 'Safedabad', panchayat: 'Safedabad Gram', tehsil: 'Nawabganj', district: 'Barabanki', landmark: 'Behind Canal Bridge Mandir', dLat: 0.038, dLng: 0.044, delay: 6, score: 90 },
      { name: 'Dewa Sharif', panchayat: 'Dewa Town', tehsil: 'Nawabganj', district: 'Barabanki', landmark: 'Opposite Krishi Mandi Gate', dLat: 0.088, dLng: -0.028, delay: 12, score: 84 },
      { name: 'Masauli', panchayat: 'Masauli Khas', tehsil: 'Fatehpur', district: 'Barabanki', landmark: 'Beside Cooperative Dairy Booth', dLat: 0.095, dLng: -0.015, delay: 9, score: 87 },
      { name: 'Zaidpur', panchayat: 'Zaidpur Rural', tehsil: 'Nawabganj', district: 'Barabanki', landmark: 'Near Old Banyan Chowk', dLat: -0.062, dLng: 0.068, delay: 15, score: 79 },
      { name: 'Satrikh', panchayat: 'Satrikh North', tehsil: 'Nawabganj', district: 'Barabanki', landmark: 'Near Panchayat Bhawan Water Tank', dLat: -0.055, dLng: 0.054, delay: 7, score: 89 },
    ];

    const insertVil = db.prepare(`
      INSERT INTO villages (id, business_id, name, gram_panchayat, tehsil, district, landmark, lat, lng, avg_delay_min, reliability_score, notes, is_sample)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Paved link road; tractor traffic during 9-11 AM', 1)
    `);
    for (const v of villagesData) {
      insertVil.run(newId('vil'), businessId, v.name, v.panchayat, v.tehsil, v.district, v.landmark, depotLat + v.dLat, depotLng + v.dLng, v.delay, v.score);
    }

    const sampleOrders = [
      { customer: 'Kisan Beej Bhandar', phone: '+91 94150 30101', vIdx: 0, pkg: 'Hybrid Paddy Seeds', wt: 85, qty: 4, prio: 'high', deadline: '14:30', pay: 'paid', status: 'pending', instr: 'Call 10 mins before reaching school gate' },
      { customer: 'Shukla Kirana Store', phone: '+91 94150 30102', vIdx: 0, pkg: 'FMCG & Edible Oil', wt: 60, qty: 6, prio: 'normal', deadline: '16:00', pay: 'cod', status: 'pending', instr: 'Unload at shop veranda beside school' },
      { customer: 'Awasthi Dairy Hub', phone: '+91 94150 30103', vIdx: 1, pkg: 'Cattle Feed Sacks', wt: 120, qty: 3, prio: 'urgent', deadline: '13:30', pay: 'paid', status: 'pending', instr: 'Bridge turn right after red transformer' },
      { customer: 'Verma Agro Traders', phone: '+91 94150 30104', vIdx: 1, pkg: 'Urea & Micronutrients', wt: 95, qty: 5, prio: 'normal', deadline: '17:00', pay: 'paid', status: 'pending', instr: 'Godown behind canal bridge' },
      { customer: 'Chaudhary Medical Store', phone: '+91 94150 30105', vIdx: 2, pkg: 'Cold-Box Medicines', wt: 18, qty: 2, prio: 'urgent', deadline: '12:45', pay: 'paid', status: 'pending', instr: 'Hand over only to pharmacist at Mandi gate' },
      { customer: 'New Bharat Grocery', phone: '+91 94150 30106', vIdx: 2, pkg: 'Sugar & Pulses', wt: 110, qty: 4, prio: 'normal', deadline: '16:30', pay: 'cod', status: 'pending', instr: 'Near Krishi Mandi western corner' },
      { customer: 'Gramin Dugdh Samiti', phone: '+91 94150 30107', vIdx: 3, pkg: 'Dairy Crate Supplies', wt: 75, qty: 5, prio: 'high', deadline: '14:00', pay: 'paid', status: 'pending', instr: 'Drop at cooperative booth counter' },
      { customer: 'Patel Farm Inputs', phone: '+91 94150 30108', vIdx: 3, pkg: 'Drip Irrigation Pipes', wt: 65, qty: 3, prio: 'normal', deadline: '17:30', pay: 'pending', status: 'pending', instr: 'Beside cooperative dairy lane' },
      { customer: 'Ansari Handloom Depot', phone: '+91 94150 30109', vIdx: 4, pkg: 'Packaging Bundles', wt: 50, qty: 8, prio: 'normal', deadline: '18:00', pay: 'paid', status: 'pending', instr: 'Old Banyan Chowk blue shutter shop' },
      { customer: 'Rizvi Provision Mart', phone: '+91 94150 30110', vIdx: 4, pkg: 'Grocery Cartons', wt: 70, qty: 6, prio: 'high', deadline: '15:30', pay: 'cod', status: 'pending', instr: '50m east of Banyan tree' },
      { customer: 'Yadav Krishi Kendra', phone: '+91 94150 30111', vIdx: 5, pkg: 'Sprayer Pumps & Tools', wt: 45, qty: 3, prio: 'normal', deadline: '16:45', pay: 'paid', status: 'pending', instr: 'Opposite Panchayat water tank' },
      { customer: 'Lakshmi General Store', phone: '+91 94150 30112', vIdx: 5, pkg: 'Packaged Beverages', wt: 55, qty: 7, prio: 'normal', deadline: '17:15', pay: 'cod', status: 'pending', instr: 'North lane beside Panchayat Bhawan' },
    ];

    const insertCust = db.prepare(`
      INSERT INTO customers (id, business_id, name, phone, address_line, village, panchayat, tehsil, district, landmark, nearby_location, instructions, lat, lng, total_orders, successful_orders, reliability_score, is_sample)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 6, 5, ?, 1)
    `);

    const insertOrder = db.prepare(`
      INSERT INTO orders (id, order_code, business_id, customer_id, customer_name, phone, pickup_location, delivery_location, village, panchayat, tehsil, district, landmark, nearby_location, lat, lng, instructions, package_type, weight_kg, quantity, priority, deadline, preferred_time, payment_status, status, delay_risk, is_sample)
      VALUES (?, ?, ?, ?, ?, ?, 'Main Dispatch Hub', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Afternoon', ?, 'low', 1)
    `);

    sampleOrders.forEach((o, idx) => {
      const v = villagesData[o.vIdx];
      const lat = Number((depotLat + v.dLat + (idx % 2 === 0 ? 0.002 : -0.002)).toFixed(5));
      const lng = Number((depotLng + v.dLng + (idx % 2 === 0 ? -0.0015 : 0.002)).toFixed(5));
      const custId = newId('cus');
      insertCust.run(
        custId, businessId, o.customer, o.phone,
        `${v.landmark}, ${v.name}`, v.name, v.panchayat, v.tehsil, v.district,
        v.landmark, v.panchayat, o.instr, lat, lng, v.score
      );
      const code = `RF-${1041 + idx}`;
      insertOrder.run(
        newId('ord'), code, businessId, custId, o.customer, o.phone,
        `${v.landmark}, ${v.name}, ${v.panchayat}`, v.name, v.panchayat, v.tehsil, v.district,
        v.landmark, v.panchayat, lat, lng, o.instr, o.pkg, o.wt, o.qty, o.prio, o.deadline, o.pay, o.status
      );
    });

    // Also add 2 completed historical orders so analytics & reliability have initial real DB baseline
    const histOrder1 = newId('ord');
    const histOrder2 = newId('ord');
    const histRoute = newId('rte');
    db.prepare(`
      INSERT INTO routes (id, route_code, business_id, name, optimization_goal, vehicle_id, driver_id, status, total_distance_km, baseline_distance_km, estimated_duration_min, estimated_cost_inr, baseline_cost_inr, estimated_savings_inr, total_weight_kg, utilization_pct, stops_count, efficiency_score, is_sample, completed_at)
      VALUES (?, 'RT-201', ?, '[Sample] Morning Rampur-Safedabad Run', 'balanced', ?, ?, 'completed', 24.6, 38.4, 72, 480.8, 926.4, 445.6, 210, 28, 2, 86, 1, datetime('now', '-3 hours'))
    `).run(histRoute, businessId, sampleVehicles[0].id, sampleDrivers[0].id);

    insertOrder.run(
      histOrder1, 'RF-1039', businessId, null, 'Mishra Agri Store', '+91 94150 30088',
      'Near Primary School, Rampur', 'Rampur', 'Rampur Kalan', 'Nawabganj', 'Barabanki',
      'Near Government Primary School', 'Rampur Kalan', depotLat + 0.041, depotLng + 0.034,
      'Delivered to counter', 'Fertilizer Bags', 120, 4, 'normal', '11:30', 'paid', 'delivered'
    );
    db.prepare(`UPDATE orders SET route_id = ?, delivered_at = datetime('now', '-3 hours'), eta_predicted = '11:15', eta_confidence = 'High' WHERE id = ?`).run(histRoute, histOrder1);

    insertOrder.run(
      histOrder2, 'RF-1040', businessId, null, 'Gupta Seeds Center', '+91 94150 30089',
      'Canal Bridge, Safedabad', 'Safedabad', 'Safedabad Gram', 'Nawabganj', 'Barabanki',
      'Behind Canal Bridge Mandir', 'Safedabad Gram', depotLat + 0.039, depotLng + 0.043,
      'Signed by owner', 'Vegetable Seeds', 90, 3, 'high', '12:00', 'paid', 'delivered'
    );
    db.prepare(`UPDATE orders SET route_id = ?, delivered_at = datetime('now', '-2 hours'), eta_predicted = '11:48', eta_confidence = 'High' WHERE id = ?`).run(histRoute, histOrder2);
  });

  tx();
  return { alreadyLoaded: false, count: 14 };
}

export function clearSampleDatasetForBusiness(businessId: string) {
  const tx = db.transaction(() => {
    db.prepare(`DELETE FROM route_stops WHERE route_id IN (SELECT id FROM routes WHERE business_id = ? AND is_sample = 1)`).run(businessId);
    db.prepare(`DELETE FROM orders WHERE business_id = ? AND is_sample = 1`).run(businessId);
    db.prepare(`DELETE FROM routes WHERE business_id = ? AND is_sample = 1`).run(businessId);
    db.prepare(`DELETE FROM drivers WHERE business_id = ? AND is_sample = 1`).run(businessId);
    db.prepare(`DELETE FROM vehicles WHERE business_id = ? AND is_sample = 1`).run(businessId);
    db.prepare(`DELETE FROM customers WHERE business_id = ? AND is_sample = 1`).run(businessId);
    db.prepare(`DELETE FROM villages WHERE business_id = ? AND is_sample = 1`).run(businessId);
  });
  tx();
}
