export type EquipmentIdentifierSource =
  | 'official_asset_tag'
  | 'property_number'
  | 'serial_number'
  | 'serial_fallback'
  | 'partial'
  | 'missing';

export type EquipmentIdentity = {
  assetTag?: unknown;
  officialAssetTag?: unknown;
  propertyNumber?: unknown;
  serialNumber?: unknown;
  assetTagSource?: unknown;
};

export type EquipmentIdentifierMatch<T> = {
  device: T;
  source: EquipmentIdentifierSource;
  exact: boolean;
};

export function normalizeEquipmentIdentifier(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function getOfficialAssetTag(device?: EquipmentIdentity | null): string {
  if (!device) return '';
  const explicit = normalizeEquipmentIdentifier(device.officialAssetTag);
  if (explicit) return explicit;
  if (device.assetTagSource === 'serial_fallback') return '';
  return normalizeEquipmentIdentifier(device.assetTag);
}

export function getEffectiveAssetTag(device?: EquipmentIdentity | null): string {
  return getOfficialAssetTag(device) || normalizeEquipmentIdentifier(device?.serialNumber);
}

export function getAssetTagSource(device?: EquipmentIdentity | null): 'official_asset_tag' | 'serial_fallback' | 'missing' {
  if (getOfficialAssetTag(device)) return 'official_asset_tag';
  if (normalizeEquipmentIdentifier(device?.serialNumber)) return 'serial_fallback';
  return 'missing';
}

function exactMatchSource(device: EquipmentIdentity, identifier: string): EquipmentIdentifierSource | null {
  if (getOfficialAssetTag(device) === identifier) return 'official_asset_tag';
  if (normalizeEquipmentIdentifier(device.propertyNumber) === identifier) return 'property_number';
  if (normalizeEquipmentIdentifier(device.serialNumber) === identifier) {
    return getOfficialAssetTag(device) ? 'serial_number' : 'serial_fallback';
  }
  return null;
}

export function findEquipmentByUniversalIdentifier<T extends EquipmentIdentity>(
  devices: readonly T[],
  identifier: unknown,
  options: { allowPartial?: boolean } = {},
): EquipmentIdentifierMatch<T>[] {
  const normalized = normalizeEquipmentIdentifier(identifier);
  if (!normalized) return [];

  const exact = devices.flatMap((device) => {
    const source = exactMatchSource(device, normalized);
    return source ? [{ device, source, exact: true } as EquipmentIdentifierMatch<T>] : [];
  });
  if (exact.length || !options.allowPartial) {
    const rank: Record<EquipmentIdentifierSource, number> = {
      official_asset_tag: 0,
      property_number: 1,
      serial_number: 2,
      serial_fallback: 3,
      partial: 4,
      missing: 5,
    };
    return exact.sort((left, right) => rank[left.source] - rank[right.source]);
  }

  return devices.flatMap((device) => {
    const values = [
      getOfficialAssetTag(device),
      normalizeEquipmentIdentifier(device.propertyNumber),
      normalizeEquipmentIdentifier(device.serialNumber),
    ].filter(Boolean);
    return values.some((value) => value.includes(normalized))
      ? [{ device, source: 'partial', exact: false } as EquipmentIdentifierMatch<T>]
      : [];
  });
}
