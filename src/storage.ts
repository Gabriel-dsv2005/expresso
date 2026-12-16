import type { Journey } from './app-types'

export type AppView =
  | 'available'
  | 'mine'
  | 'completed'
  | 'transit'
  | 'announcements'
  | 'chat'
  | 'visual-pro'
  | 'privacy'
  | 'admin'
  | 'schedule-editor'

export interface ScheduleSearchFilters {
  term: string
  date: string
  from: string
  to: string
  company: string
  prefix: string
}

export interface ScheduleDraft {
  route: string
  date: string
  company: string
  prefix: string
  notes: string
  journeys: Journey[]
  mentionedUid: string | null
  mentionedName: string | null
  pinnedForMentioned: boolean
  updatedAt: string
}

export interface SessionUiState {
  activeView: AppView
  editingScheduleId: string | null
  activeAdminPanel: 'schedules' | 'conversations' | 'dev-drive'
  activeAdminScheduleTab: 'in-use' | 'free' | 'completed' | 'proofs'
  searchFilters: ScheduleSearchFilters
}

export interface LocalMentionRecord {
  mentionedUid: string | null
  mentionedName: string | null
  pinnedForMentioned: boolean
}

const DRAFT_STORAGE_PREFIX = 'expresso-horizonte-schedule-draft-v1:'
const SESSION_UI_STORAGE_KEY = 'expresso-horizonte-session-ui-v1'
const LOCAL_MENTIONS_KEY = 'expresso-horizonte-local-mentions-v1'

export const COOKIE_LAST_VIEW = 'eh_last_view'
export const COOKIE_LAST_COMPANY = 'eh_last_company'
export const COOKIE_THEME_PREF = 'eh_theme_pref'

const DEFAULT_COOKIE_MAX_AGE = 60 * 60 * 24 * 30 // 30 days

