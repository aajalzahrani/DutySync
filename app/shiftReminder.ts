import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { RosterItem } from './useRoster';

export type ShiftReminderPreference = {
  enabled: boolean;
  leadMinutes: number;
};

export type ShiftReminderResult = {
  status: 'disabled' | 'scheduled' | 'saved' | 'denied' | 'skipped';
  scheduledCount?: number;
  message: string;
};

export const SHIFT_REMINDER_OPTIONS = [
  { label: '2 hours before', minutes: 120 },
  { label: '1 hour before', minutes: 60 },
  { label: '30 min before', minutes: 30 },
  { label: 'At shift start', minutes: 0 },
];

const SHIFT_REMINDER_TEMPORARILY_DISABLED = true;
const DEFAULT_PREF: ShiftReminderPreference = { enabled: false, leadMinutes: 120 };
const REMINDER_DATA_TYPE = 'dutysyncShiftReminder';
const SHIFT_REMINDER_CHANNEL_ID = 'shift-reminders';
const MAX_REMINDER_DAYS = 14;

function reminderPrefKey(employeeId: string) {
  return `dutysync:shiftReminder:v1:${normalizeEmployeeId(employeeId) || 'current'}`;
}

function reminderSignatureKey(employeeId: string) {
  return `dutysync:shiftReminderSignature:v1:${normalizeEmployeeId(employeeId) || 'current'}`;
}

export async function loadShiftReminderPreference(employeeId: string): Promise<ShiftReminderPreference> {
  if (SHIFT_REMINDER_TEMPORARILY_DISABLED) {
    await cancelShiftReminderNotifications(employeeId);
    return DEFAULT_PREF;
  }
  try {
    const raw = await AsyncStorage.getItem(reminderPrefKey(employeeId));
    if (!raw) return DEFAULT_PREF;
    const parsed = JSON.parse(raw);
    return {
      enabled: parsed?.enabled === true,
      leadMinutes: normalizeLeadMinutes(parsed?.leadMinutes),
    };
  } catch (error) {
    console.log('Shift Reminder preference load error:', error);
    return DEFAULT_PREF;
  }
}

export async function saveShiftReminderPreference(employeeId: string, preference: ShiftReminderPreference) {
  const next = SHIFT_REMINDER_TEMPORARILY_DISABLED
    ? DEFAULT_PREF
    : {
      enabled: preference.enabled === true,
      leadMinutes: normalizeLeadMinutes(preference.leadMinutes),
    };
  await AsyncStorage.setItem(reminderPrefKey(employeeId), JSON.stringify(next));
  if (SHIFT_REMINDER_TEMPORARILY_DISABLED) await cancelShiftReminderNotifications(employeeId);
  return next;
}

export async function updateShiftReminderPreference(employeeId: string, preference: ShiftReminderPreference): Promise<ShiftReminderResult> {
  if (SHIFT_REMINDER_TEMPORARILY_DISABLED) {
    await saveShiftReminderPreference(employeeId, DEFAULT_PREF);
    return { status: 'disabled', message: 'Shift Reminder is temporarily off.' };
  }
  const next = await saveShiftReminderPreference(employeeId, preference);
  if (!next.enabled) {
    await cancelShiftReminderNotifications(employeeId);
    return { status: 'disabled', message: 'Shift Reminder is off.' };
  }

  const permission = await ensureLocalNotificationPermission();
  if (!permission) {
    return { status: 'denied', message: 'Notification permission is off for this device.' };
  }

  const cachedItems = await loadCachedRosterItems(employeeId);
  if (!cachedItems.length) {
    return { status: 'saved', message: 'Shift Reminder is on. It will update when your Schedule refreshes.' };
  }

  return scheduleShiftRemindersFromItems(employeeId, cachedItems, next);
}

