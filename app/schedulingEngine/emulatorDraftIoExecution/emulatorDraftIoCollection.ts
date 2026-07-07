import { EMULATOR_DRAFT_VERSION_SUBCOLLECTION } from "./emulatorDraftVersionStorageContract";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  limit,
  orderBy,
  setDoc,
  where,
  type Firestore,
} from "../isolatedEmulatorDraftAdapter/isolatedFirebaseDraftImports";
import {
  EMULATOR_DRAFT_COLLECTION_NAME,
  FORBIDDEN_SCHEDULING_EMPLOYEES_COLLECTION,
} from "../isolatedEmulatorDraftAdapter";

export interface EmulatorDraftIoCollectionContract {
  collectionName: typeof EMULATOR_DRAFT_COLLECTION_NAME;
  forbiddenCollectionName: typeof FORBIDDEN_SCHEDULING_EMPLOYEES_COLLECTION;
  ownerScoped: true;
  statusScoped: true;
  productionAccess: false;
}

export function buildEmulatorDraftIoCollectionContract(): EmulatorDraftIoCollectionContract {
  return {
    collectionName: EMULATOR_DRAFT_COLLECTION_NAME,
    forbiddenCollectionName: FORBIDDEN_SCHEDULING_EMPLOYEES_COLLECTION,
    ownerScoped: true,
    statusScoped: true,
    productionAccess: false,
  };
}

export function draftCollectionRef(db: Firestore) {
  return collection(db, EMULATOR_DRAFT_COLLECTION_NAME);
}

export function draftDocumentRef(db: Firestore, draftId: string) {
  return doc(db, EMULATOR_DRAFT_COLLECTION_NAME, draftId);
}

export function ownerStatusDraftQuery(db: Firestore, ownerUid: string, status: "draft_review") {
  return query(
    draftCollectionRef(db),
    where("ownerUid", "==", ownerUid),
    where("status", "==", status),
    orderBy("updatedAt", "desc"),
    limit(50),
  );
}

export function draftVersionDocumentRef(db: Firestore, draftId: string, versionId: string) {
  return doc(
    db,
    EMULATOR_DRAFT_COLLECTION_NAME,
    draftId,
    EMULATOR_DRAFT_VERSION_SUBCOLLECTION,
    versionId,
  );
}

export { getDoc, getDocs, setDoc };

