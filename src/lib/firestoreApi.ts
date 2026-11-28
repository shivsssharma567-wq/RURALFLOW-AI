import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType, signOutFirebase } from './firebase';
import type {
  Business,
  BusinessSettings,
  Customer,
  Driver,
  NotificationItem,
  Order,
  PricingPlan,
  RouteRecord,
  RouteStop,
  User,
  Vehicle,
  Village,
} from '../types';

const ADMIN_EMAIL = 'vandnasharma807@gmail.com';

const DEFAULT_COST_SETTINGS = {
  fuel_price_per_liter: 98.5,
  default_mileage_kmpl: 16.0,
  driver_cost_per_trip: 350.0,
  driver_cost_per_hour: 120.0,
  co2_kg_per_liter: 2.31,
  avg_rural_speed_kmph: 28.0,
  stop_dwell_min: 10.0,
  whatsapp_enabled: 0,
};

function newDocId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : val != null ? String(val).trim() : '';
  return (s || fallback).slice(0, maxLen);
}

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  return new Date().toISOString();
}

function sanitizeJsonHeaders(headers?: HeadersInit): Record<string, string> {
  return {
    'X-Requested-With': 'RuralFlow',
    'Content-Type': 'application/json',
    ...((headers as Record<string, string>) || {}),
  };
}

async function computeFetch<T = any>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: sanitizeJsonHeaders(),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || 'Unable to perform calculation.');
  }
  return data as T;
}

async function isPlatformAdminUser(fbUser: FirebaseUser): Promise<boolean> {
  if ((fbUser.email || '').toLowerCase() === ADMIN_EMAIL) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', fbUser.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export interface FirebaseWorkspaceContext {
  user: User;
  business: Business;
  settings: BusinessSettings;
}

const inFlightBootstrap = new Map<string, Promise<FirebaseWorkspaceContext>>();

export function ensureWorkspaceForFirebaseUser(fbUser: FirebaseUser): Promise<FirebaseWorkspaceContext> {
  const existing = inFlightBootstrap.get(fbUser.uid);
  if (existing) return existing;
  const task = _ensureWorkspaceForFirebaseUser(fbUser).finally(() => {
    inFlightBootstrap.delete(fbUser.uid);
  });
  inFlightBootstrap.set(fbUser.uid, task);
  return task;
}

async function _ensureWorkspaceForFirebaseUser(fbUser: FirebaseUser): Promise<FirebaseWorkspaceContext> {
  const uid = fbUser.uid;
  const userDocPath = `users/${uid}`;
  const privateDocPath = `users/${uid}/private/info`;

  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userDocPath);
  }

  const isAdmin = await isPlatformAdminUser(fbUser);

  if (!userSnap.exists()) {
    const bizId = newDocId('biz');
    const displayName = clampStr(fbUser.displayName || fbUser.email?.split('@')[0], 120, 'RuralFlow Operator');
    const email = clampStr(fbUser.email, 160, '');
    const defaultBizName = clampStr(`${displayName}'s Logistics`, 140, 'RuralFlow Logistics Hub');

    const batch = writeBatch(db);

    batch.set(doc(db, 'users', uid), {
      fullName: displayName,
      businessId: bizId,
      role: 'owner',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'users', uid, 'private', 'info'), {
      email,
      mobile: clampStr(fbUser.phoneNumber, 32, ''),
      emailVerified: Boolean(fbUser.emailVerified),
      phoneVerified: Boolean(fbUser.phoneNumber),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'businesses', bizId), {
      name: defaultBizName,
      business_type: 'Agricultural & Produce Aggregator',
      location: 'Barabanki, UP',
      district: '',
      state: '',
      gstin: '',
      address: '',
      depot_lat: 26.9255,
      depot_lng: 81.1965,
      plan: 'free',
      onboarding_completed: 0,
      onboarding_step: 1,
      owner_id: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'businesses', bizId, 'members', uid), {
      user_id: uid,
      full_name: displayName,
      email,
      mobile: clampStr(fbUser.phoneNumber, 32, ''),
      role: 'owner',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'businesses', bizId, 'settings', 'cost'), {
      ...DEFAULT_COST_SETTINGS,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `businesses/${bizId}`);
    }

    try {
      await setDoc(doc(db, 'businesses', bizId, 'notifications', newDocId('ntf')), {
        title: 'Welcome to RuralFlow AI',
        message: 'Complete the 7-step setup wizard to add your vehicles, drivers, and first delivery route.',
        severity: 'info',
        target_role: 'owner',
        channel: 'in_app',
        is_read: 0,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `businesses/${bizId}/notifications`);
    }

    return {
      user: {
        id: uid,
        fullName: displayName,
        email,
        mobile: clampStr(fbUser.phoneNumber, 32, ''),
        role: 'owner',
        isPlatformAdmin: isAdmin,
        emailVerified: Boolean(fbUser.emailVerified),
        phoneVerified: Boolean(fbUser.phoneNumber),
        businessId: bizId,
      },
      business: {
        id: bizId,
        name: defaultBizName,
        business_type: 'Agricultural & Produce Aggregator',
        location: 'Barabanki, UP',
        district: '',
        state: '',
        gstin: '',
        address: '',
        depot_lat: 26.9255,
        depot_lng: 81.1965,
        plan: 'free',
        onboarding_completed: 0,
        onboarding_step: 1,
        owner_id: uid,
      },
      settings: {
        business_id: bizId,
        ...DEFAULT_COST_SETTINGS,
        sms_provider_mode: 'hook_ready',
      },
    };
  }

  const profileData = userSnap.data() as any;
  let privateData: any = {};
  try {
    const pSnap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    if (pSnap.exists()) privateData = pSnap.data();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, privateDocPath);
  }

  let businessId: string | null = profileData.businessId || null;
  if (!businessId) {
    try {
      const qBiz = query(collection(db, 'businesses'), where('owner_id', '==', uid), limit(1));
      const bizSnaps = await getDocs(qBiz);
      if (!bizSnaps.empty) {
        businessId = bizSnaps.docs[0].id;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'businesses');
    }
  }

  if (!businessId) {
    throw new Error('No business workspace linked to this account.');
  }

  let bizSnap;
  try {
    bizSnap = await getDoc(doc(db, 'businesses', businessId));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `businesses/${businessId}`);
  }
  if (!bizSnap.exists()) {
    throw new Error('Linked business workspace could not be found.');
  }
  const bizRaw = bizSnap.data() as any;

  let settingsRaw: any = { ...DEFAULT_COST_SETTINGS };
  try {
    const sSnap = await getDoc(doc(db, 'businesses', businessId, 'settings', 'cost'));
    if (sSnap.exists()) settingsRaw = { ...DEFAULT_COST_SETTINGS, ...sSnap.data() };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `businesses/${businessId}/settings/cost`);
  }

  return {
    user: {
      id: uid,
      fullName: profileData.fullName || fbUser.displayName || 'RuralFlow Operator',
      email: privateData.email || fbUser.email || '',
      mobile: privateData.mobile || '',
      role: profileData.role || 'owner',
      isPlatformAdmin: isAdmin,
      emailVerified: Boolean(privateData.emailVerified ?? fbUser.emailVerified),
      phoneVerified: Boolean(privateData.phoneVerified),
      businessId,
    },
    business: {
      id: businessId,
      name: bizRaw.name || 'RuralFlow Hub',
      business_type: bizRaw.business_type || 'Agricultural & Produce Aggregator',
      location: bizRaw.location || '',
      district: bizRaw.district || '',
      state: bizRaw.state || '',
      gstin: bizRaw.gstin || '',
      address: bizRaw.address || '',
      depot_lat: Number(bizRaw.depot_lat ?? 26.9255),
      depot_lng: Number(bizRaw.depot_lng ?? 81.1965),
      plan: bizRaw.plan || 'free',
      onboarding_completed: Number(bizRaw.onboarding_completed ?? 0),
      onboarding_step: Number(bizRaw.onboarding_step ?? 1),
      owner_id: bizRaw.owner_id || uid,
    },
    settings: {
      business_id: businessId,
      fuel_price_per_liter: Number(settingsRaw.fuel_price_per_liter ?? 98.5),
      default_mileage_kmpl: Number(settingsRaw.default_mileage_kmpl ?? 16),
      driver_cost_per_trip: Number(settingsRaw.driver_cost_per_trip ?? 350),
      driver_cost_per_hour: Number(settingsRaw.driver_cost_per_hour ?? 120),
      co2_kg_per_liter: Number(settingsRaw.co2_kg_per_liter ?? 2.31),
      avg_rural_speed_kmph: Number(settingsRaw.avg_rural_speed_kmph ?? 28),
      stop_dwell_min: Number(settingsRaw.stop_dwell_min ?? 10),
      sms_provider_mode: 'hook_ready',
      whatsapp_enabled: Number(settingsRaw.whatsapp_enabled ?? 0),
    },
  };
}