export async function reconcileShiftReminderFromSchedule(employeeId: string, items: RosterItem[]): Promise<ShiftReminderResult> {
  if (SHIFT_REMINDER_TEMPORARILY_DISABLED) {
    await cancelShiftReminderNotifications(employeeId);
    return { status: 'disabled', message: 'Shift Reminder is temporarily off.' };
  }
  const preference = await loadShiftReminderPreference(employeeId);
  if (!preference.enabled) {
    await cancelShiftReminderNotifications(employeeId);
    return { status: 'disabled', message: 'Shift Reminder is off.' };
  }

  const permission = await ensureLocalNotificationPermission();
  if (!permission) {
    return { status: 'denied', message: 'Notification permission is off for this device.' };
  }

  return scheduleShiftRemindersFromItems(employeeId, items, preference);
}

async function scheduleShiftRemindersFromItems(employeeId: string, items: RosterItem[], preference: ShiftReminderPreference): Promise<ShiftReminderResult> {
  if (Platform.OS === 'web') {
    return { status: 'skipped', message: 'Shift Reminder is available on mobile devices.' };
  }

  await ensureAndroidReminderChannel();

  const reminders = buildUpcomingReminderItems(items, preference.leadMinutes);
  const signature = reminders.map((item) => `${item.date}|${item.shift}|${item.code}|${item.startAt.getTime()}|${item.triggerAt.getTime()}`).join(';');
  const signatureKey = reminderSignatureKey(employeeId);
  const previousSignature = await AsyncStorage.getItem(signatureKey);

  if (signature && signature === previousSignature) {
    return { status: 'skipped', scheduledCount: reminders.length, message: 'Shift Reminder is already up to date.' };
  }

  await cancelShiftReminderNotifications(employeeId);

  for (const item of reminders) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Upcoming shift',
        body: `${item.code} ${item.label} starts at ${item.timeText} on ${formatShortDate(item.date)}.`,
        sound: 'default',
        data: {
          type: REMINDER_DATA_TYPE,
          employeeId,
          date: item.date,
          shift: item.shift,
          code: item.code,
        },
      },
      trigger: buildShiftReminderTrigger(item.triggerAt),
    });
  }

  await AsyncStorage.setItem(signatureKey, signature);
  return {
    status: 'scheduled',
    scheduledCount: reminders.length,
    message: reminders.length ? `${reminders.length} Shift Reminder notification${reminders.length === 1 ? '' : 's'} scheduled.` : 'No upcoming working shifts found.',
  };
}

async function cancelShiftReminderNotifications(employeeId: string) {
  if (Platform.OS === 'web') return;
  try {
    const normalizedId = normalizeEmployeeId(employeeId);
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((item) => {
          const data: any = item?.content?.data || {};
          return data?.type === REMINDER_DATA_TYPE && (!normalizedId || normalizeEmployeeId(data?.employeeId) === normalizedId);
        })
        .map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)),
    );
    await AsyncStorage.removeItem(reminderSignatureKey(employeeId));
  } catch (error) {
    console.log('Shift Reminder cancel error:', error);
  }
}

async function ensureLocalNotificationPermission() {
  if (Platform.OS === 'web') return false;
  const existing = await Notifications.getPermissionsAsync();
  if (existing.granted || existing.status === 'granted') return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted || requested.status === 'granted';
}

async function ensureAndroidReminderChannel() {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(SHIFT_REMINDER_CHANNEL_ID, {
      name: 'Shift Reminder',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'default',
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#F37466',
    });
  } catch (error) {
    console.log('Shift Reminder channel error:', error);
  }
}

function buildShiftReminderTrigger(date: Date) {
  if (Platform.OS === 'android') {
    return {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date,
      channelId: SHIFT_REMINDER_CHANNEL_ID,
    } as any;
  }
  return date as any;
}

