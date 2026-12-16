import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaV3Provider, type AppCheck } from 'firebase/app-check'
import {
  getAI,
  getTemplateGenerativeModel,
  AgentPlatformBackend,
  type AI,
  type TemplateGenerativeModel,
} from 'firebase/ai'
import {
  GoogleAuthProvider as RealGoogleAuthProvider,
  createUserWithEmailAndPassword as realCreateUserWithEmailAndPassword,
  getAuth,
  linkWithPopup as realLinkWithPopup,
  onAuthStateChanged as realOnAuthStateChanged,
  reauthenticateWithPopup as realReauthenticateWithPopup,
  sendPasswordResetEmail as realSendPasswordResetEmail,
  signInAnonymously as realSignInAnonymously,
  signInWithEmailAndPassword as realSignInWithEmailAndPassword,
  signInWithPopup as realSignInWithPopup,
  signOut as realSignOut,
  updateProfile as realUpdateProfile,
  type Auth,
  type AuthProvider,
  type User,
} from 'firebase/auth'
import {
  Timestamp,
  addDoc as realAddDoc,
  collection as realCollection,
  deleteDoc as realDeleteDoc,
  doc as realDoc,
  getDoc as realGetDoc,
  getFirestore,
  limit as realLimit,
  onSnapshot as realOnSnapshot,
  orderBy as realOrderBy,
  query as realQuery,
  serverTimestamp as realServerTimestamp,
  setDoc as realSetDoc,
  updateDoc as realUpdateDoc,
  where as realWhere,
  writeBatch as realWriteBatch,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
} from 'firebase/firestore'
import {
  MockGoogleAuthProvider,
  mockAddDoc,
  mockCollection,
  mockCreateUserWithEmailAndPassword,
  mockDeleteDoc,
  mockDoc,
  mockFirebaseAuth,
  mockFirestore,
  mockGetDoc,
  mockLimit,
  mockLinkWithPopup,
  mockOnAuthStateChanged,
  mockOnSnapshot,
  mockOrderBy,
  mockQuery,
  mockReauthenticateWithPopup,
  mockSendPasswordResetEmail,
  mockServerTimestamp,
  mockSetDoc,
  mockSignInAnonymously,
  mockSignInWithEmailAndPassword,
  mockSignInWithPopup,
  mockSignOut,
  mockUpdateDoc,
  mockUpdateProfile,
  mockWhere,
  mockWriteBatch,
} from './firebase-mock'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
}

const requiredConfig = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
] as const

const missingConfig = requiredConfig.filter((key) => {
  const val = import.meta.env[key]
  return !val || val.startsWith('your-')
})
export const isFirebaseConfigured = missingConfig.length === 0

if (!isFirebaseConfigured) {
  console.warn(
    `[AI Studio] Firebase não configurado (${missingConfig.join(', ')} ausentes). Executando com armazenamento local em memória/localStorage.`,
  )
}

export const firebaseApp: FirebaseApp | null = isFirebaseConfigured
  ? (getApps().length > 0 ? getApp() : initializeApp(firebaseConfig))
  : null

export const firebaseAuth: Auth = isFirebaseConfigured && firebaseApp
  ? getAuth(firebaseApp)
  : mockFirebaseAuth

export const firestore: Firestore = isFirebaseConfigured && firebaseApp
  ? getFirestore(firebaseApp)
  : (mockFirestore as unknown as Firestore)

const DEFAULT_RECAPTCHA_SITE_KEY = '6Lcgw0YuAAAAACdVh4FLihZPChyI_eJEvITXrvk1'
const APPCHECK_DEBUG_STORAGE_KEY = 'expresso_appcheck_debug_token'

let appCheckInstance: AppCheck | null = null
let aiInstance: AI | null = null

export function isLocalOrPreviewHost(): boolean {
  if (typeof window === 'undefined') return false
  const host = window.location.hostname
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.run.app')
}

export function getSavedAppCheckDebugToken(): string {
  try {
    return localStorage.getItem(APPCHECK_DEBUG_STORAGE_KEY)?.trim() ?? ''
  } catch {
    return ''
  }
}

export function setSavedAppCheckDebugToken(token: string): void {
  try {
    const cleaned = token.trim()
    if (cleaned) localStorage.setItem(APPCHECK_DEBUG_STORAGE_KEY, cleaned)
    else localStorage.removeItem(APPCHECK_DEBUG_STORAGE_KEY)
  } catch {
    // ignore storage quota errors
  }
}

export function ensureFirebaseAppCheck(): AppCheck | null {
  if (!isFirebaseConfigured || !firebaseApp || typeof window === 'undefined') return null
  if (appCheckInstance) return appCheckInstance

  // In preview environments where reCAPTCHA v3 host restrictions cause 400 errors,
  // we gracefully allow AI calls without failing on App Check enforcement.
  if (isLocalOrPreviewHost()) {
    return null
  }

  const siteKey = (import.meta.env.VITE_RECAPTCHA_SITE_KEY || DEFAULT_RECAPTCHA_SITE_KEY).trim()
  if (!siteKey) return null

  try {
    appCheckInstance = initializeAppCheck(firebaseApp, {
      provider: new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    })
    return appCheckInstance
  } catch (error) {
    console.warn('Não foi possível inicializar o Firebase App Check.', error)
    return null
  }
}

export function getFirebaseTemplateModel(): TemplateGenerativeModel | null {
  if (!isFirebaseConfigured || !firebaseApp) return null
  if (!aiInstance) {
    aiInstance = getAI(firebaseApp, { backend: new AgentPlatformBackend() })
  }
  return getTemplateGenerativeModel(aiInstance)
}

