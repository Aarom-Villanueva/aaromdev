/** Límite simple en memoria por IP. En serverless se reinicia con cada instancia:
 * frena el abuso básico, no un ataque dedicado. */
export function createRateLimiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return function limited(key: string): boolean {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs);
    const blocked = recent.length >= max;
    if (!blocked) recent.push(now);
    hits.set(key, recent);
    if (hits.size > 1000) {
      hits.forEach((times, id) => {
        if (times.every((time) => now - time >= windowMs)) hits.delete(id);
      });
    }
    return blocked;
  };
}

export function clientIp(request: Request): string {
  return (
    request.headers.get('x-nf-client-connection-ip') ||
    request.headers.get('x-real-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'desconocida'
  );
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return host === request.headers.get('host') || host === 'aaromvillanueva.dev' || host === 'www.aaromvillanueva.dev';
  } catch {
    return false;
  }
}
