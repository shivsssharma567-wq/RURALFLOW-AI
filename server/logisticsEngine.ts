export interface OrderPoint {
  id: string;
  order_code: string;
  customer_name: string;
  village: string;
  panchayat: string;
  landmark: string;
  lat: number;
  lng: number;
  weight_kg: number;
  quantity: number;
  priority: 'normal' | 'high' | 'urgent';
  deadline: string;
}

export interface VehicleOption {
  id: string;
  name: string;
  registration_number: string;
  vehicle_type: string;
  capacity_kg: number;
  mileage_kmpl: number;
  fuel_type: string;
  status: string;
}

export interface BusinessCostSettings {
  fuel_price_per_liter: number;
  default_mileage_kmpl: number;
  driver_cost_per_trip: number;
  driver_cost_per_hour: number;
  co2_kg_per_liter: number;
  avg_rural_speed_kmph: number;
  stop_dwell_min: number;
}

export type OptimizationGoal = 'cheapest' | 'fastest' | 'balanced' | 'min_distance';

const RURAL_ROAD_FACTOR = 1.28;

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function roadDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  return Number((haversineKm(lat1, lng1, lat2, lng2) * RURAL_ROAD_FACTOR).toFixed(2));
}

export function parseDeadlineMinutes(deadline: string): number {
  if (!deadline) return 18 * 60;
  const match = deadline.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return 18 * 60;
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

export function formatMinutesToClock(totalMin: number): string {
  const clamped = Math.max(0, Math.round(totalMin)) % (24 * 60);
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

export interface OrderCluster {
  clusterId: string;
  label: string;
  villages: string[];
  orders: OrderPoint[];
  totalWeightKg: number;
  centroidLat: number;
  centroidLng: number;
  recommendedVehicle: VehicleOption | null;
  estimatedRouteDistanceKm: number;
  baselineIndividualDistanceKm: number;
  distanceSavedKm: number;
  estimatedCostInr: number;
  baselineCostInr: number;
  costSavedInr: number;
  fuelSavedLiters: number;
  utilizationPct: number;
  priorityLevel: 'normal' | 'high' | 'urgent';
}

/**
 * Geographic + Village/Panchayat + Capacity-Constrained Clustering
 */
export function clusterOrders(
  orders: OrderPoint[],
  vehicles: VehicleOption[],
  depotLat: number,
  depotLng: number,
  settings: BusinessCostSettings,
  maxRadiusKm = 12
): {
  clusters: OrderCluster[];
  summary: {
    totalOrders: number;
    recommendedRoutes: number;
    tripsReduced: number;
    totalDistanceSavedKm: number;
    totalCostSavedInr: number;
    totalFuelSavedLiters: number;
    co2SavedKg: number;
  };
} {
  if (orders.length === 0) {
    return {
      clusters: [],
      summary: {
        totalOrders: 0,
        recommendedRoutes: 0,
        tripsReduced: 0,
        totalDistanceSavedKm: 0,
        totalCostSavedInr: 0,
        totalFuelSavedLiters: 0,
        co2SavedKg: 0,
      },
    };
  }

  const availableVehicles = vehicles.filter((v) => v.status !== 'maintenance');
  const maxVehicleCapacity =
    availableVehicles.length > 0
      ? Math.max(...availableVehicles.map((v) => v.capacity_kg))
      : 500;

  // Sort orders by priority & deadline urgency first
  const priorityScore = (p: string) => (p === 'urgent' ? 3 : p === 'high' ? 2 : 1);
  const sorted = [...orders].sort((a, b) => {
    const pDiff = priorityScore(b.priority) - priorityScore(a.priority);
    if (pDiff !== 0) return pDiff;
    return parseDeadlineMinutes(a.deadline) - parseDeadlineMinutes(b.deadline);
  });

  const rawClusters: { orders: OrderPoint[]; weight: number; latSum: number; lngSum: number }[] = [];

  for (const order of sorted) {
    let bestIdx = -1;
    let bestScore = Infinity;

    for (let i = 0; i < rawClusters.length; i++) {
      const c = rawClusters[i];
      if (c.weight + order.weight_kg > maxVehicleCapacity) continue;

      const cLat = c.latSum / c.orders.length;
      const cLng = c.lngSum / c.orders.length;
      const dist = haversineKm(order.lat, order.lng, cLat, cLng);
      const sameVillage = c.orders.some(
        (o) => o.village.trim().toLowerCase() === order.village.trim().toLowerCase()
      );

      if (dist <= maxRadiusKm || sameVillage) {
        const score = sameVillage ? dist * 0.4 : dist;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }

    if (bestIdx === -1) {
      rawClusters.push({
        orders: [order],
        weight: order.weight_kg,
        latSum: order.lat,
        lngSum: order.lng,
      });
    } else {
      rawClusters[bestIdx].orders.push(order);
      rawClusters[bestIdx].weight += order.weight_kg;
      rawClusters[bestIdx].latSum += order.lat;
      rawClusters[bestIdx].lngSum += order.lng;
    }
  }

  const clusters: OrderCluster[] = rawClusters.map((rc, index) => {
    const centroidLat = Number((rc.latSum / rc.orders.length).toFixed(5));
    const centroidLng = Number((rc.lngSum / rc.orders.length).toFixed(5));
    const villages = Array.from(new Set(rc.orders.map((o) => o.village)));

    // Pick smallest fitting vehicle with best mileage
    const fittingVehicles = availableVehicles
      .filter((v) => v.capacity_kg >= rc.weight)
      .sort((a, b) => a.capacity_kg - b.capacity_kg || b.mileage_kmpl - a.mileage_kmpl);
    const chosenVehicle = fittingVehicles[0] || availableVehicles[0] || null;
    const mileage = chosenVehicle?.mileage_kmpl || settings.default_mileage_kmpl;
    const capacity = chosenVehicle?.capacity_kg || maxVehicleCapacity;

    const optimized = optimizeStopSequence(rc.orders, depotLat, depotLng, 'balanced', settings, mileage);
    const baselineDistanceKm = Number(
      rc.orders
        .reduce((acc, o) => acc + roadDistanceKm(depotLat, depotLng, o.lat, o.lng) * 2, 0)
        .toFixed(2)
    );
    const baselineFuel = baselineDistanceKm / settings.default_mileage_kmpl;
    const baselineCostInr = Math.round(
      baselineFuel * settings.fuel_price_per_liter + rc.orders.length * settings.driver_cost_per_trip
    );

    const distanceSavedKm = Math.max(0, Number((baselineDistanceKm - optimized.totalDistanceKm).toFixed(2)));
    const costSavedInr = Math.max(0, Math.round(baselineCostInr - optimized.estimatedCostInr));
    const fuelSavedLiters = Number((distanceSavedKm / mileage).toFixed(2));

    const maxPrio = rc.orders.some((o) => o.priority === 'urgent')
      ? 'urgent'
      : rc.orders.some((o) => o.priority === 'high')
      ? 'high'
      : 'normal';

    return {
      clusterId: `GRP-${index + 1}`,
      label: villages.length <= 2 ? villages.join(' + ') : `${villages[0]} + ${villages.length - 1} villages`,
      villages,
      orders: optimized.orderedStops.map((s) => s.order),
      totalWeightKg: Number(rc.weight.toFixed(1)),
      centroidLat,
      centroidLng,
      recommendedVehicle: chosenVehicle,
      estimatedRouteDistanceKm: optimized.totalDistanceKm,
      baselineIndividualDistanceKm: baselineDistanceKm,
      distanceSavedKm,
      estimatedCostInr: optimized.estimatedCostInr,
      baselineCostInr,
      costSavedInr,
      fuelSavedLiters,
      utilizationPct: Math.min(100, Math.round((rc.weight / capacity) * 100)),
      priorityLevel: maxPrio,
    };
  });

  const totalDistanceSavedKm = Number(
    clusters.reduce((s, c) => s + c.distanceSavedKm, 0).toFixed(2)
  );
  const totalCostSavedInr = Math.round(clusters.reduce((s, c) => s + c.costSavedInr, 0));
  const totalFuelSavedLiters = Number(
    clusters.reduce((s, c) => s + c.fuelSavedLiters, 0).toFixed(2)
  );

  return {
    clusters,
    summary: {
      totalOrders: orders.length,
      recommendedRoutes: clusters.length,
      tripsReduced: Math.max(0, orders.length - clusters.length),
      totalDistanceSavedKm,
      totalCostSavedInr,
      totalFuelSavedLiters,
      co2SavedKg: Number((totalFuelSavedLiters * settings.co2_kg_per_liter).toFixed(2)),
    },
  };
}

export interface OptimizedStop {
  order: OrderPoint;
  sequence: number;
  distanceFromPrevKm: number;
  estimatedArrival: string;
  etaConfidence: 'High' | 'Medium' | 'Low';
  delayRisk: 'low' | 'medium' | 'high';
  delayReasons: string[];
}

export function optimizeStopSequence(
  orders: OrderPoint[],
  depotLat: number,
  depotLng: number,
  goal: OptimizationGoal,
  settings: BusinessCostSettings,
  vehicleMileageKmpl?: number,
  startClockMinutes = 9 * 60,
  villageAvgDelays: Record<string, number> = {}
): {
  orderedStops: OptimizedStop[];
  totalDistanceKm: number;
  baselineDistanceKm: number;
  estimatedDurationMin: number;
  estimatedCostInr: number;
  baselineCostInr: number;
  estimatedSavingsInr: number;
  costReductionPct: number;
  reorderSuggestion: string | null;
} {
  if (orders.length === 0) {
    return {
      orderedStops: [],
      totalDistanceKm: 0,
      baselineDistanceKm: 0,
      estimatedDurationMin: 0,
      estimatedCostInr: 0,
      baselineCostInr: 0,
      estimatedSavingsInr: 0,
      costReductionPct: 0,
      reorderSuggestion: null,
    };
  }

  const remaining = [...orders];
  const sequence: OrderPoint[] = [];
  let curLat = depotLat;
  let curLng = depotLng;

  // Greedy Nearest-Neighbor weighted by optimization goal
  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestMetric = Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i];
      const dist = roadDistanceKm(curLat, curLng, candidate.lat, candidate.lng);
      const deadlineMin = parseDeadlineMinutes(candidate.deadline);
      const prioWeight = candidate.priority === 'urgent' ? 0.55 : candidate.priority === 'high' ? 0.78 : 1.0;

      let metric = dist;
      if (goal === 'fastest') {
        metric = dist * prioWeight + Math.max(0, deadlineMin - startClockMinutes) * 0.02;
      } else if (goal === 'balanced') {
        metric = dist * (candidate.priority === 'urgent' ? 0.75 : 1.0);
      } else if (goal === 'cheapest' || goal === 'min_distance') {
        metric = dist;
      }

      if (metric < bestMetric) {
        bestMetric = metric;
        bestIdx = i;
      }
    }

    const chosen = remaining.splice(bestIdx, 1)[0];
    sequence.push(chosen);
    curLat = chosen.lat;
    curLng = chosen.lng;
  }

  // 2-opt refinement for distance minimization when goal is min_distance, cheapest, or balanced
  if (sequence.length >= 3 && goal !== 'fastest') {
    const calcRouteDist = (arr: OrderPoint[]) => {
      let d = 0;
      let pLat = depotLat;
      let pLng = depotLng;
      for (const s of arr) {
        d += roadDistanceKm(pLat, pLng, s.lat, s.lng);
        pLat = s.lat;
        pLng = s.lng;
      }
      d += roadDistanceKm(pLat, pLng, depotLat, depotLng);
      return d;
    };

    let improved = true;
    let iterations = 0;
    while (improved && iterations < 25) {
      improved = false;
      iterations++;
      for (let i = 0; i < sequence.length - 1; i++) {
        for (let k = i + 1; k < sequence.length; k++) {
          const candidate = [
            ...sequence.slice(0, i),
            ...sequence.slice(i, k + 1).reverse(),
            ...sequence.slice(k + 1),
          ];
          if (calcRouteDist(candidate) + 0.05 < calcRouteDist(sequence)) {
            sequence.splice(0, sequence.length, ...candidate);
            improved = true;
          }
        }
      }
    }
  }

  // Compute legs, ETAs, and delay risk predictions
  const orderedStops: OptimizedStop[] = [];
  let totalDistanceKm = 0;
  let elapsedMin = 0;
  let prevLat = depotLat;
  let prevLng = depotLng;

  for (let i = 0; i < sequence.length; i++) {
    const order = sequence[i];
    const legKm = roadDistanceKm(prevLat, prevLng, order.lat, order.lng);
    totalDistanceKm += legKm;

    const travelMin = (legKm / settings.avg_rural_speed_kmph) * 60;
    const histDelay = villageAvgDelays[order.village.toLowerCase()] || 0;
    elapsedMin += travelMin + (i === 0 ? 0 : settings.stop_dwell_min) + histDelay * 0.4;

    const arrivalClockMin = startClockMinutes + elapsedMin;
    const deadlineMin = parseDeadlineMinutes(order.deadline);
    const bufferMin = deadlineMin - arrivalClockMin;

    const reasons: string[] = [];
    if (bufferMin < 0) reasons.push(`Predicted arrival ${Math.abs(Math.round(bufferMin))} min past deadline`);
    else if (bufferMin < 25) reasons.push('Tight deadline buffer (<25 min)');
    if (i >= 4) reasons.push(`Late stop in multi-stop sequence (Stop #${i + 1})`);
    if (legKm > 15) reasons.push(`Long rural leg (${legKm} km)`);
    if (histDelay >= 10) reasons.push(`Historical village delay (~${Math.round(histDelay)} min)`);

    const delayRisk: 'low' | 'medium' | 'high' =
      bufferMin < 0 || reasons.length >= 2 ? 'high' : reasons.length === 1 ? 'medium' : 'low';

    const etaConfidence: 'High' | 'Medium' | 'Low' =
      histDelay > 12 || legKm > 18 ? 'Medium' : 'High';

    orderedStops.push({
      order,
      sequence: i + 1,
      distanceFromPrevKm: legKm,
      estimatedArrival: formatMinutesToClock(arrivalClockMin),
      etaConfidence,
      delayRisk,
      delayReasons: reasons,
    });

    prevLat = order.lat;
    prevLng = order.lng;
  }

  // Add return-to-depot leg
  const returnLegKm = roadDistanceKm(prevLat, prevLng, depotLat, depotLng);
  totalDistanceKm = Number((totalDistanceKm + returnLegKm).toFixed(2));
  const totalDurationMin = Math.round(
    (totalDistanceKm / settings.avg_rural_speed_kmph) * 60 + sequence.length * settings.stop_dwell_min
  );

  const mileage = vehicleMileageKmpl || settings.default_mileage_kmpl;
  const fuelCost = (totalDistanceKm / mileage) * settings.fuel_price_per_liter;
  const driverCost = settings.driver_cost_per_trip + (totalDurationMin / 60) * settings.driver_cost_per_hour * 0.35;
  const estimatedCostInr = Math.round(fuelCost + driverCost);

  // Baseline: unoptimized individual round-trips from depot per order
  const baselineDistanceKm = Number(
    orders.reduce((acc, o) => acc + roadDistanceKm(depotLat, depotLng, o.lat, o.lng) * 2, 0).toFixed(2)
  );
  const baselineFuelCost = (baselineDistanceKm / settings.default_mileage_kmpl) * settings.fuel_price_per_liter;
  const baselineCostInr = Math.round(baselineFuelCost + orders.length * settings.driver_cost_per_trip);
  const estimatedSavingsInr = Math.max(0, baselineCostInr - estimatedCostInr);
  const costReductionPct = baselineCostInr > 0 ? Math.round((estimatedSavingsInr / baselineCostInr) * 100) : 0;

  let reorderSuggestion: string | null = null;
  const highRiskStop = orderedStops.find((s) => s.delayRisk === 'high');
  if (highRiskStop && highRiskStop.sequence > 1) {
    reorderSuggestion = `Reorder Stop #${highRiskStop.sequence} (${highRiskStop.order.order_code}) earlier in the route to protect the ${highRiskStop.order.deadline || 'scheduled'} deadline.`;
  }

  return {
    orderedStops,
    totalDistanceKm,
    baselineDistanceKm,
    estimatedDurationMin: totalDurationMin,
    estimatedCostInr,
    baselineCostInr,
    estimatedSavingsInr,
    costReductionPct,
    reorderSuggestion,
  };
}

