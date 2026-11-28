import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { buildFirestoreCopilotSnapshot, firestoreApiFetch } from './firestoreApi';

// Auth token held strictly in JS memory (never stored in localStorage or sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

const EXPRESS_ONLY_PREFIXES = [
  '/api/health',
  '/api/public/',
  '/api/auth/google-status',
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/compute/',
  '/api/tracking/',
];

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const [pathname] = path.split('?');

  if (pathname === '/api/public/pricing' && (!options.method || options.method.toUpperCase() === 'GET')) {
    try {
      const snap = await getDoc(doc(db, 'platform_config', 'pricing'));
      if (snap.exists() && Array.isArray((snap.data() as any).plans)) {
        return {
          plans: (snap.data() as any).plans,
          paymentIntegrationConfigured: false,
          billingNotice: 'Subscription billing gateway is architecturally supported and disabled in this deployment.',
        } as T;
      }
    } catch {
      // Fallback to Express public pricing defaults
    }
  }

  const isExpressOnly = EXPRESS_ONLY_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (auth.currentUser && !isExpressOnly) {
    return firestoreApiFetch<T>(path, options);
  }

  const headers: Record<string, string> = {
    'X-Requested-With': 'RuralFlow',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemoryToken) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let errMsg = 'Something went wrong while communicating with the server. Please try again.';
    if (contentType.includes('application/json')) {
      const data = await res.json().catch(() => null);
      if (data?.error) errMsg = data.error;
    }
    throw new Error(errMsg);
  }

  if (contentType.includes('application/json')) {
    return res.json();
  }
  return (await res.text()) as unknown as T;
}

export function downloadCsvContent(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function streamCopilotQuestion(
  question: string,
  onDelta: (delta: string) => void
): Promise<string> {
  const isFirebase = Boolean(auth.currentUser);
  const endpoint = isFirebase ? '/api/compute/copilot/stream' : '/api/ai/copilot/stream';
  const bodyPayload = isFirebase
    ? { question, snapshot: await buildFirestoreCopilotSnapshot() }
    : { question };

  const headers: Record<string, string> = {
    'X-Requested-With': 'RuralFlow',
    'Content-Type': 'application/json',
  };
  if (!isFirebase && inMemoryToken) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify(bodyPayload),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => null);
    throw new Error(errData?.error || 'Unable to reach RuralFlow Copilot.');
  }

  if (!res.body) {
    const fallback = await apiFetch<{ answer: string }>('/api/ai/copilot', {
      method: 'POST',
      body: JSON.stringify({ question }),
    });
    onDelta(fallback.answer);
    return fallback.answer;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';

    for (const part of parts) {
      const line = part
        .split('\n')
        .find((l) => l.startsWith('data: '));
      if (!line) continue;
      const jsonStr = line.slice(6).trim();
      if (!jsonStr) continue;
      const payload = JSON.parse(jsonStr);
      if (payload.error) {
        throw new Error(payload.error);
      }
      if (payload.delta) {
        fullText += payload.delta;
        onDelta(payload.delta);
      }
    }
  }

  return fullText || 'No response generated.';
}
