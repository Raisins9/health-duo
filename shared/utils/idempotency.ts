let seq = 0;

export function generateId(prefix: string = 'id'): string {
  seq = (seq + 1) % 100000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}_${rand}`;
}

export function computeSimpleHash(input: string): string {
  // Deterministic FNV-1a 64-bit style hex hash suitable for both browser and Node without crypto dependency
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}

export function buildIdempotencyKey(params: {
  ownerId: string;
  metricType: string;
  localDate: string;
  value: unknown;
  entryMode: string;
  clientNonce?: string;
}): string {
  const valueStr =
    typeof params.value === 'object' ? JSON.stringify(params.value) : String(params.value);
  const raw = [
    params.ownerId,
    params.metricType,
    params.localDate,
    params.entryMode,
    valueStr,
    params.clientNonce ?? '',
  ].join('|');
  return `idem_${computeSimpleHash(raw)}`;
}

export function buildImageFingerprint(rawContent: string, imageType: string, localDate?: string): string {
  const normalized = rawContent.replace(/\s+/g, ' ').trim().toLowerCase();
  return `img_${computeSimpleHash(`${imageType}|${localDate ?? ''}|${normalized}`)}`;
}
