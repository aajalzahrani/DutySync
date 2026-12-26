// Generated from app/coverageSettings.ts; source SHA256 f5e15f714d28c236e81fa46b1dd99257b76f83f6be58cfb6533225c7ce1b5adb
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_IDEAL_HOURS = exports.CLINIC_AREA_ORDER = exports.GC_AREA_ORDER = exports.CC_AREA_ORDER = void 0;
exports.defaultCoverageSettings = defaultCoverageSettings;
exports.normalizeCoverageSettings = normalizeCoverageSettings;
exports.coverageSettingsToFirestore = coverageSettingsToFirestore;
exports.coverageSettingsToLegacyLoadStats = coverageSettingsToLegacyLoadStats;
exports.getCoverageMinimumTotal = getCoverageMinimumTotal;
exports.getAreaMinimum = getAreaMinimum;
exports.getAreaIdealHours = getAreaIdealHours;
exports.getClinicIdealCount = getClinicIdealCount;
exports.getEducationIdealCount = getEducationIdealCount;
exports.computeNeedByHours = computeNeedByHours;
exports.computeFinalNeed = computeFinalNeed;
exports.safeNumber = safeNumber;
exports.CC_AREA_ORDER = ['GICU', 'NCCU', 'CVICU', 'CCU', 'PCVICU', 'Old PICU', 'New PICU', 'NICU', 'ICU D'];
exports.GC_AREA_ORDER = ['MH', 'CH', 'WSH', 'RH', 'Adult CCRT', 'Peds CCRT'];
exports.CLINIC_AREA_ORDER = ['pft', 'pr', 'bronchoscopy', 'ambulatory'];
exports.DEFAULT_IDEAL_HOURS = 17;
const DEFAULT_CC_AREAS = {
    GICU: { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 5, minNight: 5 },
    NCCU: { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
    CVICU: { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 1, minNight: 1 },
    CCU: { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 1, minNight: 1 },
    PCVICU: { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 2, minNight: 2 },
    'Old PICU': { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 2, minNight: 2 },
    'New PICU': { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 2, minNight: 2 },
    NICU: { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 3, minNight: 3 },
    'ICU D': { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 1, minNight: 1 },
};
const DEFAULT_GC_AREAS = {
    MH: { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
    CH: { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
    WSH: { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
    RH: { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
    'Adult CCRT': { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
    'Peds CCRT': { idealHours: exports.DEFAULT_IDEAL_HOURS, minDay: 0, minNight: 0 },
};
const DEFAULT_ER_AREA = {
    idealHours: exports.DEFAULT_IDEAL_HOURS,
    minDay: 2,
    minNight: 2,
};
const DEFAULT_CCTT_BRONCH_AREA = {
    idealHours: exports.DEFAULT_IDEAL_HOURS,
    minDay: 0,
    minNight: 0,
};
const DEFAULT_CLINICS = {
    pft: { idealCount: 4 },
    pr: { idealCount: 1 },
    bronchoscopy: { idealCount: 1 },
    ambulatory: { idealCount: 1 },
};
function defaultCoverageSettings() {
    const base = {
        version: 2,
        ccAreas: cloneAreaMap(DEFAULT_CC_AREAS),
        gcAreas: cloneAreaMap(DEFAULT_GC_AREAS),
        erArea: { ...DEFAULT_ER_AREA },
        ccttBronchArea: { ...DEFAULT_CCTT_BRONCH_AREA },
        clinics: cloneClinicMap(DEFAULT_CLINICS),
        education: { educator9DIdealCount: 1 },
        ccIdealCount: 19,
        gcIdealCount: 14,
        erIdealCount: 3,
        activePftClinicIdealCount: 4,
        activePrClinicIdealCount: 1,
        activeBronchoscopyClinicIdealCount: 1,
        activeAmbulatoryClinicIdealCount: 1,
        educator9DIdealCount: 1,
    };
    return applyLegacyMirror(base);
}
function normalizeCoverageSettings(raw, legacyLoadStatsRaw) {
    const defaults = defaultCoverageSettings();
    const normalized = {
        ...defaults,
        version: Number(raw?.version || defaults.version),
        ccAreas: normalizeAreaMap(raw?.ccAreas, defaults.ccAreas, legacyLoadStatsRaw?.cc),
        gcAreas: normalizeAreaMap(raw?.gcAreas, defaults.gcAreas, legacyLoadStatsRaw?.gc),
        erArea: normalizeArea(raw?.erArea, defaults.erArea),
        ccttBronchArea: normalizeArea(raw?.ccttBronchArea, defaults.ccttBronchArea),
        clinics: normalizeClinicMap(raw?.clinics, defaults.clinics, raw),
        education: {
            educator9DIdealCount: safeNumber(raw?.education?.educator9DIdealCount, safeNumber(raw?.educator9DIdealCount, defaults.education.educator9DIdealCount)),
        },
        ccIdealCount: safeNumber(raw?.ccIdealCount, defaults.ccIdealCount),
        gcIdealCount: safeNumber(raw?.gcIdealCount, defaults.gcIdealCount),
        erIdealCount: safeNumber(raw?.erIdealCount, defaults.erIdealCount),
        activePftClinicIdealCount: safeNumber(raw?.activePftClinicIdealCount, defaults.activePftClinicIdealCount),
        activePrClinicIdealCount: safeNumber(raw?.activePrClinicIdealCount, defaults.activePrClinicIdealCount),
        activeBronchoscopyClinicIdealCount: safeNumber(raw?.activeBronchoscopyClinicIdealCount, defaults.activeBronchoscopyClinicIdealCount),
        activeAmbulatoryClinicIdealCount: safeNumber(raw?.activeAmbulatoryClinicIdealCount, defaults.activeAmbulatoryClinicIdealCount),
        educator9DIdealCount: safeNumber(raw?.educator9DIdealCount, defaults.educator9DIdealCount),
    };
    return applyLegacyMirror(normalized, raw);
}
function coverageSettingsToFirestore(settings) {
    const normalized = applyLegacyMirror(settings);
    return {
        version: 2,
        ccAreas: normalized.ccAreas,
        gcAreas: normalized.gcAreas,
        erArea: normalized.erArea,
        ccttBronchArea: normalized.ccttBronchArea,
        clinics: normalized.clinics,
        education: normalized.education,
        ccIdealCount: normalized.ccIdealCount,
        gcIdealCount: normalized.gcIdealCount,
        erIdealCount: normalized.erIdealCount,
        activePftClinicIdealCount: normalized.activePftClinicIdealCount,
        activePrClinicIdealCount: normalized.activePrClinicIdealCount,
        activeBronchoscopyClinicIdealCount: normalized.activeBronchoscopyClinicIdealCount,
        activeAmbulatoryClinicIdealCount: normalized.activeAmbulatoryClinicIdealCount,
        educator9DIdealCount: normalized.educator9DIdealCount,
    };
}
function coverageSettingsToLegacyLoadStats(settings) {
    return {
        cc: Object.fromEntries(exports.CC_AREA_ORDER.map((area) => [area, settings.ccAreas[area]?.idealHours ?? exports.DEFAULT_IDEAL_HOURS])),
        gc: Object.fromEntries(exports.GC_AREA_ORDER.map((area) => [area, settings.gcAreas[area]?.idealHours ?? exports.DEFAULT_IDEAL_HOURS])),
        er: { ER: settings.erArea?.idealHours ?? exports.DEFAULT_IDEAL_HOURS },
    };
}
function getCoverageMinimumTotal(settings, group, shift) {
    if (group === 'er') {
        const minValue = shift === 'day' ? safeNumber(settings?.erArea?.minDay) : safeNumber(settings?.erArea?.minNight);
        return minValue > 0 ? minValue : safeNumber(settings?.erIdealCount, 3);
    }
    const source = group === 'cc' ? settings.ccAreas : settings.gcAreas;
    const sum = Object.values(source || {}).reduce((total, item) => total + (shift === 'day' ? safeNumber(item?.minDay) : safeNumber(item?.minNight)), 0);
    if (sum > 0)
        return sum;
    return safeNumber(group === 'cc' ? settings?.ccIdealCount : settings?.gcIdealCount, group === 'cc' ? 19 : 14);
}
function getAreaMinimum(settings, group, area, shift) {
    if (group === 'er') {
        return shift === 'day' ? safeNumber(settings?.erArea?.minDay) : safeNumber(settings?.erArea?.minNight);
    }
    const item = group === 'cc' ? settings?.ccAreas?.[area] : settings?.gcAreas?.[area];
    return shift === 'day' ? safeNumber(item?.minDay) : safeNumber(item?.minNight);
}
function getAreaIdealHours(settings, group, area) {
    if (group === 'er')
        return safeNumber(settings?.erArea?.idealHours, exports.DEFAULT_IDEAL_HOURS);
    const item = group === 'cc' ? settings?.ccAreas?.[area] : settings?.gcAreas?.[area];
    return safeNumber(item?.idealHours, exports.DEFAULT_IDEAL_HOURS);
}
function getClinicIdealCount(settings, key) {
    return safeNumber(settings?.clinics?.[key]?.idealCount, safeNumber(settings?.[clinicLegacyKey(key)], DEFAULT_CLINICS[key]?.idealCount || 0));
}
function getEducationIdealCount(settings) {
    return safeNumber(settings?.education?.educator9DIdealCount, safeNumber(settings?.educator9DIdealCount, 1));
}
function computeNeedByHours(totalHours, idealHours) {
    const hours = safeNumber(totalHours);
    const ideal = safeNumber(idealHours);
    if (ideal <= 0 || hours <= 0)
        return 0;
    return hours / ideal;
}
function computeFinalNeed(totalHours, idealHours, minimumCoverage) {
    return Math.max(computeNeedByHours(totalHours, idealHours), safeNumber(minimumCoverage));
}
function safeNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}
function applyLegacyMirror(settings, raw) {
    const next = {
        ...settings,
        ccAreas: cloneAreaMap(settings.ccAreas),
        gcAreas: cloneAreaMap(settings.gcAreas),
        erArea: { ...settings.erArea },
        ccttBronchArea: { ...settings.ccttBronchArea },
        clinics: cloneClinicMap(settings.clinics),
        education: { ...settings.education },
    };
    next.ccIdealCount = getCoverageMinimumTotal(next, 'cc', 'day');
    next.erIdealCount = safeNumber(raw?.erIdealCount, Math.max(next.erArea.minDay, next.erArea.minNight, next.erIdealCount));
    next.gcIdealCount = safeNumber(raw?.gcIdealCount, next.gcIdealCount);
    next.activePftClinicIdealCount = getClinicIdealCount(next, 'pft');
    next.activePrClinicIdealCount = getClinicIdealCount(next, 'pr');
    next.activeBronchoscopyClinicIdealCount = getClinicIdealCount(next, 'bronchoscopy');
    next.activeAmbulatoryClinicIdealCount = getClinicIdealCount(next, 'ambulatory');
    next.educator9DIdealCount = getEducationIdealCount(next);
    return next;
}
function normalizeAreaMap(raw, defaults, legacyIdealRaw) {
    const result = {};
    Object.keys(defaults).forEach((key) => {
        const legacyIdeal = legacyIdealRaw?.[key];
        result[key] = {
            idealHours: safeNumber(raw?.[key]?.idealHours, safeNumber(legacyIdeal, defaults[key].idealHours)),
            minDay: safeNumber(raw?.[key]?.minDay, defaults[key].minDay),
            minNight: safeNumber(raw?.[key]?.minNight, defaults[key].minNight),
        };
    });
    return result;
}
function normalizeArea(raw, defaults) {
    return {
        idealHours: safeNumber(raw?.idealHours, defaults.idealHours),
        minDay: safeNumber(raw?.minDay, defaults.minDay),
        minNight: safeNumber(raw?.minNight, defaults.minNight),
    };
}
function normalizeClinicMap(raw, defaults, legacyRaw) {
    const result = {};
    Object.keys(defaults).forEach((key) => {
        result[key] = {
            idealCount: safeNumber(raw?.[key]?.idealCount, safeNumber(legacyRaw?.[clinicLegacyKey(key)], defaults[key].idealCount)),
        };
    });
    return result;
}
function clinicLegacyKey(key) {
    if (key === 'pft')
        return 'activePftClinicIdealCount';
    if (key === 'pr')
        return 'activePrClinicIdealCount';
    if (key === 'bronchoscopy')
        return 'activeBronchoscopyClinicIdealCount';
    return 'activeAmbulatoryClinicIdealCount';
}
function cloneAreaMap(map) {
    return Object.fromEntries(Object.entries(map).map(([key, value]) => [key, { ...value }]));
}
function cloneClinicMap(map) {
    return Object.fromEntries(Object.entries(map).map(([key, value]) => [key, { ...value }]));
}