async function loadCachedRosterItems(employeeId: string): Promise<RosterItem[]> {
  try {
    const normalizedId = normalizeEmployeeId(employeeId);
    if (!normalizedId) return [];
    const keys = await AsyncStorage.getAllKeys();
    const rosterKeys = keys.filter((key) => key.startsWith(`dutysync:roster:v3:${normalizedId}:`)).sort();
    if (!rosterKeys.length) return [];
    const latestKey = rosterKeys[rosterKeys.length - 1];
    const raw = await AsyncStorage.getItem(latestKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.log('Shift Reminder cached Schedule load error:', error);
    return [];
  }
}

function buildUpcomingReminderItems(items: RosterItem[], leadMinutes: number) {
  const now = new Date();
  const today = startOfLocalDay(now);
  const latest = addDays(today, MAX_REMINDER_DAYS);
  const seen = new Set<string>();

  return (items || [])
    .filter((item) => isReminderWorkShift(item))
    .map((item) => {
      const startAt = buildShiftStartDate(item);
      const triggerAt = new Date(startAt.getTime() - leadMinutes * 60000);
      const shift = getReminderShift(item);
      return {
        date: item.date,
        shift,
        code: String(item.shiftCode || '').trim() || 'Shift',
        label: String(item.shiftLabel || 'Scheduled shift').trim(),
        timeText: formatTime(startAt),
        startAt,
        triggerAt,
      };
    })
    .filter((item) => item.startAt >= today && item.startAt < latest && item.triggerAt > now)
    .filter((item) => {
      const key = `${item.date}|${item.shift}|${item.code}|${item.startAt.getTime()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    .slice(0, MAX_REMINDER_DAYS);
}

function isReminderWorkShift(item: RosterItem) {
  const code = normalizeCode(item?.shiftCode);
  const label = String(item?.shiftLabel || '').toLowerCase();
  const isSupport = code === 'OT' || code === 'TO' || label.includes('overtime') || label.includes('time owing');
  const type = String(item?.shiftType || '').toUpperCase();
  if (!code && !isSupport) return false;
  if (['OFF', 'O'].includes(code)) return false;
  if (!isSupport && NON_WORK_CODES.has(code)) return false;
  return ['DAY_SHIFT', 'NIGHT_SHIFT', 'ADMIN_DAY', 'SHORT_DAY', 'SUPERVISOR_DAY', 'SUPERVISOR_NIGHT'].includes(type);
}

function buildShiftStartDate(item: RosterItem) {
  const [year, month, day] = String(item?.date || '').split('-').map(Number);
  const [hour, minute] = String(item?.startTime || fallbackStartTime(item)).split(':').map(Number);
  return new Date(year || 1970, (month || 1) - 1, day || 1, hour || 0, minute || 0, 0, 0);
}

function fallbackStartTime(item: RosterItem) {
  return getReminderShift(item) === 'Night' ? '19:00' : '07:00';
}

function getReminderShift(item: RosterItem): 'Day' | 'Night' {
  const type = String(item?.shiftType || '').toUpperCase();
  const code = normalizeCode(item?.shiftCode);
  if (type.includes('NIGHT') || code.startsWith('N')) return 'Night';
  return 'Day';
}

function normalizeLeadMinutes(value: any) {
  const next = Number(value);
  return SHIFT_REMINDER_OPTIONS.some((item) => item.minutes === next) ? next : DEFAULT_PREF.leadMinutes;
}

function normalizeEmployeeId(value: any) {
  return String(value || '').replace(/[^\d]/g, '').replace(/^0+/, '').trim();
}

function normalizeCode(value: any) {
  return String(value || '').replace(/\s+/g, '').trim().toUpperCase();
}

function startOfLocalDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function formatTime(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function formatShortDate(date: string) {
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

const NON_WORK_CODES = new Set([
  'R',
  'EL',
  'V',
  'EF',
  'EA',
  'HL',
  'ND',
  'FD',
  'RD',
  'PB9',
  'PB12',
  'SL',
  'OR',
  'PL',
  'BL',
  'STL',
  'EXL',
  'UL',
  'DL',
  'ML',
  'PTL',
  'MTL',
  'MTEL',
  'ACL',
  'MX',
  'GSO',
  'BLS',
  'NRP',
  'ACLS',
  'PALS',
]);
