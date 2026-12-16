import { Timestamp, type DocumentData } from 'firebase/firestore'
import type { Auth, AuthProvider, User } from 'firebase/auth'

type ServerTimestampSentinel = { __ehServerTimestamp: true }
type StoredAccount = {
  uid: string
  email: string
  password: string
  displayName: string | null
  photoURL: string | null
}

type MockDocRef = {
  kind: 'doc'
  path: string
  id: string
  colPath: string
}

type MockCollectionRef = {
  kind: 'collection'
  path: string
}

type MockWhereConstraint = {
  type: 'where'
  field: string
  op: string
  value: unknown
}

type MockOrderByConstraint = {
  type: 'orderBy'
  field: string
  direction: 'asc' | 'desc'
}

type MockLimitConstraint = {
  type: 'limit'
  n: number
}

type MockQueryConstraint = MockWhereConstraint | MockOrderByConstraint | MockLimitConstraint

type MockQuery = {
  kind: 'query'
  path: string
  constraints: MockQueryConstraint[]
}

const FIRESTORE_STORAGE_KEY = 'expresso-horizonte-mock-firestore-v1'
const ACCOUNTS_STORAGE_KEY = 'expresso-horizonte-mock-accounts-v1'
const SESSION_STORAGE_KEY = 'expresso-horizonte-mock-session-uid'

const collections = new Map<string, Map<string, Record<string, unknown>>>()
const collectionListeners = new Map<string, Set<() => void>>()
const authListeners = new Set<(user: User | null) => void>()

let accounts = new Map<string, StoredAccount>()
let currentMockUser: User | null = null
let initialized = false

function makeError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string }
  err.code = code
  return err
}

function createMockUser(account: Pick<StoredAccount, 'uid' | 'email' | 'displayName' | 'photoURL'>): User {
  return {
    uid: account.uid,
    email: account.email || null,
    displayName: account.displayName,
    photoURL: account.photoURL,
    getIdToken: async () => `mock-id-token-${account.uid}`,
  } as unknown as User
}

function serializeValue(value: unknown): unknown {
  if (value instanceof Timestamp) {
    return { __ehTimestampMs: value.toMillis() }
  }
  if (Array.isArray(value)) {
    return value.map(serializeValue)
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = serializeValue(v)
    }
    return out
  }
  return value
}

function deserializeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(deserializeValue)
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.__ehTimestampMs === 'number' && Object.keys(record).length === 1) {
      return Timestamp.fromMillis(record.__ehTimestampMs)
    }
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(record)) {
      out[k] = deserializeValue(v)
    }
    return out
  }
  return value
}

function resolveSentinels(value: unknown, now: Timestamp): unknown {
  if (value && typeof value === 'object' && '__ehServerTimestamp' in value) {
    return now
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveSentinels(item, now))
  }
  if (value && typeof value === 'object' && !(value instanceof Timestamp)) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = resolveSentinels(v, now)
    }
    return out
  }
  return value
}

function cloneDoc(docData: Record<string, unknown>): Record<string, unknown> {
  return deserializeValue(serializeValue(docData)) as Record<string, unknown>
}

