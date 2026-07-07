/**
 * This is the only approved Scheduling Engine file in this phase that may import Firebase SDK APIs.
 *
 * The exported APIs are consumed only behind hard gates.
 * Production reads/writes remain disabled.
 */

export type {
  DocumentData,
  Firestore,
  QueryDocumentSnapshot,
} from "firebase/firestore";

export {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  where,
} from "firebase/firestore";

