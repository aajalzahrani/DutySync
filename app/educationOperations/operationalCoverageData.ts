import { openScheduleReadForCurrentMode } from '../versionedScheduleReader';
import { doc, getDoc } from 'firebase/firestore';

import { db } from '../firebaseConfig';
import { selectCoverageDayFromDocuments } from '../dashboard/coverage/coverageSelectors';
import type { DashboardContext } from '../dashboard/dashboardTypes';

export const OPERATIONAL_COVERAGE_TYPES = ['cc', 'gc', 'admin', 'ambulatory'] as const;

function operationalSlots(context: DashboardContext) {
  return {
    current: {
      date: context.currentSlot.dateKey,
      shift: context.currentSlot.shift === 'night' ? 'NIGHT' : 'DAY',
    },
    next: {
      date: context.nextSlot.dateKey,
      shift: context.nextSlot.shift === 'night' ? 'NIGHT' : 'DAY',
    },
  } as const;
}

export function selectOperationalRosterCoverage(
  context: DashboardContext,
  docsByDate: Record<string, any[]>,
  dates: string[],
) {
  const slots = operationalSlots(context);
  const weeklyCoverage = dates.map((date) => {
    const docs = docsByDate[date] || OPERATIONAL_COVERAGE_TYPES.map((type) => ({ rosterType: type }));
    return selectCoverageDayFromDocuments({ date, docs, currentSlot: slots.current });
  });

  return {
    weeklyCoverage,
    current: selectCoverageDayFromDocuments({
      date: slots.current.date,
      docs: docsByDate[slots.current.date] || [],
      forcedShift: slots.current.shift,
      currentSlot: slots.current,
    }),
    next: selectCoverageDayFromDocuments({
      date: slots.next.date,
      docs: docsByDate[slots.next.date] || [],
      forcedShift: slots.next.shift,
      currentSlot: slots.current,
    }),
  };
}

export async function loadOperationalCoverageDocsByDates(dates: string[]) {
  const reads = await openScheduleReadForCurrentMode(db);
  const uniqueDates = Array.from(new Set(dates.filter(Boolean)));
  const snaps = await Promise.all(
    uniqueDates.flatMap((date) =>
      OPERATIONAL_COVERAGE_TYPES.map((type) =>
        reads.readDocument('rosterDailyCoverage', `${date}_${type}`),
      ),
    ),
  );

  const docsByDate: Record<string, any[]> = {};
  uniqueDates.forEach((date, dateIndex) => {
    docsByDate[date] = OPERATIONAL_COVERAGE_TYPES.map((type, typeIndex) => {
      const snap = snaps[(dateIndex * OPERATIONAL_COVERAGE_TYPES.length) + typeIndex];
      return {
        rosterType: type,
        coverageDocumentId: `${date}_${type}`,
        ...(snap.exists() ? snap.data() : {}),
      };
    });
  });

  return docsByDate;
}

export async function loadOperationalCoverageSettingsDocument() {
  const snapshot = await getDoc(doc(db, 'settings', 'coverage'));
  return snapshot.exists() ? snapshot.data() : null;
}
