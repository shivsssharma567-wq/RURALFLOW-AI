export type UserRole = 'owner' | 'dispatcher' | 'driver' | 'staff';

export interface User {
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

export interface Business {
  id: string;
  name: string;
  business_type: string;
  location: string;
  district: string;
  state: string;
  gstin: string;
  address: string;
  depot_lat: number;
  depot_lng: number;
  plan: string;
  onboarding_completed: number;
  onboarding_step: number;
  owner_id: string;
}

export interface BusinessSettings {
  business_id: string;
  fuel_price_per_liter: number;
  default_mileage_kmpl: number;
  driver_cost_per_trip: number;
  driver_cost_per_hour: number;
  co2_kg_per_liter: number;
  avg_rural_speed_kmph: number;
  stop_dwell_min: number;
  sms_provider_mode: string;
  whatsapp_enabled: number;
}

export interface Order {
  id: string;
  order_code: string;
  business_id: string;
  customer_id: string | null;
  customer_name: string;
  phone: string;
  pickup_location: string;
  delivery_location: string;
  village: string;
  panchayat: string;
  tehsil: string;
  district: string;
  landmark: string;
  nearby_location: string;
  lat: number;
  lng: number;
  instructions: string;
  package_type: string;
  weight_kg: number;
  quantity: number;
  priority: 'normal' | 'high' | 'urgent';
  deadline: string;
  preferred_time: string;
  payment_status: 'pending' | 'paid' | 'cod';
  status: 'pending' | 'confirmed' | 'assigned' | 'in_transit' | 'delivered' | 'delayed' | 'failed' | 'returned';
  route_id: string | null;
  eta_predicted: string;
  eta_confidence: string;
  delay_risk: 'low' | 'medium' | 'high';
  delay_reasons: string;
  proof_otp: string;
  proof_signature: string;
  proof_photo_url: string;
  proof_notes: string;
  delivered_at: string | null;
  is_sample: number;
  created_at: string;
}

export interface Vehicle {
  id: string;
  business_id: string;
  name: string;
  registration_number: string;
  vehicle_type: string;
  capacity_kg: number;
  mileage_kmpl: number;
  fuel_type: string;
  status: 'available' | 'on_route' | 'maintenance';
  last_maintenance_date: string;
  next_maintenance_km: number;
  total_distance_km: number;
  is_sample: number;
}

export interface Driver {
  id: string;
  business_id: string;
  user_id: string | null;
  name: string;
  phone: string;
  license_number: string;
  vehicle_id: string | null;
  vehicle_name?: string;
  vehicle_capacity_kg?: number;
  vehicle_reg?: string;
  status: 'available' | 'on_route' | 'off_duty';
  consent_gps: number;
  last_lat: number | null;
  last_lng: number | null;
  last_location_at: string | null;
  completed_deliveries: number;
  on_time_rate: number;
  avg_delivery_min: number;
  is_sample: number;
}

export interface RouteStop {
  id: string;
  route_id: string;
  order_id: string;
  order_code?: string;
  customer_name?: string;
  phone?: string;
  weight_kg?: number;
  priority?: string;
  deadline?: string;
  order_status?: string;
  instructions?: string;
  panchayat?: string;
  delay_risk?: string;
  delay_reasons?: string;
  stop_sequence: number;
  village: string;
  landmark: string;
  lat: number;
  lng: number;
  distance_from_prev_km: number;
  estimated_arrival: string;
  eta_confidence: string;
  status: string;
  delivered_at?: string | null;
  proof_otp?: string;
  proof_notes?: string;
}

export interface RouteRecord {
  id: string;
  route_code: string;
  business_id: string;
  name: string;
  optimization_goal: 'cheapest' | 'fastest' | 'balanced' | 'min_distance';
  vehicle_id: string | null;
  vehicle_name?: string;
  vehicle_reg?: string;
  vehicle_capacity_kg?: number;
  driver_id: string | null;
  driver_name?: string;
  driver_phone?: string;
  driver_lat?: number | null;
  driver_lng?: number | null;
  driver_location_at?: string | null;
  status: 'planned' | 'active' | 'completed' | 'cancelled';
  total_distance_km: number;
  baseline_distance_km: number;
  estimated_duration_min: number;
  estimated_cost_inr: number;
  baseline_cost_inr: number;
  estimated_savings_inr: number;
  total_weight_kg: number;
  utilization_pct: number;
  stops_count: number;
  efficiency_score: number;
  stops: RouteStop[];
  is_sample: number;
  created_at: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address_line: string;
  village: string;
  panchayat: string;
  tehsil: string;
  district: string;
  landmark: string;
  nearby_location: string;
  instructions: string;
  lat: number;
  lng: number;
  total_orders: number;
  successful_orders: number;
  reliability_score: number;
  is_sample: number;
}

export interface Village {
  id: string;
  name: string;
  gram_panchayat: string;
  tehsil: string;
  district: string;
  landmark: string;
  lat: number;
  lng: number;
  avg_delay_min: number;
  reliability_score: number;
  notes: string;
  is_sample: number;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'success';
  target_role: string;
  channel: string;
  is_read: number;
  created_at: string;
}

export interface PricingPlan {
  id: string;
  name: string;
  audience: string;
  monthlyPriceInr: number;
  billingNote: string;
  limits: {
    ordersPerMonth: number;
    drivers: number;
    vehicles: number;
    aiCopilot: string;
  };
  features: string[];
}