async function listSubcollection<T = any>(bizId: string, subName: string): Promise<T[]> {
  const path = `businesses/${bizId}/${subName}`;
  try {
    const snap = await getDocs(collection(db, 'businesses', bizId, subName));
    return snap.docs.map((d) => {
      const data = d.data() as any;
      return {
        ...data,
        id: d.id,
        business_id: bizId,
        created_at: toIso(data.createdAt),
      } as T;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function addBusinessNotification(
  bizId: string,
  targetRole: string,
  title: string,
  message: string,
  severity: 'info' | 'warning' | 'success' = 'info'
) {
  const ntfId = newDocId('ntf');
  const path = `businesses/${bizId}/notifications/${ntfId}`;
  try {
    await setDoc(doc(db, 'businesses', bizId, 'notifications', ntfId), {
      title: clampStr(title, 140),
      message: clampStr(message, 500),
      severity,
      target_role: clampStr(targetRole, 30, 'owner'),
      channel: 'in_app',
      is_read: 0,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

function sortByCreatedDesc<T extends object>(items: T[]): T[] {
  return [...items].sort((a: any, b: any) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

async function loadRoutesWithStops(bizId: string): Promise<RouteRecord[]> {
  const [routesRaw, vehicles, drivers, orders] = await Promise.all([
    listSubcollection<RouteRecord>(bizId, 'routes'),
    listSubcollection<Vehicle>(bizId, 'vehicles'),
    listSubcollection<Driver>(bizId, 'drivers'),
    listSubcollection<Order>(bizId, 'orders'),
  ]);

  const vehMap = new Map(vehicles.map((v) => [v.id, v]));
  const drvMap = new Map(drivers.map((d) => [d.id, d]));
  const orderMap = new Map(orders.map((o) => [o.id, o]));

  const routesWithStops = await Promise.all(
    sortByCreatedDesc(routesRaw).map(async (r) => {
      const stopsPath = `businesses/${bizId}/routes/${r.id}/stops`;
      let stops: RouteStop[] = [];
      try {
        const qStops = query(collection(db, 'businesses', bizId, 'routes', r.id, 'stops'), orderBy('stop_sequence', 'asc'));
        const snap = await getDocs(qStops);
        stops = snap.docs.map((sd) => {
          const s = sd.data() as any;
          const liveOrder = s.order_id ? orderMap.get(s.order_id) : undefined;
          return {
            ...s,
            id: sd.id,
            route_id: r.id,
            order_status: liveOrder?.status || s.order_status || s.status,
            estimated_arrival: s.estimated_arrival || liveOrder?.eta_predicted || '',
            delay_risk: liveOrder?.delay_risk || s.delay_risk,
            delay_reasons: liveOrder?.delay_reasons ?? s.delay_reasons,
            delivered_at: liveOrder?.delivered_at || null,
            proof_otp: liveOrder?.proof_otp || '',
            proof_notes: liveOrder?.proof_notes || '',
          } as RouteStop;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, stopsPath);
      }

      const v = r.vehicle_id ? vehMap.get(r.vehicle_id) : undefined;
      const d = r.driver_id ? drvMap.get(r.driver_id) : undefined;

      return {
        ...r,
        vehicle_name: r.vehicle_name || v?.name,
        vehicle_reg: r.vehicle_reg || v?.registration_number,
        vehicle_capacity_kg: r.vehicle_capacity_kg || v?.capacity_kg,
        driver_name: r.driver_name || d?.name,
        driver_phone: r.driver_phone || d?.phone,
        driver_lat: d?.last_lat ?? null,
        driver_lng: d?.last_lng ?? null,
        driver_location_at: d?.last_location_at ?? null,
        stops,
      } as RouteRecord;
    })
  );

  return routesWithStops;
}

async function loadSampleDatasetFirestore(bizId: string, depotLat: number, depotLng: number) {
  const existingOrders = await listSubcollection<Order>(bizId, 'orders');
  const sampleCount = existingOrders.filter((o) => o.is_sample === 1).length;
  if (sampleCount > 0) {
    return { alreadyLoaded: true, count: sampleCount };
  }

  const batch = writeBatch(db);

  const sampleVehicles = [
    { id: newDocId('veh'), name: '[Sample] Tata Ace Gold', reg: 'UP-41-T-4412', type: 'Mini Truck', cap: 750, mileage: 18.5, fuel: 'Diesel' },
    { id: newDocId('veh'), name: '[Sample] Mahindra Bolero Pik-Up', reg: 'UP-41-T-8920', type: 'Utility Pickup', cap: 1200, mileage: 14.0, fuel: 'Diesel' },
    { id: newDocId('veh'), name: '[Sample] Bajaj Maxima Cargo', reg: 'UP-41-C-1184', type: '3-Wheeler Cargo', cap: 400, mileage: 26.0, fuel: 'CNG' },
  ];

  for (const v of sampleVehicles) {
    batch.set(doc(db, 'businesses', bizId, 'vehicles', v.id), {
      name: v.name,
      registration_number: v.reg,
      vehicle_type: v.type,
      capacity_kg: v.cap,
      mileage_kmpl: v.mileage,
      fuel_type: v.fuel,
      status: 'available',
      last_maintenance_date: '2026-10-15',
      next_maintenance_km: 5000,
      total_distance_km: 1240,
      is_sample: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const sampleDrivers = [
    { id: newDocId('drv'), name: '[Sample] Rajesh Verma', phone: '+91 98390 11201', license: 'UP41-2019004421', vehId: sampleVehicles[0].id, completed: 142, onTime: 94.5, avgMin: 24 },
    { id: newDocId('drv'), name: '[Sample] Mahendra Yadav', phone: '+91 98390 11202', license: 'UP41-2018007189', vehId: sampleVehicles[1].id, completed: 118, onTime: 91.0, avgMin: 29 },
    { id: newDocId('drv'), name: '[Sample] Sunil Kumar', phone: '+91 98390 11203', license: 'UP41-2021001955', vehId: sampleVehicles[2].id, completed: 86, onTime: 88.5, avgMin: 26 },
  ];

  const locTime = new Date(Date.now() - 25 * 60_000).toISOString();
  for (const d of sampleDrivers) {
    batch.set(doc(db, 'businesses', bizId, 'drivers', d.id), {
      name: d.name,
      phone: d.phone,
      license_number: d.license,
      vehicle_id: d.vehId,
      status: 'available',
      consent_gps: 1,
      last_lat: Number((depotLat + 0.004).toFixed(5)),
      last_lng: Number((depotLng - 0.003).toFixed(5)),
      last_location_at: locTime,
      completed_deliveries: d.completed,
      on_time_rate: d.onTime,
      avg_delivery_min: d.avgMin,
      is_sample: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const villagesData = [
    { name: 'Rampur', panchayat: 'Rampur Kalan', tehsil: 'Nawabganj', district: 'Barabanki', landmark: 'Near Government Primary School', dLat: 0.042, dLng: 0.035, delay: 4, score: 93 },
    { name: 'Safedabad', panchayat: 'Safedabad Gram', tehsil: 'Nawabganj', district: 'Barabanki', landmark: 'Behind Canal Bridge Mandir', dLat: 0.038, dLng: 0.044, delay: 6, score: 90 },
    { name: 'Dewa Sharif', panchayat: 'Dewa Town', tehsil: 'Nawabganj', district: 'Barabanki', landmark: 'Opposite Krishi Mandi Gate', dLat: 0.088, dLng: -0.028, delay: 12, score: 84 },
    { name: 'Masauli', panchayat: 'Masauli Khas', tehsil: 'Fatehpur', district: 'Barabanki', landmark: 'Beside Cooperative Dairy Booth', dLat: 0.095, dLng: -0.015, delay: 9, score: 87 },
    { name: 'Zaidpur', panchayat: 'Zaidpur Rural', tehsil: 'Nawabganj', district: 'Barabanki', landmark: 'Near Old Banyan Chowk', dLat: -0.062, dLng: 0.068, delay: 15, score: 79 },
    { name: 'Satrikh', panchayat: 'Satrikh North', tehsil: 'Nawabganj', district: 'Barabanki', landmark: 'Near Panchayat Bhawan Water Tank', dLat: -0.055, dLng: 0.054, delay: 7, score: 89 },
  ];

  for (const v of villagesData) {
    batch.set(doc(db, 'businesses', bizId, 'villages', newDocId('vil')), {
      name: v.name,
      gram_panchayat: v.panchayat,
      tehsil: v.tehsil,
      district: v.district,
      landmark: v.landmark,
      lat: Number((depotLat + v.dLat).toFixed(5)),
      lng: Number((depotLng + v.dLng).toFixed(5)),
      avg_delay_min: v.delay,
      reliability_score: v.score,
      notes: '[Sample] Verified village cluster node',
      is_sample: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const sampleOrders = [
    { code: 'SMP-101', cname: '[Sample] Ramesh Kirana Store', phone: '+91 98110 22001', vil: villagesData[0], pkg: 'Grocery Cartons', wt: 85, qty: 6, prio: 'high', dl: '12:30', pay: 'cod' },
    { code: 'SMP-102', cname: '[Sample] Devi Prasad Agro', phone: '+91 98110 22002', vil: villagesData[0], pkg: 'Fertilizer & Seed Bags', wt: 140, qty: 4, prio: 'normal', dl: '15:00', pay: 'paid' },
    { code: 'SMP-103', cname: '[Sample] Suman Medical Hall', phone: '+91 98110 22003', vil: villagesData[1], pkg: 'Pharmacy Cold Box', wt: 24, qty: 2, prio: 'urgent', dl: '11:30', pay: 'paid' },
    { code: 'SMP-104', cname: '[Sample] Harihar Dairy Kendra', phone: '+91 98110 22004', vil: villagesData[1], pkg: 'Dairy Crate Pack', wt: 60, qty: 5, prio: 'high', dl: '13:00', pay: 'cod' },
    { code: 'SMP-105', cname: '[Sample] Awasti Hardware', phone: '+91 98110 22005', vil: villagesData[2], pkg: 'Irrigation Pipes', wt: 190, qty: 8, prio: 'normal', dl: '16:30', pay: 'pending' },
    { code: 'SMP-106', cname: '[Sample] Ananya Self-Help Mart', phone: '+91 98110 22006', vil: villagesData[3], pkg: 'FMCG Mixed Pack', wt: 75, qty: 4, prio: 'normal', dl: '16:00', pay: 'cod' },
    { code: 'SMP-107', cname: '[Sample] Kisan Seva Kendra', phone: '+91 98110 22007', vil: villagesData[3], pkg: 'Crop Nutrients', wt: 110, qty: 3, prio: 'high', dl: '14:30', pay: 'paid' },
    { code: 'SMP-108', cname: '[Sample] Zaidpur General Store', phone: '+91 98110 22008', vil: villagesData[4], pkg: 'Beverage Crates', wt: 130, qty: 10, prio: 'normal', dl: '17:00', pay: 'cod' },
    { code: 'SMP-109', cname: '[Sample] Satrikh Beej Bhandar', phone: '+91 98110 22009', vil: villagesData[5], pkg: 'Seed Sacks', wt: 95, qty: 4, prio: 'urgent', dl: '12:00', pay: 'paid' },
  ];

  for (let i = 0; i < sampleOrders.length; i++) {
    const o = sampleOrders[i];
    const lat = Number((depotLat + o.vil.dLat + (i % 2 === 0 ? 0.003 : -0.003)).toFixed(5));
    const lng = Number((depotLng + o.vil.dLng + (i % 2 === 0 ? -0.002 : 0.004)).toFixed(5));
    const custId = newDocId('cus');

    batch.set(doc(db, 'businesses', bizId, 'customers', custId), {
      name: o.cname,
      phone: o.phone,
      address_line: `${o.vil.landmark}, ${o.vil.name}`,
      village: o.vil.name,
      panchayat: o.vil.panchayat,
      tehsil: o.vil.tehsil,
      district: o.vil.district,
      landmark: o.vil.landmark,
      nearby_location: o.vil.panchayat,
      instructions: 'Call 10 minutes before arrival at village chowk.',
      lat,
      lng,
      total_orders: 12 + i,
      successful_orders: 11 + i,
      reliability_score: 90,
      is_sample: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'businesses', bizId, 'orders', newDocId('ord')), {
      order_code: o.code,
      customer_id: custId,
      customer_name: o.cname,
      phone: o.phone,
      pickup_location: 'Main Hub',
      delivery_location: `${o.vil.landmark}, ${o.vil.name}, ${o.vil.panchayat}`,
      village: o.vil.name,
      panchayat: o.vil.panchayat,
      tehsil: o.vil.tehsil,
      district: o.vil.district,
      landmark: o.vil.landmark,
      nearby_location: o.vil.panchayat,
      lat,
      lng,
      instructions: 'Call on arrival near landmark',
      package_type: o.pkg,
      weight_kg: o.wt,
      quantity: o.qty,
      priority: o.prio,
      deadline: o.dl,
      preferred_time: 'Morning',
      payment_status: o.pay,
      status: 'pending',
      delay_risk: 'low',
      is_sample: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'businesses', bizId, 'notifications', newDocId('ntf')), {
    title: 'Sample Dataset Loaded',
    message: '9 [Sample] village orders, 3 vehicles, and 3 drivers loaded. You can clear them anytime from Dashboard or Settings.',
    severity: 'info',
    target_role: 'owner',
    channel: 'in_app',
    is_read: 0,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `businesses/${bizId}/sample_data`);
  }

  return { alreadyLoaded: false, loadedOrders: sampleOrders.length };
}

async function clearSampleDatasetFirestore(bizId: string) {
  const routes = await listSubcollection<RouteRecord>(bizId, 'routes');
  const sampleRoutes = routes.filter((r) => r.is_sample === 1);

  for (const r of sampleRoutes) {
    try {
      const stopSnaps = await getDocs(collection(db, 'businesses', bizId, 'routes', r.id, 'stops'));
      if (!stopSnaps.empty) {
        const b = writeBatch(db);
        stopSnaps.docs.forEach((sd) => b.delete(sd.ref));
        await b.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `businesses/${bizId}/routes/${r.id}/stops`);
    }
  }

  const batch = writeBatch(db);
  for (const r of sampleRoutes) {
    batch.delete(doc(db, 'businesses', bizId, 'routes', r.id));
  }

  for (const sub of ['orders', 'drivers', 'vehicles', 'villages', 'customers']) {
    const items = await listSubcollection<any>(bizId, sub);
    for (const item of items) {
      if (item.is_sample === 1) {
        batch.delete(doc(db, 'businesses', bizId, sub, item.id));
      }
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `businesses/${bizId}/sample_data`);
  }
}

export async function buildFirestoreCopilotSnapshot(): Promise<Record<string, any>> {
  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('Not signed in.');
  }
  const ctx = await ensureWorkspaceForFirebaseUser(fbUser);
  const bizId = ctx.business.id;

  const [orders, drivers, vehicles, routes] = await Promise.all([
    listSubcollection<Order>(bizId, 'orders'),
    listSubcollection<Driver>(bizId, 'drivers'),
    listSubcollection<Vehicle>(bizId, 'vehicles'),
    listSubcollection<RouteRecord>(bizId, 'routes'),
  ]);

  const vehMap = new Map(vehicles.map((v) => [v.id, v]));

  return {
    business: {
      name: ctx.business.name,
      business_type: ctx.business.business_type,
      location: ctx.business.location,
      district: ctx.business.district,
      state: ctx.business.state,
    },
    settings: ctx.settings,
    summaryCounts: {
      totalOrders: orders.length,
      pendingOrders: orders.filter((o) => o.status === 'pending' || o.status === 'confirmed').length,
      inTransitOrders: orders.filter((o) => o.status === 'in_transit' || o.status === 'assigned').length,
      deliveredOrders: orders.filter((o) => o.status === 'delivered').length,
      highDelayRiskOrders: orders.filter((o) => o.delay_risk === 'high' && o.status !== 'delivered').length,
      totalEstimatedSavingsInr: routes.reduce((s, r) => s + (r.estimated_savings_inr || 0), 0),
    },
    orders: sortByCreatedDesc(orders)
      .slice(0, 50)
      .map((o) => ({
        order_code: o.order_code,
        customer_name: o.customer_name,
        village: o.village,
        panchayat: o.panchayat,
        weight_kg: o.weight_kg,
        priority: o.priority,
        deadline: o.deadline,
        status: o.status,
        delay_risk: o.delay_risk,
        delay_reasons: o.delay_reasons,
        eta_predicted: o.eta_predicted,
        is_sample: o.is_sample,
      })),
    drivers: drivers.map((d) => {
      const v = d.vehicle_id ? vehMap.get(d.vehicle_id) : undefined;
      return {
        name: d.name,
        status: d.status,
        completed_deliveries: d.completed_deliveries,
        on_time_rate: d.on_time_rate,
        vehicle_name: v?.name || null,
        capacity_kg: v?.capacity_kg || null,
      };
    }),
    vehicles: vehicles.map((v) => ({
      name: v.name,
      vehicle_type: v.vehicle_type,
      capacity_kg: v.capacity_kg,
      mileage_kmpl: v.mileage_kmpl,
      fuel_type: v.fuel_type,
      status: v.status,
    })),
    routes: sortByCreatedDesc(routes)
      .slice(0, 20)
      .map((r) => ({
        route_code: r.route_code,
        name: r.name,
        status: r.status,
        optimization_goal: r.optimization_goal,
        total_distance_km: r.total_distance_km,
        estimated_cost_inr: r.estimated_cost_inr,
        baseline_cost_inr: r.baseline_cost_inr,
        estimated_savings_inr: r.estimated_savings_inr,
        utilization_pct: r.utilization_pct,
        stops_count: r.stops_count,
        driver_name: r.driver_name || null,
        created_at: r.created_at,
      })),
  };
}

export async function firestoreApiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('Not signed in.');
  }

  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(String(options.body)) : {};
  const [pathname, queryStr] = path.split('?');
  const params = new URLSearchParams(queryStr || '');

  // Auth endpoints
  if (pathname === '/api/auth/me' && method === 'GET') {
    const ctx = await ensureWorkspaceForFirebaseUser(fbUser);
    return { user: ctx.user } as T;
  }
  if (pathname === '/api/auth/logout' && method === 'POST') {
    await signOutFirebase();
    return { success: true } as T;
  }
  if (pathname === '/api/auth/delete-account' && method === 'POST') {
    if (body.confirmText !== 'DELETE') {
      throw new Error('Please type DELETE to confirm permanent account and data removal.');
    }
    const ctx = await ensureWorkspaceForFirebaseUser(fbUser);
    const bizId = ctx.business.id;
    const uid = fbUser.uid;

    // Delete business subcollections first
    const routes = await listSubcollection<RouteRecord>(bizId, 'routes');
    for (const r of routes) {
      try {
        const stopSnaps = await getDocs(collection(db, 'businesses', bizId, 'routes', r.id, 'stops'));
        if (!stopSnaps.empty) {
          const b = writeBatch(db);
          stopSnaps.docs.forEach((sd) => b.delete(sd.ref));
          await b.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `businesses/${bizId}/routes/${r.id}/stops`);
      }
    }

    const batch = writeBatch(db);
    for (const sub of ['orders', 'drivers', 'vehicles', 'villages', 'customers', 'routes', 'notifications', 'support_requests']) {
      const items = await listSubcollection<any>(bizId, sub);
      for (const item of items) {
        batch.delete(doc(db, 'businesses', bizId, sub, item.id));
      }
    }
    batch.delete(doc(db, 'businesses', bizId, 'settings', 'cost'));
    batch.delete(doc(db, 'businesses', bizId, 'members', uid));
    batch.delete(doc(db, 'businesses', bizId));
    batch.delete(doc(db, 'users', uid, 'private', 'info'));
    batch.delete(doc(db, 'users', uid));

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
    }
    await signOutFirebase();
    return { deleted: true } as T;
  }

  const ctx = await ensureWorkspaceForFirebaseUser(fbUser);
  const bizId = ctx.business.id;

  // Business & Settings
  if (pathname === '/api/business' && method === 'GET') {
    return { business: ctx.business, settings: ctx.settings } as T;
  }
  if (pathname === '/api/business' && method === 'PUT') {
    const updatePayload: Record<string, any> = {
      name: clampStr(body.name ?? ctx.business.name, 140, ctx.business.name),
      business_type: clampStr(body.business_type ?? ctx.business.business_type, 120),
      location: clampStr(body.location ?? ctx.business.location, 140),
      district: clampStr(body.district ?? ctx.business.district, 100),
      state: clampStr(body.state ?? ctx.business.state, 100),
      gstin: clampStr(body.gstin ?? ctx.business.gstin, 24),
      address: clampStr(body.address ?? ctx.business.address, 300),
      depot_lat: Number(body.depot_lat ?? ctx.business.depot_lat),
      depot_lng: Number(body.depot_lng ?? ctx.business.depot_lng),
      updatedAt: serverTimestamp(),
    };
    try {
      await updateDoc(doc(db, 'businesses', bizId), updatePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}`);
    }
    const refreshed = await ensureWorkspaceForFirebaseUser(fbUser);
    return { business: refreshed.business } as T;
  }
  if (pathname === '/api/business/onboarding' && method === 'PUT') {
    const stepVal =
      body.step !== undefined ? Math.min(7, Math.max(1, Math.round(Number(body.step)))) : ctx.business.onboarding_step;
    const completedVal =
      body.completed !== undefined ? (body.completed ? 1 : 0) : ctx.business.onboarding_completed;

    const updatePayload: Record<string, any> = {
      onboarding_step: stepVal,
      onboarding_completed: completedVal,
      name: clampStr(body.name ?? ctx.business.name, 140, ctx.business.name),
      business_type: clampStr(body.business_type ?? ctx.business.business_type, 120),
      location: clampStr(body.location ?? ctx.business.location, 140),
      district: clampStr(body.district ?? ctx.business.district, 100),
      state: clampStr(body.state ?? ctx.business.state, 100),
      depot_lat: Number(body.depot_lat ?? ctx.business.depot_lat),
      depot_lng: Number(body.depot_lng ?? ctx.business.depot_lng),
      updatedAt: serverTimestamp(),
    };
    try {
      await updateDoc(doc(db, 'businesses', bizId), updatePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}`);
    }
    const refreshed = await ensureWorkspaceForFirebaseUser(fbUser);
    return { business: refreshed.business } as T;
  }

  if (pathname === '/api/settings' && method === 'GET') {
    return { settings: ctx.settings } as T;
  }
  if (pathname === '/api/settings' && method === 'PUT') {
    const updatePayload = {
      fuel_price_per_liter: Math.max(1, Number(body.fuel_price_per_liter ?? ctx.settings.fuel_price_per_liter)),
      default_mileage_kmpl: Math.max(1, Number(body.default_mileage_kmpl ?? ctx.settings.default_mileage_kmpl)),
      driver_cost_per_trip: Math.max(0, Number(body.driver_cost_per_trip ?? ctx.settings.driver_cost_per_trip)),
      driver_cost_per_hour: Math.max(0, Number(body.driver_cost_per_hour ?? ctx.settings.driver_cost_per_hour)),
      co2_kg_per_liter: Math.max(0.1, Number(body.co2_kg_per_liter ?? ctx.settings.co2_kg_per_liter)),
      avg_rural_speed_kmph: Math.max(5, Number(body.avg_rural_speed_kmph ?? ctx.settings.avg_rural_speed_kmph)),
      stop_dwell_min: Math.max(1, Number(body.stop_dwell_min ?? ctx.settings.stop_dwell_min)),
      whatsapp_enabled: body.whatsapp_enabled ? 1 : 0,
      updatedAt: serverTimestamp(),
    };
    try {
      await updateDoc(doc(db, 'businesses', bizId, 'settings', 'cost'), updatePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}/settings/cost`);
    }
    const refreshed = await ensureWorkspaceForFirebaseUser(fbUser);
    return { settings: refreshed.settings } as T;
  }

  // Sample data
  if (pathname === '/api/sample-data/load' && method === 'POST') {
    return (await loadSampleDatasetFirestore(bizId, ctx.business.depot_lat, ctx.business.depot_lng)) as T;
  }
  if (pathname === '/api/sample-data' && method === 'DELETE') {
    await clearSampleDatasetFirestore(bizId);
    return { cleared: true } as T;
  }

  // Team members
  if (pathname === '/api/team' && method === 'GET') {
    const members = await listSubcollection<any>(bizId, 'members');
    return { members } as T;
  }
  if (pathname === '/api/team/invite' && method === 'POST') {
    if (!body.fullName || !body.email || !body.mobile || !body.role) {
      throw new Error('Name, email, mobile, and role are required.');
    }
    const validRoles = ['owner', 'dispatcher', 'driver', 'staff'];
    if (!validRoles.includes(body.role)) {
      throw new Error('Invalid role selected.');
    }
    const memberId = newDocId('mem');
    try {
      await setDoc(doc(db, 'businesses', bizId, 'members', memberId), {
        user_id: memberId,
        full_name: clampStr(body.fullName, 120),
        email: clampStr(body.email, 160).toLowerCase(),
        mobile: clampStr(body.mobile, 32),
        role: body.role,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (body.role === 'driver') {
        await setDoc(doc(db, 'businesses', bizId, 'drivers', newDocId('drv')), {
          user_id: memberId,
          name: clampStr(body.fullName, 120),
          phone: clampStr(body.mobile, 32),
          license_number: '',
          status: 'available',
          consent_gps: 0,
          completed_deliveries: 0,
          on_time_rate: 100,
          avg_delivery_min: 30,
          is_sample: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `businesses/${bizId}/members/${memberId}`);
    }
    return { success: true, memberId } as T;
  }
  if (pathname.startsWith('/api/team/') && method === 'PATCH') {
    const memberId = pathname.split('/')[3];
    const patch: Record<string, any> = { updatedAt: serverTimestamp() };
    if (body.role && ['owner', 'dispatcher', 'driver', 'staff'].includes(body.role)) patch.role = body.role;
    if (body.status && ['active', 'suspended'].includes(body.status)) patch.status = body.status;
    try {
      await updateDoc(doc(db, 'businesses', bizId, 'members', memberId), patch);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}/members/${memberId}`);
    }
    return { updated: true } as T;
  }

  // Dashboard
  if (pathname === '/api/dashboard' && method === 'GET') {
    const [orders, routes, vehicles, drivers] = await Promise.all([
      listSubcollection<Order>(bizId, 'orders'),
      listSubcollection<RouteRecord>(bizId, 'routes'),
      listSubcollection<Vehicle>(bizId, 'vehicles'),
      listSubcollection<Driver>(bizId, 'drivers'),
    ]);

    const pendingOrders = orders.filter((o) => o.status === 'pending' || o.status === 'confirmed');
    const activeOrders = orders.filter((o) => o.status === 'assigned' || o.status === 'in_transit');
    const completedOrders = orders.filter((o) => o.status === 'delivered');
    const delayedOrders = orders.filter(
      (o) => o.status === 'delayed' || (o.delay_risk === 'high' && o.status !== 'delivered')
    );
    const failedOrders = orders.filter((o) => o.status === 'failed' || o.status === 'returned');

    const totalDistanceKm = Number(routes.reduce((s, r) => s + (r.total_distance_km || 0), 0).toFixed(1));
    const baselineDistanceKm = Number(routes.reduce((s, r) => s + (r.baseline_distance_km || 0), 0).toFixed(1));
    const aiOptimizedCostInr = Math.round(routes.reduce((s, r) => s + (r.estimated_cost_inr || 0), 0));
    const baselineCostInr = Math.round(routes.reduce((s, r) => s + (r.baseline_cost_inr || 0), 0));
    const estimatedSavingsInr = Math.max(0, baselineCostInr - aiOptimizedCostInr);

    const finishedCount = completedOrders.length + failedOrders.length;
    const deliverySuccessRate =
      finishedCount > 0 ? Math.round((completedOrders.length / finishedCount) * 100) : orders.length > 0 ? 100 : 0;
    const avgUtilization =
      routes.length > 0 ? Math.round(routes.reduce((s, r) => s + (r.utilization_pct || 0), 0) / routes.length) : 0;

    const distanceSavedKm = Math.max(0, Number((baselineDistanceKm - totalDistanceKm).toFixed(1)));
    const fuelSavedLiters = Number((distanceSavedKm / ctx.settings.default_mileage_kmpl).toFixed(2));
    const co2SavedKg = Number((fuelSavedLiters * ctx.settings.co2_kg_per_liter).toFixed(2));

    const clusterPreview = await computeFetch('/api/compute/cluster', {
      orders: pendingOrders,
      vehicles,
      depotLat: ctx.business.depot_lat,
      depotLng: ctx.business.depot_lng,
      settings: ctx.settings,
      maxRadiusKm: 12,
    });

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
      suggestions.push(
        `${delayedOrders.length} active or pending order(s) carry delay risk. Review stop sequence in AI Optimization.`
      );
    }
    if (vehicles.length === 0) {
      suggestions.push('Add your delivery vehicles to enable load capacity optimization.');
    }
    if (drivers.length === 0) {
      suggestions.push('Add drivers to dispatch routes and track deliveries.');
    }

    return {
      business: ctx.business,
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
      recentRoutes: sortByCreatedDesc(routes).slice(0, 5),
      clusterSummary: clusterPreview.summary,
    } as T;
  }

  // Analytics
  if (pathname === '/api/analytics' && method === 'GET') {
    const [routes, orders, drivers, vehicles, villages] = await Promise.all([
      listSubcollection<RouteRecord>(bizId, 'routes'),
      listSubcollection<Order>(bizId, 'orders'),
      listSubcollection<Driver>(bizId, 'drivers'),
      listSubcollection<Vehicle>(bizId, 'vehicles'),
      listSubcollection<Village>(bizId, 'villages'),
    ]);
    const vehMap = new Map(vehicles.map((v) => [v.id, v]));

    const totalCost = Math.round(routes.reduce((s, r) => s + (r.estimated_cost_inr || 0), 0));
    const baselineCost = Math.round(routes.reduce((s, r) => s + (r.baseline_cost_inr || 0), 0));
    const totalDist = Number(routes.reduce((s, r) => s + (r.total_distance_km || 0), 0).toFixed(1));
    const baselineDist = Number(routes.reduce((s, r) => s + (r.baseline_distance_km || 0), 0).toFixed(1));
    const totalStops = routes.reduce((s, r) => s + (r.stops_count || 0), 0);
    const tripsAvoided = Math.max(0, totalStops - routes.length);
    const distSaved = Math.max(0, Number((baselineDist - totalDist).toFixed(1)));
    const fuelSavedL = Number((distSaved / ctx.settings.default_mileage_kmpl).toFixed(2));
    const co2AvoidedKg = Number((fuelSavedL * ctx.settings.co2_kg_per_liter).toFixed(2));

    const routeChartData = [...routes]
      .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))
      .map((r) => ({
        name: r.route_code,
        baselineCost: Math.round(r.baseline_cost_inr || 0),
        optimizedCost: Math.round(r.estimated_cost_inr || 0),
        distanceKm: Number(r.total_distance_km || 0),
        utilizationPct: Math.round(r.utilization_pct || 0),
      }));

    const villageCountsMap = new Map<string, { village: string; orders: number; weightKg: number; delivered: number }>();
    for (const o of orders) {
      const key = o.village || 'Unassigned';
      const cur = villageCountsMap.get(key) || { village: key, orders: 0, weightKg: 0, delivered: 0 };
      cur.orders += 1;
      cur.weightKg += Number(o.weight_kg || 0);
      if (o.status === 'delivered') cur.delivered += 1;
      villageCountsMap.set(key, cur);
    }

    return {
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
        assumptionsNote: `Estimates based on configured mileage (${ctx.settings.default_mileage_kmpl} km/L) and emission factor (${ctx.settings.co2_kg_per_liter} kg CO2/L).`,
      },
      routeChartData,
      villageBreakdown: Array.from(villageCountsMap.values()),
      driverPerformance: drivers.map((d) => ({
        ...d,
        vehicle_name: d.vehicle_id ? vehMap.get(d.vehicle_id)?.name : undefined,
      })),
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
    } as T;
  }

  // Global search
  if (pathname === '/api/search' && method === 'GET') {
    const q = (params.get('q') || '').trim().toLowerCase();
    if (!q) return { orders: [], customers: [], drivers: [], vehicles: [], routes: [], villages: [] } as T;

    const [orders, customers, drivers, vehicles, routes, villages] = await Promise.all([
      listSubcollection<Order>(bizId, 'orders'),
      listSubcollection<Customer>(bizId, 'customers'),
      listSubcollection<Driver>(bizId, 'drivers'),
      listSubcollection<Vehicle>(bizId, 'vehicles'),
      listSubcollection<RouteRecord>(bizId, 'routes'),
      listSubcollection<Village>(bizId, 'villages'),
    ]);

    return {
      orders: orders
        .filter((o) => [o.order_code, o.customer_name, o.phone, o.village].some((f) => String(f || '').toLowerCase().includes(q)))
        .slice(0, 8),
      customers: customers
        .filter((c) => [c.name, c.phone, c.village].some((f) => String(f || '').toLowerCase().includes(q)))
        .slice(0, 6),
      drivers: drivers
        .filter((d) => [d.name, d.phone].some((f) => String(f || '').toLowerCase().includes(q)))
        .slice(0, 5),
      vehicles: vehicles
        .filter((v) => [v.name, v.registration_number].some((f) => String(f || '').toLowerCase().includes(q)))
        .slice(0, 5),
      routes: routes
        .filter((r) => [r.route_code, r.name].some((f) => String(f || '').toLowerCase().includes(q)))
        .slice(0, 5),
      villages: villages
        .filter((v) => [v.name, v.gram_panchayat].some((f) => String(f || '').toLowerCase().includes(q)))
        .slice(0, 5),
    } as T;
  }

  // Orders
  if (pathname === '/api/orders' && method === 'GET') {
    let orders = sortByCreatedDesc(await listSubcollection<Order>(bizId, 'orders'));
    const status = params.get('status') || '';
    const search = (params.get('search') || '').trim().toLowerCase();
    if (status && status !== 'all') {
      orders =
        status === 'failed_returned'
          ? orders.filter((o) => o.status === 'failed' || o.status === 'returned')
          : orders.filter((o) => o.status === status);
    }
    if (search) {
      orders = orders.filter((o) =>
        [o.order_code, o.customer_name, o.phone, o.village, o.landmark].some((f) =>
          String(f || '').toLowerCase().includes(search)
        )
      );
    }
    return { orders: orders.slice(0, 200) } as T;
  }

  if (pathname === '/api/orders/export' && method === 'GET') {
    const orders = sortByCreatedDesc(await listSubcollection<Order>(bizId, 'orders'));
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
    return [header, ...rows].join('\n') as T;
  }

  if (pathname === '/api/orders' && method === 'POST') {
    if (!body.customer_name || !body.phone || !body.village) {
      throw new Error('Customer name, phone number, and village are required.');
    }
    const existingOrders = await listSubcollection<Order>(bizId, 'orders');
    const orderId = newDocId('ord');
    const orderCode = clampStr(body.order_code || `RF-${1001 + existingOrders.length}`, 32);
    const lat =
      body.lat !== undefined && body.lat !== ''
        ? Number(body.lat)
        : Number((ctx.business.depot_lat + (Math.random() - 0.5) * 0.08).toFixed(5));
    const lng =
      body.lng !== undefined && body.lng !== ''
        ? Number(body.lng)
        : Number((ctx.business.depot_lng + (Math.random() - 0.5) * 0.08).toFixed(5));
    const village = clampStr(body.village, 120);
    const deliveryLocation = clampStr(
      body.delivery_location || [body.landmark, village, body.panchayat].filter(Boolean).join(', '),
      300
    );

    const payload = {
      order_code: orderCode,
      customer_id: body.customer_id ? clampStr(body.customer_id, 128) : null,
      customer_name: clampStr(body.customer_name, 140),
      phone: clampStr(body.phone, 32),
      pickup_location: clampStr(body.pickup_location, 200, 'Main Dispatch Hub'),
      delivery_location: deliveryLocation,
      village,
      panchayat: clampStr(body.panchayat, 120),
      tehsil: clampStr(body.tehsil, 120),
      district: clampStr(body.district, 120),
      landmark: clampStr(body.landmark, 200),
      nearby_location: clampStr(body.nearby_location, 200),
      lat,
      lng,
      instructions: clampStr(body.instructions, 500),
      package_type: clampStr(body.package_type, 100, 'General Goods'),
      weight_kg: Math.max(0.1, Number(body.weight_kg || 10)),
      quantity: Math.max(1, Math.round(Number(body.quantity || 1))),
      priority: ['normal', 'high', 'urgent'].includes(body.priority) ? body.priority : 'normal',
      deadline: clampStr(body.deadline, 20, '17:00'),
      preferred_time: clampStr(body.preferred_time, 40, 'Afternoon'),
      payment_status: ['pending', 'paid', 'cod'].includes(body.payment_status) ? body.payment_status : 'pending',
      status: 'pending',
      delay_risk: 'low',
      is_sample: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'businesses', bizId, 'orders', orderId), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `businesses/${bizId}/orders/${orderId}`);
    }

    const existingVillages = await listSubcollection<Village>(bizId, 'villages');
    if (!existingVillages.some((v) => v.name.toLowerCase() === village.toLowerCase())) {
      const vilId = newDocId('vil');
      try {
        await setDoc(doc(db, 'businesses', bizId, 'villages', vilId), {
          name: village,
          gram_panchayat: clampStr(body.panchayat, 120),
          tehsil: clampStr(body.tehsil, 120),
          district: clampStr(body.district, 120),
          landmark: clampStr(body.landmark, 200),
          lat,
          lng,
          avg_delay_min: 0,
          reliability_score: 90,
          notes: '',
          is_sample: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `businesses/${bizId}/villages/${vilId}`);
      }
    }

    await addBusinessNotification(
      bizId,
      'owner',
      'New Order Added',
      `Order ${orderCode} for ${payload.customer_name} (${village}) is ready for grouping.`,
      'info'
    );

    return { order: { ...payload, id: orderId, business_id: bizId, created_at: new Date().toISOString() } } as T;
  }

  if (pathname === '/api/orders/bulk' && method === 'POST') {
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (rows.length === 0) throw new Error('Provide at least one parsed CSV order row.');

    const existingOrders = await listSubcollection<Order>(bizId, 'orders');
    let offset = existingOrders.length;
    const batch = writeBatch(db);
    let imported = 0;

    for (const r of rows.slice(0, 100)) {
      if (!r.customer_name || !r.village) continue;
      offset += 1;
      imported += 1;
      const lat = r.lat ? Number(r.lat) : Number((ctx.business.depot_lat + (Math.random() - 0.5) * 0.09).toFixed(5));
      const lng = r.lng ? Number(r.lng) : Number((ctx.business.depot_lng + (Math.random() - 0.5) * 0.09).toFixed(5));
      const village = clampStr(r.village, 120);
      batch.set(doc(db, 'businesses', bizId, 'orders', newDocId('ord')), {
        order_code: clampStr(r.order_code || `RF-${1000 + offset}`, 32),
        customer_name: clampStr(r.customer_name, 140),
        phone: clampStr(r.phone || 'N/A', 32),
        delivery_location: clampStr([r.landmark, village, r.panchayat].filter(Boolean).join(', '), 300),
        village,
        panchayat: clampStr(r.panchayat, 120),
        tehsil: clampStr(r.tehsil, 120),
        district: clampStr(r.district, 120),
        landmark: clampStr(r.landmark, 200),
        lat,
        lng,
        package_type: clampStr(r.package_type, 100, 'General Goods'),
        weight_kg: Math.max(0.1, Number(r.weight_kg || 15)),
        quantity: Math.max(1, Math.round(Number(r.quantity || 1))),
        priority: ['normal', 'high', 'urgent'].includes(r.priority) ? r.priority : 'normal',
        deadline: clampStr(r.deadline, 20, '17:00'),
        payment_status: ['pending', 'paid', 'cod'].includes(r.payment_status) ? r.payment_status : 'pending',
        status: 'pending',
        is_sample: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `businesses/${bizId}/orders`);
    }
    return { imported } as T;
  }

  if (pathname.startsWith('/api/orders/') && method === 'PATCH') {
    const orderId = pathname.split('/')[3];
    const orderRef = doc(db, 'businesses', bizId, 'orders', orderId);
    let snap;
    try {
      snap = await getDoc(orderRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `businesses/${bizId}/orders/${orderId}`);
    }
    if (!snap.exists()) throw new Error('Order not found.');
    const existing = snap.data() as any;

    const patch: Record<string, any> = { updatedAt: serverTimestamp() };
    const managerEditableKeys = [
      'customer_name',
      'phone',
      'pickup_location',
      'village',
      'panchayat',
      'tehsil',
      'district',
      'landmark',
      'nearby_location',
      'instructions',
      'package_type',
      'deadline',
      'preferred_time',
      'payment_status',
      'status',
    ];
    for (const k of managerEditableKeys) {
      if (body[k] !== undefined) patch[k] = body[k];
    }
    if (body.weight_kg !== undefined) patch.weight_kg = Math.max(0.1, Number(body.weight_kg));
    if (body.quantity !== undefined) patch.quantity = Math.max(1, Math.round(Number(body.quantity)));
    if (body.priority !== undefined) patch.priority = body.priority;
    if (body.delivery_location || body.landmark !== undefined || body.village !== undefined || body.panchayat !== undefined) {
      patch.delivery_location = clampStr(
        body.delivery_location ||
          [body.landmark ?? existing.landmark, body.village ?? existing.village, body.panchayat ?? existing.panchayat]
            .filter(Boolean)
            .join(', '),
        300
      );
    }
    if (body.status === 'delivered' && !existing.delivered_at) {
      patch.delivered_at = new Date().toISOString();
    }

    try {
      await updateDoc(orderRef, patch);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}/orders/${orderId}`);
    }

    if (body.status && existing.route_id) {
      try {
        const stopSnaps = await getDocs(
          query(collection(db, 'businesses', bizId, 'routes', existing.route_id, 'stops'), where('order_id', '==', orderId))
        );
        for (const sd of stopSnaps.docs) {
          const stopPatch: Record<string, any> = {
            status: body.status,
            order_status: body.status,
            updatedAt: serverTimestamp(),
          };
          if (body.status === 'delivered') {
            stopPatch.completed_at = new Date().toISOString();
          }
          await updateDoc(sd.ref, stopPatch);
        }
      } catch {
        // Non-fatal if route was already removed
      }
    }

    if (body.status === 'delayed') {
      await addBusinessNotification(
        bizId,
        'owner',
        'Delivery Delayed',
        `Order ${existing.order_code} (${existing.village}) marked as delayed.`,
        'warning'
      );
    } else if (body.status === 'delivered') {
      await addBusinessNotification(
        bizId,
        'owner',
        'Delivery Completed',
        `Order ${existing.order_code} delivered to ${existing.customer_name}.`,
        'success'
      );
    }

    return { order: { ...existing, ...patch, id: orderId, business_id: bizId } } as T;
  }

  if (pathname.startsWith('/api/orders/') && method === 'DELETE') {
    const orderId = pathname.split('/')[3];
    try {
      await deleteDoc(doc(db, 'businesses', bizId, 'orders', orderId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `businesses/${bizId}/orders/${orderId}`);
    }
    return { deleted: true } as T;
  }

  // Customers
  if (pathname === '/api/customers' && method === 'GET') {
    return { customers: sortByCreatedDesc(await listSubcollection<Customer>(bizId, 'customers')) } as T;
  }
  if (pathname === '/api/customers' && method === 'POST') {
    if (!body.name || !body.phone || !body.village) {
      throw new Error('Customer name, phone, and village are required.');
    }
    const id = newDocId('cus');
    const payload = {
      name: clampStr(body.name, 140),
      phone: clampStr(body.phone, 32),
      address_line: clampStr(body.address_line, 240),
      village: clampStr(body.village, 120),
      panchayat: clampStr(body.panchayat, 120),
      tehsil: clampStr(body.tehsil, 120),
      district: clampStr(body.district, 120),
      landmark: clampStr(body.landmark, 200),
      nearby_location: clampStr(body.nearby_location, 200),
      instructions: clampStr(body.instructions, 400),
      lat: body.lat ? Number(body.lat) : Number((ctx.business.depot_lat + (Math.random() - 0.5) * 0.08).toFixed(5)),
      lng: body.lng ? Number(body.lng) : Number((ctx.business.depot_lng + (Math.random() - 0.5) * 0.08).toFixed(5)),
      total_orders: 0,
      successful_orders: 0,
      reliability_score: 100,
      is_sample: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'businesses', bizId, 'customers', id), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `businesses/${bizId}/customers/${id}`);
    }
    return { customer: { ...payload, id } } as T;
  }
  if (pathname.startsWith('/api/customers/') && method === 'DELETE') {
    const id = pathname.split('/')[3];
    try {
      await deleteDoc(doc(db, 'businesses', bizId, 'customers', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `businesses/${bizId}/customers/${id}`);
    }
    return { deleted: true } as T;
  }

  // Villages
  if (pathname === '/api/villages' && method === 'GET') {
    const villages = await listSubcollection<Village>(bizId, 'villages');
    villages.sort((a, b) => a.name.localeCompare(b.name));
    return { villages } as T;
  }
  if (pathname === '/api/villages' && method === 'POST') {
    if (!body.name) throw new Error('Village name is required.');
    const id = newDocId('vil');
    const payload = {
      name: clampStr(body.name, 120),
      gram_panchayat: clampStr(body.gram_panchayat, 120),
      tehsil: clampStr(body.tehsil, 120),
      district: clampStr(body.district, 120),
      landmark: clampStr(body.landmark, 200),
      lat: body.lat ? Number(body.lat) : Number((ctx.business.depot_lat + (Math.random() - 0.5) * 0.09).toFixed(5)),
      lng: body.lng ? Number(body.lng) : Number((ctx.business.depot_lng + (Math.random() - 0.5) * 0.09).toFixed(5)),
      avg_delay_min: 0,
      reliability_score: 90,
      notes: clampStr(body.notes, 400),
      is_sample: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'businesses', bizId, 'villages', id), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `businesses/${bizId}/villages/${id}`);
    }
    return { village: { ...payload, id } } as T;
  }
  if (pathname.startsWith('/api/villages/') && method === 'DELETE') {
    const id = pathname.split('/')[3];
    try {
      await deleteDoc(doc(db, 'businesses', bizId, 'villages', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `businesses/${bizId}/villages/${id}`);
    }
    return { deleted: true } as T;
  }

  // Vehicles
  if (pathname === '/api/vehicles' && method === 'GET') {
    return { vehicles: sortByCreatedDesc(await listSubcollection<Vehicle>(bizId, 'vehicles')) } as T;
  }
  if (pathname === '/api/vehicles' && method === 'POST') {
    if (!body.name || !body.registration_number) {
      throw new Error('Vehicle name and registration number are required.');
    }
    const id = newDocId('veh');
    const payload = {
      name: clampStr(body.name, 120),
      registration_number: clampStr(body.registration_number, 40),
      vehicle_type: clampStr(body.vehicle_type, 60, 'Mini Truck'),
      capacity_kg: Math.max(1, Number(body.capacity_kg || 500)),
      mileage_kmpl: Math.max(1, Number(body.mileage_kmpl || 16)),
      fuel_type: clampStr(body.fuel_type, 30, 'Diesel'),
      status: ['available', 'on_route', 'maintenance'].includes(body.status) ? body.status : 'available',
      last_maintenance_date: clampStr(body.last_maintenance_date, 40),
      next_maintenance_km: 5000,
      total_distance_km: 0,
      is_sample: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'businesses', bizId, 'vehicles', id), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `businesses/${bizId}/vehicles/${id}`);
    }
    return { vehicle: { ...payload, id, business_id: bizId } } as T;
  }
  if (pathname.startsWith('/api/vehicles/') && method === 'PATCH') {
    const id = pathname.split('/')[3];
    const patch: Record<string, any> = { updatedAt: serverTimestamp() };
    if (body.status !== undefined) patch.status = body.status;
    if (body.capacity_kg !== undefined) patch.capacity_kg = Math.max(1, Number(body.capacity_kg));
    if (body.mileage_kmpl !== undefined) patch.mileage_kmpl = Math.max(1, Number(body.mileage_kmpl));
    if (body.last_maintenance_date !== undefined) patch.last_maintenance_date = clampStr(body.last_maintenance_date, 40);
    try {
      await updateDoc(doc(db, 'businesses', bizId, 'vehicles', id), patch);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}/vehicles/${id}`);
    }
    return { vehicle: { id, ...patch } } as T;
  }
  if (pathname.startsWith('/api/vehicles/') && method === 'DELETE') {
    const id = pathname.split('/')[3];
    try {
      await deleteDoc(doc(db, 'businesses', bizId, 'vehicles', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `businesses/${bizId}/vehicles/${id}`);
    }
    return { deleted: true } as T;
  }

  // Drivers
  if (pathname === '/api/drivers' && method === 'GET') {
    const [drivers, vehicles] = await Promise.all([
      listSubcollection<Driver>(bizId, 'drivers'),
      listSubcollection<Vehicle>(bizId, 'vehicles'),
    ]);
    const vehMap = new Map(vehicles.map((v) => [v.id, v]));
    return {
      drivers: sortByCreatedDesc(drivers).map((d) => {
        const v = d.vehicle_id ? vehMap.get(d.vehicle_id) : undefined;
        return {
          ...d,
          vehicle_name: v?.name,
          vehicle_capacity_kg: v?.capacity_kg,
          vehicle_reg: v?.registration_number,
        };
      }),
    } as T;
  }
  if (pathname === '/api/drivers' && method === 'POST') {
    if (!body.name || !body.phone) {
      throw new Error('Driver name and phone number are required.');
    }
    const id = newDocId('drv');
    const payload = {
      name: clampStr(body.name, 120),
      phone: clampStr(body.phone, 32),
      license_number: clampStr(body.license_number, 60),
      vehicle_id: body.vehicle_id ? clampStr(body.vehicle_id, 128) : null,
      status: ['available', 'on_route', 'off_duty'].includes(body.status) ? body.status : 'available',
      consent_gps: body.consent_gps ? 1 : 0,
      completed_deliveries: 0,
      on_time_rate: 100,
      avg_delivery_min: 30,
      is_sample: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'businesses', bizId, 'drivers', id), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `businesses/${bizId}/drivers/${id}`);
    }
    return { driver: { ...payload, id, business_id: bizId } } as T;
  }
  if (pathname.match(/^\/api\/drivers\/[^/]+\/location$/) && method === 'POST') {
    const driverId = pathname.split('/')[3];
    if (typeof body.lat !== 'number' || typeof body.lng !== 'number') {
      throw new Error('Valid GPS coordinates are required.');
    }
    if (!body.consent) {
      throw new Error('Driver location sharing requires explicit consent.');
    }
    try {
      await updateDoc(doc(db, 'businesses', bizId, 'drivers', driverId), {
        last_lat: body.lat,
        last_lng: body.lng,
        last_location_at: new Date().toISOString(),
        consent_gps: 1,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}/drivers/${driverId}`);
    }
    return { updated: true } as T;
  }
  if (pathname.startsWith('/api/drivers/') && method === 'PATCH') {
    const id = pathname.split('/')[3];
    const patch: Record<string, any> = { updatedAt: serverTimestamp() };
    if (body.vehicle_id !== undefined) patch.vehicle_id = body.vehicle_id;
    if (body.status !== undefined) patch.status = body.status;
    if (body.consent_gps !== undefined) patch.consent_gps = body.consent_gps ? 1 : 0;
    try {
      await updateDoc(doc(db, 'businesses', bizId, 'drivers', id), patch);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}/drivers/${id}`);
    }
    return { driver: { id, ...patch } } as T;
  }
  if (pathname.startsWith('/api/drivers/') && method === 'DELETE') {
    const id = pathname.split('/')[3];
    try {
      await deleteDoc(doc(db, 'businesses', bizId, 'drivers', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `businesses/${bizId}/drivers/${id}`);
    }
    return { deleted: true } as T;
  }

  // Optimization & Clustering
  if (pathname === '/api/optimize/cluster' && method === 'POST') {
    const [orders, vehicles] = await Promise.all([
      listSubcollection<Order>(bizId, 'orders'),
      listSubcollection<Vehicle>(bizId, 'vehicles'),
    ]);
    const pendingOrders = orders.filter((o) => o.status === 'pending' || o.status === 'confirmed');
    return (await computeFetch('/api/compute/cluster', {
      orders: pendingOrders,
      vehicles,
      depotLat: ctx.business.depot_lat,
      depotLng: ctx.business.depot_lng,
      settings: ctx.settings,
      maxRadiusKm: Number(body.maxRadiusKm || 12),
    })) as T;
  }

  if (pathname === '/api/optimize/what-if' && method === 'POST') {
    const orderIds: string[] = Array.isArray(body.orderIds) ? body.orderIds : [];
    if (orderIds.length === 0) throw new Error('Select orders to evaluate a what-if plan.');

    const [orders, vehicles, villages] = await Promise.all([
      listSubcollection<Order>(bizId, 'orders'),
      listSubcollection<Vehicle>(bizId, 'vehicles'),
      listSubcollection<Village>(bizId, 'villages'),
    ]);
    const selectedOrders = orders.filter((o) => orderIds.includes(o.id));
    const vehicle = body.vehicleId ? vehicles.find((v) => v.id === body.vehicleId) : undefined;
    const villageDelays: Record<string, number> = {};
    for (const v of villages) villageDelays[v.name.toLowerCase()] = Number(v.avg_delay_min || 0);

    return (await computeFetch('/api/compute/what-if', {
      orders: selectedOrders,
      vehicle: vehicle || null,
      depotLat: ctx.business.depot_lat,
      depotLng: ctx.business.depot_lng,
      settings: ctx.settings,
      goal: body.goal || 'balanced',
      villageDelays,
    })) as T;
  }

  if (pathname === '/api/optimize/route' && method === 'POST') {
    const orderIds: string[] = Array.isArray(body.orderIds) ? body.orderIds : [];
    if (orderIds.length === 0) throw new Error('Please select at least one order to build an optimized route.');

    const [orders, vehicles, drivers, villages, existingRoutes] = await Promise.all([
      listSubcollection<Order>(bizId, 'orders'),
      listSubcollection<Vehicle>(bizId, 'vehicles'),
      listSubcollection<Driver>(bizId, 'drivers'),
      listSubcollection<Village>(bizId, 'villages'),
      listSubcollection<RouteRecord>(bizId, 'routes'),
    ]);

    const selectedOrders = orders.filter((o) => orderIds.includes(o.id));
    if (selectedOrders.length === 0) throw new Error('Selected orders were not found.');

    const totalWeight = selectedOrders.reduce((s, o) => s + Number(o.weight_kg || 0), 0);
    let vehicle = body.vehicleId ? vehicles.find((v) => v.id === body.vehicleId) : undefined;
    if (!vehicle) {
      vehicle = vehicles
        .filter((v) => v.status !== 'maintenance' && v.capacity_kg >= totalWeight)
        .sort((a, b) => a.capacity_kg - b.capacity_kg)[0];
    }

    const driver = body.driverId ? drivers.find((d) => d.id === body.driverId) : undefined;
    const villageDelays: Record<string, number> = {};
    for (const v of villages) villageDelays[v.name.toLowerCase()] = Number(v.avg_delay_min || 0);

    const { optimization, totalWeightKg } = await computeFetch<{ optimization: any; totalWeightKg: number }>(
      '/api/compute/optimize',
      {
        orders: selectedOrders,
        vehicle: vehicle || null,
        depotLat: ctx.business.depot_lat,
        depotLng: ctx.business.depot_lng,
        settings: ctx.settings,
        goal: body.goal || 'balanced',
        villageDelays,
      }
    );

    const routeId = newDocId('rte');
    const routeCode = `RT-${201 + existingRoutes.length}`;
    const capacityKg = vehicle?.capacity_kg || Math.max(totalWeightKg, 500);
    const utilizationPct = Math.min(100, Math.round((totalWeightKg / capacityKg) * 100));
    const effScore = Math.min(
      99,
      Math.max(55, Math.round(utilizationPct * 0.4 + optimization.costReductionPct * 0.6 + 22))
    );
    const villagesLabel = Array.from(new Set(selectedOrders.map((o) => o.village)))
      .slice(0, 3)
      .join(' · ');

    const batch = writeBatch(db);
    const routeDocData = {
      route_code: routeCode,
      name: clampStr(body.routeName || `${villagesLabel || 'Rural'} Route`, 160),
      optimization_goal: ['cheapest', 'fastest', 'balanced', 'min_distance'].includes(body.goal)
        ? body.goal
        : 'balanced',
      vehicle_id: vehicle?.id || null,
      vehicle_name: vehicle?.name || '',
      vehicle_reg: vehicle?.registration_number || '',
      vehicle_capacity_kg: Number(vehicle?.capacity_kg || capacityKg),
      driver_id: driver?.id || null,
      driver_name: driver?.name || '',
      driver_phone: driver?.phone || '',
      status: driver ? 'active' : 'planned',
      total_distance_km: Number(optimization.totalDistanceKm),
      baseline_distance_km: Number(optimization.baselineDistanceKm),
      estimated_duration_min: Number(optimization.estimatedDurationMin),
      estimated_cost_inr: Number(optimization.estimatedCostInr),
      baseline_cost_inr: Number(optimization.baselineCostInr),
      estimated_savings_inr: Number(optimization.estimatedSavingsInr),
      total_weight_kg: Number(totalWeightKg),
      utilization_pct: utilizationPct,
      stops_count: Math.max(1, Math.round(optimization.orderedStops.length)),
      efficiency_score: Math.round(effScore),
      is_sample: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doc(db, 'businesses', bizId, 'routes', routeId), routeDocData);

    const stops: any[] = [];
    for (const stop of optimization.orderedStops) {
      const stopId = newDocId('stp');
      const fullOrder = selectedOrders.find((o) => o.id === stop.order.id) || stop.order;
      const stopData = {
        order_id: stop.order.id,
        order_code: clampStr(fullOrder.order_code, 32),
        customer_name: clampStr(fullOrder.customer_name, 140),
        phone: clampStr(fullOrder.phone, 32),
        weight_kg: Number(fullOrder.weight_kg || 0),
        priority: fullOrder.priority || 'normal',
        deadline: clampStr(fullOrder.deadline, 20),
        order_status: driver ? 'assigned' : 'confirmed',
        instructions: clampStr(fullOrder.instructions, 500),
        panchayat: clampStr(fullOrder.panchayat, 120),
        delay_risk: stop.delayRisk,
        delay_reasons: clampStr((stop.delayReasons || []).join('; '), 500),
        stop_sequence: Math.max(1, Math.round(stop.sequence)),
        village: clampStr(stop.order.village, 120),
        landmark: clampStr(stop.order.landmark, 200),
        lat: Number(stop.order.lat),
        lng: Number(stop.order.lng),
        distance_from_prev_km: Number(stop.distanceFromPrevKm),
        estimated_arrival: clampStr(stop.estimatedArrival, 40),
        eta_confidence: clampStr(stop.etaConfidence, 20),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      stops.push({ id: stopId, route_id: routeId, ...stopData });
      batch.set(doc(db, 'businesses', bizId, 'routes', routeId, 'stops', stopId), stopData);

      if (fullOrder.status !== 'delivered') {
        batch.update(doc(db, 'businesses', bizId, 'orders', stop.order.id), {
          route_id: routeId,
          status: driver ? 'assigned' : 'confirmed',
          eta_predicted: clampStr(stop.estimatedArrival, 40),
          eta_confidence: clampStr(stop.etaConfidence, 20),
          delay_risk: stop.delayRisk,
          delay_reasons: clampStr((stop.delayReasons || []).join('; '), 500),
          updatedAt: serverTimestamp(),
        });
      }
    }

    if (driver) {
      batch.update(doc(db, 'businesses', bizId, 'drivers', driver.id), {
        status: 'on_route',
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `businesses/${bizId}/routes/${routeId}`);
    }

    await addBusinessNotification(
      bizId,
      'owner',
      'Route Optimized',
      `Created ${routeCode}: saves ₹${optimization.estimatedSavingsInr} (${optimization.costReductionPct}%) across ${optimization.orderedStops.length} stops.`,
      'success'
    );

    return {
      route: { ...routeDocData, id: routeId, business_id: bizId, created_at: new Date().toISOString() },
      stops,
      optimization,
    } as T;
  }

  // Routes & Tracking
  if (pathname === '/api/routes' && method === 'GET') {
    const routes = await loadRoutesWithStops(bizId);
    return { routes } as T;
  }

  if (pathname.match(/^\/api\/routes\/[^/]+\/status$/) && method === 'PATCH') {
    const routeId = pathname.split('/')[3];
    const routeRef = doc(db, 'businesses', bizId, 'routes', routeId);
    let rSnap;
    try {
      rSnap = await getDoc(routeRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `businesses/${bizId}/routes/${routeId}`);
    }
    if (!rSnap.exists()) throw new Error('Route not found.');
    const existing = rSnap.data() as any;

    const patch: Record<string, any> = { updatedAt: serverTimestamp() };
    if (body.status !== undefined) patch.status = body.status;
    if (body.driver_id !== undefined) {
      if (body.driver_id) {
        patch.driver_id = body.driver_id;
        try {
          const drvSnap = await getDoc(doc(db, 'businesses', bizId, 'drivers', body.driver_id));
          if (drvSnap.exists()) {
            const drvData = drvSnap.data() as any;
            patch.driver_name = clampStr(drvData.name, 120);
            patch.driver_phone = clampStr(drvData.phone, 32);
          }
        } catch {
          // Optional enrichment
        }
      } else {
        patch.driver_id = null;
        patch.driver_name = '';
        patch.driver_phone = '';
      }
    }
    if (body.status === 'completed') patch.completed_at = new Date().toISOString();

    try {
      await updateDoc(routeRef, patch);
      if (body.driver_id && body.status !== 'completed') {
        await updateDoc(doc(db, 'businesses', bizId, 'drivers', body.driver_id), {
          status: 'on_route',
          updatedAt: serverTimestamp(),
        });
      }
      const driverToFree = body.driver_id || existing.driver_id;
      if (body.status === 'completed' && driverToFree) {
        await updateDoc(doc(db, 'businesses', bizId, 'drivers', driverToFree), {
          status: 'available',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}/routes/${routeId}`);
    }
    return { route: { ...existing, ...patch, id: routeId } } as T;
  }

  if (pathname.startsWith('/api/routes/') && method === 'DELETE') {
    const routeId = pathname.split('/')[3];
    const [orders, stopsSnap] = await Promise.all([
      listSubcollection<Order>(bizId, 'orders'),
      getDocs(collection(db, 'businesses', bizId, 'routes', routeId, 'stops')).catch((err) =>
        handleFirestoreError(err, OperationType.LIST, `businesses/${bizId}/routes/${routeId}/stops`)
      ),
    ]);

    const batch = writeBatch(db);
    stopsSnap.docs.forEach((sd) => batch.delete(sd.ref));
    orders
      .filter((o) => o.route_id === routeId && o.status !== 'delivered')
      .forEach((o) => {
        batch.update(doc(db, 'businesses', bizId, 'orders', o.id), {
          route_id: null,
          status: 'pending',
          updatedAt: serverTimestamp(),
        });
      });
    batch.delete(doc(db, 'businesses', bizId, 'routes', routeId));

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `businesses/${bizId}/routes/${routeId}`);
    }
    return { deleted: true } as T;
  }

  // Driver Portal & Offline Sync
  if (pathname === '/api/driver/assignments' && method === 'GET') {
    const [drivers, routes, orders] = await Promise.all([
      listSubcollection<Driver>(bizId, 'drivers'),
      loadRoutesWithStops(bizId),
      listSubcollection<Order>(bizId, 'orders'),
    ]);

    const driverProfile = drivers.find((d) => d.user_id === fbUser.uid) || null;
    const activeRoutes = routes.filter((r) => {
      if (!['planned', 'active'].includes(r.status)) return false;
      if (ctx.user.role === 'driver' && driverProfile) return r.driver_id === driverProfile.id;
      return true;
    });

    const stopByOrder = new Map<string, { stop: RouteStop; route: RouteRecord }>();
    for (const r of routes) {
      for (const s of r.stops || []) {
        stopByOrder.set(s.order_id, { stop: s, route: r });
      }
    }

    const deliveries = orders
      .filter((o) => ['assigned', 'in_transit', 'confirmed', 'pending', 'delayed'].includes(o.status))
      .map((o) => {
        const meta = stopByOrder.get(o.id);
        return {
          ...o,
          stop_sequence: meta?.stop.stop_sequence ?? 999,
          distance_from_prev_km: meta?.stop.distance_from_prev_km ?? 0,
          estimated_arrival: meta?.stop.estimated_arrival ?? o.eta_predicted,
          route_code: meta?.route.route_code,
          route_name: meta?.route.name,
        };
      })
      .sort((a: any, b: any) => (a.stop_sequence || 999) - (b.stop_sequence || 999));

    return {
      driverProfile,
      availableDrivers: drivers,
      routes: activeRoutes,
      deliveries,
      syncedAt: new Date().toISOString(),
    } as T;
  }

  if (pathname === '/api/driver/sync' && method === 'POST') {
    const updates = Array.isArray(body.updates) ? body.updates : [];
    const [orders, routes, customers] = await Promise.all([
      listSubcollection<Order>(bizId, 'orders'),
      loadRoutesWithStops(bizId),
      listSubcollection<Customer>(bizId, 'customers'),
    ]);

    const orderMap = new Map(orders.map((o) => [o.id, o]));
    const custMap = new Map(customers.map((c) => [c.id, c]));
    const batch = writeBatch(db);
    let processed = 0;

    for (const u of updates) {
      if (!u.orderId || !u.status) continue;
      const order = orderMap.get(u.orderId);
      if (!order || order.status === 'delivered') continue;

      const orderPatch: Record<string, any> = {
        status: u.status,
        updatedAt: serverTimestamp(),
      };
      if (u.proofOtp) orderPatch.proof_otp = clampStr(u.proofOtp, 12);
      if (u.proofSignature) orderPatch.proof_signature = String(u.proofSignature).slice(0, 120000);
      if (u.proofPhotoData) orderPatch.proof_photo_url = String(u.proofPhotoData).slice(0, 160000);
      if (u.notes) orderPatch.proof_notes = clampStr(u.notes, 500);
      if (u.status === 'delivered') orderPatch.delivered_at = order.delivered_at || new Date().toISOString();

      batch.update(doc(db, 'businesses', bizId, 'orders', u.orderId), orderPatch);

      for (const r of routes) {
        const stop = (r.stops || []).find((s) => s.order_id === u.orderId);
        if (stop) {
          const stopPatch: Record<string, any> = {
            status: u.status,
            order_status: u.status,
            updatedAt: serverTimestamp(),
          };
          if (u.status === 'delivered') stopPatch.completed_at = new Date().toISOString();
          batch.update(doc(db, 'businesses', bizId, 'routes', r.id, 'stops', stop.id), stopPatch);
        }
      }

      if (u.status === 'delivered' && order.customer_id && custMap.has(order.customer_id)) {
        const cust = custMap.get(order.customer_id)!;
        const nextTotal = (cust.total_orders || 0) + 1;
        const nextSuccess = (cust.successful_orders || 0) + 1;
        const nextScore = Math.min(100, Math.round((nextSuccess * 100) / nextTotal));
        batch.update(doc(db, 'businesses', bizId, 'customers', cust.id), {
          total_orders: nextTotal,
          successful_orders: nextSuccess,
          reliability_score: nextScore,
          updatedAt: serverTimestamp(),
        });
      }

      processed += 1;
    }

    if (processed > 0) {
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${bizId}/orders`);
      }
      await addBusinessNotification(
        bizId,
        'owner',
        'Driver Updates Synchronized',
        `${processed} delivery update(s) synced from driver field app.`,
        'success'
      );
    }

    return { synced: processed, syncedAt: new Date().toISOString() } as T;
  }

  // Notifications
  if (pathname === '/api/notifications' && method === 'GET') {
    const notifications = sortByCreatedDesc(await listSubcollection<NotificationItem>(bizId, 'notifications')).slice(0, 40);
    return { notifications } as T;
  }
  if (pathname.match(/^\/api\/notifications\/[^/]+\/read$/) && method === 'PATCH') {
    const ntfId = pathname.split('/')[3];
    try {
      await updateDoc(doc(db, 'businesses', bizId, 'notifications', ntfId), { is_read: 1 });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}/notifications/${ntfId}`);
    }
    return { read: true } as T;
  }
  if (pathname === '/api/notifications/read-all' && method === 'POST') {
    const notifications = await listSubcollection<NotificationItem>(bizId, 'notifications');
    const unread = notifications.filter((n) => !n.is_read);
    if (unread.length > 0) {
      const batch = writeBatch(db);
      unread.forEach((n) => batch.update(doc(db, 'businesses', bizId, 'notifications', n.id), { is_read: 1 }));
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `businesses/${bizId}/notifications`);
      }
    }
    return { readAll: true } as T;
  }

  // Reports
  if (pathname === '/api/reports/data' && method === 'GET') {
    const type = params.get('type') || 'daily';
    const [orders, routes, drivers, vehicles] = await Promise.all([
      listSubcollection<Order>(bizId, 'orders'),
      loadRoutesWithStops(bizId),
      listSubcollection<Driver>(bizId, 'drivers'),
      listSubcollection<Vehicle>(bizId, 'vehicles'),
    ]);
    return {
      reportType: type,
      generatedAt: new Date().toISOString(),
      business: { name: ctx.business.name, location: ctx.business.location, gstin: ctx.business.gstin },
      orders: sortByCreatedDesc(orders),
      routes,
      drivers,
      vehicles,
    } as T;
  }

  // Support Requests
  if (pathname === '/api/support' && method === 'GET') {
    const requests = sortByCreatedDesc(await listSubcollection<any>(bizId, 'support_requests'));
    return { requests } as T;
  }
  if (pathname === '/api/support' && method === 'POST') {
    if (!body.category || !body.subject || !body.message) {
      throw new Error('Category, subject, and message are required.');
    }
    const id = newDocId('sup');
    const payload = {
      user_id: fbUser.uid,
      category: clampStr(body.category, 60),
      subject: clampStr(body.subject, 160),
      message: clampStr(body.message, 2000),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'businesses', bizId, 'support_requests', id), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `businesses/${bizId}/support_requests/${id}`);
    }
    return { request: { ...payload, id } } as T;
  }

  // AI Endpoints via stateless server compute
  if (pathname === '/api/ai/copilot' && method === 'POST') {
    const snapshot = await buildFirestoreCopilotSnapshot();
    return (await computeFetch('/api/compute/copilot', { question: body.question, snapshot })) as T;
  }

  if (pathname === '/api/ai/structure-address' && method === 'POST') {
    return (await computeFetch('/api/compute/structure-address', { rawAddress: body.rawAddress })) as T;
  }

  // Platform Admin
  if (pathname === '/api/platform-admin/status' && method === 'GET') {
    return {
      isPlatformAdmin: ctx.user.isPlatformAdmin,
      adminClaimed: true,
      requiresEnvPasscode: false,
    } as T;
  }
  if (pathname === '/api/platform-admin/overview' && method === 'GET') {
    if (!ctx.user.isPlatformAdmin) throw new Error('Platform admin privileges required.');
    const [bizSnaps, userSnaps] = await Promise.all([
      getDocs(collection(db, 'businesses')).catch((err) => handleFirestoreError(err, OperationType.LIST, 'businesses')),
      getDocs(collection(db, 'users')).catch((err) => handleFirestoreError(err, OperationType.LIST, 'users')),
    ]);

    const businesses: any[] = [];
    const supportRequests: any[] = [];
    for (const bDoc of bizSnaps.docs) {
      const bData = bDoc.data() as any;
      const [ords, rts, sups] = await Promise.all([
        listSubcollection<Order>(bDoc.id, 'orders'),
        listSubcollection<RouteRecord>(bDoc.id, 'routes'),
        listSubcollection<any>(bDoc.id, 'support_requests'),
      ]);
      businesses.push({
        id: bDoc.id,
        ...bData,
        owner_name: bData.name,
        owner_email: bData.location,
        orders_count: ords.length,
        routes_count: rts.length,
      });
      sups.forEach((s) => supportRequests.push({ ...s, business_id: bDoc.id }));
    }

    let pricingPlans: PricingPlan[] = [];
    try {
      const pSnap = await getDoc(doc(db, 'platform_config', 'pricing'));
      if (pSnap.exists()) {
        pricingPlans = (pSnap.data() as any).plans || [];
      } else {
        const pubRes = await fetch('/api/public/pricing').then((r) => r.json()).catch(() => ({ plans: [] }));
        pricingPlans = pubRes.plans || [];
      }
    } catch {
      const pubRes = await fetch('/api/public/pricing').then((r) => r.json()).catch(() => ({ plans: [] }));
      pricingPlans = pubRes.plans || [];
    }

    return {
      businesses,
      users: userSnaps.docs.map((u) => ({ id: u.id, ...u.data() })),
      supportRequests,
      auditLogs: [],
      pricingPlans,
      systemHealth: {
        uptimeSeconds: 0,
        databaseStatus: 'connected (Cloud Firestore)',
        geminiConfigured: true,
      },
    } as T;
  }
  if (pathname === '/api/platform-admin/pricing' && method === 'PUT') {
    if (!ctx.user.isPlatformAdmin) throw new Error('Platform admin privileges required.');
    try {
      await setDoc(doc(db, 'platform_config', 'pricing'), {
        plans: Array.isArray(body.plans) ? body.plans : [],
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'platform_config/pricing');
    }
    return { saved: true } as T;
  }
  if (pathname.match(/^\/api\/platform-admin\/business\/[^/]+\/plan$/) && method === 'PATCH') {
    if (!ctx.user.isPlatformAdmin) throw new Error('Platform admin privileges required.');
    const targetBizId = pathname.split('/')[4];
    try {
      await updateDoc(doc(db, 'businesses', targetBizId), {
        plan: ['free', 'growth', 'business'].includes(body.plan) ? body.plan : 'free',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${targetBizId}`);
    }
    return { updated: true } as T;
  }
  if (pathname.match(/^\/api\/platform-admin\/support\/[^/]+$/) && method === 'PATCH') {
    if (!ctx.user.isPlatformAdmin) throw new Error('Platform admin privileges required.');
    const reqId = pathname.split('/')[4];
    const bizSnaps = await getDocs(collection(db, 'businesses'));
    for (const bDoc of bizSnaps.docs) {
      const sRef = doc(db, 'businesses', bDoc.id, 'support_requests', reqId);
      const sSnap = await getDoc(sRef);
      if (sSnap.exists()) {
        await updateDoc(sRef, {
          status: ['open', 'in_progress', 'resolved'].includes(body.status) ? body.status : 'resolved',
          updatedAt: serverTimestamp(),
        });
        break;
      }
    }
    return { updated: true } as T;
  }

  throw new Error(`Unsupported workspace route: ${method} ${pathname}`);
}
