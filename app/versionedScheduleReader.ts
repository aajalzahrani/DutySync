import {
  collection,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  type DocumentData,
  type Firestore,
  type QueryConstraint,
  type DocumentReference,
  type DocumentSnapshot,
  type FirestoreError,
} from 'firebase/firestore';

const VERSION = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const ROSTER_COLLECTIONS = [
  'rosterDailyCoverage', 'employeeRosters', 'rosterUploads', 'swapAvailabilityIndex', 'onCallDaily', 'systemSignals',
] as const;
const FAMILY_BY_COLLECTION = {
  rosterDailyCoverage: 'roster',
  employeeRosters: 'roster',
  rosterUploads: 'roster',
  swapAvailabilityIndex: 'roster',
  onCallDaily: 'roster',
  systemSignals: 'roster',
  personnelFiles: 'personnel',
} as const;
type ScheduleCollection = keyof typeof FAMILY_BY_COLLECTION;
type ScheduleFamily = keyof Record<(typeof FAMILY_BY_COLLECTION)[ScheduleCollection], true> | 'staff';

export type ScheduleReadPin = Readonly<{
  sequence: number;
  versions: Readonly<Partial<Record<ScheduleFamily, string>>>;
}>;

function parsePin(record?: DocumentData): ScheduleReadPin {
  if (!record || record.schema !== 1 || !Number.isSafeInteger(record.sequence) || record.sequence < 1) {
    throw new Error('The committed schedule is unavailable.');
  }
  const versions: ScheduleReadPin['versions'] = Object.freeze(Object.fromEntries(
    (['roster', 'staff', 'personnel'] as const).flatMap(family => {
      const version = record.versions?.[family];
      if (version === undefined) return [];
      if (typeof version !== 'string' || !VERSION.test(version)) {
        throw new Error('The committed schedule reference is invalid.');
      }
      return [[family, version]];
    }),
  ));
  return Object.freeze({ sequence: record.sequence, versions });
}

function versionedPath(pin: ScheduleReadPin, name: ScheduleCollection) {
  const version = pin.versions[FAMILY_BY_COLLECTION[name]];
  if (!version) throw new Error('The requested schedule data has not been published.');
  return ['scheduleDatasets', version, name] as const;
}

export async function pinScheduleRead(db: Firestore) {
  return parsePin((await getDocFromServer(doc(db, 'scheduleImportClientViews', 'current'))).data());
}

export function watchScheduleReads(
  db: Firestore,
  onPublished: (pin: ScheduleReadPin) => void,
  onError: (error: Error) => void,
) {
  let delivered = 0;
  return onSnapshot(doc(db, 'scheduleImportClientViews', 'current'), { includeMetadataChanges: true }, (snapshot) => {
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites || !snapshot.exists()) return;
    try {
      const pin = parsePin(snapshot.data());
      if (pin.sequence <= delivered) return;
      delivered = pin.sequence;
      onPublished(pin);
    } catch (error) {
      onError(error instanceof Error ? error : new Error('The committed schedule reference is invalid.'));
    }
  }, onError);
}

export function readPinnedScheduleDocument(db: Firestore, pin: ScheduleReadPin, name: ScheduleCollection, documentId: string) {
  if (!documentId || documentId.includes('/') || documentId === '.' || documentId === '..') {
    throw new Error('The schedule document ID is invalid.');
  }
  return getDocFromServer(doc(db, ...versionedPath(pin, name), documentId));
}

export async function readPinnedRosterQuery(
  db: Firestore,
  pin: ScheduleReadPin,
  name: (typeof ROSTER_COLLECTIONS)[number] | 'personnelFiles',
  ...constraints: QueryConstraint[]
) {
  return getDocsFromServer(query(collection(db, ...versionedPath(pin, name)), ...constraints));
}

