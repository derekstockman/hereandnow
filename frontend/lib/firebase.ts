// Firebase configuration for Here and Now
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  Auth,
  UserCredential,
} from 'firebase/auth';
import { Platform } from 'react-native';

const firebaseConfig = {
  apiKey: 'AIzaSyDvvtVNDsQ1ZK8iKDN1OAfobCoXuBp2Wu8',
  authDomain: 'hereandnow-8abcd.firebaseapp.com',
  projectId: 'hereandnow-8abcd',
  storageBucket: 'hereandnow-8abcd.firebasestorage.app',
  messagingSenderId: '538127028329',
  appId: '1:538127028329:web:ae13e55c6b7dae3153d2f8',
  measurementId: 'G-H6W4ZMXM4V',
};

// Initialize Firebase app (singleton)
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth: Auth = getAuth(app);

export interface SocialUser {
  email: string;
  first_name?: string;
  last_name?: string;
  photo_url?: string;
  firebase_uid: string;
  id_token: string;
  provider: 'google' | 'apple';
}

/**
 * Sign in with Google via Firebase.
 * - On web: uses signInWithPopup
 * - On native: falls back to signInWithPopup (requires Expo dev build for full native support)
 */
export async function signInWithGoogle(): Promise<SocialUser> {
  const provider = new GoogleAuthProvider();
  provider.addScope('profile');
  provider.addScope('email');

  let result: UserCredential;

  if (Platform.OS === 'web') {
    result = await signInWithPopup(auth, provider);
  } else {
    // On native, signInWithPopup won't work - user needs expo-auth-session + GoogleAuthProvider.credential
    // For now, we attempt signInWithPopup but this will fail on native. Expo dev build required.
    throw new Error('Google Sign-In requires Expo dev build on native. Use web preview for testing.');
  }

  const user = result.user;
  const [firstName, ...rest] = (user.displayName || '').split(' ');

  return {
    email: user.email || '',
    first_name: firstName || user.email?.split('@')[0],
    last_name: rest.join(' ') || undefined,
    photo_url: user.photoURL || undefined,
    firebase_uid: user.uid,
    id_token: await user.getIdToken(),
    provider: 'google',
  };
}

/**
 * Sign in with Apple via Firebase OAuthProvider.
 */
export async function signInWithApple(): Promise<SocialUser> {
  const provider = new OAuthProvider('apple.com');
  provider.addScope('email');
  provider.addScope('name');

  let result: UserCredential;

  if (Platform.OS === 'web') {
    result = await signInWithPopup(auth, provider);
  } else {
    throw new Error('Apple Sign-In requires Expo dev build on native. Use web preview for testing.');
  }

  const user = result.user;
  const [firstName, ...rest] = (user.displayName || '').split(' ');

  return {
    email: user.email || '',
    first_name: firstName || user.email?.split('@')[0],
    last_name: rest.join(' ') || undefined,
    photo_url: user.photoURL || undefined,
    firebase_uid: user.uid,
    id_token: await user.getIdToken(),
    provider: 'apple',
  };
}

export async function firebaseSignOut(): Promise<void> {
  try {
    await fbSignOut(auth);
  } catch (e) {
    console.log('Firebase signout error:', e);
  }
}

export { auth };