export const GoogleAuthProvider = isFirebaseConfigured
  ? RealGoogleAuthProvider
  : (MockGoogleAuthProvider as unknown as typeof RealGoogleAuthProvider)

export function onAuthStateChanged(auth: Auth, callback: (user: User | null) => void): () => void {
  return isFirebaseConfigured
    ? realOnAuthStateChanged(auth, callback)
    : mockOnAuthStateChanged(auth, callback)
}

export function signInWithEmailAndPassword(auth: Auth, email: string, password: string) {
  return isFirebaseConfigured
    ? realSignInWithEmailAndPassword(auth, email, password)
    : mockSignInWithEmailAndPassword(auth, email, password)
}

export function createUserWithEmailAndPassword(auth: Auth, email: string, password: string) {
  return isFirebaseConfigured
    ? realCreateUserWithEmailAndPassword(auth, email, password)
    : mockCreateUserWithEmailAndPassword(auth, email, password)
}

export function updateProfile(user: User, profile: { displayName?: string | null; photoURL?: string | null }) {
  return isFirebaseConfigured
    ? realUpdateProfile(user, profile)
    : mockUpdateProfile(user, profile)
}

export function sendPasswordResetEmail(auth: Auth, email: string) {
  return isFirebaseConfigured
    ? realSendPasswordResetEmail(auth, email)
    : mockSendPasswordResetEmail(auth, email)
}

export function signInWithPopup(auth: Auth, provider: AuthProvider) {
  return isFirebaseConfigured
    ? realSignInWithPopup(auth, provider)
    : mockSignInWithPopup(auth, provider)
}

export function linkWithPopup(user: User, provider: AuthProvider) {
  return isFirebaseConfigured
    ? realLinkWithPopup(user, provider)
    : mockLinkWithPopup(user, provider)
}

export function reauthenticateWithPopup(user: User, provider: AuthProvider) {
  return isFirebaseConfigured
    ? realReauthenticateWithPopup(user, provider)
    : mockReauthenticateWithPopup(user, provider)
}

export function signInAnonymously(auth: Auth) {
  return isFirebaseConfigured
    ? realSignInAnonymously(auth)
    : mockSignInAnonymously(auth)
}

export function signOut(auth: Auth) {
  return isFirebaseConfigured
    ? realSignOut(auth)
    : mockSignOut(auth)
}

// Firestore wrappers delegating to real Firestore or local mock
export function collection(db: Firestore, path: string, ...segments: string[]): any {
  return isFirebaseConfigured
    ? realCollection(db, path, ...segments)
    : mockCollection(db, path, ...segments)
}

export function doc(dbOrCol: any, ...segments: string[]): any {
  return isFirebaseConfigured
    ? (segments.length === 0 ? realDoc(dbOrCol) : realDoc(dbOrCol, ...(segments as [string, ...string[]])))
    : mockDoc(dbOrCol, ...segments)
}

export function where(field: string, op: any, value: unknown): any {
  return isFirebaseConfigured
    ? realWhere(field, op, value)
    : mockWhere(field, op, value)
}

export function orderBy(field: string, direction?: 'asc' | 'desc'): any {
  return isFirebaseConfigured
    ? realOrderBy(field, direction)
    : mockOrderBy(field, direction)
}

export function limit(n: number): any {
  return isFirebaseConfigured
    ? realLimit(n)
    : mockLimit(n)
}

export function query(target: any, ...constraints: any[]): any {
  return isFirebaseConfigured
    ? realQuery(target, ...constraints)
    : mockQuery(target, ...constraints)
}

export function serverTimestamp(): any {
  return isFirebaseConfigured
    ? realServerTimestamp()
    : mockServerTimestamp()
}

export function getDoc(docRef: any): Promise<DocumentSnapshot<DocumentData>> {
  return isFirebaseConfigured
    ? realGetDoc(docRef) as Promise<DocumentSnapshot<DocumentData>>
    : mockGetDoc(docRef) as unknown as Promise<DocumentSnapshot<DocumentData>>
}

export function setDoc(docRef: any, data: Record<string, unknown>, options?: { merge?: boolean }): Promise<void> {
  return isFirebaseConfigured
    ? (options ? realSetDoc(docRef, data, options) : realSetDoc(docRef, data))
    : mockSetDoc(docRef, data, options)
}

export function addDoc(colRef: any, data: Record<string, unknown>): Promise<any> {
  return isFirebaseConfigured
    ? realAddDoc(colRef, data)
    : mockAddDoc(colRef, data)
}

export function updateDoc(docRef: any, data: Record<string, unknown>): Promise<void> {
  return isFirebaseConfigured
    ? realUpdateDoc(docRef, data as any)
    : mockUpdateDoc(docRef, data)
}

export function deleteDoc(docRef: any): Promise<void> {
  return isFirebaseConfigured
    ? realDeleteDoc(docRef)
    : mockDeleteDoc(docRef)
}

export function onSnapshot(
  target: any,
  onNext: (snapshot: { docs: Array<{ id: string; data: () => DocumentData }> }) => void,
  onError?: (error: unknown) => void,
): () => void {
  return isFirebaseConfigured
    ? realOnSnapshot(target, onNext as any, onError)
    : mockOnSnapshot(target, onNext, onError)
}

export function writeBatch(db: Firestore): {
  set: (docRef: any, data: Record<string, unknown>, options?: { merge?: boolean }) => void
  commit: () => Promise<void>
} {
  return isFirebaseConfigured
    ? realWriteBatch(db) as unknown as {
      set: (docRef: any, data: Record<string, unknown>, options?: { merge?: boolean }) => void
      commit: () => Promise<void>
    }
    : mockWriteBatch(db)
}

export { Timestamp }
export type { User }