/**
 * Deterministic fallback rural address parser when Gemini is not invoked
 */
export function parseRuralAddressRuleBased(raw: string): {
  village: string;
  panchayat: string;
  tehsil: string;
  district: string;
  landmark: string;
  nearbyLocation: string;
  instructions: string;
} {
  const parts = raw
    .split(/[,;\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  let village = '';
  let panchayat = '';
  let tehsil = '';
  let district = '';
  let landmark = '';
  const extra: string[] = [];

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower.includes('panchayat') || lower.includes('gp ')) {
      panchayat = part.replace(/gram panchayat|panchayat/gi, '').trim() || part;
    } else if (lower.includes('tehsil') || lower.includes('taluka') || lower.includes('block')) {
      tehsil = part.replace(/tehsil|taluka|block/gi, '').trim() || part;
    } else if (lower.includes('dist') || lower.includes('district')) {
      district = part.replace(/district|dist\.?/gi, '').trim() || part;
    } else if (
      lower.includes('near') ||
      lower.includes('opp') ||
      lower.includes('behind') ||
      lower.includes('beside') ||
      lower.includes('school') ||
      lower.includes('mandir') ||
      lower.includes('temple') ||
      lower.includes('chowk') ||
      lower.includes('bridge') ||
      lower.includes('tank')
    ) {
      landmark = landmark ? `${landmark}, ${part}` : part;
    } else if (lower.includes('village') || lower.includes('gram') || lower.includes('gaon')) {
      village = part.replace(/village|gram|gaon/gi, '').trim() || part;
    } else if (!village) {
      village = part;
    } else {
      extra.push(part);
    }
  }

  return {
    village: village || parts[0] || '',
    panchayat,
    tehsil,
    district,
    landmark: landmark || extra[0] || '',
    nearbyLocation: panchayat || extra[1] || '',
    instructions: extra.slice(1).join(', '),
  };
}
