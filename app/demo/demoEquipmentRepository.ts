import {
  findEquipmentByUniversalIdentifier,
  normalizeEquipmentIdentifier,
} from '../equipmentIdentifierUtils';
import type {
  RespiratoryDevice,
  RespiratoryLookupItem,
  RespiratoryReadinessRow,
} from '../respiratoryEquipmentService';
import type {
  DemoEquipmentDevice,
  DemoEquipmentLog,
  DemoState,
} from './demoRepository';

const statuses: RespiratoryLookupItem[] = [
  { id: 'available', label: 'Available', active: true, sortOrder: 10, targetType: 'store' },
  { id: 'in-use', label: 'In Use', active: true, sortOrder: 20, targetType: 'location' },
  { id: 'in-cleaning', label: 'In Cleaning', active: true, sortOrder: 30, targetType: 'soiledRoom' },
  { id: 'maintenance', label: 'Maintenance', active: true, sortOrder: 40, targetType: 'store' },
  { id: 'missing', label: 'Missing', active: true, sortOrder: 50, targetType: 'none' },
];

export function getDemoEquipmentLookups() {
  return {
    deviceTypes: [
      { id: 'ventilator', label: 'Ventilator', active: true, sortOrder: 10 },
      { id: 'bipap', label: 'BiPAP', active: true, sortOrder: 20 },
      { id: 'hfnc', label: 'High Flow Device', active: true, sortOrder: 30 },
    ],
    statuses,
    locations: [
      { id: 'demo-location-01', label: 'Demo ICU Bed 01', active: true, sortOrder: 10, hospitalUnit: 'Demo ICU' },
      { id: 'demo-location-02', label: 'Demo Ward Bed 02', active: true, sortOrder: 20, hospitalUnit: 'Demo Ward' },
    ],
    soiledRooms: [
      { id: 'demo-soiled-01', label: 'Demo Soiled Room', active: true, sortOrder: 10 },
    ],
    stores: [
      { id: 'demo-store-01', label: 'Demo Equipment Store', active: true, sortOrder: 10 },
      { id: 'demo-store-02', label: 'Demo Maintenance Store', active: true, sortOrder: 20 },
    ],
  } satisfies Record<string, RespiratoryLookupItem[]>;
}

export function findDemoEquipment(state: DemoState, identifier: string) {
  return findEquipmentByUniversalIdentifier(
    state.equipmentDevices as RespiratoryDevice[],
    identifier,
  );
}

export function searchDemoEquipment(state: DemoState, input: string, limit = 25) {
  const terms = String(input || '').normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = (state.equipmentDevices as RespiratoryDevice[]).filter((device) => {
    if (!terms.length) return true;
    const haystack = [
      device.documentId,
      device.assetTag,
      device.propertyNumber,
      device.serialNumber,
      device.deviceTypeName,
      device.statusName,
      device.locationName,
      device.storeName,
      device.soiledRoomName,
      device.model,
      device.manufacturer,
    ].join(' ').normalize('NFKC').toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
  return rows.slice(0, limit);
}

export function getDemoEquipmentLogs(state: DemoState, documentId: string, limit = 15) {
  return state.equipmentLogs
    .filter((item) => item.documentId === documentId)
    .slice(0, limit) as DemoEquipmentLog[];
}

export function getDemoEquipmentReadiness(state: DemoState): RespiratoryReadinessRow[] {
  const byType = new Map<string, RespiratoryReadinessRow>();
  state.equipmentDevices.forEach((device) => {
    const row = byType.get(device.deviceTypeId) || {
      deviceTypeId: device.deviceTypeId,
      deviceTypeName: device.deviceTypeName,
      total: 0,
      available: 0,
      inUse: 0,
      soiledCleaning: 0,
      maintenance: 0,
      missing: 0,
    };
    row.total += 1;
    if (device.statusId === 'available') row.available += 1;
    if (device.statusId === 'in-use') row.inUse += 1;
    if (['in-cleaning', 'in-soiled-room'].includes(device.statusId)) row.soiledCleaning += 1;
    if (device.statusId === 'maintenance') row.maintenance += 1;
    if (device.statusId === 'missing') row.missing += 1;
    byType.set(device.deviceTypeId, row);
  });
  return Array.from(byType.values()).sort((left, right) => left.deviceTypeName.localeCompare(right.deviceTypeName));
}

export function getDemoReadinessDevices(
  state: DemoState,
  deviceTypeId: string,
  group: 'available' | 'in-use' | 'soiled-cleaning' | 'maintenance' | 'missing',
  limit = 25,
) {
  const matchesGroup = (device: DemoEquipmentDevice) => {
    if (group === 'soiled-cleaning') return ['in-cleaning', 'in-soiled-room'].includes(device.statusId);
    return device.statusId === group;
  };
  return state.equipmentDevices
    .filter((device) => device.deviceTypeId === deviceTypeId && matchesGroup(device))
    .slice(0, limit) as RespiratoryDevice[];
}

export function normalizeDemoEquipmentIdentifier(value: unknown) {
  return normalizeEquipmentIdentifier(value);
}
