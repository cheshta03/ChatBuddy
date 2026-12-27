import { initializeApp } from 'firebase/app';
import { getAuth, type User } from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
// Pass explicit firestoreDatabaseId required for Enterprise database provisioned by AI Studio
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate Firestore connectivity once at startup
async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface UserProfileData {
  uid: string;
  email: string;
  displayName?: string;
  freeTrialsUsed: number;
  totalMessages: number;
}

export async function ensureUserProfile(
  user: User,
  guestTrialsUsed: number
): Promise<UserProfileData | null> {
  // Security rules require email_verified == true for writes
  if (!user.email || !user.emailVerified) return null;

  const profilePath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfileData;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  const safeTrials = Math.min(5, Math.max(0, Math.floor(guestTrialsUsed)));
  const cleanDisplayName = (user.displayName ?? '').trim().slice(0, 100);
  const cleanEmail = user.email.trim().slice(0, 254);

  const payload: Record<string, unknown> = {
    uid: user.uid,
    email: cleanEmail,
    freeTrialsUsed: safeTrials,
    totalMessages: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanDisplayName) {
    payload.displayName = cleanDisplayName;
  }

  try {
    await setDoc(ref, payload);
    return {
      uid: user.uid,
      email: cleanEmail,
      displayName: cleanDisplayName || undefined,
      freeTrialsUsed: safeTrials,
      totalMessages: 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, profilePath);
  }
}

export async function incrementUserMessageCount(user: User): Promise<void> {
  if (!user.email || !user.emailVerified) return;

  const profilePath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  try {
    await updateDoc(ref, {
      totalMessages: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    // Do not break chat flow if profile sync hits a transient error
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }
}
