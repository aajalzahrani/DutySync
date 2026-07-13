export type EquipmentOcrCandidate = {
  value: string;
  kind: 'serial' | 'model';
  confidence: 'high' | 'medium';
  sourceLine: string;
};

export type EquipmentOcrResult = {
  normalizedText: string;
  serialCandidates: EquipmentOcrCandidate[];
  modelCandidates: EquipmentOcrCandidate[];
};

export function normalizeEquipmentOcrText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[^\S\r\n]+/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

function cleanCandidate(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .trim()
    .replace(/^[^A-Z0-9]+|[^A-Z0-9-]+$/gi, '')
    .toUpperCase();
}

function addCandidate(
  target: EquipmentOcrCandidate[],
  value: string,
  kind: EquipmentOcrCandidate['kind'],
  confidence: EquipmentOcrCandidate['confidence'],
  sourceLine: string,
) {
  const cleaned = cleanCandidate(value);
  if (!cleaned || target.some((candidate) => candidate.value === cleaned)) return;
  target.push({ value: cleaned, kind, confidence, sourceLine });
}

export function parseEquipmentOcrText(value: unknown): EquipmentOcrResult {
  const normalizedText = normalizeEquipmentOcrText(value);
  const serialCandidates: EquipmentOcrCandidate[] = [];
  const modelCandidates: EquipmentOcrCandidate[] = [];

  normalizedText.split('\n').forEach((line) => {
    const serialLabel = line.match(/(?:^|\b)(?:SERIAL(?:\s*(?:NO\.?|NUMBER))?|S\s*\/\s*N|SN)\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{3,24})\b/i);
    if (serialLabel) addCandidate(serialCandidates, serialLabel[1], 'serial', 'high', line);

    const modelLabel = line.match(/(?:^|\b)(?:MODEL(?:\s*(?:NO\.?|NUMBER))?|MOD)\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{2,24})\b/i);
    if (modelLabel) addCandidate(modelCandidates, modelLabel[1], 'model', 'high', line);

    const tokens: string[] = line.toUpperCase().match(/[A-Z0-9]+(?:-[A-Z0-9]+)*/g) ?? [];
    tokens.forEach((token) => {
      if (/^\d{5,14}$/.test(token)) {
        addCandidate(serialCandidates, token, 'serial', 'medium', line);
        return;
      }
      if (
        token.length >= 4
        && token.length <= 20
        && /[A-Z]/.test(token)
        && /\d/.test(token)
        && !/^(?:SERIAL|MODEL|NUMBER|DEVICE)$/.test(token)
      ) {
        addCandidate(modelCandidates, token, 'model', 'medium', line);
      }
    });
  });

  return { normalizedText, serialCandidates, modelCandidates };
}