export function setCookie(name: string, value: string, maxAgeSeconds = DEFAULT_COOKIE_MAX_AGE): void {
  try {
    const encodedName = encodeURIComponent(name)
    const encodedValue = encodeURIComponent(value)
    const secureFlag = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${encodedName}=${encodedValue}; path=/; max-age=${Math.max(0, Math.trunc(maxAgeSeconds))}; SameSite=Lax${secureFlag}`
  } catch {
    // Ignore cookie restrictions in sandboxed environments
  }
}

export function getCookie(name: string): string | null {
  try {
    if (typeof document === 'undefined' || !document.cookie) return null
    const target = `${encodeURIComponent(name)}=`
    const parts = document.cookie.split('; ')
    for (const part of parts) {
      if (part.startsWith(target)) {
        return decodeURIComponent(part.slice(target.length))
      }
    }
    return null
  } catch {
    return null
  }
}

export function deleteCookie(name: string): void {
  setCookie(name, '', 0)
}

export function readLocalJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export function writeLocalJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Ignore storage quota errors
  }
}

export function removeLocalItem(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    // Ignore storage errors
  }
}

export function readSessionJson<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export function writeSessionJson(key: string, value: unknown): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Ignore sessionStorage errors
  }
}

export function removeSessionItem(key: string): void {
  try {
    sessionStorage.removeItem(key)
  } catch {
    // Ignore sessionStorage errors
  }
}

export function loadScheduleDraft(uid: string): ScheduleDraft | null {
  const parsed = readLocalJson<Partial<ScheduleDraft>>(`${DRAFT_STORAGE_PREFIX}${uid}`)
  if (!parsed || typeof parsed !== 'object') return null

  const journeys = Array.isArray(parsed.journeys)
    ? parsed.journeys
      .filter((item): item is Journey =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.time === 'string' &&
        typeof item.note === 'string',
      )
      .slice(0, 30)
    : []

  return {
    route: typeof parsed.route === 'string' ? parsed.route : '',
    date: typeof parsed.date === 'string' ? parsed.date : '',
    company: typeof parsed.company === 'string' ? parsed.company : '',
    prefix: typeof parsed.prefix === 'string' ? parsed.prefix : '',
    notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    journeys,
    mentionedUid: typeof parsed.mentionedUid === 'string' && parsed.mentionedUid ? parsed.mentionedUid : null,
    mentionedName: typeof parsed.mentionedName === 'string' && parsed.mentionedName ? parsed.mentionedName : null,
    pinnedForMentioned: parsed.pinnedForMentioned !== false,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
  }
}

export function saveScheduleDraft(uid: string, draft: ScheduleDraft): void {
  writeLocalJson(`${DRAFT_STORAGE_PREFIX}${uid}`, draft)
  if (draft.company.trim()) {
    setCookie(COOKIE_LAST_COMPANY, draft.company.trim())
  }
}

export function clearScheduleDraft(uid: string): void {
  removeLocalItem(`${DRAFT_STORAGE_PREFIX}${uid}`)
}

export function hasDraftContent(draft: ScheduleDraft | null): boolean {
  if (!draft) return false
  return Boolean(
    draft.route.trim() ||
    draft.date.trim() ||
    draft.prefix.trim() ||
    draft.notes.trim() ||
    draft.mentionedUid ||
    draft.journeys.some((item) => item.time.trim() || item.note.trim()),
  )
}

const VALID_VIEWS = new Set<AppView>([
  'available',
  'mine',
  'completed',
  'transit',
  'announcements',
  'chat',
  'visual-pro',
  'privacy',
  'admin',
  'schedule-editor',
])

export function isValidAppView(value: unknown): value is AppView {
  return typeof value === 'string' && VALID_VIEWS.has(value as AppView)
}

export function loadSessionUiState(): Partial<SessionUiState> | null {
  const parsed = readSessionJson<Partial<SessionUiState>>(SESSION_UI_STORAGE_KEY)
  if (!parsed || typeof parsed !== 'object') return null

  const result: Partial<SessionUiState> = {}
  if (isValidAppView(parsed.activeView)) {
    result.activeView = parsed.activeView
  }
  if (typeof parsed.editingScheduleId === 'string' || parsed.editingScheduleId === null) {
    result.editingScheduleId = parsed.editingScheduleId
  }
  if (
    parsed.activeAdminPanel === 'schedules' ||
    parsed.activeAdminPanel === 'conversations' ||
    parsed.activeAdminPanel === 'dev-drive'
  ) {
    result.activeAdminPanel = parsed.activeAdminPanel
  }
  if (
    parsed.activeAdminScheduleTab === 'in-use' ||
    parsed.activeAdminScheduleTab === 'free' ||
    parsed.activeAdminScheduleTab === 'completed' ||
    parsed.activeAdminScheduleTab === 'proofs'
  ) {
    result.activeAdminScheduleTab = parsed.activeAdminScheduleTab
  }
  if (parsed.searchFilters && typeof parsed.searchFilters === 'object') {
    const f = parsed.searchFilters
    result.searchFilters = {
      term: typeof f.term === 'string' ? f.term : '',
      date: typeof f.date === 'string' ? f.date : '',
      from: typeof f.from === 'string' ? f.from : '',
      to: typeof f.to === 'string' ? f.to : '',
      company: typeof f.company === 'string' ? f.company : '',
      prefix: typeof f.prefix === 'string' ? f.prefix : '',
    }
  }
  return result
}

export function saveSessionUiState(state: SessionUiState): void {
  writeSessionJson(SESSION_UI_STORAGE_KEY, state)
  if (state.activeView !== 'schedule-editor') {
    setCookie(COOKIE_LAST_VIEW, state.activeView)
  }
}

export function clearSessionUiState(): void {
  removeSessionItem(SESSION_UI_STORAGE_KEY)
}

export function loadLocalMentions(): Record<string, LocalMentionRecord> {
  const parsed = readLocalJson<Record<string, unknown>>(LOCAL_MENTIONS_KEY)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  const result: Record<string, LocalMentionRecord> = {}
  for (const [scheduleId, entry] of Object.entries(parsed)) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const mentionedUid = typeof record.mentionedUid === 'string' && record.mentionedUid ? record.mentionedUid : null
    const mentionedName = typeof record.mentionedName === 'string' && record.mentionedName ? record.mentionedName : null
    if (!mentionedUid) continue
    result[scheduleId] = {
      mentionedUid,
      mentionedName,
      pinnedForMentioned: record.pinnedForMentioned !== false,
    }
  }
  return result
}

export function saveLocalMention(scheduleId: string, record: LocalMentionRecord | null): void {
  const all = loadLocalMentions()
  if (record && record.mentionedUid) {
    all[scheduleId] = record
  } else {
    delete all[scheduleId]
  }
  writeLocalJson(LOCAL_MENTIONS_KEY, all)
}