// The server-controlled release gate selects one read contract per operation.
export async function openScheduleOperation(db: Firestore, useVersioned: boolean) {
  const pin = useVersioned ? await pinScheduleRead(db) : null;
  return Object.freeze({
    pin,
    documentReference(name: ScheduleCollection, documentId: string) {
      return pin ? doc(db, ...versionedPath(pin, name), documentId) : doc(db, name, documentId);
    },
    subscribeDocument(ref: DocumentReference<DocumentData>, next: (snapshot: DocumentSnapshot<DocumentData>) => void,
      error: (failure: FirestoreError) => void) {
      if (!pin) return onSnapshot(ref, next, error);
      return onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
        if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) next(snapshot);
      }, error);
    },
    readDocument(name: ScheduleCollection, documentId: string) {
      if (pin) return readPinnedScheduleDocument(db, pin, name, documentId);
      return getDoc(doc(db, name, documentId));
    },
    readQuery(name: ScheduleCollection, ...constraints: QueryConstraint[]) {
      if (pin) return readPinnedRosterQuery(db, pin, name, ...constraints);
      return getDocs(query(collection(db, name), ...constraints));
    },
  });
}

export async function openScheduleReadForCurrentMode(db: Firestore) {
  const snapshot = await getDocFromServer(doc(db, 'scheduleImportClientMode', 'current'));
  const mode = snapshot.exists() ? snapshot.data().mode : 'legacy';
  if (mode !== 'legacy' && mode !== 'draining' && mode !== 'versioned') {
    throw new Error('The schedule read contract is unavailable.');
  }
  return openScheduleOperation(db, mode === 'versioned');
}

// The mode document chooses the legacy contract or a committed roster generation.
// A new committed generation restarts the caller's operation, including its
// direct-document listeners and fallback query, with one shared pin.
export function watchScheduleReadContractChanges(
  db: Firestore, baseline: ScheduleReadPin | null, restart: () => void,
) {
  let stopped = false;
  let stopView: (() => void) | undefined;
  const notify = () => {
    if (stopped) return;
    stopped = true;
    restart();
  };
  const stopMode = onSnapshot(doc(db, 'scheduleImportClientMode', 'current'), { includeMetadataChanges: true }, snapshot => {
    if (stopped || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
    const mode = snapshot.exists() ? snapshot.data().mode : 'legacy';
    if (mode !== 'legacy' && mode !== 'draining' && mode !== 'versioned') return;
    if ((mode === 'versioned') !== Boolean(baseline)) {
      notify();
      return;
    }
    if (baseline && !stopView) {
      stopView = watchScheduleReads(db, pin => {
        if (pin.sequence > baseline.sequence) notify();
      }, () => undefined);
    }
  }, () => undefined);
  return () => {
    stopped = true;
    stopMode();
    stopView?.();
  };
}

// Operational writers retain their server-owned invalidation signal. A
// publication also emits the import signal from its committed generation.
export function subscribeScheduleSignals(
  db: Firestore, listener: (snapshot: DocumentSnapshot<DocumentData>) => void, onError?: (error: unknown) => void,
) {
  let closed = false;
  let viewStop: (() => void) | undefined;
  let latestSequence = 0;
  const rootStop = onSnapshot(doc(db, 'systemSignals', 'scheduleChanges'), listener, onError);
  const modeStop = onSnapshot(doc(db, 'scheduleImportClientMode', 'current'), {includeMetadataChanges:true}, snapshot => {
    if (closed || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
    if (snapshot.data()?.mode !== 'versioned') {
      viewStop?.();
      viewStop = undefined;
      return;
    }
    if (viewStop) return;
    viewStop = watchScheduleReads(db, pin => {
      latestSequence = pin.sequence;
      void readPinnedScheduleDocument(db, pin, 'systemSignals', 'scheduleChanges')
        .then(signal => { if (!closed && viewStop && latestSequence === pin.sequence) listener(signal); })
        .catch(error => { if (!closed && viewStop) onError?.(error); });
    }, error => onError?.(error));
  }, error => onError?.(error));
  return () => {
    closed = true;
    rootStop();
    modeStop();
    viewStop?.();
  };
}
