let base = '';
export function setApiBase(url: string) { base = url; }

async function request(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(`${base}${input}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  // /api/auth/* returning 401 just means "not signed in": no redirect, or we loop.
  if (res.status === 401 && !/^\/api\/(auth|shop)\//.test(String(input))) {
    // Session expired — go to login.
    window.location.href = '/login';
  }
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const body = await res.json();
      if (body.error) msg = body.error;
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res;
}

export async function getJSON(input: string) {
  const res = await request(input);
  return res.json();
}

export async function postJSON(input: string, body: unknown) {
  const res = await request(input, { method: 'POST', body: JSON.stringify(body) });
  return res.json();
}

export async function putJSON(input: string, body: unknown) {
  const res = await request(input, { method: 'PUT', body: JSON.stringify(body) });
  return res.json();
}

export async function patchJSON(input: string, body: unknown) {
  const res = await request(input, { method: 'PATCH', body: JSON.stringify(body) });
  return res.json();
}

export async function delJSON(input: string) {
  const res = await request(input, { method: 'DELETE' });
  return res.json();
}

export async function sendJSON(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', input: string, body?: unknown) {
  const res = await request(input, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  return res.json();
}
