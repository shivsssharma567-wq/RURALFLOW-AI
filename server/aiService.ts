import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { db } from './db.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function buildBusinessContextSnapshot(businessId: string) {
  const business = db.prepare(`SELECT name, business_type, location, district, state FROM businesses WHERE id = ?`).get(businessId) as any;
  const settings = db.prepare(`SELECT * FROM business_settings WHERE business_id = ?`).get(businessId) as any;

  const orders = db.prepare(`
    SELECT order_code, customer_name, village, panchayat, weight_kg, priority, deadline, status, delay_risk, delay_reasons, is_sample
    FROM orders
    WHERE business_id = ?
    ORDER BY created_at DESC
    LIMIT 60
  `).all(businessId) as any[];

  const drivers = db.prepare(`
    SELECT d.name, d.status, d.completed_deliveries, d.on_time_rate, v.name as vehicle_name, v.capacity_kg
    FROM drivers d
    LEFT JOIN vehicles v ON v.id = d.vehicle_id
    WHERE d.business_id = ?
  `).all(businessId) as any[];

  const vehicles = db.prepare(`
    SELECT name, vehicle_type, capacity_kg, mileage_kmpl, fuel_type, status
    FROM vehicles
    WHERE business_id = ?
  `).all(businessId) as any[];

  const routes = db.prepare(`
    SELECT route_code, name, status, optimization_goal, total_distance_km, estimated_cost_inr, baseline_cost_inr, estimated_savings_inr, utilization_pct, stops_count, created_at
    FROM routes
    WHERE business_id = ?
    ORDER BY created_at DESC
    LIMIT 20
  `).all(businessId) as any[];

  return {
    business,
    settings,
    summaryCounts: {
      totalOrders: orders.length,
      pendingOrders: orders.filter((o) => o.status === 'pending' || o.status === 'confirmed').length,
      inTransitOrders: orders.filter((o) => o.status === 'in_transit' || o.status === 'assigned').length,
      deliveredOrders: orders.filter((o) => o.status === 'delivered').length,
      highDelayRiskOrders: orders.filter((o) => o.delay_risk === 'high' && o.status !== 'delivered').length,
      totalEstimatedSavingsInr: routes.reduce((s, r) => s + (r.estimated_savings_inr || 0), 0),
    },
    orders,
    drivers,
    vehicles,
    routes,
  };
}

const COPILOT_SYSTEM_INSTRUCTION = `You are RuralFlow Copilot, the operational logistics assistant inside RuralFlow AI.
You MUST answer strictly using the user's real business database snapshot provided below.
Do NOT invent fake order codes, drivers, distances, or savings not present in the snapshot.
If the business has zero orders or zero drivers yet, state that honestly and guide them to add orders/drivers or run optimization.
Keep answers concise (under 140 words unless a list is requested), scannable, practical, and written in plain business-friendly English suitable for Indian rural/semi-urban dispatchers. Use INR (₹) for costs and km for distances.`;

function isTransientOrCapacityError(err: any): boolean {
  const msg = String(err?.message || err || '');
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('high demand') ||
    msg.includes('timeout')
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timeout after ${ms}ms`)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function buildCopilotPrompt(snapshot: unknown, question: string): string {
  return `Live Business Database Snapshot (JSON):
${JSON.stringify(snapshot)}

Dispatcher Question:
${question}`;
}

export async function askRuralFlowCopilotWithSnapshot(snapshot: unknown, question: string): Promise<string> {
  const ai = getAiClient();
  const prompt = buildCopilotPrompt(snapshot, question);

  try {
    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction: COPILOT_SYSTEM_INSTRUCTION,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
      16000,
      'gemini-4-hydrogen'
    );
    return response.text || 'No response generated.';
  } catch (err: any) {
    if (!isTransientOrCapacityError(err)) {
      throw err;
    }
    const fallbackResponse = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: prompt,
        config: {
          systemInstruction: COPILOT_SYSTEM_INSTRUCTION,
        },
      }),
      15000,
      'gemini-3.1-flash-lite'
    );
    return fallbackResponse.text || 'No response generated.';
  }
}

export async function streamRuralFlowCopilotWithSnapshot(
  snapshot: unknown,
  question: string,
  onChunk: (delta: string) => void
): Promise<string> {
  const ai = getAiClient();
  const prompt = buildCopilotPrompt(snapshot, question);

  let emittedAny = false;
  try {
    const stream = await withTimeout(
      ai.models.generateContentStream({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction: COPILOT_SYSTEM_INSTRUCTION,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
      16000,
      'gemini-4-hydrogen stream connect'
    );

    let fullText = '';
    const iterator = stream[Symbol.asyncIterator]();
    let isFirst = true;

    while (true) {
      const nextPromise = iterator.next();
      const step = isFirst ? await withTimeout(nextPromise, 16000, 'gemini-4-hydrogen first chunk') : await nextPromise;
      isFirst = false;
      if (step.done) break;
      const delta = step.value?.text || '';
      if (delta) {
        emittedAny = true;
        fullText += delta;
        onChunk(delta);
      }
    }
    return fullText || 'No response generated.';
  } catch (err: any) {
    if (emittedAny || !isTransientOrCapacityError(err)) {
      throw err;
    }
    const fallbackText = await askRuralFlowCopilotWithSnapshot(snapshot, question);
    onChunk(fallbackText);
    return fallbackText;
  }
}

export async function askRuralFlowCopilot(businessId: string, question: string): Promise<string> {
  const snapshot = buildBusinessContextSnapshot(businessId);
  return askRuralFlowCopilotWithSnapshot(snapshot, question);
}

export async function streamRuralFlowCopilot(
  businessId: string,
  question: string,
  onChunk: (delta: string) => void
): Promise<string> {
  const snapshot = buildBusinessContextSnapshot(businessId);
  return streamRuralFlowCopilotWithSnapshot(snapshot, question, onChunk);
}

export async function structureRuralAddressWithAI(rawAddress: string): Promise<{
  village: string;
  panchayat: string;
  tehsil: string;
  district: string;
  landmark: string;
  nearbyLocation: string;
  instructions: string;
}> {
  const ai = getAiClient();

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Extract structured rural Indian address components from this unstructured address text: "${rawAddress}"`,
    config: {
      systemInstruction:
        'You convert unstructured Indian rural and semi-urban delivery descriptions into clean structured fields for village delivery drivers.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          village: { type: Type.STRING, description: 'Village or town name' },
          panchayat: { type: Type.STRING, description: 'Gram Panchayat name if mentioned' },
          tehsil: { type: Type.STRING, description: 'Tehsil, taluka, or block name if mentioned' },
          district: { type: Type.STRING, description: 'District name if mentioned' },
          landmark: { type: Type.STRING, description: 'Primary landmark such as school, temple, bridge, chowk' },
          nearbyLocation: { type: Type.STRING, description: 'Secondary recognizable nearby location' },
          instructions: { type: Type.STRING, description: 'Driver arrival or contact instructions' },
        },
        required: ['village', 'panchayat', 'tehsil', 'district', 'landmark', 'nearbyLocation', 'instructions'],
      },
    },
  });

  const jsonStr = (response.text ?? '{}').trim();
  return JSON.parse(jsonStr);
}

