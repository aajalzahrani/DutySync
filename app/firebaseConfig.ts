// app/firebaseConfig.ts
import { initializeApp } from 'firebase/app';
import { initializeAuth, getAuth } from 'firebase/auth';
import * as FirebaseAuth from 'firebase/auth';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import { getFunctions } from 'firebase/functions';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyD5Jcxvf1SmeWNUiE7NkWsNzbC2pwqeD1s",
  authDomain: "staff-request-app.firebaseapp.com",
  projectId: "staff-request-app",
  storageBucket: "staff-request-app.firebasestorage.app",
  messagingSenderId: "440521834388",
  appId: "1:440521834388:web:bd9424944bcdc2b3c81981"
};

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app);
let authInstance;
try {
  const getReactNativePersistence = (FirebaseAuth as any).getReactNativePersistence;
  if (typeof getReactNativePersistence === 'function') {
    authInstance = initializeAuth(app, {
      persistence: getReactNativePersistence(createAsyncStorage('dutysync')), 
    });
  } else {
    authInstance = initializeAuth(app);
  }
} catch (e) {
  authInstance = getAuth(app);
}
export const auth = authInstance;
export const cloudFunctions = getFunctions(app);