function persistStore() {
  try {
    const serialized: Record<string, Record<string, unknown>> = {}
    for (const [colPath, docsMap] of collections.entries()) {
      const colObj: Record<string, unknown> = {}
      for (const [docId, docData] of docsMap.entries()) {
        colObj[docId] = serializeValue(docData)
      }
      serialized[colPath] = colObj
    }
    localStorage.setItem(FIRESTORE_STORAGE_KEY, JSON.stringify(serialized))
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

function persistAccounts() {
  try {
    localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify([...accounts.values()]))
  } catch {
    // Ignore storage errors
  }
}

function seedInitialData() {
  const now = Timestamp.fromDate(new Date())
  const today = new Date().toISOString().slice(0, 10)

  const schedulesCol = new Map<string, Record<string, unknown>>()
  schedulesCol.set('demo-escala-1', {
    route: '506 — Terminal Itacibá',
    company: 'SERRAMAR',
    date: today,
    time: '06:20',
    prefix: '21320',
    notes: 'Apresentação 15 minutos antes da saída na garagem.',
    journeys: [
      { time: '06:20', note: 'Saída da garagem' },
      { time: '07:05', note: 'Terminal Itacibá' },
      { time: '11:30', note: 'Intervalo operacional' },
      { time: '14:40', note: 'Recolhe na garagem' },
    ],
    createdBy: 'demo-coord',
    createdAt: now,
    assignedUid: null,
    assignedName: null,
  })
  schedulesCol.set('demo-escala-2', {
    route: '501 — Terminal Carapina',
    company: 'PRAIA SOL',
    date: today,
    time: '13:15',
    prefix: '12045',
    notes: 'Linha expressa — conferir itinerário antes da partida.',
    journeys: [
      { time: '13:15', note: 'Saída Terminal Jacaraípe' },
      { time: '14:10', note: 'Terminal Carapina' },
      { time: '19:00', note: 'Encerramento do turno' },
    ],
    createdBy: 'demo-coord',
    createdAt: now,
    assignedUid: null,
    assignedName: null,
  })
  collections.set('schedules', schedulesCol)

  const announcementsCol = new Map<string, Record<string, unknown>>()
  announcementsCol.set('demo-aviso-1', {
    title: 'Bem-vindo ao painel Expresso Horizonte',
    markdown: '# Painel em modo local\n\nVocê pode explorar as **escalas livres**, consultar os **horários Transcol** e testar as conversas da equipe.\n\n- Para sincronização na nuvem, configure as variáveis `VITE_FIREBASE_*` no ambiente.',
    imageUrl: '',
    imageAlt: '',
    authorUid: 'demo-coord',
    createdAt: now,
    updatedAt: now,
  })
  collections.set('announcements', announcementsCol)

  const directoryCol = new Map<string, Record<string, unknown>>()
  directoryCol.set('demo-coord', {
    displayName: 'Coordenação Operacional',
    isAdmin: true,
    updatedAt: now,
  })
  collections.set('directory', directoryCol)

  const profilesCol = new Map<string, Record<string, unknown>>()
  profilesCol.set('demo-coord', {
    displayName: 'Coordenação Operacional',
    email: 'coordenacao@expressohorizonte.local',
    updatedAt: now,
  })
  collections.set('profiles', profilesCol)

  const adminsCol = new Map<string, Record<string, unknown>>()
  adminsCol.set('demo-coord', { role: 'admin' })
  collections.set('admins', adminsCol)

  persistStore()
}

function ensureInitialized() {
  if (initialized) return
  initialized = true

  try {
    const rawStore = localStorage.getItem(FIRESTORE_STORAGE_KEY)
    if (rawStore) {
      const parsed = JSON.parse(rawStore) as Record<string, Record<string, Record<string, unknown>>>
      for (const [colPath, docsObj] of Object.entries(parsed)) {
        const docsMap = new Map<string, Record<string, unknown>>()
        for (const [docId, docData] of Object.entries(docsObj)) {
          docsMap.set(docId, deserializeValue(docData) as Record<string, unknown>)
        }
        collections.set(colPath, docsMap)
      }
    } else {
      seedInitialData()
    }
  } catch {
    seedInitialData()
  }

  try {
    const rawAccounts = localStorage.getItem(ACCOUNTS_STORAGE_KEY)
    if (rawAccounts) {
      const list = JSON.parse(rawAccounts) as StoredAccount[]
      accounts = new Map(list.map((acc) => [acc.uid, acc]))
    }
  } catch {
    accounts = new Map()
  }

  try {
    const savedUid = localStorage.getItem(SESSION_STORAGE_KEY)
    if (savedUid) {
      const account = accounts.get(savedUid)
      if (account) {
        currentMockUser = createMockUser(account)
      } else {
        currentMockUser = createMockUser({
          uid: savedUid,
          email: '',
          displayName: null,
          photoURL: null,
        })
      }
    }
  } catch {
    currentMockUser = null
  }
}

function notifyAuthListeners() {
  const user = currentMockUser
  for (const listener of authListeners) {
    queueMicrotask(() => listener(user))
  }
}

function notifyCollectionListeners(colPath: string) {
  const listeners = collectionListeners.get(colPath)
  if (!listeners) return
  for (const listener of listeners) {
    queueMicrotask(() => listener())
  }
}

function getCollectionMap(colPath: string): Map<string, Record<string, unknown>> {
  let col = collections.get(colPath)
  if (!col) {
    col = new Map()
    collections.set(colPath, col)
  }
  return col
}

function compareValues(left: unknown, right: unknown): number {
  const l = left instanceof Timestamp ? left.toMillis() : left
  const r = right instanceof Timestamp ? right.toMillis() : right
  if (l === r) return 0
  if (l == null) return -1
  if (r == null) return 1
  if (typeof l === 'number' && typeof r === 'number') return l - r
  return String(l).localeCompare(String(r))
}

function buildQuerySnapshot(colPath: string, constraints: MockQueryConstraint[]) {
  const col = collections.get(colPath) ?? new Map<string, Record<string, unknown>>()
  let entries = [...col.entries()].map(([id, data]) => ({ id, data: cloneDoc(data) }))

  for (const constraint of constraints) {
    if (constraint.type === 'where') {
      entries = entries.filter(({ data }) => {
        const val = data[constraint.field]
        if (constraint.op === 'array-contains') {
          return Array.isArray(val) && val.includes(constraint.value)
        }
        if (constraint.op === '==') {
          return val === constraint.value
        }
        return true
      })
    }
  }

  const orderConstraints = constraints.filter((c): c is MockOrderByConstraint => c.type === 'orderBy')
  if (orderConstraints.length > 0) {
    entries.sort((a, b) => {
      for (const order of orderConstraints) {
        const cmp = compareValues(a.data[order.field], b.data[order.field])
        if (cmp !== 0) return order.direction === 'desc' ? -cmp : cmp
      }
      return 0
    })
  }

  const limitConstraint = constraints.find((c): c is MockLimitConstraint => c.type === 'limit')
  if (limitConstraint) {
    entries = entries.slice(0, limitConstraint.n)
  }

  return {
    docs: entries.map((entry) => ({
      id: entry.id,
      data: (): DocumentData => entry.data,
    })),
  }
}

export const mockFirebaseAuth = {
  get currentUser(): User | null {
    ensureInitialized()
    return currentMockUser
  },
} as unknown as Auth

export const mockFirestore = {}

export class MockGoogleAuthProvider {
  addScope(_scope: string) {
    return this
  }
  setCustomParameters(_params: Record<string, string>) {
    return this
  }
  static credentialFromResult(_result: unknown) {
    return null
  }
}

export function mockOnAuthStateChanged(_auth: Auth, callback: (user: User | null) => void): () => void {
  ensureInitialized()
  authListeners.add(callback)
  queueMicrotask(() => callback(currentMockUser))
  return () => {
    authListeners.delete(callback)
  }
}

export async function mockSignInWithEmailAndPassword(_auth: Auth, email: string, password: string) {
  ensureInitialized()
  const normalized = email.trim().toLowerCase()
  const account = [...accounts.values()].find((acc) => acc.email.toLowerCase() === normalized)
  if (!account || account.password !== password) {
    throw makeError('auth/invalid-credential', 'E-mail ou senha incorretos.')
  }
  currentMockUser = createMockUser(account)
  localStorage.setItem(SESSION_STORAGE_KEY, account.uid)
  notifyAuthListeners()
  return { user: currentMockUser }
}

export async function mockCreateUserWithEmailAndPassword(_auth: Auth, email: string, password: string) {
  ensureInitialized()
  const normalized = email.trim().toLowerCase()
  if (!normalized || !normalized.includes('@')) {
    throw makeError('auth/invalid-email', 'Informe um endereço de e-mail válido.')
  }
  if (password.length < 6) {
    throw makeError('auth/weak-password', 'A senha precisa ter pelo menos 6 caracteres.')
  }
  const exists = [...accounts.values()].some((acc) => acc.email.toLowerCase() === normalized)
  if (exists) {
    throw makeError('auth/email-already-in-use', 'Este e-mail já possui uma conta. Tente entrar.')
  }
  const uid = `local-${crypto.randomUUID().slice(0, 12)}`
  const account: StoredAccount = {
    uid,
    email: email.trim(),
    password,
    displayName: null,
    photoURL: null,
  }
  accounts.set(uid, account)
  persistAccounts()
  currentMockUser = createMockUser(account)
  localStorage.setItem(SESSION_STORAGE_KEY, uid)
  notifyAuthListeners()
  return { user: currentMockUser }
}

export async function mockUpdateProfile(user: User, profile: { displayName?: string | null; photoURL?: string | null }) {
  ensureInitialized()
  const account = accounts.get(user.uid)
  const displayName = profile.displayName ?? user.displayName ?? null
  const photoURL = profile.photoURL ?? user.photoURL ?? null
  if (account) {
    account.displayName = displayName
    account.photoURL = photoURL
    persistAccounts()
  }
  if (currentMockUser && currentMockUser.uid === user.uid) {
    currentMockUser = createMockUser({
      uid: user.uid,
      email: user.email ?? '',
      displayName,
      photoURL,
    })
  }
}

export async function mockSendPasswordResetEmail(_auth: Auth, email: string) {
  ensureInitialized()
  if (!email.trim().includes('@')) {
    throw makeError('auth/invalid-email', 'Informe um endereço de e-mail válido.')
  }
}

export async function mockSignInWithPopup(_auth: Auth, _provider: AuthProvider) {
  ensureInitialized()
  const uid = 'local-google-driver'
  let account = accounts.get(uid)
  if (!account) {
    account = {
      uid,
      email: 'motorista@expressohorizonte.local',
      password: '',
      displayName: 'Motorista Visitante',
      photoURL: null,
    }
    accounts.set(uid, account)
    persistAccounts()
  }
  currentMockUser = createMockUser(account)
  localStorage.setItem(SESSION_STORAGE_KEY, uid)
  notifyAuthListeners()
  return { user: currentMockUser }
}

export async function mockLinkWithPopup(user: User, _provider: AuthProvider) {
  ensureInitialized()
  return { user }
}

export async function mockReauthenticateWithPopup(user: User, _provider: AuthProvider) {
  ensureInitialized()
  return { user }
}

export async function mockSignInAnonymously(_auth: Auth) {
  ensureInitialized()
  const uid = `local-anon-${crypto.randomUUID().slice(0, 10)}`
  const account: StoredAccount = {
    uid,
    email: '',
    password: '',
    displayName: null,
    photoURL: null,
  }
  accounts.set(uid, account)
  persistAccounts()
  currentMockUser = createMockUser(account)
  localStorage.setItem(SESSION_STORAGE_KEY, uid)
  notifyAuthListeners()
  return { user: currentMockUser }
}

export async function mockSignOut(_auth: Auth) {
  ensureInitialized()
  currentMockUser = null
  localStorage.removeItem(SESSION_STORAGE_KEY)
  notifyAuthListeners()
}

export function mockCollection(_db: unknown, path: string, ...segments: string[]): MockCollectionRef {
  return { kind: 'collection', path: [path, ...segments].join('/') }
}

export function mockDoc(dbOrCol: unknown, ...segments: string[]): MockDocRef {
  if (segments.length === 0 && dbOrCol && typeof dbOrCol === 'object' && 'kind' in dbOrCol && dbOrCol.kind === 'collection') {
    const col = dbOrCol as MockCollectionRef
    const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    return { kind: 'doc', path: `${col.path}/${id}`, id, colPath: col.path }
  }
  const fullPath = segments.join('/')
  const parts = fullPath.split('/')
  const id = parts.pop() ?? ''
  const colPath = parts.join('/')
  return { kind: 'doc', path: fullPath, id, colPath }
}

export function mockWhere(field: string, op: string, value: unknown): MockWhereConstraint {
  return { type: 'where', field, op, value }
}

export function mockOrderBy(field: string, direction: 'asc' | 'desc' = 'asc'): MockOrderByConstraint {
  return { type: 'orderBy', field, direction }
}

export function mockLimit(n: number): MockLimitConstraint {
  return { type: 'limit', n }
}

export function mockQuery(colOrQuery: MockCollectionRef | MockQuery, ...constraints: MockQueryConstraint[]): MockQuery {
  const existing = colOrQuery.kind === 'query' ? colOrQuery.constraints : []
  return { kind: 'query', path: colOrQuery.path, constraints: [...existing, ...constraints] }
}

export function mockServerTimestamp(): ServerTimestampSentinel {
  return { __ehServerTimestamp: true }
}

export async function mockGetDoc(docRef: MockDocRef) {
  ensureInitialized()
  const col = collections.get(docRef.colPath)
  const raw = col?.get(docRef.id)
  return {
    id: docRef.id,
    exists: () => raw !== undefined,
    data: () => (raw ? cloneDoc(raw) : undefined),
  }
}

export async function mockSetDoc(docRef: MockDocRef, data: Record<string, unknown>, options?: { merge?: boolean }) {
  ensureInitialized()
  const col = getCollectionMap(docRef.colPath)
  const now = Timestamp.fromDate(new Date())
  const resolved = resolveSentinels(data, now) as Record<string, unknown>
  const next = options?.merge ? { ...(col.get(docRef.id) ?? {}), ...resolved } : resolved
  col.set(docRef.id, cloneDoc(next))
  persistStore()
  notifyCollectionListeners(docRef.colPath)
}

export async function mockAddDoc(colRef: MockCollectionRef, data: Record<string, unknown>) {
  const docRef = mockDoc(colRef)
  await mockSetDoc(docRef, data)
  return docRef
}

export async function mockUpdateDoc(docRef: MockDocRef, data: Record<string, unknown>) {
  ensureInitialized()
  const col = getCollectionMap(docRef.colPath)
  const existing = col.get(docRef.id)
  if (!existing) {
    throw makeError('not-found', 'Documento não encontrado.')
  }
  const now = Timestamp.fromDate(new Date())
  const resolved = resolveSentinels(data, now) as Record<string, unknown>
  col.set(docRef.id, cloneDoc({ ...existing, ...resolved }))
  persistStore()
  notifyCollectionListeners(docRef.colPath)
}

export async function mockDeleteDoc(docRef: MockDocRef) {
  ensureInitialized()
  const col = collections.get(docRef.colPath)
  if (col) {
    col.delete(docRef.id)
    persistStore()
    notifyCollectionListeners(docRef.colPath)
  }
}

export function mockOnSnapshot(
  target: MockCollectionRef | MockQuery,
  onNext: (snapshot: { docs: Array<{ id: string; data: () => DocumentData }> }) => void,
  _onError?: (error: unknown) => void,
): () => void {
  ensureInitialized()
  const constraints = target.kind === 'query' ? target.constraints : []
  const emit = () => {
    onNext(buildQuerySnapshot(target.path, constraints))
  }
  let listeners = collectionListeners.get(target.path)
  if (!listeners) {
    listeners = new Set()
    collectionListeners.set(target.path, listeners)
  }
  listeners.add(emit)
  queueMicrotask(emit)
  return () => {
    listeners?.delete(emit)
  }
}

export function mockWriteBatch(_db: unknown) {
  const ops: Array<{ docRef: MockDocRef; data: Record<string, unknown>; merge: boolean }> = []
  return {
    set(docRef: MockDocRef, data: Record<string, unknown>, options?: { merge?: boolean }) {
      ops.push({ docRef, data, merge: Boolean(options?.merge) })
    },
    async commit() {
      ensureInitialized()
      const now = Timestamp.fromDate(new Date())
      const touched = new Set<string>()
      for (const op of ops) {
        const col = getCollectionMap(op.docRef.colPath)
        const resolved = resolveSentinels(op.data, now) as Record<string, unknown>
        const next = op.merge ? { ...(col.get(op.docRef.id) ?? {}), ...resolved } : resolved
        col.set(op.docRef.id, cloneDoc(next))
        touched.add(op.docRef.colPath)
      }
      persistStore()
      for (const colPath of touched) {
        notifyCollectionListeners(colPath)
      }
    },
  }
}
