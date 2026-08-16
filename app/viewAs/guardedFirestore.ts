import {
  addDoc as firebaseAddDoc,
  deleteDoc as firebaseDeleteDoc,
  runTransaction as firebaseRunTransaction,
  setDoc as firebaseSetDoc,
  updateDoc as firebaseUpdateDoc,
  writeBatch as firebaseWriteBatch,
} from 'firebase/firestore';

import { assertViewAsMutationAllowed, isViewAsActive } from './viewAsRuntime';
import { assertExecutiveShowcaseProductionAllowed, isExecutiveShowcaseRuntimeActive } from '../showcase/executiveShowcaseRuntime';

function guardMutation(action: string) {
  if (isExecutiveShowcaseRuntimeActive()) assertExecutiveShowcaseProductionAllowed(action);
  if (isViewAsActive()) assertViewAsMutationAllowed(action);
}

export const addDoc: typeof firebaseAddDoc = ((...args: any[]) => {
  guardMutation('Firestore add');
  return (firebaseAddDoc as any)(...args);
}) as typeof firebaseAddDoc;

export const deleteDoc: typeof firebaseDeleteDoc = ((...args: any[]) => {
  guardMutation('Firestore delete');
  return (firebaseDeleteDoc as any)(...args);
}) as typeof firebaseDeleteDoc;

export const setDoc: typeof firebaseSetDoc = ((...args: any[]) => {
  guardMutation('Firestore write');
  return (firebaseSetDoc as any)(...args);
}) as typeof firebaseSetDoc;

export const updateDoc: typeof firebaseUpdateDoc = ((...args: any[]) => {
  guardMutation('Firestore update');
  return (firebaseUpdateDoc as any)(...args);
}) as typeof firebaseUpdateDoc;

export const writeBatch: typeof firebaseWriteBatch = ((...args: any[]) => {
  guardMutation('Firestore batch write');
  return (firebaseWriteBatch as any)(...args);
}) as typeof firebaseWriteBatch;

export const runTransaction: typeof firebaseRunTransaction = ((...args: any[]) => {
  guardMutation('Firestore transaction');
  return (firebaseRunTransaction as any)(...args);
}) as typeof firebaseRunTransaction;