export interface MapsGroundingPlace {
  title: string;
  uri: string;
  reviewSnippets?: string[];
}

export async function getLiveTrackingMapsContext(params: {
  locationLabel: string;
  village?: string;
  district?: string;
  lat?: number;
  lng?: number;
}): Promise<{ summary: string; places: MapsGroundingPlace[] }> {
  const ai = getAiClient();
  const area = [params.locationLabel, params.village, params.district].filter(Boolean).join(', ');
  const hasCoords = typeof params.lat === 'number' && Number.isFinite(params.lat) && typeof params.lng === 'number' && Number.isFinite(params.lng);

  const config: Record<string, any> = {
    tools: [{ googleMaps: {} }],
  };
  if (hasCoords) {
    config.toolConfig = {
      retrievalConfig: {
        latLng: {
          latitude: params.lat,
          longitude: params.lng,
        },
      },
    };
  }

  const prompt = `Provide a concise, practical delivery tracking & landmark context for rural dispatch drivers heading to ${area || 'this delivery location'} in India. Identify nearby major road junctions, markets, fuel stations, or recognizable landmarks that help confirm the drop-off zone.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config,
  });

  const chunks = (response.candidates?.[0]?.groundingMetadata as any)?.groundingChunks || [];
  const places: MapsGroundingPlace[] = [];
  const seen = new Set<string>();

  for (const chunk of chunks) {
    const maps = chunk?.maps;
    if (maps?.uri && !seen.has(maps.uri)) {
      seen.add(maps.uri);
      const snippets = Array.isArray(maps.placeAnswerSources?.reviewSnippets)
        ? maps.placeAnswerSources.reviewSnippets
            .map((s: any) => (typeof s === 'string' ? s : s?.content || s?.text || ''))
            .filter(Boolean)
            .slice(0, 2)
        : undefined;
      places.push({
        title: maps.title || 'View on Google Maps',
        uri: maps.uri,
        reviewSnippets: snippets && snippets.length > 0 ? snippets : undefined,
      });
    }
  }

  return {
    summary: response.text || 'Maps context retrieved.',
    places,
  };
}

export interface SearchGroundingSource {
  title: string;
  uri: string;
}

export async function getLiveTrackingSearchAdvisory(params: {
  village?: string;
  district?: string;
  state?: string;
  routeName?: string;
}): Promise<{ summary: string; sources: SearchGroundingSource[] }> {
  const ai = getAiClient();
  const area = [params.village, params.district, params.state, 'India'].filter(Boolean).join(', ');

  const prompt = `Check current weather, road conditions, traffic disruptions, or local market-day/delivery advisories around ${area}${params.routeName ? ` (Route: ${params.routeName})` : ''}. Keep it concise in 3-4 practical bullet points for a delivery dispatcher tracking an active shipment.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
    },
  });

  const chunks = (response.candidates?.[0]?.groundingMetadata as any)?.groundingChunks || [];
  const sources: SearchGroundingSource[] = [];
  const seen = new Set<string>();

  for (const chunk of chunks) {
    const web = chunk?.web;
    if (web?.uri && !seen.has(web.uri)) {
      seen.add(web.uri);
      sources.push({
        title: web.title || web.uri,
        uri: web.uri,
      });
    }
  }

  return {
    summary: response.text || 'No active advisories found.',
    sources,
  };
}

