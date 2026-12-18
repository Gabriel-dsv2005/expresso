import './style.css'
import { initializeAnnouncements } from './announcements'
import { createAppTemplate } from './app-template'
import type {
  ChatMessage,
  CheckInStatus,
  CompletedTrip,
  CompletedTripReport,
  ConversationSummary,
  GroupChat,
  Journey,
  JourneyCheckIn,
  MessageReplyRef,
  PhotoHostingMode,
  Schedule,
  TripPhotoAttachment,
  TripReportAnswers,
  UserProfile,
  YesNoAnswer,
} from './app-types'
import { enableEnterToSend } from './chat-input'
import { formatDate, formatDatePart, formatDateTimeSafe } from './date-format'
import { firebaseErrorMessage } from './firebase-errors'
import { getChatMessage, getCompletedTrip, getGroupChat, getProfile, getSchedule } from './firestore-mappers'
import { escapeHtml } from './html'
import {
  getNotificationPermission,
  isNotificationsEnabled,
  notifySystem,
  requestSystemNotificationPermission,
  setNotificationsEnabled,
} from './notifications'
import { initializeThemeToggle } from './theme'
import { startUpdatePrompt } from './update-prompt'
import { initializeTransitSearch } from './transit-search'
import {
  type AppView,
  COOKIE_LAST_COMPANY,
  COOKIE_LAST_VIEW,
  clearScheduleDraft,
  clearSessionUiState,
  getCookie,
  hasDraftContent,
  isValidAppView,
  loadLocalMentions,
  loadScheduleDraft,
  loadSessionUiState,
  saveLocalMention,
  saveScheduleDraft,
  saveSessionUiState,
} from './storage'
import { initializeVisualPro } from './visual-pro'
import { initializePrivacySupport } from './privacy-support'
import { initializeWorkspace, type ProofHostingPreference } from './workspace-ui'
import {
  buildWorkspaceGoogleProvider,
  captureGoogleCredentialToken,
  clearGoogleWorkspaceToken,
  confirmWorkspaceAction,
  deletePersonalDriveFile,
  formatBytes,
  getDriveImageCandidates,
  getDrivePreviewThumbnailUrl,
  hasGoogleWorkspaceToken,
} from './google-workspace'
import { prefixCompanies, prefixEntries, type PrefixEntry } from './prefix-directory'
import { normalizeSearch } from './search'
import { isDeveloperAccount } from './roles'
import {
  addDoc,
  collection,
  createUserWithEmailAndPassword,
  deleteDoc,
  doc,
  firebaseAuth,
  firestore,
  getDoc,
  limit,
  onAuthStateChanged,
  onSnapshot,
  orderBy,
  query,
  sendPasswordResetEmail,
  serverTimestamp,
  setDoc,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateDoc,
  updateProfile,
  where,
  writeBatch,
  type User,
} from './firebase'

const schedulesKey = 'expresso-horizonte-escalas'
const accountsKey = 'expresso-horizonte-contas'
const localCompletedTripsKey = 'expresso-horizonte-completed-trips-v1'
const app = document.querySelector<HTMLDivElement>('#app')

if (!app) throw new Error('Elemento principal da aplicação não encontrado.')

startUpdatePrompt()

let currentUser: User | null = null
let currentProfile: UserProfile | null = null
let isAdmin = false
let isDeveloper = false
let toastTimer: number | undefined
let schedules: Schedule[] = []
let completedTrips: CompletedTrip[] = []
let localCompletedTrips: CompletedTrip[] = []
let completedTripsRulesPending = false
let scheduleMentionRulesPending = false
let activeView: AppView = 'available'
let scheduleEditorReturnView: AppView = 'available'
let restoredEditingScheduleId: string | null = null
let activeAdminPanel: 'schedules' | 'conversations' | 'dev-drive' = 'schedules'
let activeAdminScheduleTab: 'in-use' | 'free' | 'completed' | 'proofs' = 'in-use'
let authMode: 'login' | 'signup' = 'login'
let setupUser: User | null = null
let registrationInProgress = false
let handledAuthUid: string | null = null
let authRevision = 0
let sessionReady = false
const localGroupsKey = 'expresso-horizonte-local-groups-v1'
const localGroupMessagesPrefix = 'expresso-horizonte-local-group-msgs-v1:'
let selectedChatUid: string | null = null
let selectedChatTarget: { kind: 'private'; uid: string } | { kind: 'group'; groupId: string } | null = null
let chatFilter: 'all' | 'groups' | 'private' = 'all'
let editingScheduleId: string | null = null
let selectedMentionUid: string | null = null
let selectedMentionName: string | null = null
let activeCheckInTarget: { scheduleId: string; index: number } | null = null
let activeReportScheduleId: string | null = null
let activeReportCanStartNew = false
let chatMessages: ChatMessage[] = []
let legacyChatMessages: ChatMessage[] = []
let teamProfiles: UserProfile[] = []
let conversations = new Map<string, ConversationSummary>()
let groupChats: GroupChat[] = []
let localGroupChats: GroupChat[] = []
let groupChatsRulesPending = false
let directoryReady = false
let conversationsReady = false
let activeReplyTo: MessageReplyRef | null = null
let pendingPhotoFile: File | null = null
let pendingPhotoPreviewUrl: string | null = null
let pendingCheckInPhotoFile: File | null = null
let pendingCheckInPhotoPreviewUrl: string | null = null
let existingCheckInPhoto: TripPhotoAttachment | null = null
let pendingReportPhotoFile: File | null = null
let pendingReportPhotoPreviewUrl: string | null = null
let stagedReportPhotos: TripPhotoAttachment[] = []
let editingGroupId: string | null = null
let mentionPopoverMatches: UserProfile[] = []
let mentionPopoverActiveIndex = 0
let mentionQueryRange: { start: number; end: number } | null = null

let scheduleNotifBaselineReady = false
const notifiedScheduleMentions = new Set<string>()
let conversationsNotifBaselineReady = false
const seenConversationActivity = new Map<string, number>()
let groupsNotifBaselineReady = false
const seenGroupActivity = new Map<string, number>()

let unsubscribeSchedules: (() => void) | null = null
let unsubscribeCompletedTrips: (() => void) | null = null
let unsubscribeMessages: (() => void) | null = null
let unsubscribeLegacyMessages: (() => void) | null = null
let unsubscribeDirectory: (() => void) | null = null
let unsubscribeConversations: (() => void) | null = null
let unsubscribeGroups: (() => void) | null = null
let searchFilters = { term: '', date: '', from: '', to: '', company: '', prefix: '' }
let activePrefixCompany = 'all'
let visiblePrefixMatches: PrefixEntry[] = []
let activePrefixIndex = -1
const prefixSuggestionLimit = 50

app.innerHTML = createAppTemplate(prefixEntries.length.toLocaleString('pt-BR'), prefixCompanies.length)
enableEnterToSend()
const transitSearch = initializeTransitSearch()

const scheduleList = document.querySelector<HTMLDivElement>('#schedule-list')!
const checkInDialog = document.querySelector<HTMLDialogElement>('#checkin-dialog')!
const reportDialog = document.querySelector<HTMLDialogElement>('#report-dialog')!
const toast = document.querySelector<HTMLDivElement>('#toast')!
const searchInput = document.querySelector<HTMLInputElement>('#schedule-search')!
const scheduleForm = document.querySelector<HTMLFormElement>('#schedule-form')!
const journeyFields = document.querySelector<HTMLDivElement>('#journey-fields')!
const prefixInput = document.querySelector<HTMLInputElement>('#prefix-input')!
const prefixOptions = document.querySelector<HTMLDivElement>('#prefix-options')!
const prefixToggle = document.querySelector<HTMLButtonElement>('#prefix-toggle')!
const mentionSearchInput = document.querySelector<HTMLInputElement>('#mention-user-search')!
const mentionUserList = document.querySelector<HTMLDivElement>('#mention-user-list')!
const mentionSelectedPreview = document.querySelector<HTMLDivElement>('#mention-selected-preview')!
const mentionPinCheckbox = document.querySelector<HTMLInputElement>('#mention-pin-checkbox')!
const scheduleEditorSummary = document.querySelector<HTMLDivElement>('#schedule-editor-summary')!
const scheduleDraftStatus = document.querySelector<HTMLParagraphElement>('#schedule-draft-status')!
const clearScheduleDraftButton = document.querySelector<HTMLButtonElement>('#clear-schedule-draft')!
const scheduleEditorNav = document.querySelector<HTMLButtonElement>('#schedule-editor-nav')!
const menuToggle = document.querySelector<HTMLButtonElement>('#menu-toggle')!
const sidebarBackdrop = document.querySelector<HTMLButtonElement>('#sidebar-backdrop')!
const visualPro = initializeVisualPro(showToast)
initializeThemeToggle(() => visualPro.resetToDefaultIfPro())
const announcements = initializeAnnouncements(showToast)
const privacySupport = initializePrivacySupport(showToast)
const workspaceUi = initializeWorkspace(showToast, {
  onProofsChange: () => {
    render()
    if (reportDialog.open && activeReportScheduleId) {
      const openSchedule = schedules.find((item) => item.id === activeReportScheduleId)
      if (openSchedule) renderReportExistingPhotos(openSchedule)
    }
  },
  onTokenStateChange: () => refreshDriveConnectHints(),
})

function syncSessionUiStorage() {
  if (!sessionReady) return
  saveSessionUiState({
    activeView,
    editingScheduleId,
    activeAdminPanel,
    activeAdminScheduleTab,
    searchFilters: { ...searchFilters },
  })
}

function getAvailableMentionProfiles(): UserProfile[] {
  const byUid = new Map<string, UserProfile>()
  for (const profile of teamProfiles) {
    byUid.set(profile.uid, profile)
  }
  if (currentProfile && !byUid.has(currentProfile.uid)) {
    byUid.set(currentProfile.uid, currentProfile)
  }
  return [...byUid.values()].sort((left, right) => left.displayName.localeCompare(right.displayName, 'pt-BR'))
}

function readEditorJourneys(): Journey[] {
  return [...journeyFields.querySelectorAll<HTMLDivElement>('.journey-form-row')].map((row) => ({
    time: row.querySelector<HTMLInputElement>('input[name="journeyTime"]')?.value ?? '',
    note: row.querySelector<HTMLInputElement>('input[name="journeyNote"]')?.value.trim() ?? '',
  }))
}

function renderMentionPicker() {
  const profiles = getAvailableMentionProfiles()
  const rawQuery = mentionSearchInput.value.trim().replace(/^@+/, '')
  const queryText = normalizeSearch(rawQuery)
  const filtered = profiles.filter((profile) =>
    !queryText || normalizeSearch(profile.displayName).includes(queryText),
  )

  if (selectedMentionUid) {
    const selectedProfile = profiles.find((profile) => profile.uid === selectedMentionUid)
    const displayName = selectedProfile?.displayName || selectedMentionName || 'Conta selecionada'
    selectedMentionName = displayName
    mentionSelectedPreview.classList.remove('is-hidden')
    mentionSelectedPreview.innerHTML = `
      <div class="mention-selected-info">
        <span class="mention-avatar">${escapeHtml(displayName.charAt(0).toUpperCase())}</span>
        <div>
          <strong>@${escapeHtml(displayName)}</strong>
          <small>${mentionPinCheckbox.checked ? 'Ficará fixada no topo de Escalas livres' : 'Menção sem fixação no topo'}</small>
        </div>
      </div>
      <button type="button" class="mention-clear-button" id="clear-mention-user">Remover</button>
    `
    mentionPinCheckbox.disabled = false
  } else {
    mentionSelectedPreview.classList.add('is-hidden')
    mentionSelectedPreview.innerHTML = ''
    mentionPinCheckbox.disabled = true
  }

  if (profiles.length === 0) {
    mentionUserList.innerHTML = '<div class="mention-empty">Carregando contas da equipe...</div>'
    return
  }

  if (filtered.length === 0) {
    mentionUserList.innerHTML = `<div class="mention-empty">Nenhuma conta encontrada para “${escapeHtml(rawQuery)}”.</div>`
    return
  }

  mentionUserList.innerHTML = filtered.map((profile) => {
    const isSelected = profile.uid === selectedMentionUid
    const isSelf = profile.uid === currentUser?.uid
    const roleLabel = profile.isAdmin ? 'Admin' : 'Motorista'
    return `
      <button type="button" class="mention-user-option ${isSelected ? 'active' : ''}" role="option" aria-selected="${isSelected}" data-mention-uid="${escapeHtml(profile.uid)}">
        <span class="mention-avatar">${escapeHtml(profile.displayName.charAt(0).toUpperCase())}</span>
        <span class="mention-user-text">
          <strong>@${escapeHtml(profile.displayName)}${isSelf ? ' (você)' : ''}</strong>
          <small>${roleLabel}</small>
        </span>
        <span class="mention-option-state">${isSelected ? 'Selecionado' : 'Mencionar'}</span>
      </button>`
  }).join('')
}

function renderScheduleEditorSummary() {
  const data = new FormData(scheduleForm)
  const route = String(data.get('route') ?? '').trim()
  const date = String(data.get('date') ?? '').trim()
  const company = String(data.get('company') ?? '').trim()
  const prefix = String(data.get('prefix') ?? '').trim()
  const journeys = readEditorJourneys()
  const validJourneys = journeys.filter((item) => item.time && item.note)

  scheduleEditorSummary.innerHTML = `
    <div class="editor-summary-row"><span>Linha / destino</span><strong>${escapeHtml(route || 'A definir')}</strong></div>
    <div class="editor-summary-row"><span>Data da viagem</span><strong>${escapeHtml(date ? formatDate(date) : 'A definir')}</strong></div>
    <div class="editor-summary-row"><span>Empresa / carro</span><strong>${escapeHtml(company || 'Expresso Horizonte')}${prefix ? ` · ${escapeHtml(prefix)}` : ''}</strong></div>
    <div class="editor-summary-row"><span>Etapas preenchidas</span><strong>${validJourneys.length}/${journeys.length}${validJourneys[0]?.time ? ` · início ${escapeHtml(validJourneys[0].time)}` : ''}</strong></div>
    <div class="editor-summary-row"><span>Conta mencionada</span><strong>${selectedMentionUid ? `@${escapeHtml(selectedMentionName || 'Equipe')}${mentionPinCheckbox.checked ? ' (fixada)' : ''}` : 'Nenhuma menção'}</strong></div>
  `

  if (editingScheduleId) {
    scheduleDraftStatus.textContent = 'Modo edição: alterações são salvas ao confirmar.'
    clearScheduleDraftButton.classList.add('is-hidden')
  } else if (currentUser) {
    const draft = loadScheduleDraft(currentUser.uid)
    const hasDraft = hasDraftContent(draft)
    scheduleDraftStatus.textContent = hasDraft
      ? 'Rascunho salvo automaticamente no navegador.'
      : 'Rascunho automático ativado durante o preenchimento.'
    clearScheduleDraftButton.classList.toggle('is-hidden', !hasDraft)
  } else {
    scheduleDraftStatus.textContent = ''
    clearScheduleDraftButton.classList.add('is-hidden')
  }
}

function persistCurrentScheduleDraft() {
  if (!currentUser || editingScheduleId || activeView !== 'schedule-editor') {
    renderScheduleEditorSummary()
    return
  }
  const data = new FormData(scheduleForm)
  const draft = {
    route: String(data.get('route') ?? ''),
    date: String(data.get('date') ?? ''),
    company: String(data.get('company') ?? ''),
    prefix: String(data.get('prefix') ?? ''),
    notes: String(data.get('notes') ?? ''),
    journeys: readEditorJourneys(),
    mentionedUid: selectedMentionUid,
    mentionedName: selectedMentionUid ? selectedMentionName : null,
    pinnedForMentioned: mentionPinCheckbox.checked,
    updatedAt: new Date().toISOString(),
  }
  if (hasDraftContent(draft)) {
    saveScheduleDraft(currentUser.uid, draft)
  } else {
    clearScheduleDraft(currentUser.uid)
  }
  renderScheduleEditorSummary()
}

function setPrefixPickerOpen(open: boolean) {
  prefixOptions.hidden = !open
  prefixInput.setAttribute('aria-expanded', String(open))
  prefixToggle.setAttribute('aria-expanded', String(open))
  prefixOptions.closest('.schedule-editor-card')?.classList.toggle('is-dropdown-open', open)
  prefixOptions.closest('.schedule-editor-main')?.classList.toggle('is-dropdown-open', open)
  if (!open) {
    activePrefixIndex = -1
    prefixInput.removeAttribute('aria-activedescendant')
  }
}

function renderPrefixOptions() {
  const search = normalizeSearch(prefixInput.value.trim())
  const matches = prefixEntries.filter((entry) => {
    const matchesCompany = activePrefixCompany === 'all' || entry.company === activePrefixCompany
    const matchesSearch = !search ||
      entry.prefix.includes(search) ||
      normalizeSearch(entry.company).includes(search)
    return matchesCompany && matchesSearch
  })
  visiblePrefixMatches = matches.slice(0, prefixSuggestionLimit)
  activePrefixIndex = -1

  const tabs = [
    { value: 'all', label: 'Todas', count: prefixEntries.length },
    ...prefixCompanies.map((company) => ({
      value: company,
      label: company,
      count: prefixEntries.filter((entry) => entry.company === company).length,
    })),
  ].map((tab) => `
    <button type="button" class="prefix-tab ${activePrefixCompany === tab.value ? 'active' : ''}"
      role="tab" aria-selected="${activePrefixCompany === tab.value}" data-prefix-company="${escapeHtml(tab.value)}">
      ${escapeHtml(tab.label)} <span>${tab.count}</span>
    </button>
  `).join('')
  const options = visiblePrefixMatches.map((prefix, index) => `
    <button type="button" class="prefix-option" id="prefix-option-${index}" role="option"
      aria-selected="false" data-prefix-option="${index}">
      <strong>${escapeHtml(prefix.prefix)}</strong><span>${escapeHtml(prefix.company)}</span>
    </button>
  `).join('')
  const results = matches.length === 0
    ? `<div class="prefix-no-results">Nenhum resultado encontrado. Você pode usar “${escapeHtml(prefixInput.value.trim())}”.</div>`
    : options
  const status = matches.length > 0
    ? `${matches.length > prefixSuggestionLimit
      ? `Exibindo ${prefixSuggestionLimit} de ${matches.length.toLocaleString('pt-BR')} resultados. Refine a pesquisa.`
      : `${matches.length.toLocaleString('pt-BR')} ${matches.length === 1 ? 'resultado' : 'resultados'}`}`
    : 'A lista continua pesquisável pelo prefixo ou empresa.'

  prefixOptions.innerHTML = `
    <div class="prefix-tabs" role="tablist" aria-label="Filtrar por empresa">${tabs}</div>
    <div id="prefix-results" class="prefix-results" role="listbox" aria-label="Prefixos disponíveis">${results}</div>
    <div class="prefix-results-count">${status}</div>
  `
  setPrefixPickerOpen(true)
}

function setActivePrefix(index: number) {
  if (visiblePrefixMatches.length === 0) return
  activePrefixIndex = Math.max(0, Math.min(index, visiblePrefixMatches.length - 1))
  prefixOptions.querySelectorAll<HTMLButtonElement>('.prefix-option').forEach((option, optionIndex) => {
    option.setAttribute('aria-selected', String(optionIndex === activePrefixIndex))
  })
  prefixInput.setAttribute('aria-activedescendant', `prefix-option-${activePrefixIndex}`)
  prefixOptions.querySelector<HTMLButtonElement>(`#prefix-option-${activePrefixIndex}`)?.scrollIntoView({ block: 'nearest' })
}

function selectPrefix(index: number) {
  const entry = visiblePrefixMatches[index]
  if (!entry) return
  prefixInput.value = entry.prefix
  document.querySelector<HTMLInputElement>('#schedule-company')!.value = entry.company
  setPrefixPickerOpen(false)
}

function updateJourneyRowLabels() {
  const rows = [...journeyFields.querySelectorAll<HTMLDivElement>('.journey-form-row')]
  rows.forEach((row, index) => {
    row.querySelector<HTMLSpanElement>('.journey-step')!.textContent = String(index + 1).padStart(2, '0')
    const removeButton = row.querySelector<HTMLButtonElement>('.remove-journey')
    if (removeButton) removeButton.disabled = rows.length === 1
  })
}

function addJourneyRow(time = '', note = '') {
  const row = document.createElement('div')
  row.className = 'journey-form-row'
  row.innerHTML = `
    <span class="journey-step"></span>
    <label class="journey-input-label">Horário <b>*</b><input name="journeyTime" type="time" required></label>
    <label class="journey-input-label">Atividade / destino <b>*</b><input name="journeyNote" type="text" placeholder="Ex.: Saindo do terminal ou Intervalo" required maxlength="100"></label>
    <button class="remove-journey" type="button" aria-label="Remover etapa">×</button>
  `
  row.querySelector<HTMLInputElement>('input[name="journeyTime"]')!.value = time
  row.querySelector<HTMLInputElement>('input[name="journeyNote"]')!.value = note
  journeyFields.append(row)
  updateJourneyRowLabels()
}

function showToast(message: string) {
  toast.textContent = message
  toast.classList.add('visible')
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 3200)
}

function setAuthError(message: string) {
  document.querySelector<HTMLElement>('#auth-error')!.textContent = message
}

function showAuthContent(view: 'form' | 'profile' | 'loading') {
  const loading = document.querySelector<HTMLElement>('#auth-loading')!
  const content = document.querySelector<HTMLElement>('#auth-content')!
  const formView = document.querySelector<HTMLElement>('#auth-form-view')!
  const profileView = document.querySelector<HTMLElement>('#profile-setup')!
  const errorSignout = document.querySelector<HTMLButtonElement>('#auth-error-signout')!
  loading.classList.toggle('is-hidden', view !== 'loading')
  content.classList.toggle('is-hidden', view === 'loading')
  formView.classList.toggle('is-hidden', view !== 'form')
  profileView.classList.toggle('is-hidden', view !== 'profile')
  errorSignout.classList.toggle('is-hidden', view !== 'form' || !firebaseAuth.currentUser)
  setAuthError('')
}

function clearCloudListeners() {
  unsubscribeSchedules?.()
  unsubscribeCompletedTrips?.()
  unsubscribeMessages?.()
  unsubscribeLegacyMessages?.()
  unsubscribeDirectory?.()
  unsubscribeConversations?.()
  unsubscribeGroups?.()
  unsubscribeSchedules = null
  unsubscribeCompletedTrips = null
  unsubscribeMessages = null
  unsubscribeLegacyMessages = null
  unsubscribeDirectory = null
  unsubscribeConversations = null
  unsubscribeGroups = null
}

function listenSchedules() {
  unsubscribeSchedules?.()
  scheduleNotifBaselineReady = false
  notifiedScheduleMentions.clear()
  unsubscribeSchedules = onSnapshot(collection(firestore, 'schedules'), (snapshot) => {
    const localMentions = loadLocalMentions()
    schedules = snapshot.docs.map((docSnap) => {
      const parsed = getSchedule(docSnap)
      const localMention = localMentions[parsed.id]
      if (!parsed.mentionedUid && localMention) {
        return {
          ...parsed,
          mentionedUid: localMention.mentionedUid,
          mentionedName: localMention.mentionedName,
          pinnedForMentioned: localMention.pinnedForMentioned,
        }
      }
      return parsed
    })

    if (currentUser) {
      if (!scheduleNotifBaselineReady) {
        for (const s of schedules) {
          if (s.mentionedUid === currentUser.uid) notifiedScheduleMentions.add(s.id)
        }
        scheduleNotifBaselineReady = true
      } else {
        for (const s of schedules) {
          if (s.mentionedUid === currentUser.uid && !notifiedScheduleMentions.has(s.id)) {
            notifiedScheduleMentions.add(s.id)
            notifySystem({
              title: 'Você foi mencionado em uma escala',
              body: `${s.route}${s.date ? ` · ${formatDate(s.date)}` : ''}${s.pinnedForMentioned ? ' (fixada no topo)' : ''}`,
              tag: `schedule-mention-${s.id}`,
              onClick: () => {
                activeView = 'available'
                render()
              },
            })
          }
        }
      }
    }

    if (restoredEditingScheduleId) {
      const targetId = restoredEditingScheduleId
      restoredEditingScheduleId = null
      const found = schedules.find((item) => item.id === targetId)
      if (found && isAdmin) {
        openScheduleEditor(found, 'admin')
        return
      }
    }
    render()
  }, (error) => {
    console.error('Não foi possível sincronizar as escalas.', error)
    showToast(`Erro ao carregar escalas: ${firebaseErrorMessage(error)}`)
  })
}

function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const code = 'code' in error && typeof error.code === 'string' ? error.code : ''
  const message = 'message' in error && typeof error.message === 'string' ? error.message : ''
  return code === 'permission-denied' ||
    code === 'firestore/permission-denied' ||
    message.toLowerCase().includes('missing or insufficient permissions')
}

function loadLocalCompletedTrips(): CompletedTrip[] {
  try {
    const raw = localStorage.getItem(localCompletedTripsKey)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is CompletedTrip => Boolean(item) && typeof item === 'object' && typeof (item as CompletedTrip).id === 'string')
      .map((item) => ({ ...item, completedAt: null, storageSource: 'local' as const }))
  } catch {
    return []
  }
}

function saveLocalCompletedTrips(trips: CompletedTrip[]) {
  localCompletedTrips = trips
  try {
    localStorage.setItem(localCompletedTripsKey, JSON.stringify(trips.slice(0, 100)))
  } catch {
    // Ignore storage errors
  }
}

function tripTimestampMillis(trip: CompletedTrip): number {
  if (trip.completedAt) return trip.completedAt.toMillis()
  if (trip.completedAtIso) {
    const parsed = Date.parse(trip.completedAtIso)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

function getAllCompletedTrips(scope: 'mine' | 'team' = 'team'): CompletedTrip[] {
  const onlyOwn = scope === 'mine' || !isAdmin
  const byId = new Map<string, CompletedTrip>()

  for (const trip of localCompletedTrips) {
    if (!onlyOwn || trip.driverUid === currentUser?.uid) {
      byId.set(trip.id, { ...trip, storageSource: 'local' })
    }
  }

  for (const schedule of schedules) {
    for (const report of schedule.completedReports) {
      if (!report.report) continue
      const ownerUid = report.driverUid ?? ''
      if (onlyOwn && ownerUid !== currentUser?.uid) continue
      byId.set(report.id, {
        id: report.id,
        scheduleId: schedule.id,
        route: schedule.route,
        company: schedule.company,
        date: schedule.date,
        time: schedule.time,
        prefix: schedule.prefix,
        notes: schedule.notes,
        journeys: schedule.journeys,
        driverUid: ownerUid,
        driverName: report.driverName,
        checkIns: report.checkIns,
        report: report.report,
        photos: report.photos ?? [],
        completedAt: null,
        completedAtIso: report.completedAt,
        storageSource: 'schedule',
      })
    }
  }

  for (const trip of completedTrips) {
    if (onlyOwn && trip.driverUid !== currentUser?.uid) continue
    byId.set(trip.id, { ...trip, storageSource: 'collection' })
  }

  return [...byId.values()]
    .sort((left, right) => tripTimestampMillis(right) - tripTimestampMillis(left))
    .slice(0, 100)
}

function listenCompletedTrips() {
  if (!currentUser) return
  unsubscribeCompletedTrips?.()
  completedTripsRulesPending = false
  localCompletedTrips = loadLocalCompletedTrips()
  const completedQuery = isAdmin
    ? query(collection(firestore, 'completedTrips'), orderBy('completedAt', 'desc'), limit(100))
    : query(collection(firestore, 'completedTrips'), where('driverUid', '==', currentUser.uid))
  unsubscribeCompletedTrips = onSnapshot(completedQuery, (snapshot) => {
    completedTripsRulesPending = false
    completedTrips = snapshot.docs
      .map(getCompletedTrip)
      .sort((left, right) => (right.completedAt?.toMillis() ?? 0) - (left.completedAt?.toMillis() ?? 0))
      .slice(0, 100)
    render()
  }, (error) => {
    if (isPermissionDeniedError(error)) {
      completedTripsRulesPending = true
      unsubscribeCompletedTrips?.()
      unsubscribeCompletedTrips = null
      console.warn('Coleção completedTrips aguardando publicação das regras; usando modo compatível em schedules.')
      render()
      return
    }
    console.error('Não foi possível carregar as escalas concluídas.', error)
    showToast(`Erro ao carregar escalas concluídas: ${firebaseErrorMessage(error)}`)
  })
}

function conversationIdFor(firstUid: string, secondUid: string) {
  return [firstUid, secondUid].sort().join('--')
}

function loadLocalGroupChats(): GroupChat[] {
  try {
    const raw = localStorage.getItem(localGroupsKey)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((g): g is GroupChat => Boolean(g) && typeof g === 'object' && typeof (g as GroupChat).id === 'string')
      .map((g) => ({ ...g, createdAt: null, lastMessageAt: null }))
  } catch {
    return []
  }
}

function saveLocalGroupChats(groups: GroupChat[]) {
  localGroupChats = groups
  try {
    localStorage.setItem(localGroupsKey, JSON.stringify(groups.slice(0, 60)))
  } catch {
    // Ignore storage errors
  }
}

function loadLocalGroupMessages(groupId: string): ChatMessage[] {
  try {
    const raw = localStorage.getItem(`${localGroupMessagesPrefix}${groupId}`)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map((m, idx) => getChatMessage(typeof (m as { id?: string }).id === 'string' ? (m as { id: string }).id : `lg-${idx}`, m as Record<string, unknown>))
  } catch {
    return []
  }
}

function saveLocalGroupMessages(groupId: string, messages: ChatMessage[]) {
  try {
    const serializable = messages.slice(-150).map((m) => ({
      ...m,
      createdAt: null,
      createdAtIso: m.createdAtIso || (m.createdAt ? m.createdAt.toDate().toISOString() : new Date().toISOString()),
    }))
    localStorage.setItem(`${localGroupMessagesPrefix}${groupId}`, JSON.stringify(serializable))
  } catch {
    // Ignore storage errors
  }
}

function getAllGroupChats(): GroupChat[] {
  const byId = new Map<string, GroupChat>()
  for (const g of localGroupChats) {
    if (isAdmin || g.members.includes(currentUser?.uid ?? '')) {
      byId.set(g.id, g)
    }
  }
  for (const g of groupChats) {
    byId.set(g.id, g)
  }
  return [...byId.values()].sort((a, b) => (b.lastMessageAt?.toMillis() ?? 0) - (a.lastMessageAt?.toMillis() ?? 0) || a.name.localeCompare(b.name, 'pt-BR'))
}

function extractMentionedUidsFromText(text: string): string[] {
  const normalizedText = normalizeSearch(text)
  if (!normalizedText.includes('@')) return []
  const mentioned: string[] = []
  for (const profile of getAvailableMentionProfiles()) {
    const nameNorm = normalizeSearch(profile.displayName)
    if (!nameNorm) continue
    if (normalizedText.includes(`@${nameNorm}`)) {
      mentioned.push(profile.uid)
    }
  }
  return [...new Set(mentioned)].slice(0, 30)
}

function highlightMentionsHtml(rawText: string): string {
  const profiles = getAvailableMentionProfiles()
  if (profiles.length === 0 || !rawText.includes('@')) {
    return escapeHtml(rawText)
  }
  const escapedNames = profiles
    .map((p) => p.displayName.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (escapedNames.length === 0) return escapeHtml(rawText)

  const pattern = new RegExp(`(@(?:${escapedNames.join('|')}))`, 'gi')
  const parts = rawText.split(pattern)
  return parts.map((part) => {
    if (part.startsWith('@') && profiles.some((p) => `@${p.displayName.trim().toLowerCase()}` === part.toLowerCase())) {
      const isSelf = currentProfile && `@${currentProfile.displayName.trim().toLowerCase()}` === part.toLowerCase()
      return `<span class="chat-mention-tag ${isSelf ? 'is-self' : ''}">${escapeHtml(part)}</span>`
    }
    return escapeHtml(part)
  }).join('')
}

function updateNotificationButtonsUi() {
  const perm = getNotificationPermission()
  const active = isNotificationsEnabled()
  const topBtn = document.querySelector<HTMLButtonElement>('#topbar-notification-btn')
  const topLabel = document.querySelector<HTMLElement>('#topbar-notification-label')
  const chatBtn = document.querySelector<HTMLButtonElement>('#chat-notification-toggle')

  if (topBtn && topLabel) {
    topBtn.classList.toggle('is-active', active)
    topBtn.classList.toggle('is-denied', perm === 'denied')
    topLabel.textContent = perm === 'unsupported'
      ? 'Sem alertas'
      : perm === 'denied'
        ? 'Bloqueado'
        : active
          ? 'Alertas ativos'
          : 'Ativar alertas'
  }
  if (chatBtn) {
    chatBtn.classList.toggle('is-active', active)
    chatBtn.textContent = perm === 'unsupported'
      ? 'Notificações indisponíveis'
      : perm === 'denied'
        ? 'Notificações bloqueadas'
        : active
          ? 'Notificações ativas'
          : 'Ativar notificações'
  }
}

async function handleNotificationToggleClick() {
  const perm = getNotificationPermission()
  if (perm === 'unsupported') {
    showToast('Seu navegador não suporta notificações do sistema.')
    return
  }
  if (perm === 'denied') {
    showToast('As notificações estão bloqueadas nas permissões do navegador.')
    return
  }
  if (perm === 'granted') {
    const next = !isNotificationsEnabled()
    setNotificationsEnabled(next)
    updateNotificationButtonsUi()
    if (next) {
      notifySystem({
        title: 'Expresso Horizonte',
        body: 'Você receberá avisos aqui quando for mencionado ou receber uma mensagem privada.',
        tag: 'notif-enabled-check',
      })
      showToast('Notificações do sistema ativadas!')
    } else {
      showToast('Notificações do sistema pausadas.')
    }
    return
  }

  const nextPerm = await requestSystemNotificationPermission()
  updateNotificationButtonsUi()
  if (nextPerm === 'granted') {
    notifySystem({
      title: 'Expresso Horizonte',
      body: 'Notificações ativadas para mensagens privadas e menções!',
      tag: 'notif-permission-granted',
    })
    showToast('Notificações do sistema ativadas!')
  } else {
    showToast('Permissão de notificações não foi concedida.')
  }
}

function setComposerEnabled(enabled: boolean, placeholderText: string) {
  const driverInput = document.querySelector<HTMLTextAreaElement>('#driver-chat-input')
  const driverSubmit = document.querySelector<HTMLButtonElement>('#driver-chat-form button[type="submit"]')
  const photoBtn = document.querySelector<HTMLButtonElement>('#toggle-photo-proof')
  const mentionBtn = document.querySelector<HTMLButtonElement>('#insert-mention-btn')
  if (driverInput) {
    driverInput.disabled = !enabled
    driverInput.placeholder = placeholderText
  }
  if (driverSubmit) driverSubmit.disabled = !enabled
  if (photoBtn) photoBtn.disabled = !enabled
  if (mentionBtn) mentionBtn.disabled = !enabled
}

function clearReplyPreview() {
  activeReplyTo = null
  const preview = document.querySelector<HTMLDivElement>('#chat-reply-preview')
  if (preview) preview.classList.add('is-hidden')
}

function setReplyTarget(message: ChatMessage) {
  activeReplyTo = {
    messageId: message.id,
    senderName: message.senderName,
    text: (message.text || (message.photoUrl ? 'Foto de comprovante' : '')).slice(0, 140),
  }
  const preview = document.querySelector<HTMLDivElement>('#chat-reply-preview')
  const senderEl = document.querySelector<HTMLElement>('#chat-reply-preview-sender')
  const textEl = document.querySelector<HTMLElement>('#chat-reply-preview-text')
  if (preview && senderEl && textEl) {
    senderEl.textContent = `Respondendo a ${activeReplyTo.senderName}`
    textEl.textContent = activeReplyTo.text
    preview.classList.remove('is-hidden')
  }
  document.querySelector<HTMLTextAreaElement>('#driver-chat-input')?.focus()
}

function clearPendingPhoto() {
  pendingPhotoFile = null
  if (pendingPhotoPreviewUrl) {
    URL.revokeObjectURL(pendingPhotoPreviewUrl)
    pendingPhotoPreviewUrl = null
  }
  const fileInput = document.querySelector<HTMLInputElement>('#chat-photo-file')
  const previewRow = document.querySelector<HTMLDivElement>('#chat-photo-preview-row')
  if (fileInput) fileInput.value = ''
  if (previewRow) previewRow.classList.add('is-hidden')
}

function clearPendingCheckInPhoto() {
  pendingCheckInPhotoFile = null
  if (pendingCheckInPhotoPreviewUrl) {
    URL.revokeObjectURL(pendingCheckInPhotoPreviewUrl)
    pendingCheckInPhotoPreviewUrl = null
  }
  const fileInput = document.querySelector<HTMLInputElement>('#checkin-photo-file')
  const previewRow = document.querySelector<HTMLDivElement>('#checkin-photo-preview-row')
  if (fileInput) fileInput.value = ''
  if (previewRow) previewRow.classList.add('is-hidden')
}

function clearPendingReportPhoto() {
  pendingReportPhotoFile = null
  if (pendingReportPhotoPreviewUrl) {
    URL.revokeObjectURL(pendingReportPhotoPreviewUrl)
    pendingReportPhotoPreviewUrl = null
  }
  const fileInput = document.querySelector<HTMLInputElement>('#report-photo-file')
  const previewRow = document.querySelector<HTMLDivElement>('#report-photo-preview-row')
  if (fileInput) fileInput.value = ''
  if (previewRow) previewRow.classList.add('is-hidden')
}

function refreshDriveConnectHints() {
  const connected = hasGoogleWorkspaceToken(currentUser?.uid)
  const sharedReady = workspaceUi.isSharedDriveReady()
  const ownerLabel = workspaceUi.getSharedDriveConfig().ownerName || 'Desenvolvimento'

  const updateConnectButton = (selector: string) => {
    const btn = document.querySelector<HTMLButtonElement>(selector)
    if (!btn) return
    btn.textContent = connected ? 'Drive pessoal conectado ✓' : 'Conectar meu Drive'
    btn.classList.toggle('is-active', connected)
  }
  updateConnectButton('#chat-connect-drive-btn')
  updateConnectButton('#checkin-connect-drive-btn')
  updateConnectButton('#report-connect-drive-btn')

  const storageText = connected
    ? 'Google Drive pessoal conectado · se faltar espaço, usa o Drive reserva automaticamente.'
    : sharedReady
      ? `Sem Drive conectado agora · usa o Drive reserva (${ownerLabel}) ou clique em Conectar meu Drive.`
      : 'Clique em "Conectar meu Drive" para salvar a foto no seu Google Drive.'

  const chatHint = document.querySelector<HTMLElement>('#chat-photo-storage-hint')
  if (chatHint) chatHint.textContent = storageText
  const checkInHint = document.querySelector<HTMLElement>('#checkin-photo-hint')
  if (checkInHint) checkInHint.textContent = `Anexo opcional da saída. ${storageText}`
  const reportHint = document.querySelector<HTMLElement>('#report-photo-hint')
  if (reportHint) reportHint.textContent = `Fotos das saídas e fotos extras enviadas aqui vão para Escalas concluídas e Painel administrativo. ${storageText}`
}

function closeMentionPopover() {
  mentionPopoverMatches = []
  mentionQueryRange = null
  const pop = document.querySelector<HTMLDivElement>('#chat-mention-popover')
  if (pop) {
    pop.classList.add('is-hidden')
    pop.innerHTML = ''
  }
}

async function ensureConversation(otherUid: string) {
  if (!currentUser || otherUid === currentUser.uid) {
    throw new Error('Selecione outra pessoa para iniciar uma conversa.')
  }
  const participants = [currentUser.uid, otherUid].sort()
  const conversationRef = doc(firestore, 'conversations', conversationIdFor(currentUser.uid, otherUid))
  const existing = await getDoc(conversationRef)
  if (existing.exists()) return conversationRef
  await setDoc(conversationRef, {
    participants,
    lastMessage: '',
    lastMessageAt: serverTimestamp(),
  })
  return conversationRef
}

function listenMessages(otherUid: string) {
  if (!currentUser) return
  unsubscribeMessages?.()
  unsubscribeLegacyMessages?.()
  chatMessages = []
  legacyChatMessages = []
  const conversationId = conversationIdFor(currentUser.uid, otherUid)
  const messagesRef = collection(firestore, 'conversations', conversationId, 'messages')
  const recentMessages = query(messagesRef, orderBy('createdAt', 'desc'), limit(150))
  unsubscribeMessages = onSnapshot(recentMessages, (snapshot) => {
    chatMessages = snapshot.docs
      .map((message) => getChatMessage(message.id, message.data()))
      .sort((left, right) => (left.createdAt?.toMillis() ?? 0) - (right.createdAt?.toMillis() ?? 0))
      .slice(-150)
    renderChatMessages()
  }, (error) => {
    console.error('Não foi possível sincronizar as mensagens.', error)
    showToast(`Erro ao carregar mensagens: ${firebaseErrorMessage(error)}`)
  })

  const otherProfile = teamProfiles.find((profile) => profile.uid === otherUid)
  const legacyDriverUid = isAdmin ? otherUid : otherProfile?.isAdmin ? currentUser.uid : null
  if (!legacyDriverUid) return
  const legacyMessagesRef = collection(firestore, 'chats', legacyDriverUid, 'messages')
  const recentLegacyMessages = query(legacyMessagesRef, orderBy('createdAt', 'desc'), limit(150))
  unsubscribeLegacyMessages = onSnapshot(recentLegacyMessages, (snapshot) => {
    legacyChatMessages = snapshot.docs
      .map((message) => getChatMessage(`legacy-${message.id}`, message.data()))
      .sort((left, right) => (left.createdAt?.toMillis() ?? 0) - (right.createdAt?.toMillis() ?? 0))
      .slice(-150)
    renderChatMessages()
  }, (error) => {
    console.error('Não foi possível carregar o histórico de mensagens anterior.', error)
    showToast(`Erro ao carregar histórico anterior: ${firebaseErrorMessage(error)}`)
  })
}

function listenGroupMessages(groupId: string) {
  if (!currentUser) return
  unsubscribeMessages?.()
  unsubscribeLegacyMessages?.()
  unsubscribeLegacyMessages = null
  chatMessages = []
  legacyChatMessages = []

  if (groupChatsRulesPending || groupId.startsWith('local-group-')) {
    chatMessages = loadLocalGroupMessages(groupId)
    renderChatMessages()
    return
  }

  const messagesRef = collection(firestore, 'groupChats', groupId, 'messages')
  const recentMessages = query(messagesRef, orderBy('createdAt', 'desc'), limit(150))
  unsubscribeMessages = onSnapshot(recentMessages, (snapshot) => {
    chatMessages = snapshot.docs
      .map((message) => getChatMessage(message.id, message.data()))
      .sort((left, right) => {
        const l = left.createdAt?.toMillis() ?? (left.createdAtIso ? Date.parse(left.createdAtIso) || 0 : 0)
        const r = right.createdAt?.toMillis() ?? (right.createdAtIso ? Date.parse(right.createdAtIso) || 0 : 0)
        return l - r
      })
      .slice(-150)
    renderChatMessages()
  }, (error) => {
    if (isPermissionDeniedError(error)) {
      groupChatsRulesPending = true
      chatMessages = loadLocalGroupMessages(groupId)
      renderChatMessages()
      return
    }
    console.error('Não foi possível sincronizar as mensagens do grupo.', error)
    showToast(`Erro ao carregar mensagens do grupo: ${firebaseErrorMessage(error)}`)
  })
}

function listenTeamDirectory() {
  unsubscribeDirectory?.()
  directoryReady = false
  unsubscribeDirectory = onSnapshot(collection(firestore, 'directory'), (snapshot) => {
    teamProfiles = snapshot.docs
      .map((item) => getProfile(item.id, item.data()))
      .filter((profile): profile is UserProfile => profile !== null)
      .sort((left, right) => left.displayName.localeCompare(right.displayName, 'pt-BR'))
    directoryReady = true
    render()
  }, (error) => {
    console.error('Não foi possível carregar a lista da equipe.', error)
    showToast(`Erro ao carregar equipe: ${firebaseErrorMessage(error)}`)
  })
}

function listenConversations() {
  if (!currentUser) return
  unsubscribeConversations?.()
  conversationsReady = false
  conversationsNotifBaselineReady = false
  seenConversationActivity.clear()
  const conversationQuery = isAdmin
    ? query(collection(firestore, 'conversations'))
    : query(collection(firestore, 'conversations'), where('participants', 'array-contains', currentUser.uid))
  unsubscribeConversations = onSnapshot(conversationQuery, (snapshot) => {
    const nextMap = new Map<string, ConversationSummary>()
    for (const item of snapshot.docs) {
      const data = item.data()
      const participants = Array.isArray(data.participants)
        ? data.participants.filter((uid): uid is string => typeof uid === 'string')
        : []
      const lastMessage = typeof data.lastMessage === 'string' ? data.lastMessage : ''
      const lastSenderUid = typeof data.lastSenderUid === 'string' ? data.lastSenderUid : ''
      const lastSenderName = typeof data.lastSenderName === 'string' ? data.lastSenderName : ''
      const lastMentionedUids = Array.isArray(data.lastMentionedUids)
        ? data.lastMentionedUids.filter((uid): uid is string => typeof uid === 'string')
        : []
      const lastMessageAt = data.lastMessageAt ?? null
      nextMap.set(item.id, {
        id: item.id,
        participants,
        lastMessage,
        lastSenderUid,
        lastSenderName,
        lastMentionedUids,
        lastMessageAt,
      })

      const ms = lastMessageAt && typeof lastMessageAt.toMillis === 'function' ? lastMessageAt.toMillis() : 0
      const prevMs = seenConversationActivity.get(item.id) ?? 0
      const involvesMe = participants.includes(currentUser!.uid)
      if (conversationsNotifBaselineReady && involvesMe && ms > prevMs && lastMessage) {
        const senderUid = lastSenderUid
        const isFromOther = senderUid ? senderUid !== currentUser!.uid : false
        const isMentioned = lastMentionedUids.includes(currentUser!.uid) ||
          Boolean(currentProfile && normalizeSearch(lastMessage).includes(`@${normalizeSearch(currentProfile.displayName)}`))
        const viewingSameChat = !document.hidden &&
          (activeView === 'chat' || (activeView === 'admin' && activeAdminPanel === 'conversations')) &&
          selectedChatTarget?.kind === 'private' &&
          selectedChatTarget.uid === senderUid
        if (isFromOther && (!viewingSameChat || isMentioned)) {
          const senderProfile = teamProfiles.find((p) => p.uid === senderUid)
          const senderTitle = lastSenderName || senderProfile?.displayName || 'Colega da equipe'
          notifySystem({
            title: isMentioned ? `Menção privada de ${senderTitle}` : `Mensagem privada de ${senderTitle}`,
            body: lastMessage,
            tag: `dm-${item.id}`,
            onClick: () => {
              if (senderUid) void openConversation(senderUid, 'chat')
            },
          })
        }
      }
      if (ms > prevMs) seenConversationActivity.set(item.id, ms)
    }
    conversationsNotifBaselineReady = true
    conversations = nextMap
    conversationsReady = true
    render()
  }, (error) => {
    console.error('Não foi possível sincronizar a lista de conversas.', error)
    showToast(`Erro ao carregar conversas: ${firebaseErrorMessage(error)}`)
  })
}

function listenGroupChats() {
  if (!currentUser) return
  unsubscribeGroups?.()
  groupChatsRulesPending = false
  localGroupChats = loadLocalGroupChats()
  groupsNotifBaselineReady = false
  seenGroupActivity.clear()

  const groupsQuery = isAdmin
    ? query(collection(firestore, 'groupChats'))
    : query(collection(firestore, 'groupChats'), where('members', 'array-contains', currentUser.uid))

  unsubscribeGroups = onSnapshot(groupsQuery, (snapshot) => {
    groupChatsRulesPending = false
    groupChats = snapshot.docs.map(getGroupChat)
    for (const group of groupChats) {
      const ms = group.lastMessageAt?.toMillis() ?? 0
      const prevMs = seenGroupActivity.get(group.id) ?? 0
      if (groupsNotifBaselineReady && ms > prevMs && group.lastMessage) {
        const isFromOther = group.lastSenderUid && group.lastSenderUid !== currentUser!.uid
        const isMentioned = Boolean(
          group.lastMentionedUids?.includes(currentUser!.uid) ||
          (currentProfile && normalizeSearch(group.lastMessage).includes(`@${normalizeSearch(currentProfile.displayName)}`)),
        )
        const viewingThisGroup = !document.hidden &&
          activeView === 'chat' &&
          selectedChatTarget?.kind === 'group' &&
          selectedChatTarget.groupId === group.id
        if (isFromOther && isMentioned && !viewingThisGroup) {
          notifySystem({
            title: `Você foi mencionado em ${group.name}`,
            body: `${group.lastSenderName || 'Colega'}: ${group.lastMessage}`,
            tag: `group-mention-${group.id}`,
            onClick: () => {
              void openGroupChat(group.id)
            },
          })
        }
      }
      if (ms > prevMs) seenGroupActivity.set(group.id, ms)
    }
    groupsNotifBaselineReady = true
    render()
  }, (error) => {
    if (isPermissionDeniedError(error)) {
      groupChatsRulesPending = true
      unsubscribeGroups?.()
      unsubscribeGroups = null
      render()
      return
    }
    console.error('Não foi possível carregar os grupos.', error)
  })
}

function renderMessageCardHtml(message: ChatMessage): string {
  const own = message.senderUid === currentUser?.uid
  const dateObj = message.createdAt
    ? message.createdAt.toDate()
    : (message.createdAtIso ? new Date(message.createdAtIso) : null)
  const dateLabel = dateObj && !Number.isNaN(dateObj.getTime())
    ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(dateObj)
    : 'Enviando...'

  const replyHtml = message.replyTo
    ? `<div class="chat-quote-block">
        <strong>${escapeHtml(message.replyTo.senderName)}</strong>
        <span>${escapeHtml(message.replyTo.text)}</span>
      </div>`
    : ''

  const photoHtml = message.photoUrl
    ? `<div class="chat-proof-card">
        <button type="button" class="chat-proof-img-btn" data-open-chat-photo="${escapeHtml(message.id)}">
          ${renderPreviewImageTag(message.photoUrl, message.photoFileId, 'Foto de comprovante', 800)}
        </button>
        <div class="chat-proof-caption">
          <span>${message.proofRoute ? `Linha ${escapeHtml(message.proofRoute)}` : 'Comprovante'}${message.proofPrefix ? ` · Carro ${escapeHtml(message.proofPrefix)}` : ''}</span>
          <small>${message.photoHosting === 'own-drive' ? `Drive de ${escapeHtml(message.photoHostName || message.senderName)}` : `Drive compartilhado (${escapeHtml(message.photoHostName || 'Administração')})`}</small>
        </div>
      </div>`
    : ''

  const canDelete = Boolean(isAdmin || own)
  const isMentionedToMe = Boolean(currentUser && message.mentionedUids?.includes(currentUser.uid))

  return `<article class="chat-message ${own ? 'own' : ''} ${isMentionedToMe && !own ? 'is-mentioning-me' : ''}" data-message-id="${escapeHtml(message.id)}">
    <div class="chat-message-meta">
      <strong>${escapeHtml(own ? 'Você' : message.senderName)}</strong>
      <div class="chat-message-actions">
        <time>${escapeHtml(dateLabel)}</time>
        <button type="button" class="chat-msg-action-btn" data-reply-msg="${escapeHtml(message.id)}" title="Responder mensagem">Responder</button>
        ${canDelete && !message.id.startsWith('legacy-') ? `<button type="button" class="chat-msg-action-btn danger" data-delete-msg="${escapeHtml(message.id)}" title="Excluir mensagem">Excluir</button>` : ''}
      </div>
    </div>
    ${replyHtml}
    ${photoHtml}
    ${message.text ? `<p>${highlightMentionsHtml(message.text)}</p>` : ''}
  </article>`
}

function renderChatMessages() {
  const driverMessages = document.querySelector<HTMLDivElement>('#driver-messages')!
  const adminMessages = document.querySelector<HTMLDivElement>('#admin-messages')!
  const messages = [...legacyChatMessages, ...chatMessages]
    .sort((left, right) => {
      const l = left.createdAt?.toMillis() ?? (left.createdAtIso ? Date.parse(left.createdAtIso) || 0 : 0)
      const r = right.createdAt?.toMillis() ?? (right.createdAtIso ? Date.parse(right.createdAtIso) || 0 : 0)
      return l - r
    })
    .slice(-150)

  const content = messages.length === 0
    ? '<div class="chat-empty">Nenhuma mensagem ainda. Envie uma mensagem ou foto de comprovante para iniciar.</div>'
    : messages.map(renderMessageCardHtml).join('')

  driverMessages.innerHTML = selectedChatTarget
    ? content
    : '<div class="chat-empty">Escolha um grupo ou alguém da equipe ao lado para conversar.</div>'
  driverMessages.scrollTop = driverMessages.scrollHeight

  if (isAdmin) {
    adminMessages.innerHTML = selectedChatUid
      ? content
      : '<div class="chat-empty">Selecione uma pessoa para ver ou iniciar a conversa privada.</div>'
    adminMessages.scrollTop = adminMessages.scrollHeight
  }
}

function renderDirectContacts(listId: string) {
  const list = document.querySelector<HTMLDivElement>(listId)
  if (!list) return
  if (!directoryReady || !conversationsReady) {
    list.innerHTML = '<div class="chat-empty">Carregando equipe e conversas...</div>'
    return
  }

  const isMainChatList = listId === '#direct-contacts'
  const groupsHtml = isMainChatList && (chatFilter === 'all' || chatFilter === 'groups')
    ? getAllGroupChats().map((group) => {
      const active = selectedChatTarget?.kind === 'group' && selectedChatTarget.groupId === group.id
      const isMentioned = Boolean(
        currentUser &&
        group.lastSenderUid !== currentUser.uid &&
        (group.lastMentionedUids?.includes(currentUser.uid) ||
          (currentProfile && normalizeSearch(group.lastMessage).includes(`@${normalizeSearch(currentProfile.displayName)}`))),
      )
      return `<button type="button" class="admin-contact is-group ${active ? 'active' : ''}" data-group-id="${escapeHtml(group.id)}">
        <span class="contact-avatar group-avatar">#</span>
        <span class="contact-info">
          <strong>${escapeHtml(group.name)} <span class="contact-count-inline">(${group.members.length})</span></strong>
          <small>${group.lastMessage ? escapeHtml(`${group.lastSenderName ? `${group.lastSenderName}: ` : ''}${group.lastMessage}`) : 'Grupo criado · envie a primeira mensagem'}</small>
        </span>
        ${isMentioned ? '<span class="contact-status is-mention" title="Você foi mencionado">@</span>' : '<span class="contact-status" aria-label="Grupo"></span>'}
      </button>`
    }).join('')
    : ''

  const showPrivate = !isMainChatList || chatFilter === 'all' || chatFilter === 'private'
  const profiles = showPrivate
    ? teamProfiles
      .filter((profile) => profile.uid !== currentUser?.uid)
      .sort((left, right) => {
        const leftTime = conversations.get(conversationIdFor(currentUser!.uid, left.uid))?.lastMessageAt?.toMillis() ?? 0
        const rightTime = conversations.get(conversationIdFor(currentUser!.uid, right.uid))?.lastMessageAt?.toMillis() ?? 0
        return rightTime - leftTime || left.displayName.localeCompare(right.displayName, 'pt-BR')
      })
    : []

  const privateHtml = profiles.map((profile) => {
    const conversation = conversations.get(conversationIdFor(currentUser!.uid, profile.uid))
    const active = isMainChatList
      ? (selectedChatTarget?.kind === 'private' && selectedChatTarget.uid === profile.uid)
      : (selectedChatUid === profile.uid)
    return `<button type="button" class="admin-contact ${active ? 'active' : ''}" data-chat-uid="${escapeHtml(profile.uid)}">
      <span class="contact-avatar">${escapeHtml(profile.displayName.charAt(0).toUpperCase())}</span>
      <span class="contact-info"><strong>${escapeHtml(profile.displayName)}</strong><small>${conversation?.lastMessage ? escapeHtml(conversation.lastMessage) : 'Iniciar conversa privada'}</small></span>
      ${conversation ? '<span class="contact-status" aria-label="Conversa iniciada"></span>' : ''}
    </button>`
  }).join('')

  const combined = `${groupsHtml}${privateHtml}`
  list.innerHTML = combined || '<div class="chat-empty">Nenhum grupo ou contato encontrado neste filtro.</div>'
}

function parseClockMinutes(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours < 0 || hours > 29 || minutes < 0 || minutes > 59) return null
  return hours * 60 + minutes
}

function evaluatePunctuality(scheduledTime: string, actualTime: string): { status: CheckInStatus; diffMinutes: number } {
  const scheduled = parseClockMinutes(scheduledTime)
  const actual = parseClockMinutes(actualTime)
  if (scheduled === null || actual === null) return { status: 'pontual', diffMinutes: 0 }
  const diffMinutes = actual - scheduled
  if (diffMinutes === 0) return { status: 'pontual', diffMinutes: 0 }
  if (diffMinutes < 0) return { status: 'adiantado', diffMinutes }
  return { status: 'atrasado', diffMinutes }
}

function formatDurationMinutes(totalMinutes: number, long = false): string {
  const abs = Math.abs(Math.trunc(totalMinutes))
  if (abs < 60) {
    return long ? `${abs} ${abs === 1 ? 'minuto' : 'minutos'}` : `${abs} min`
  }
  const hours = Math.floor(abs / 60)
  const mins = abs % 60
  if (long) {
    const hourWord = hours === 1 ? 'hora' : 'horas'
    if (mins === 0) return `${hours} ${hourWord}`
    const minWord = mins === 1 ? 'minuto' : 'minutos'
    return `${hours} ${hourWord} e ${mins} ${minWord}`
  }
  return mins === 0 ? `${hours}h` : `${hours}h ${String(mins).padStart(2, '0')}min`
}

function formatPunctualityLabel(status: CheckInStatus, diffMinutes: number): string {
  if (status === 'pontual') return 'Pontual'
  const formatted = formatDurationMinutes(diffMinutes)
  if (status === 'adiantado') return `Adiantado (${formatted})`
  return `Atrasado (+${formatted})`
}

function currentLocalTimeInput(): string {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

function collectTripPhotos(
  trip: Pick<CompletedTrip, 'scheduleId' | 'checkIns' | 'photos'>,
  extraPhotos: TripPhotoAttachment[] = [],
): TripPhotoAttachment[] {
  const byKey = new Map<string, TripPhotoAttachment>()
  const push = (photo: TripPhotoAttachment | null | undefined) => {
    if (!photo?.imageUrl) return
    const key = photo.fileId || photo.imageUrl
    if (!byKey.has(key)) byKey.set(key, photo)
  }
  for (const p of trip.photos ?? []) push(p)
  for (const [stageKey, checkIn] of Object.entries(trip.checkIns)) {
    if (checkIn?.photo) {
      push({
        ...checkIn.photo,
        stageIndex: checkIn.photo.stageIndex ?? Number(stageKey),
      })
    }
  }
  for (const proof of workspaceUi.getProofsForSchedule(trip.scheduleId)) {
    push({
      proofId: proof.id,
      imageUrl: proof.imageUrl,
      fileId: proof.driveFileId,
      hostingMode: proof.hostingMode,
      hostOwnerName: proof.hostOwnerName,
      caption: proof.caption,
      uploadedAt: proof.createdAtIso || '',
    })
  }
  for (const extra of extraPhotos) push(extra)
  return [...byKey.values()]
}

function renderPreviewImageTag(
  url: string,
  fileId: string | undefined,
  alt: string,
  width = 900,
): string {
  const candidates = getDriveImageCandidates(url, fileId, width)
  const primary = candidates[0] || url
  const fallbacks = candidates.slice(1)
  return `<img src="${escapeHtml(primary)}" alt="${escapeHtml(alt)}" loading="lazy" referrerpolicy="no-referrer" data-drive-preview-img="1" data-drive-fallbacks="${escapeHtml(fallbacks.join('|'))}">`
}

function renderTripProofsStripHtml(
  photos: TripPhotoAttachment[],
  route: string,
  driverName: string,
): string {
  if (photos.length === 0) return ''
  return `
    <div class="trip-proofs-section">
      <div class="trip-proofs-head">
        <span class="section-kicker">COMPROVANTES EM FOTO (${photos.length})</span>
      </div>
      <div class="trip-proofs-grid">
        ${photos.map((photo, idx) => {
          const title = photo.stageLabel || photo.caption || `${route} · Foto ${idx + 1}`
          const hostLabel = photo.hostingMode === 'own-drive'
            ? `Drive de ${photo.hostOwnerName || driverName}`
            : `Drive compartilhado (${photo.hostOwnerName || 'Desenvolvimento'})`
          const extUrl = photo.fileId
            ? `https://drive.google.com/file/d/${encodeURIComponent(photo.fileId)}/view`
            : photo.imageUrl
          const previewUrl = getDrivePreviewThumbnailUrl(photo.imageUrl, photo.fileId, 1600)
          return `
            <article class="trip-proof-thumb-card">
              <button
                type="button"
                class="trip-proof-thumb-btn"
                data-open-lightbox-url="${escapeHtml(previewUrl)}"
                data-open-lightbox-file-id="${escapeHtml(photo.fileId || '')}"
                data-open-lightbox-title="${escapeHtml(title)}"
                data-open-lightbox-meta="${escapeHtml(`${driverName} · ${hostLabel}`)}"
                data-open-lightbox-ext="${escapeHtml(extUrl)}"
              >
                ${renderPreviewImageTag(photo.imageUrl, photo.fileId, title, 700)}
              </button>
              <div class="trip-proof-thumb-meta">
                <strong>${escapeHtml(title)}</strong>
                <small>${escapeHtml(hostLabel)}</small>
                <a class="text-button" href="${escapeHtml(extUrl)}" target="_blank" rel="noopener noreferrer">Abrir no Drive</a>
              </div>
            </article>`
        }).join('')}
      </div>
    </div>`
}

function renderCompletedTripCard(trip: CompletedTrip, options: { showDriver: boolean; canDelete: boolean }): string {
  const entries = trip.journeys.map((journey, index) => ({
    journey,
    checkIn: trip.checkIns[String(index)] ?? null,
  }))
  const recordedCount = entries.filter((item) => item.checkIn !== null).length
  const pontualCount = entries.filter((item) => item.checkIn?.status === 'pontual').length
  const adiantadoCount = entries.filter((item) => item.checkIn?.status === 'adiantado').length
  const atrasadoCount = entries.filter((item) => item.checkIn?.status === 'atrasado').length
  const completedDate = trip.completedAt
    ? trip.completedAt.toDate()
    : (trip.completedAtIso ? new Date(trip.completedAtIso) : null)
  const completedWhen = completedDate && !Number.isNaN(completedDate.getTime())
    ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(completedDate)
    : 'Finalizada'

  const answerCard = (title: string, answer: YesNoAnswer, detail: string, isSafety = false) => {
    const isYes = answer === 'sim'
    return `
      <div class="completed-answer-item ${isYes ? (isSafety ? 'is-safety-yes' : 'is-yes') : 'is-no'}">
        <div class="completed-answer-head">
          <span>${escapeHtml(title)}</span>
          <strong class="completed-answer-pill ${isYes ? (isSafety ? 'safety' : 'yes') : 'no'}">${isYes ? 'Sim' : 'Não'}</strong>
        </div>
        ${isYes && detail ? `<p class="completed-answer-detail">${escapeHtml(detail)}</p>` : ''}
      </div>`
  }

  const stagesHtml = entries.map(({ journey, checkIn }) => {
    if (!checkIn) {
      return `
        <div class="admin-journey-row pending">
          <div class="admin-journey-place"><time>${escapeHtml(journey.time)}</time><span>${escapeHtml(journey.note)}</span></div>
          <span class="checkin-badge pending">Não registrado</span>
        </div>`
    }
    const stageExt = checkIn.photo?.fileId
      ? `https://drive.google.com/file/d/${encodeURIComponent(checkIn.photo.fileId)}/view`
      : (checkIn.photo?.imageUrl || '')
    return `
      <div class="admin-journey-row recorded">
        <div class="admin-journey-place"><time>${escapeHtml(journey.time)}</time><span>${escapeHtml(journey.note)}</span></div>
        <div class="admin-journey-result">
          <div class="admin-journey-badges">
            <span class="checkin-badge ${escapeHtml(checkIn.status)}">Saiu ${escapeHtml(checkIn.actualTime)} · ${escapeHtml(formatPunctualityLabel(checkIn.status, checkIn.diffMinutes))}</span>
            ${checkIn.photo?.imageUrl
              ? `<button type="button" class="stage-photo-chip" data-open-lightbox-url="${escapeHtml(getDrivePreviewThumbnailUrl(checkIn.photo.imageUrl, checkIn.photo.fileId, 1600))}" data-open-lightbox-file-id="${escapeHtml(checkIn.photo.fileId || '')}" data-open-lightbox-title="${escapeHtml(`${trip.route} · ${journey.time} ${journey.note}`)}" data-open-lightbox-meta="${escapeHtml(`${trip.driverName} · Saída às ${checkIn.actualTime}`)}" data-open-lightbox-ext="${escapeHtml(stageExt)}">📷 Ver foto</button>`
              : ''}
          </div>
          ${checkIn.justification ? `<p class="admin-journey-justification"><strong>Justificativa:</strong> ${escapeHtml(checkIn.justification)}</p>` : ''}
        </div>
      </div>`
  }).join('')

  const tripPhotos = collectTripPhotos(trip)
  const proofsHtml = renderTripProofsStripHtml(tripPhotos, trip.route, trip.driverName)

  return `
    <article class="completed-trip-card ${trip.report.safetyIssue === 'sim' ? 'has-safety-alert' : ''}">
      <div class="completed-trip-header">
        <div class="completed-trip-title">
          <span class="section-kicker">${escapeHtml(trip.date ? formatDate(trip.date) : 'Sem data')} · ${escapeHtml(trip.company || 'Expresso Horizonte')}</span>
          <h3>${escapeHtml(trip.route)}</h3>
          <p class="completed-trip-meta">
            ${trip.prefix ? `Carro ${escapeHtml(trip.prefix)} · ` : ''}${trip.journeys.length} ${trip.journeys.length === 1 ? 'etapa' : 'etapas'} · Finalizada em ${escapeHtml(completedWhen)}
          </p>
          <div class="admin-usage-badges">
            ${options.showDriver ? `<span class="admin-assignment assigned">Motorista: ${escapeHtml(trip.driverName)}</span>` : ''}
            <span class="checkin-badge pontual">Concluída (${recordedCount}/${trip.journeys.length})</span>
            ${pontualCount > 0 ? `<span class="checkin-badge pontual">${pontualCount} pontual</span>` : ''}
            ${adiantadoCount > 0 ? `<span class="checkin-badge adiantado">${adiantadoCount} adiantado</span>` : ''}
            ${atrasadoCount > 0 ? `<span class="checkin-badge atrasado">${atrasadoCount} atrasado</span>` : ''}
            ${tripPhotos.length > 0 ? `<span class="checkin-badge stage-photo-count">📷 ${tripPhotos.length} ${tripPhotos.length === 1 ? 'foto' : 'fotos'}</span>` : ''}
            ${trip.report.safetyIssue === 'sim' ? '<span class="safety-alert-badge">Alerta de segurança · Não continuar</span>' : ''}
          </div>
        </div>
        ${options.canDelete ? `
          <div class="admin-schedule-actions">
            <button type="button" class="admin-delete-button" data-delete-completed-trip="${escapeHtml(trip.id)}">Excluir</button>
          </div>` : ''}
      </div>

      ${trip.report.safetyIssue === 'sim' ? `
        <div class="report-safety-warning">
          <strong>Bloqueio de segurança registrado:</strong> ${escapeHtml(trip.report.safetyReason || 'Motorista indicou que não era seguro continuar com novo relatório.')}
        </div>` : ''}

      <div class="completed-answers-grid">
        ${answerCard('O carro apresenta problemas?', trip.report.vehicleProblems, trip.report.vehicleProblemsDetails)}
        ${answerCard('Problema na linha?', trip.report.routeProblems, trip.report.routeProblemsDetails)}
        ${answerCard('Houve atrasos?', trip.report.hadDelays, trip.report.delaysJustification)}
        ${answerCard('Risco / impedimento de segurança?', trip.report.safetyIssue, trip.report.safetyReason, true)}
      </div>

      <div class="admin-journey-tracking">
        ${stagesHtml}
      </div>

      ${proofsHtml}
    </article>`
}

function renderCompletedTripsView() {
  const list = document.querySelector<HTMLDivElement>('#completed-list')
  const description = document.querySelector<HTMLElement>('#completed-page-description')
  const countEl = document.querySelector<HTMLElement>('#completed-page-count')
  if (!list) return

  const myCompleted = getAllCompletedTrips('mine')
  if (description) {
    description.textContent = currentProfile
      ? `Viagens finalizadas por ${currentProfile.displayName} com relatório completo e avaliação operacional.`
      : 'Suas viagens finalizadas com relatório completo e avaliação operacional.'
  }
  if (countEl) {
    countEl.textContent = `${myCompleted.length} ${myCompleted.length === 1 ? 'viagem' : 'viagens'}`
  }

  if (myCompleted.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon">✓</span>
        <h3>Nenhuma escala concluída ainda</h3>
        <p>Ao concluir todas as etapas da sua escala em “Minhas escalas”, clique em “Relatório completo” e depois em “Finalizar viagem”.</p>
      </div>`
    return
  }

  list.innerHTML = myCompleted
    .map((trip) => renderCompletedTripCard(trip, { showDriver: false, canDelete: false }))
    .join('')
}

function renderAdminSchedules() {
  const list = document.querySelector<HTMLDivElement>('#admin-schedule-list')
  if (!list) return
  const sortSchedules = (items: Schedule[]) => [...items].sort((left, right) =>
    left.date.localeCompare(right.date) || left.time.localeCompare(right.time) || left.route.localeCompare(right.route, 'pt-BR'),
  )
  const inUseSchedules = sortSchedules(schedules.filter((schedule) => Boolean(schedule.assignedUid) && schedule.status !== 'completed'))
  const freeSchedules = sortSchedules(schedules.filter((schedule) => !schedule.assignedUid && schedule.status !== 'completed'))
  const allCompleted = getAllCompletedTrips('team')
  const allProofs = workspaceUi.getAllProofs()

  const inUseButton = document.querySelector<HTMLButtonElement>('#admin-filter-in-use')
  const freeButton = document.querySelector<HTMLButtonElement>('#admin-filter-free')
  const completedButton = document.querySelector<HTMLButtonElement>('#admin-filter-completed')
  const proofsButton = document.querySelector<HTMLButtonElement>('#admin-filter-proofs')
  const inUseCountEl = document.querySelector<HTMLElement>('#admin-in-use-count')
  const freeCountEl = document.querySelector<HTMLElement>('#admin-free-count')
  const completedCountEl = document.querySelector<HTMLElement>('#admin-completed-count')
  const proofsCountEl = document.querySelector<HTMLElement>('#admin-proofs-count')
  const kickerEl = document.querySelector<HTMLElement>('#admin-schedules-kicker')
  const titleEl = document.querySelector<HTMLElement>('#admin-schedules-title')
  const countEl = document.querySelector<HTMLElement>('#admin-schedule-count')

  if (inUseCountEl) inUseCountEl.textContent = String(inUseSchedules.length)
  if (freeCountEl) freeCountEl.textContent = String(freeSchedules.length)
  if (completedCountEl) completedCountEl.textContent = String(allCompleted.length)
  if (proofsCountEl) proofsCountEl.textContent = String(allProofs.length)
  if (inUseButton) {
    inUseButton.classList.toggle('active', activeAdminScheduleTab === 'in-use')
    inUseButton.setAttribute('aria-selected', String(activeAdminScheduleTab === 'in-use'))
  }
  if (freeButton) {
    freeButton.classList.toggle('active', activeAdminScheduleTab === 'free')
    freeButton.setAttribute('aria-selected', String(activeAdminScheduleTab === 'free'))
  }
  if (completedButton) {
    completedButton.classList.toggle('active', activeAdminScheduleTab === 'completed')
    completedButton.setAttribute('aria-selected', String(activeAdminScheduleTab === 'completed'))
  }
  if (proofsButton) {
    proofsButton.classList.toggle('active', activeAdminScheduleTab === 'proofs')
    proofsButton.setAttribute('aria-selected', String(activeAdminScheduleTab === 'proofs'))
  }

  if (activeAdminScheduleTab === 'proofs') {
    if (kickerEl) kickerEl.textContent = 'COMPROVANTES DE VIAGEM'
    if (titleEl) titleEl.textContent = 'Fotos e comprovantes enviados pela equipe'
    if (countEl) countEl.textContent = `${allProofs.length} ${allProofs.length === 1 ? 'foto' : 'fotos'}`

    if (allProofs.length === 0) {
      list.innerHTML = '<div class="empty-state"><span class="empty-icon">📷</span><h3>Nenhum comprovante enviado ainda</h3><p>Quando os motoristas anexarem fotos em Minhas escalas (saída ou relatório final) ou nos grupos, todas aparecerão aqui.</p></div>'
      return
    }
    list.innerHTML = `<div class="workspace-proof-gallery">${allProofs.map((proof) => {
      const when = proof.createdAt
        ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(proof.createdAt.toDate())
        : (proof.createdAtIso ? formatDateTimeSafe(proof.createdAtIso) : '') || 'Agora'
      const hostLabel = proof.hostingMode === 'own-drive'
        ? `Drive de ${proof.hostOwnerName || proof.driverName}`
        : `Drive compartilhado (${proof.hostOwnerName || 'Desenvolvimento'})`
      const extUrl = proof.driveFileId
        ? `https://drive.google.com/file/d/${encodeURIComponent(proof.driveFileId)}/view`
        : proof.imageUrl
      const previewUrl = getDrivePreviewThumbnailUrl(proof.imageUrl, proof.driveFileId, 1600)
      const title = proof.route ? `Linha ${proof.route}${proof.prefix ? ` · Carro ${proof.prefix}` : ''}` : 'Comprovante de viagem'
      return `
        <article class="proof-card">
          <button
            type="button"
            class="proof-thumb-btn"
            data-open-lightbox-url="${escapeHtml(previewUrl)}"
            data-open-lightbox-file-id="${escapeHtml(proof.driveFileId || '')}"
            data-open-lightbox-title="${escapeHtml(title)}"
            data-open-lightbox-meta="${escapeHtml(`${proof.driverName}${proof.caption ? ` — ${proof.caption}` : ''}`)}"
            data-open-lightbox-ext="${escapeHtml(extUrl)}"
          >
            ${renderPreviewImageTag(proof.imageUrl, proof.driveFileId, `Comprovante ${proof.route || proof.driverName}`, 700)}
          </button>
          <div class="proof-card-body">
            <div class="proof-card-meta">
              <strong>${escapeHtml(proof.driverName)}</strong>
              <time>${escapeHtml(when)}</time>
            </div>
            <p class="proof-card-route">${escapeHtml(title)}</p>
            ${proof.caption ? `<p class="proof-card-caption">${escapeHtml(proof.caption)}</p>` : ''}
            <small class="proof-card-host">${escapeHtml(hostLabel)}</small>
            <div class="proof-card-actions">
              <a class="text-button" href="${escapeHtml(extUrl)}" target="_blank" rel="noopener noreferrer">Abrir no Drive</a>
              <button type="button" class="text-button danger-text" data-delete-proof="${escapeHtml(proof.id)}">Excluir</button>
            </div>
          </div>
        </article>`
    }).join('')}</div>`
    return
  }

  if (activeAdminScheduleTab === 'completed') {
    if (kickerEl) kickerEl.textContent = 'HISTÓRICO DE VIAGENS'
    if (titleEl) titleEl.textContent = 'Escalas concluídas pela equipe'
    if (countEl) countEl.textContent = `${allCompleted.length} ${allCompleted.length === 1 ? 'viagem' : 'viagens'}`

    if (allCompleted.length === 0) {
      list.innerHTML = '<div class="empty-state"><span class="empty-icon">✓</span><h3>Nenhuma escala concluída ainda</h3><p>Quando um motorista finalizar uma viagem com relatório completo, todos os detalhes aparecerão aqui.</p></div>'
      return
    }
    list.innerHTML = allCompleted
      .map((trip) => renderCompletedTripCard(trip, { showDriver: true, canDelete: true }))
      .join('')
    return
  }

  const showingInUse = activeAdminScheduleTab === 'in-use'
  const activeItems = showingInUse ? inUseSchedules : freeSchedules
  if (kickerEl) kickerEl.textContent = showingInUse ? 'ESCALAS EM ANDAMENTO' : 'DISPONÍVEIS PARA A EQUIPE'
  if (titleEl) titleEl.textContent = showingInUse ? 'Escalas em uso pela equipe' : 'Escalas livres'
  if (countEl) countEl.textContent = `${activeItems.length} ${activeItems.length === 1 ? 'escala' : 'escalas'}`

  if (activeItems.length === 0) {
    list.innerHTML = showingInUse
      ? '<div class="empty-state"><span class="empty-icon">✓</span><h3>Nenhuma escala em uso no momento</h3><p>Quando um motorista escolher uma escala, o acompanhamento de horários aparecerá aqui.</p></div>'
      : '<div class="empty-state"><span class="empty-icon">↗</span><h3>Nenhuma escala livre cadastrada</h3><p>Todas as escalas estão em uso ou você pode adicionar uma nova oportunidade.</p></div>'
    return
  }

  list.innerHTML = activeItems.map((schedule) => {
    try {
      const mentionLabel = schedule.mentionedUid
        ? `<span class="admin-mention-badge">Indicada para @${escapeHtml(schedule.mentionedName || 'Membro')}${schedule.pinnedForMentioned ? ' · fixada' : ''}</span>`
        : ''
    if (!showingInUse) {
      return `
        <article class="admin-schedule-card">
          <div class="admin-schedule-info">
            <span class="section-kicker">${escapeHtml(schedule.date ? formatDate(schedule.date) : 'Sem data')} · ${escapeHtml(schedule.company || 'Expresso Horizonte')}</span>
            <h3>${escapeHtml(schedule.route)}</h3>
            <p>${schedule.prefix ? `Carro ${escapeHtml(schedule.prefix)} · ` : ''}${schedule.journeys.length} ${schedule.journeys.length === 1 ? 'etapa' : 'etapas'}</p>
            <div class="admin-usage-badges">
              <span class="admin-assignment">Escala livre</span>
              ${mentionLabel}
            </div>
          </div>
          <div class="admin-schedule-actions">
            <button type="button" class="secondary-button" data-edit-schedule="${escapeHtml(schedule.id)}">Editar</button>
            <button type="button" class="admin-delete-button" data-delete-schedule="${escapeHtml(schedule.id)}">Excluir</button>
          </div>
        </article>`
    }

    const recordedEntries = schedule.journeys
      .map((journey, index) => ({ journey, index, checkIn: schedule.checkIns[String(index)] ?? null }))
      .filter((item): item is { journey: Journey; index: number; checkIn: JourneyCheckIn } => item.checkIn !== null)
    const isUsingClock = recordedEntries.length > 0
    const latestEntry = recordedEntries[recordedEntries.length - 1]
    const pontualCount = recordedEntries.filter((e) => e.checkIn.status === 'pontual').length
    const adiantadoCount = recordedEntries.filter((e) => e.checkIn.status === 'adiantado').length
    const atrasadoCount = recordedEntries.filter((e) => e.checkIn.status === 'atrasado').length

    const summaryParts = [
      pontualCount > 0 ? `${pontualCount} pontual` : '',
      adiantadoCount > 0 ? `${adiantadoCount} adiantado` : '',
      atrasadoCount > 0 ? `${atrasadoCount} atrasado` : '',
    ].filter(Boolean)

    const journeyTrackingHtml = schedule.journeys.map((journey, index) => {
      const checkIn = schedule.checkIns[String(index)]
      if (!checkIn) {
        return `
          <div class="admin-journey-row pending">
            <div class="admin-journey-place"><time>${escapeHtml(journey.time)}</time><span>${escapeHtml(journey.note)}</span></div>
            <span class="checkin-badge pending">Aguardando saída</span>
          </div>`
      }
      const extUrl = checkIn.photo?.fileId
        ? `https://drive.google.com/file/d/${encodeURIComponent(checkIn.photo.fileId)}/view`
        : (checkIn.photo?.imageUrl || '')
      return `
        <div class="admin-journey-row recorded">
          <div class="admin-journey-place">
            <time>${escapeHtml(journey.time)}</time>
            <span>${escapeHtml(journey.note)}</span>
          </div>
          <div class="admin-journey-result">
            <div class="admin-journey-badges">
              <span class="checkin-badge ${escapeHtml(checkIn.status)}">Saiu ${escapeHtml(checkIn.actualTime)} · ${escapeHtml(formatPunctualityLabel(checkIn.status, checkIn.diffMinutes))}</span>
              ${checkIn.photo?.imageUrl
                ? `<button type="button" class="stage-photo-chip" data-open-lightbox-url="${escapeHtml(getDrivePreviewThumbnailUrl(checkIn.photo.imageUrl, checkIn.photo.fileId, 1600))}" data-open-lightbox-file-id="${escapeHtml(checkIn.photo.fileId || '')}" data-open-lightbox-title="${escapeHtml(`${schedule.route} · ${journey.time} ${journey.note}`)}" data-open-lightbox-meta="${escapeHtml(`${schedule.assignedName || 'Motorista'} · Saída às ${checkIn.actualTime}`)}" data-open-lightbox-ext="${escapeHtml(extUrl)}">📷 Ver foto</button>`
                : ''}
            </div>
            ${checkIn.justification ? `<p class="admin-journey-justification"><strong>Justificativa:</strong> ${escapeHtml(checkIn.justification)}</p>` : ''}
          </div>
        </div>`
    }).join('')

    const activeSchedulePhotos = collectTripPhotos({
      scheduleId: schedule.id,
      checkIns: schedule.checkIns,
      photos: [],
    })
    const scheduleProofsHtml = activeSchedulePhotos.length > 0
      ? renderTripProofsStripHtml(activeSchedulePhotos, schedule.route, schedule.assignedName || 'Equipe')
      : ''

    const allStagesRecorded = schedule.journeys.length > 0 && recordedEntries.length === schedule.journeys.length
    const archivedReportsHtml = schedule.completedReports.length > 0
      ? `<div class="admin-archived-reports">
          <span class="admin-archived-title">Relatórios anteriores salvos (${schedule.completedReports.length})</span>
          ${schedule.completedReports.map((report, reportIdx) => {
            const entries = Object.values(report.checkIns)
            const p = entries.filter((e) => e.status === 'pontual').length
            const ad = entries.filter((e) => e.status === 'adiantado').length
            const at = entries.filter((e) => e.status === 'atrasado').length
            const when = report.completedAt ? formatDateTimeSafe(report.completedAt) : ''
            return `<div class="admin-archived-item"><strong>Relatório #${reportIdx + 1}</strong>${when ? ` · ${escapeHtml(when)}` : ''} · ${p} pontual, ${ad} adiantado, ${at} atrasado</div>`
          }).join('')}
        </div>`
      : ''

    return `
      <article class="admin-schedule-card admin-schedule-card-in-use">
        <div class="admin-schedule-top">
          <div class="admin-schedule-info">
            <span class="section-kicker">${escapeHtml(schedule.date ? formatDate(schedule.date) : 'Sem data')} · ${escapeHtml(schedule.company || 'Expresso Horizonte')}</span>
            <h3>${escapeHtml(schedule.route)}</h3>
            <p>${schedule.prefix ? `Carro ${escapeHtml(schedule.prefix)} · ` : ''}${schedule.journeys.length} ${schedule.journeys.length === 1 ? 'etapa' : 'etapas'}</p>
            <div class="admin-usage-badges">
              <span class="admin-assignment assigned">Em uso por ${escapeHtml(schedule.assignedName || 'membro da equipe')}</span>
              ${mentionLabel}
              <span class="admin-clock-status ${isUsingClock ? 'active' : 'idle'}">${isUsingClock
                ? `Usando o ponto (${recordedEntries.length}/${schedule.journeys.length})${summaryParts.length > 0 ? ` · ${summaryParts.join(', ')}` : ''}`
                : 'Ainda sem registro no ponto (opcional)'}</span>
              ${allStagesRecorded ? '<span class="checkin-badge pontual">Relatório completo</span>' : ''}
            </div>
            ${latestEntry ? `<p class="admin-last-departure">Último registro: <strong>${escapeHtml(latestEntry.journey.note)}</strong> (previsto ${escapeHtml(latestEntry.journey.time)}, saiu às ${escapeHtml(latestEntry.checkIn.actualTime)} · ${escapeHtml(formatPunctualityLabel(latestEntry.checkIn.status, latestEntry.checkIn.diffMinutes))})</p>` : ''}
          </div>
          <div class="admin-schedule-actions">
            <button type="button" class="secondary-button" data-edit-schedule="${escapeHtml(schedule.id)}">Editar</button>
            <button type="button" class="admin-delete-button" data-delete-schedule="${escapeHtml(schedule.id)}">Excluir</button>
          </div>
        </div>
        <div class="admin-journey-tracking">
          ${journeyTrackingHtml}
        </div>
        ${scheduleProofsHtml}
        ${archivedReportsHtml}
      </article>`
    } catch (error) {
      console.error('Erro ao renderizar escala administrativa.', schedule.id, error)
      return `
        <article class="admin-schedule-card">
          <div class="admin-schedule-info">
            <h3>${escapeHtml(schedule.route || 'Escala')}</h3>
            <p>${escapeHtml(schedule.company || 'Expresso Horizonte')}</p>
          </div>
          <div class="admin-schedule-actions">
            <button type="button" class="secondary-button" data-edit-schedule="${escapeHtml(schedule.id)}">Editar</button>
            <button type="button" class="admin-delete-button" data-delete-schedule="${escapeHtml(schedule.id)}">Excluir</button>
          </div>
        </article>`
    }
  }).join('')
}

async function migrateLegacySchedules(user: User, profile: UserProfile) {
  const marker = 'expresso-horizonte-migrated-firebase-v1'
  if (localStorage.getItem(marker)) return

  const saved = localStorage.getItem(schedulesKey)
  if (!saved) {
    localStorage.setItem(marker, 'true')
    return
  }

  const parsed: unknown = JSON.parse(saved)
  if (!Array.isArray(parsed)) {
    throw new Error('As antigas escalas locais não puderam ser importadas porque os dados estão inválidos.')
  }
  let localAccounts: Array<{ id: string; name: string }> = []
  const savedAccounts = localStorage.getItem(accountsKey)
  if (savedAccounts) {
    const parsedAccounts: unknown = JSON.parse(savedAccounts)
    if (parsedAccounts && typeof parsedAccounts === 'object' && 'accounts' in parsedAccounts && Array.isArray(parsedAccounts.accounts)) {
      localAccounts = parsedAccounts.accounts.filter((account): account is { id: string; name: string } =>
        Boolean(account) &&
        typeof account === 'object' &&
        typeof account.id === 'string' &&
        typeof account.name === 'string',
      )
    }
  }
  const schedulesToImport = parsed.filter((item): item is Record<string, unknown> =>
    Boolean(item) && typeof item === 'object' && typeof item.id === 'string' && typeof item.route === 'string',
  )
  for (let offset = 0; offset < schedulesToImport.length; offset += 400) {
    const batch = writeBatch(firestore)
    for (const [index, item] of schedulesToImport.slice(offset, offset + 400).entries()) {
      const legacyId = String(item.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)
      const docId = `legacy-${legacyId || `${offset}-${index}`}`
      const journeys = Array.isArray(item.journeys)
        ? item.journeys.filter((journey): journey is Journey =>
          Boolean(journey) && typeof journey === 'object' &&
          typeof journey.time === 'string' && typeof journey.note === 'string',
        )
        : []
      if (journeys.length === 0) {
        journeys.push({
          time: typeof item.time === 'string' ? item.time : '',
          note: typeof item.notes === 'string' && item.notes ? item.notes : 'Saída',
        })
      }
      const oldAccount = localAccounts.find((account) => account.id === item.accountId)
      const legacyDriver = typeof item.driver === 'string' ? item.driver : null
      const assigned = oldAccount?.name === profile.displayName || legacyDriver === profile.displayName
      batch.set(doc(firestore, 'schedules', docId), {
        route: String(item.route).slice(0, 100),
        company: typeof item.company === 'string' ? item.company.slice(0, 60) : '',
        date: typeof item.date === 'string' ? item.date : '',
        time: journeys[0]?.time ?? '',
        prefix: typeof item.prefix === 'string' ? item.prefix.slice(0, 20) : '',
        notes: typeof item.notes === 'string' ? item.notes.slice(0, 300) : '',
        journeys: journeys.slice(0, 30),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        assignedUid: assigned ? user.uid : null,
        assignedName: assigned ? profile.displayName : null,
      }, { merge: true })
    }
    await batch.commit()
  }

  localStorage.setItem(marker, 'true')
  if (schedulesToImport.length > 0) {
    showToast(`${schedulesToImport.length} escala(s) antiga(s) importada(s) para a equipe.`)
  }
}

async function activateUserSession(user: User, profile: UserProfile) {
  const revision = ++authRevision
  handledAuthUid = user.uid
  try {
    const adminDocument = await getDoc(doc(firestore, 'admins', user.uid))
    if (revision !== authRevision || firebaseAuth.currentUser?.uid !== user.uid) return

    currentUser = user
    currentProfile = profile
    isDeveloper = isDeveloperAccount(user)
    isAdmin = isDeveloper || adminDocument.exists()
    sessionReady = true
    schedules = []
    completedTrips = []
    localCompletedTrips = loadLocalCompletedTrips()
    completedTripsRulesPending = false
    selectedChatUid = null
    selectedChatTarget = null
    chatFilter = 'all'
    activeAdminPanel = 'schedules'
    activeAdminScheduleTab = 'in-use'
    teamProfiles = []
    conversations = new Map()
    groupChats = []
    localGroupChats = loadLocalGroupChats()
    groupChatsRulesPending = false
    directoryReady = false
    conversationsReady = false
    chatMessages = []
    legacyChatMessages = []
    clearReplyPreview()
    clearPendingPhoto()
    clearPendingCheckInPhoto()
    clearPendingReportPhoto()
    existingCheckInPhoto = null
    stagedReportPhotos = []
    closeMentionPopover()
    updateNotificationButtonsUi()
    document.querySelector<HTMLElement>('#driver-chat-kicker')!.textContent = 'CONVERSA'
    document.querySelector<HTMLElement>('#driver-chat-title')!.textContent = 'Escolha um grupo ou pessoa'
    document.querySelector<HTMLElement>('#driver-chat-subtitle')!.textContent = 'Mensagens privadas, grupos e comprovantes em foto sincronizados em tempo real.'
    document.querySelector<HTMLElement>('#driver-chat-badge')!.textContent = 'Equipe'
    document.querySelector<HTMLButtonElement>('#manage-group-button')!.classList.add('is-hidden')
    setComposerEnabled(false, 'Selecione um grupo ou conversa... Use @ para mencionar')
    document.querySelector<HTMLElement>('#admin-chat-title')!.textContent = 'Selecione uma pessoa'
    document.querySelector<HTMLElement>('#admin-chat-subtitle')!.textContent = 'A conversa será exibida aqui.'
    document.querySelector<HTMLTextAreaElement>('#admin-chat-input')!.disabled = true
    document.querySelector<HTMLButtonElement>('#admin-chat-form button[type="submit"]')!.disabled = true
    document.querySelector<HTMLElement>('#auth-screen')!.classList.add('is-hidden')
    document.querySelector<HTMLElement>('#app-shell')!.classList.remove('is-hidden')
    document.querySelector<HTMLElement>('#user-name')!.textContent = profile.displayName
    document.querySelector<HTMLElement>('#driver-avatar')!.textContent = profile.displayName.charAt(0).toUpperCase()
    document.querySelector<HTMLElement>('#user-role')!.textContent =
      isDeveloper ? 'DESENVOLVEDOR' : isAdmin ? 'ADMINISTRADOR' : 'MOTORISTA'
    document.querySelector<HTMLButtonElement>('#admin-nav')!.classList.toggle('is-hidden', !isAdmin)
    document.querySelector<HTMLButtonElement>('#admin-dev-drive-tab')!.classList.toggle('is-hidden', !isDeveloper)
    scheduleEditorNav.classList.toggle('is-hidden', !isAdmin)

    const savedSession = loadSessionUiState()
    const cookieView = getCookie(COOKIE_LAST_VIEW)
    if (savedSession?.activeAdminPanel) {
      activeAdminPanel = savedSession.activeAdminPanel
    }
    if (!isDeveloper && activeAdminPanel === 'dev-drive') {
      activeAdminPanel = 'schedules'
    }
    if (savedSession?.activeAdminScheduleTab) {
      activeAdminScheduleTab = savedSession.activeAdminScheduleTab
    }
    if (savedSession?.searchFilters) {
      searchFilters = { ...savedSession.searchFilters }
      searchInput.value = searchFilters.term
      document.querySelector<HTMLInputElement>('#filter-date')!.value = searchFilters.date
      document.querySelector<HTMLInputElement>('#filter-from')!.value = searchFilters.from
      document.querySelector<HTMLInputElement>('#filter-to')!.value = searchFilters.to
      document.querySelector<HTMLSelectElement>('#filter-company')!.value = searchFilters.company
      document.querySelector<HTMLInputElement>('#filter-prefix')!.value = searchFilters.prefix
    } else {
      searchFilters = { term: '', date: '', from: '', to: '', company: '', prefix: '' }
    }

    let initialView: AppView = savedSession?.activeView
      ?? (isValidAppView(cookieView) ? cookieView : 'available')
    if (!isAdmin && (initialView === 'admin' || initialView === 'schedule-editor')) {
      initialView = 'available'
    }
    restoredEditingScheduleId = null
    if (initialView === 'schedule-editor') {
      if (savedSession?.editingScheduleId) {
        restoredEditingScheduleId = savedSession.editingScheduleId
        activeView = 'admin'
      } else {
        activeView = 'available'
        openScheduleEditor(undefined, 'available')
      }
    } else {
      activeView = initialView
    }

    clearCloudListeners()
    listenSchedules()
    listenCompletedTrips()
    listenTeamDirectory()
    listenConversations()
    listenGroupChats()
    announcements.start(isDeveloper)
    privacySupport.start(user, profile, isAdmin, isDeveloper)
    workspaceUi.start(user, profile, isAdmin, isDeveloper)
    void visualPro.syncSession(user.uid, isDeveloper)
    void setDoc(doc(firestore, 'directory', user.uid), {
      displayName: profile.displayName,
      isAdmin,
      updatedAt: serverTimestamp(),
    }, { merge: true }).catch((error: unknown) => {
      console.error('Não foi possível atualizar o nome no diretório da equipe.', error)
      showToast(`Erro ao atualizar seu nome na equipe: ${firebaseErrorMessage(error)}`)
    })
    render()
    if (activeView === 'transit') void transitSearch.load()
    try {
      if (isAdmin) await migrateLegacySchedules(user, profile)
    } catch (error) {
      console.error('Não foi possível importar as escalas locais antigas.', error)
      showToast(`Erro ao importar escalas antigas: ${firebaseErrorMessage(error)}`)
    }
  } catch (error) {
    if (revision !== authRevision) return
    handledAuthUid = null
    sessionReady = false
    console.error('Não foi possível validar o acesso do usuário.', error)
    showAuthContent('form')
    setAuthError(`Não foi possível abrir sua conta: ${firebaseErrorMessage(error)}`)
  }
}

function showProfileSetup(user: User) {
  setupUser = user
  document.querySelector<HTMLElement>('#auth-screen')!.classList.remove('is-hidden')
  document.querySelector<HTMLElement>('#app-shell')!.classList.add('is-hidden')
  showAuthContent('profile')
  document.querySelector<HTMLInputElement>('#setup-name')!.value = user.displayName ?? ''
}

function onAuthenticatedUser(user: User) {
  if (registrationInProgress || handledAuthUid === user.uid && sessionReady) return
  const revision = ++authRevision
  handledAuthUid = user.uid
  sessionReady = false
  document.querySelector<HTMLElement>('#auth-screen')!.classList.remove('is-hidden')
  document.querySelector<HTMLElement>('#app-shell')!.classList.add('is-hidden')
  showAuthContent('loading')
  void (async () => {
    try {
      const profileDocument = await getDoc(doc(firestore, 'profiles', user.uid))
      if (revision !== authRevision || firebaseAuth.currentUser?.uid !== user.uid) return
      if (!profileDocument.exists()) {
        showProfileSetup(user)
        return
      }
      const profile = getProfile(user.uid, profileDocument.data())
      if (!profile) {
        showProfileSetup(user)
        setAuthError('Seu perfil está incompleto. Atualize seus dados para continuar.')
        return
      }
      await activateUserSession(user, profile)
    } catch (error) {
      if (revision !== authRevision) return
      handledAuthUid = null
      showAuthContent('form')
      setAuthError(`Não foi possível carregar sua conta: ${firebaseErrorMessage(error)}`)
    }
  })()
}

function renderProfileFields() {
  const signupFields = document.querySelector<HTMLElement>('#signup-fields')!
  const loginTab = document.querySelector<HTMLButtonElement>('#auth-login-tab')!
  const signupTab = document.querySelector<HTMLButtonElement>('#auth-signup-tab')!
  const passwordInput = document.querySelector<HTMLInputElement>('#auth-form [name="password"]')!
  const nameInput = document.querySelector<HTMLInputElement>('#auth-form [name="displayName"]')!
  const submit = document.querySelector<HTMLButtonElement>('#auth-submit')!
  const forgot = document.querySelector<HTMLButtonElement>('#forgot-password')!
  signupFields.classList.toggle('is-hidden', authMode !== 'signup')
  loginTab.classList.toggle('active', authMode === 'login')
  signupTab.classList.toggle('active', authMode === 'signup')
  loginTab.setAttribute('aria-selected', String(authMode === 'login'))
  signupTab.setAttribute('aria-selected', String(authMode === 'signup'))
  passwordInput.autocomplete = authMode === 'signup' ? 'new-password' : 'current-password'
  submit.textContent = authMode === 'signup' ? 'Criar conta' : 'Entrar'
  forgot.classList.toggle('is-hidden', authMode !== 'login')
  nameInput.required = authMode === 'signup'
}

function profileData(user: User, displayName: string) {
  return {
    displayName,
    email: user.email ?? '',
    ...(user.photoURL ? { photoURL: user.photoURL } : {}),
    updatedAt: serverTimestamp(),
  }
}

type SendMessageOptions = {
  replyTo?: MessageReplyRef | null
  photo?: {
    imageUrl: string
    fileId: string
    hostingMode: PhotoHostingMode
    hostOwnerName: string
    route: string
    prefix: string
  } | null
  mentionedUids?: string[]
}

async function sendMessage(otherUid: string, text: string, opts: SendMessageOptions = {}) {
  if (!currentUser || !currentProfile) throw new Error('Entre novamente para enviar mensagens.')
  const message = text.trim()
  if ((!message && !opts.photo) || message.length > 1000) {
    throw new Error('A mensagem deve ter entre 1 e 1000 caracteres ou incluir uma foto.')
  }

  await ensureConversation(otherUid)
  const conversationId = conversationIdFor(currentUser.uid, otherUid)
  const conversationRef = doc(firestore, 'conversations', conversationId)
  const messageRef = doc(collection(firestore, 'conversations', conversationId, 'messages'))
  const now = serverTimestamp()
  const mentionedUids = opts.mentionedUids ?? extractMentionedUidsFromText(message)
  const summaryText = message || (opts.photo ? '📷 Foto de comprovante' : '')

  try {
    const batch = writeBatch(firestore)
    batch.set(conversationRef, {
      participants: [currentUser.uid, otherUid].sort(),
      lastMessage: summaryText,
      lastSenderUid: currentUser.uid,
      lastSenderName: currentProfile.displayName,
      lastMentionedUids: mentionedUids,
      lastMessageAt: now,
    }, { merge: true })
    batch.set(messageRef, {
      senderUid: currentUser.uid,
      senderName: currentProfile.displayName,
      senderRole: isAdmin ? 'admin' : 'member',
      text: message,
      mentionedUids,
      ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
      ...(opts.photo ? {
        photoUrl: opts.photo.imageUrl,
        photoFileId: opts.photo.fileId,
        photoHosting: opts.photo.hostingMode,
        photoHostName: opts.photo.hostOwnerName,
        proofRoute: opts.photo.route,
        proofPrefix: opts.photo.prefix,
      } : {}),
      createdAt: now,
    })
    await batch.commit()
  } catch (error) {
    if (!isPermissionDeniedError(error)) throw error
    // Legacy Firestore rules fallback
    const legacyBatch = writeBatch(firestore)
    legacyBatch.set(conversationRef, {
      participants: [currentUser.uid, otherUid].sort(),
      lastMessage: summaryText,
      lastMessageAt: now,
    }, { merge: true })
    legacyBatch.set(messageRef, {
      senderUid: currentUser.uid,
      senderName: currentProfile.displayName,
      senderRole: isAdmin ? 'admin' : 'member',
      text: summaryText,
      createdAt: now,
    })
    await legacyBatch.commit()
  }
}

async function sendGroupMessage(groupId: string, text: string, opts: SendMessageOptions = {}) {
  if (!currentUser || !currentProfile) throw new Error('Entre novamente para enviar mensagens.')
  const group = getAllGroupChats().find((item) => item.id === groupId)
  if (!group) throw new Error('Grupo não encontrado.')
  const message = text.trim()
  if ((!message && !opts.photo) || message.length > 1000) {
    throw new Error('A mensagem deve ter entre 1 e 1000 caracteres ou incluir uma foto.')
  }

  const mentionedUids = opts.mentionedUids ?? extractMentionedUidsFromText(message)
  const summaryText = message || (opts.photo ? '📷 Foto de comprovante' : '')

  const persistLocal = () => {
    const newMsg: ChatMessage = {
      id: `lg-${crypto.randomUUID()}`,
      senderUid: currentUser!.uid,
      senderName: currentProfile!.displayName,
      senderRole: isAdmin ? 'admin' : 'member',
      text: message,
      createdAt: null,
      createdAtIso: new Date().toISOString(),
      mentionedUids,
      replyTo: opts.replyTo ?? null,
      photoUrl: opts.photo?.imageUrl ?? '',
      photoFileId: opts.photo?.fileId ?? '',
      photoHosting: opts.photo?.hostingMode ?? undefined,
      photoHostName: opts.photo?.hostOwnerName ?? '',
      proofRoute: opts.photo?.route ?? '',
      proofPrefix: opts.photo?.prefix ?? '',
    }
    const nextMessages = [...loadLocalGroupMessages(groupId), newMsg]
    saveLocalGroupMessages(groupId, nextMessages)
    chatMessages = nextMessages
    const nextGroups = localGroupChats.map((g) =>
      g.id === groupId
        ? {
            ...g,
            lastMessage: summaryText,
            lastSenderUid: currentUser!.uid,
            lastSenderName: currentProfile!.displayName,
            lastMentionedUids: mentionedUids,
          }
        : g,
    )
    saveLocalGroupChats(nextGroups)
    renderDirectContacts('#direct-contacts')
    renderChatMessages()
  }

  if (groupChatsRulesPending || groupId.startsWith('local-group-')) {
    persistLocal()
    return
  }

  try {
    const batch = writeBatch(firestore)
    const groupRef = doc(firestore, 'groupChats', groupId)
    const msgRef = doc(collection(firestore, 'groupChats', groupId, 'messages'))
    const now = serverTimestamp()
    batch.set(groupRef, {
      lastMessage: summaryText,
      lastSenderUid: currentUser.uid,
      lastSenderName: currentProfile.displayName,
      lastMentionedUids: mentionedUids,
      lastMessageAt: now,
    }, { merge: true })
    batch.set(msgRef, {
      senderUid: currentUser.uid,
      senderName: currentProfile.displayName,
      senderRole: isAdmin ? 'admin' : 'member',
      text: message,
      mentionedUids,
      ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
      ...(opts.photo ? {
        photoUrl: opts.photo.imageUrl,
        photoFileId: opts.photo.fileId,
        photoHosting: opts.photo.hostingMode,
        photoHostName: opts.photo.hostOwnerName,
        proofRoute: opts.photo.route,
        proofPrefix: opts.photo.prefix,
      } : {}),
      createdAt: now,
    })
    await batch.commit()
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      groupChatsRulesPending = true
      persistLocal()
      return
    }
    throw error
  }
}

async function openConversation(otherUid: string, targetView: 'chat' | 'admin' = 'chat') {
  const profile = teamProfiles.find((item) => item.uid === otherUid)
  if (!profile || !currentUser || otherUid === currentUser.uid) return

  selectedChatUid = otherUid
  selectedChatTarget = { kind: 'private', uid: otherUid }
  chatMessages = []
  legacyChatMessages = []
  clearReplyPreview()
  clearPendingPhoto()
  closeMentionPopover()
  unsubscribeMessages?.()
  unsubscribeMessages = null
  unsubscribeLegacyMessages?.()
  unsubscribeLegacyMessages = null

  if (targetView === 'admin' && isAdmin) {
    activeView = 'admin'
    activeAdminPanel = 'conversations'
    document.querySelector<HTMLElement>('#admin-chat-title')!.textContent = profile.displayName
    document.querySelector<HTMLElement>('#admin-chat-subtitle')!.textContent = 'Conversa privada'
    document.querySelector<HTMLTextAreaElement>('#admin-chat-input')!.disabled = true
    document.querySelector<HTMLButtonElement>('#admin-chat-form button[type="submit"]')!.disabled = true
  } else {
    activeView = 'chat'
    document.querySelector<HTMLElement>('#driver-chat-kicker')!.textContent = 'CONVERSA PRIVADA'
    document.querySelector<HTMLElement>('#driver-chat-title')!.textContent = profile.displayName
    document.querySelector<HTMLElement>('#driver-chat-subtitle')!.textContent = 'Conversa privada com menções (@), respostas e envio de comprovantes.'
    document.querySelector<HTMLElement>('#driver-chat-badge')!.textContent = profile.isAdmin ? 'Admin' : 'Privada'
    document.querySelector<HTMLButtonElement>('#manage-group-button')!.classList.add('is-hidden')
    setComposerEnabled(false, 'Carregando conversa...')
  }
  render()

  try {
    await ensureConversation(otherUid)
    if (selectedChatUid !== otherUid || currentUser?.uid === otherUid) return
    listenMessages(otherUid)
    if (targetView === 'admin' && isAdmin) {
      document.querySelector<HTMLTextAreaElement>('#admin-chat-input')!.disabled = false
      document.querySelector<HTMLButtonElement>('#admin-chat-form button[type="submit"]')!.disabled = false
    } else {
      setComposerEnabled(true, 'Escreva uma mensagem... Use @ para mencionar')
    }
    render()
  } catch (error) {
    console.error('Não foi possível abrir a conversa privada.', error)
    showToast(`Não foi possível abrir a conversa: ${firebaseErrorMessage(error)}`)
  }
}

async function openGroupChat(groupId: string) {
  const group = getAllGroupChats().find((item) => item.id === groupId)
  if (!group || !currentUser) return

  selectedChatUid = null
  selectedChatTarget = { kind: 'group', groupId }
  activeView = 'chat'
  chatMessages = []
  legacyChatMessages = []
  clearReplyPreview()
  clearPendingPhoto()
  closeMentionPopover()
  document.querySelector<HTMLElement>('#driver-chat-kicker')!.textContent = 'GRUPO DA EQUIPE'
  document.querySelector<HTMLElement>('#driver-chat-title')!.textContent = group.name
  document.querySelector<HTMLElement>('#driver-chat-subtitle')!.textContent =
    group.description || `${group.members.length} ${group.members.length === 1 ? 'participante' : 'participantes'}`
  document.querySelector<HTMLElement>('#driver-chat-badge')!.textContent = `${group.members.length} membros`
  document.querySelector<HTMLButtonElement>('#manage-group-button')!.classList.remove('is-hidden')
  setComposerEnabled(true, `Mensagem em ${group.name}... Use @ para mencionar`)
  listenGroupMessages(groupId)
  render()
}

function setMobileMenuOpen(open: boolean) {
  document.body.classList.toggle('menu-open', open)
  menuToggle.setAttribute('aria-expanded', String(open))
  menuToggle.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu')
}

menuToggle.addEventListener('click', () => {
  setMobileMenuOpen(!document.body.classList.contains('menu-open'))
})
sidebarBackdrop.addEventListener('click', () => setMobileMenuOpen(false))
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setMobileMenuOpen(false)
})

function render() {
  if (!currentUser || !currentProfile) return

  const available = schedules.filter((schedule) => !schedule.assignedUid && schedule.status !== 'completed')
  const mine = schedules.filter((schedule) => schedule.assignedUid === currentUser!.uid && schedule.status !== 'completed')
  const isAvailableView = activeView === 'available'
  const isPinnedForMe = (schedule: Schedule) =>
    isAvailableView &&
    Boolean(currentUser && schedule.mentionedUid === currentUser.uid && schedule.pinnedForMentioned)

  const filteredSchedules = (activeView === 'available' ? available : mine).filter((schedule) => {
    const search = searchFilters.term.trim().toLocaleLowerCase('pt-BR')
    const matchesText = !search ||
      `${schedule.route} ${schedule.company} ${schedule.prefix} ${schedule.notes} ${schedule.mentionedName ?? ''} ${schedule.journeys.map((journey) => journey.note).join(' ')}`.toLocaleLowerCase('pt-BR').includes(search)
    const matchesDate = !searchFilters.date || schedule.date === searchFilters.date
    const matchesTime = (!searchFilters.from && !searchFilters.to) || schedule.journeys.some((journey) =>
      Boolean(journey.time) &&
      (!searchFilters.from || journey.time >= searchFilters.from) &&
      (!searchFilters.to || journey.time <= searchFilters.to),
    )
    const matchesCompany = !searchFilters.company || schedule.company === searchFilters.company
    const matchesPrefix = !searchFilters.prefix ||
      schedule.prefix.toLocaleLowerCase('pt-BR').includes(searchFilters.prefix.trim().toLocaleLowerCase('pt-BR'))
    return matchesText && matchesDate && matchesTime && matchesCompany && matchesPrefix
  })
  const visibleSchedules = isAvailableView
    ? [...filteredSchedules].sort((left, right) => {
      const pinDiff = (isPinnedForMe(right) ? 1 : 0) - (isPinnedForMe(left) ? 1 : 0)
      if (pinDiff !== 0) return pinDiff
      return left.date.localeCompare(right.date) || left.time.localeCompare(right.time)
    })
    : filteredSchedules
  const activeFilters = Object.values(searchFilters).some((filter) => filter !== '')
  const companySelect = document.querySelector<HTMLSelectElement>('#filter-company')!
  const selectedCompany = companySelect.value || searchFilters.company
  const companies = [...new Set(schedules.map((schedule) => schedule.company).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, 'pt-BR'))
  companySelect.innerHTML = `<option value="">Todas</option>${companies.map((company) =>
    `<option value="${escapeHtml(company)}">${escapeHtml(company)}</option>`,
  ).join('')}`
  companySelect.value = selectedCompany

  document.querySelector('#available-nav-count')!.textContent = String(available.length)
  document.querySelector('#mine-nav-count')!.textContent = String(mine.length)
  document.querySelector('#completed-nav-count')!.textContent = String(getAllCompletedTrips('mine').length)
  document.querySelector('#available-stat')!.textContent = String(available.length).padStart(2, '0')
  document.querySelector('#mine-stat')!.textContent = String(mine.length).padStart(2, '0')
  document.querySelector('#result-count')!.textContent = `${visibleSchedules.length} ${visibleSchedules.length === 1 ? 'escala' : 'escalas'}`

  const isTransitView = activeView === 'transit'
  const isScheduleView = activeView === 'available' || activeView === 'mine'
  document.querySelector('#schedule-page')!.classList.toggle('is-hidden', !isScheduleView)
  document.querySelector('#completed-page')!.classList.toggle('is-hidden', activeView !== 'completed')
  document.querySelector('#transit-page')!.classList.toggle('is-hidden', !isTransitView)
  document.querySelector('#announcements-page')!.classList.toggle('is-hidden', activeView !== 'announcements')
  document.querySelector('#chat-page')!.classList.toggle('is-hidden', activeView !== 'chat')
  document.querySelector('#visual-pro-page')!.classList.toggle('is-hidden', activeView !== 'visual-pro')
  document.querySelector('#privacy-page')!.classList.toggle('is-hidden', activeView !== 'privacy')
  document.querySelector('#admin-page')!.classList.toggle('is-hidden', activeView !== 'admin')
  document.querySelector('#schedule-editor-page')!.classList.toggle('is-hidden', activeView !== 'schedule-editor')
  document.querySelector<HTMLButtonElement>('#add-schedule')!.classList.toggle('is-hidden', !(isAvailableView && isAdmin))
  document.querySelector('#breadcrumb-current')!.textContent = ({
    available: 'Escalas livres',
    mine: 'Minhas escalas',
    completed: 'Escalas concluídas',
    transit: 'Horários Transcol',
    announcements: 'Atualizações',
    chat: 'Conversas e Grupos',
    'visual-pro': 'Visual Pro',
    privacy: 'Privacidade e Contato',
    admin: 'Painel administrativo',
    'schedule-editor': editingScheduleId ? 'Editar escala' : 'Nova escala',
  })[activeView]
  document.querySelectorAll<HTMLButtonElement>('.nav-link').forEach((button) => {
    button.classList.toggle('active', button.dataset.view === activeView)
  })
  syncSessionUiStorage()
  if (activeView === 'schedule-editor') {
    if (!isAdmin) {
      activeView = 'available'
      render()
      return
    }
    renderMentionPicker()
    renderScheduleEditorSummary()
    return
  }
  if (activeView === 'visual-pro') {
    visualPro.renderPage()
    return
  }
  if (activeView === 'privacy') {
    privacySupport.renderPage()
    return
  }
  if (activeView === 'completed') {
    renderCompletedTripsView()
    return
  }
  if (activeView === 'chat') {
    document.querySelectorAll<HTMLButtonElement>('[data-chat-filter]').forEach((tab) => {
      const active = tab.dataset.chatFilter === chatFilter
      tab.classList.toggle('active', active)
      tab.setAttribute('aria-selected', String(active))
    })
    refreshDriveConnectHints()
    renderDirectContacts('#direct-contacts')
    renderChatMessages()
    return
  }
  if (activeView === 'admin') {
    if (!isAdmin) {
      activeView = 'available'
      render()
      return
    }
    if (!isDeveloper && activeAdminPanel === 'dev-drive') {
      activeAdminPanel = 'schedules'
    }
    const devTab = document.querySelector<HTMLButtonElement>('#admin-dev-drive-tab')!
    devTab.classList.toggle('is-hidden', !isDeveloper)
    document.querySelector<HTMLElement>('#admin-schedules-panel')!.classList.toggle('is-hidden', activeAdminPanel !== 'schedules')
    document.querySelector<HTMLElement>('#admin-conversations-panel')!.classList.toggle('is-hidden', activeAdminPanel !== 'conversations')
    document.querySelector<HTMLElement>('#admin-dev-drive-panel')!.classList.toggle('is-hidden', !(isDeveloper && activeAdminPanel === 'dev-drive'))
    document.querySelector<HTMLButtonElement>('#admin-schedules-tab')!.classList.toggle('active', activeAdminPanel === 'schedules')
    document.querySelector<HTMLButtonElement>('#admin-conversations-tab')!.classList.toggle('active', activeAdminPanel === 'conversations')
    devTab.classList.toggle('active', isDeveloper && activeAdminPanel === 'dev-drive')
    document.querySelector<HTMLButtonElement>('#admin-schedules-tab')!.setAttribute('aria-selected', String(activeAdminPanel === 'schedules'))
    document.querySelector<HTMLButtonElement>('#admin-conversations-tab')!.setAttribute('aria-selected', String(activeAdminPanel === 'conversations'))
    devTab.setAttribute('aria-selected', String(isDeveloper && activeAdminPanel === 'dev-drive'))
    renderAdminSchedules()
    renderDirectContacts('#admin-contacts')
    renderChatMessages()
    if (isDeveloper && activeAdminPanel === 'dev-drive') {
      workspaceUi.renderDevDrivePanel()
    }
    return
  }
  if (isTransitView) {
    transitSearch.render()
    return
  }
  if (activeView === 'announcements') return
  document.querySelector('#page-title')!.innerHTML = `${isAvailableView ? 'Escalas livres' : 'Minhas escalas'}<span class="heading-period">.</span>`
  document.querySelector('#page-description')!.textContent = isAvailableView
    ? 'Confira as viagens disponíveis e escolha a escala que combina com você.'
    : `Aqui estão as viagens escolhidas por ${currentProfile.displayName}.`
  document.querySelector('#section-kicker')!.textContent = isAvailableView ? 'OPORTUNIDADES DA EQUIPE' : 'SUA AGENDA DE VIAGENS'
  document.querySelector('#section-title')!.textContent = isAvailableView ? 'Escolha sua próxima viagem' : 'Viagens confirmadas'

  if (visibleSchedules.length === 0) {
    const hasSchedules = activeView === 'available' ? available.length > 0 : mine.length > 0
    scheduleList.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon">${activeFilters ? '⌕' : isAvailableView ? '↗' : '✓'}</span>
        <h3>${activeFilters ? 'Nenhuma escala encontrada' : hasSchedules ? 'Nada por aqui com esses filtros' : isAvailableView ? 'Nenhuma escala livre no momento' : 'Sua agenda está livre'}</h3>
        <p>${activeFilters ? 'Tente ajustar os filtros ou limpe a busca para ver outras escalas.' : hasSchedules ? 'Ajuste os filtros para ver as escalas disponíveis nesta área.' : isAvailableView ? isAdmin ? 'As novas oportunidades aparecerão aqui. Você também pode adicionar uma escala.' : 'As novas oportunidades publicadas pela administração aparecerão aqui.' : 'Quando escolher uma escala livre, ela aparecerá nesta área.'}</p>
        ${isAvailableView && isAdmin && !activeFilters ? '<button class="text-button" type="button" data-open-dialog>+ Adicionar a primeira escala</button>' : ''}
      </div>`
  } else {
    scheduleList.innerHTML = visibleSchedules.map((schedule) => {
      try {
        const pinnedForMe = isPinnedForMe(schedule)
      const mentionedTargetName = schedule.mentionedUid === currentUser?.uid
        ? (currentProfile?.displayName || schedule.mentionedName || 'Você')
        : (schedule.mentionedName || 'Membro da equipe')
      const mentionBannerHtml = pinnedForMe
        ? `<div class="mention-pin-notice is-mine">Fixada no topo para você · Mencionado: @${escapeHtml(mentionedTargetName)}</div>`
        : (schedule.mentionedUid && isAdmin && isAvailableView)
          ? `<div class="mention-pin-notice is-team">Mencionado: @${escapeHtml(mentionedTargetName)}${schedule.pinnedForMentioned ? ' · Fixada no topo para essa conta' : ''}</div>`
          : ''

      const firstUnrecordedIndex = !isAvailableView
        ? schedule.journeys.findIndex((_, index) => !schedule.checkIns[String(index)])
        : -1
      const journeyItemsHtml = schedule.journeys.map((journey, index) => {
        if (isAvailableView) {
          return `<div class="journey-item"><time>${escapeHtml(journey.time)}</time><span>${escapeHtml(journey.note)}</span></div>`
        }
        const checkIn = schedule.checkIns[String(index)]
        const canCheckIn = index === firstUnrecordedIndex
        const stageExt = checkIn?.photo?.fileId
          ? `https://drive.google.com/file/d/${encodeURIComponent(checkIn.photo.fileId)}/view`
          : (checkIn?.photo?.imageUrl || '')
        return `
          <div class="journey-item journey-item-checklist ${checkIn ? 'is-recorded' : ''}">
            <time>${escapeHtml(journey.time)}</time>
            <div class="journey-stage-body">
              <div class="journey-stage-row">
                <span>${escapeHtml(journey.note)}</span>
                ${checkIn
                  ? `<div class="journey-checkin-actions">
                      <span class="checkin-badge ${escapeHtml(checkIn.status)}">Saiu ${escapeHtml(checkIn.actualTime)} · ${escapeHtml(formatPunctualityLabel(checkIn.status, checkIn.diffMinutes))}</span>
                      ${checkIn.photo?.imageUrl
                        ? `<button type="button" class="stage-photo-chip" data-open-lightbox-url="${escapeHtml(getDrivePreviewThumbnailUrl(checkIn.photo.imageUrl, checkIn.photo.fileId, 1600))}" data-open-lightbox-file-id="${escapeHtml(checkIn.photo.fileId || '')}" data-open-lightbox-title="${escapeHtml(`${schedule.route} · ${journey.time} ${journey.note}`)}" data-open-lightbox-meta="${escapeHtml(`${currentProfile?.displayName || 'Motorista'} · Saída às ${checkIn.actualTime}`)}" data-open-lightbox-ext="${escapeHtml(stageExt)}">📷 Ver foto</button>`
                        : ''}
                      <button type="button" class="checkin-edit-button" data-checkin-schedule="${escapeHtml(schedule.id)}" data-checkin-index="${index}">Editar</button>
                    </div>`
                  : canCheckIn
                    ? `<button type="button" class="checkin-button" data-checkin-schedule="${escapeHtml(schedule.id)}" data-checkin-index="${index}">Registrar saída</button>`
                    : ''}
              </div>
              ${checkIn?.justification ? `<small class="journey-justification">Justificativa: ${escapeHtml(checkIn.justification)}</small>` : ''}
            </div>
          </div>`
      }).join('')

      const allStagesRecorded = !isAvailableView &&
        schedule.journeys.length > 0 &&
        schedule.journeys.every((_, index) => Boolean(schedule.checkIns[String(index)]))
      const hasArchivedReports = !isAvailableView && schedule.completedReports.length > 0
      const reportBarHtml = allStagesRecorded
        ? `<div class="schedule-report-bar">
            <button type="button" class="report-primary-button" data-open-report="${escapeHtml(schedule.id)}">Relatório completo</button>
            <button type="button" class="report-new-button" data-new-report="${escapeHtml(schedule.id)}">Novo relatório</button>
          </div>`
        : hasArchivedReports
          ? `<div class="schedule-report-bar">
              <button type="button" class="report-new-button" data-open-report="${escapeHtml(schedule.id)}">Relatórios salvos (${schedule.completedReports.length})</button>
            </div>`
          : ''

      return `
        <article class="schedule-card ${pinnedForMe ? 'is-mentioned-pinned' : ''}">
          <div class="date-block" title="${escapeHtml(formatDate(schedule.date))}"><span>${escapeHtml(formatDatePart(schedule.date, { day: '2-digit' }))}</span><strong>${escapeHtml(formatDatePart(schedule.date, { month: 'short' }))}</strong></div>
          <div class="schedule-main">
            ${mentionBannerHtml}
            <div class="route-label"><span class="route-dot"></span>${escapeHtml(schedule.company || 'Expresso Horizonte')}</div>
            <h3>${escapeHtml(schedule.route)}</h3>
            <div class="schedule-meta">
              <span><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.5 1.5"/></svg>${schedule.journeys.length} ${schedule.journeys.length === 1 ? 'etapa' : 'etapas'}</span>
              ${schedule.prefix ? `<span><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="5" width="14" height="11" rx="2"/><path d="M6 8h8M6 12h3"/></svg>Carro ${escapeHtml(schedule.prefix)}</span>` : ''}
              ${schedule.notes ? `<span class="note-meta"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4h12v10H9l-4 3v-3H4z"/></svg>${escapeHtml(schedule.notes)}</span>` : ''}
            </div>
            ${reportBarHtml}
            <div class="journey-list">
              ${journeyItemsHtml}
            </div>
          </div>
          <div class="card-action">
            ${isAvailableView
              ? `<span class="open-badge"><span></span> ${pinnedForMe ? 'FIXADA' : 'LIVRE'}</span><button class="choose-button" data-choose="${escapeHtml(schedule.id)}" type="button">Escolher escala <span aria-hidden="true">→</span></button>`
              : `<span class="assigned-badge"><span>✓</span> COM VOCÊ</span><button class="release-button" data-release="${escapeHtml(schedule.id)}" type="button">Liberar escala</button>`}
          </div>
        </article>`
      } catch (error) {
        console.error('Erro ao renderizar escala na lista.', schedule.id, error)
        return `
          <article class="schedule-card">
            <div class="date-block"><span>—</span><strong>—</strong></div>
            <div class="schedule-main">
              <div class="route-label"><span class="route-dot"></span>${escapeHtml(schedule.company || 'Expresso Horizonte')}</div>
              <h3>${escapeHtml(schedule.route || 'Escala disponível')}</h3>
            </div>
            <div class="card-action">
              ${isAvailableView
                ? `<span class="open-badge"><span></span> LIVRE</span><button class="choose-button" data-choose="${escapeHtml(schedule.id)}" type="button">Escolher escala <span aria-hidden="true">→</span></button>`
                : `<span class="assigned-badge"><span>✓</span> COM VOCÊ</span><button class="release-button" data-release="${escapeHtml(schedule.id)}" type="button">Liberar escala</button>`}
            </div>
          </article>`
      }
    }).join('')
  }
}

document.querySelectorAll<HTMLButtonElement>('.nav-link').forEach((button) => {
  button.addEventListener('click', () => {
    setMobileMenuOpen(false)
    const nextView = button.dataset.view as AppView
    if ((nextView === 'admin' || nextView === 'schedule-editor') && !isAdmin) return
    if (nextView === 'schedule-editor') {
      openScheduleEditor(undefined, activeView === 'schedule-editor' ? scheduleEditorReturnView : activeView)
      return
    }
    if (nextView === activeView) return
    editingScheduleId = null
    activeView = nextView
    if (nextView !== 'transit') {
      searchFilters = { term: '', date: '', from: '', to: '', company: '', prefix: '' }
      searchInput.value = ''
      document.querySelector<HTMLInputElement>('#filter-date')!.value = ''
      document.querySelector<HTMLInputElement>('#filter-from')!.value = ''
      document.querySelector<HTMLInputElement>('#filter-to')!.value = ''
      document.querySelector<HTMLSelectElement>('#filter-company')!.value = ''
      document.querySelector<HTMLInputElement>('#filter-prefix')!.value = ''
    }
    render()
    if (nextView === 'transit') void transitSearch.load()
  })
})

document.querySelectorAll<HTMLButtonElement>('[data-footer-view]').forEach((button) => {
  button.addEventListener('click', () => {
    setMobileMenuOpen(false)
    const nextView = button.dataset.footerView as 'privacy' | 'visual-pro' | undefined
    if (!nextView) return
    activeView = nextView
    render()
    const anchor = button.dataset.footerAnchor as 'privacy-policy-section' | 'support-contact-section' | undefined
    if (nextView === 'privacy' && anchor) {
      privacySupport.scrollToSection(anchor)
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  })
})

searchInput.addEventListener('input', () => {
  searchFilters.term = searchInput.value
  render()
})

document.querySelector<HTMLInputElement>('#filter-date')!.addEventListener('change', (event) => {
  searchFilters.date = (event.currentTarget as HTMLInputElement).value
  render()
})
document.querySelector<HTMLInputElement>('#filter-from')!.addEventListener('input', (event) => {
  searchFilters.from = (event.currentTarget as HTMLInputElement).value
  render()
})
document.querySelector<HTMLInputElement>('#filter-to')!.addEventListener('input', (event) => {
  searchFilters.to = (event.currentTarget as HTMLInputElement).value
  render()
})
document.querySelector<HTMLSelectElement>('#filter-company')!.addEventListener('change', (event) => {
  searchFilters.company = (event.currentTarget as HTMLSelectElement).value
  render()
})
document.querySelector<HTMLInputElement>('#filter-prefix')!.addEventListener('input', (event) => {
  searchFilters.prefix = (event.currentTarget as HTMLInputElement).value
  render()
})
document.querySelector<HTMLButtonElement>('#clear-filters')!.addEventListener('click', () => {
  searchFilters = { term: '', date: '', from: '', to: '', company: '', prefix: '' }
  searchInput.value = ''
  document.querySelector<HTMLInputElement>('#filter-date')!.value = ''
  document.querySelector<HTMLInputElement>('#filter-from')!.value = ''
  document.querySelector<HTMLInputElement>('#filter-to')!.value = ''
  document.querySelector<HTMLSelectElement>('#filter-company')!.value = ''
  document.querySelector<HTMLInputElement>('#filter-prefix')!.value = ''
  render()
})


function openScheduleEditor(schedule?: Schedule, returnView?: AppView) {
  if (!isAdmin) {
    showToast('Somente administradores podem criar ou editar escalas.')
    return
  }

  scheduleForm.reset()
  setPrefixPickerOpen(false)
  activePrefixCompany = 'all'
  mentionSearchInput.value = ''
  journeyFields.replaceChildren()
  editingScheduleId = schedule?.id ?? null
  scheduleEditorReturnView = returnView ?? (schedule ? 'admin' : (activeView === 'schedule-editor' ? scheduleEditorReturnView : activeView))
  if (scheduleEditorReturnView === 'schedule-editor') {
    scheduleEditorReturnView = 'available'
  }

  const setFieldValue = (name: string, value: string) => {
    const field = scheduleForm.elements.namedItem(name)
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.value = value
  }

  if (schedule) {
    setFieldValue('route', schedule.route)
    setFieldValue('company', schedule.company)
    setFieldValue('date', schedule.date)
    setFieldValue('prefix', schedule.prefix)
    setFieldValue('notes', schedule.notes)
    if (schedule.journeys.length > 0) {
      schedule.journeys.forEach((journey) => addJourneyRow(journey.time, journey.note))
    } else {
      addJourneyRow()
    }
    selectedMentionUid = schedule.mentionedUid
    selectedMentionName = schedule.mentionedName
    mentionPinCheckbox.checked = schedule.mentionedUid ? schedule.pinnedForMentioned : true
  } else {
    const draft = currentUser ? loadScheduleDraft(currentUser.uid) : null
    if (draft && hasDraftContent(draft)) {
      setFieldValue('route', draft.route)
      setFieldValue('company', draft.company || getCookie(COOKIE_LAST_COMPANY) || '')
      setFieldValue('date', draft.date)
      setFieldValue('prefix', draft.prefix)
      setFieldValue('notes', draft.notes)
      if (draft.journeys.length > 0) {
        draft.journeys.forEach((journey) => addJourneyRow(journey.time, journey.note))
      } else {
        addJourneyRow()
      }
      selectedMentionUid = draft.mentionedUid
      selectedMentionName = draft.mentionedName
      mentionPinCheckbox.checked = draft.pinnedForMentioned
    } else {
      const lastCompany = getCookie(COOKIE_LAST_COMPANY)
      if (lastCompany) setFieldValue('company', lastCompany)
      addJourneyRow()
      selectedMentionUid = null
      selectedMentionName = null
      mentionPinCheckbox.checked = true
    }
  }

  document.querySelector<HTMLElement>('#schedule-editor-kicker')!.textContent = schedule ? 'GERENCIAR ESCALA' : 'NOVA OPORTUNIDADE'
  document.querySelector<HTMLElement>('#schedule-editor-title')!.innerHTML = `${schedule ? 'Editar escala' : 'Adicionar escala livre'}<span class="heading-period">.</span>`
  document.querySelector<HTMLElement>('#schedule-editor-description')!.textContent = schedule
    ? 'Atualize os dados da escala ou altere a conta mencionada; a atribuição atual será preservada.'
    : 'Preencha os dados da viagem e, se quiser, mencione uma conta para fixá-la no topo de Escalas livres.'
  document.querySelector<HTMLButtonElement>('#schedule-submit-button')!.innerHTML = schedule
    ? 'Salvar alterações <span aria-hidden="true">→</span>'
    : 'Publicar escala <span aria-hidden="true">→</span>'

  activeView = 'schedule-editor'
  render()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function closeScheduleEditor(nextView?: AppView) {
  editingScheduleId = null
  setPrefixPickerOpen(false)
  const target = nextView ?? (scheduleEditorReturnView === 'schedule-editor' ? 'available' : scheduleEditorReturnView)
  activeView = target
  if (target === 'admin') activeAdminPanel = 'schedules'
  render()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

prefixInput.addEventListener('focus', renderPrefixOptions)
prefixInput.addEventListener('input', renderPrefixOptions)
prefixInput.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    if (prefixOptions.hidden) renderPrefixOptions()
    setActivePrefix(activePrefixIndex < 0 ? 0 : activePrefixIndex + 1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    if (prefixOptions.hidden) renderPrefixOptions()
    setActivePrefix(activePrefixIndex < 0 ? visiblePrefixMatches.length - 1 : activePrefixIndex - 1)
  } else if (event.key === 'Enter' && !prefixOptions.hidden && activePrefixIndex >= 0) {
    event.preventDefault()
    selectPrefix(activePrefixIndex)
  } else if (event.key === 'Escape' && !prefixOptions.hidden) {
    event.preventDefault()
    setPrefixPickerOpen(false)
  }
})
prefixToggle.addEventListener('mousedown', (event) => event.preventDefault())
prefixToggle.addEventListener('click', () => {
  if (prefixOptions.hidden) {
    renderPrefixOptions()
    prefixInput.focus()
  } else {
    setPrefixPickerOpen(false)
  }
})
prefixOptions.addEventListener('mousedown', (event) => {
  if ((event.target as HTMLElement).closest('.prefix-option, .prefix-tab')) event.preventDefault()
})
prefixOptions.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  const tab = target.closest<HTMLButtonElement>('[data-prefix-company]')
  if (tab?.dataset.prefixCompany) {
    activePrefixCompany = tab.dataset.prefixCompany
    renderPrefixOptions()
    return
  }
  const option = target.closest<HTMLButtonElement>('[data-prefix-option]')
  if (!option) return
  selectPrefix(Number(option.dataset.prefixOption))
  persistCurrentScheduleDraft()
})
document.addEventListener('click', (event) => {
  if (event.target instanceof Element && !event.target.closest('.prefix-picker')) {
    setPrefixPickerOpen(false)
  }
})

document.querySelector<HTMLButtonElement>('#add-schedule')!.addEventListener('click', () => {
  if (isAdmin) openScheduleEditor(undefined, 'available')
})
document.querySelector<HTMLButtonElement>('#cancel-schedule-editor')!.addEventListener('click', () => closeScheduleEditor())
document.querySelector<HTMLButtonElement>('#cancel-dialog')!.addEventListener('click', () => closeScheduleEditor())
clearScheduleDraftButton.addEventListener('click', () => {
  if (!currentUser || editingScheduleId) return
  clearScheduleDraft(currentUser.uid)
  scheduleForm.reset()
  journeyFields.replaceChildren()
  addJourneyRow()
  selectedMentionUid = null
  selectedMentionName = null
  mentionSearchInput.value = ''
  mentionPinCheckbox.checked = true
  renderMentionPicker()
  renderScheduleEditorSummary()
  showToast('Rascunho limpo.')
})
scheduleForm.addEventListener('input', () => persistCurrentScheduleDraft())
scheduleForm.addEventListener('change', () => persistCurrentScheduleDraft())
mentionSearchInput.addEventListener('input', renderMentionPicker)
mentionUserList.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-mention-uid]')
  const uid = button?.dataset.mentionUid
  if (!uid) return
  if (selectedMentionUid === uid) {
    selectedMentionUid = null
    selectedMentionName = null
  } else {
    const profile = getAvailableMentionProfiles().find((item) => item.uid === uid)
    selectedMentionUid = uid
    selectedMentionName = profile?.displayName ?? null
    mentionPinCheckbox.checked = true
  }
  renderMentionPicker()
  persistCurrentScheduleDraft()
})
mentionSelectedPreview.addEventListener('click', (event) => {
  const clearButton = (event.target as HTMLElement).closest<HTMLButtonElement>('#clear-mention-user')
  if (!clearButton) return
  selectedMentionUid = null
  selectedMentionName = null
  renderMentionPicker()
  persistCurrentScheduleDraft()
})
mentionPinCheckbox.addEventListener('change', () => {
  renderMentionPicker()
  persistCurrentScheduleDraft()
})
document.querySelector<HTMLButtonElement>('#add-journey')!.addEventListener('click', () => {
  addJourneyRow()
  persistCurrentScheduleDraft()
})
journeyFields.addEventListener('click', (event) => {
  const removeButton = (event.target as HTMLElement).closest<HTMLButtonElement>('.remove-journey')
  if (!removeButton || removeButton.disabled) return
  removeButton.closest('.journey-form-row')?.remove()
  updateJourneyRowLabels()
  persistCurrentScheduleDraft()
})
scheduleList.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  const lightboxBtn = target.closest<HTMLButtonElement>('[data-open-lightbox-url]')
  if (lightboxBtn?.dataset.openLightboxUrl) {
    workspaceUi.openPhotoLightbox({
      imageUrl: lightboxBtn.dataset.openLightboxUrl,
      fileId: lightboxBtn.dataset.openLightboxFileId,
      title: lightboxBtn.dataset.openLightboxTitle || 'Comprovante da viagem',
      meta: lightboxBtn.dataset.openLightboxMeta || '',
      externalUrl: lightboxBtn.dataset.openLightboxExt || lightboxBtn.dataset.openLightboxUrl,
    })
    return
  }

  const openButton = target.closest<HTMLButtonElement>('[data-open-dialog]')
  if (openButton) {
    openScheduleEditor(undefined, 'available')
    return
  }

  const chooseButton = target.closest<HTMLButtonElement>('[data-choose]')
  if (chooseButton) {
    const schedule = schedules.find((item) => item.id === chooseButton.dataset.choose)
    if (!schedule || schedule.assignedUid || schedule.status === 'completed' || !currentUser || !currentProfile) return
    const confirmed = window.confirm(`Adicionar "${schedule.route}" à agenda de ${currentProfile.displayName}?`)
    if (!confirmed) return
    void updateDoc(doc(firestore, 'schedules', schedule.id), {
      assignedUid: currentUser.uid,
      assignedName: currentProfile.displayName,
    }).then(() => showToast('Escala adicionada à sua agenda.')).catch((error: unknown) => {
      console.error('Não foi possível escolher a escala.', error)
      showToast(`Não foi possível escolher a escala: ${firebaseErrorMessage(error)}`)
    })
    return
  }

  const openReportButton = target.closest<HTMLButtonElement>('[data-open-report]')
  if (openReportButton) {
    const schedule = schedules.find((item) => item.id === openReportButton.dataset.openReport)
    if (!schedule || schedule.assignedUid !== currentUser?.uid) return
    openReportDialog(schedule)
    return
  }

  const newReportButton = target.closest<HTMLButtonElement>('[data-new-report]')
  if (newReportButton) {
    const schedule = schedules.find((item) => item.id === newReportButton.dataset.newReport)
    if (!schedule || schedule.assignedUid !== currentUser?.uid) return
    void startNewReport(schedule)
    return
  }

  const checkInButton = target.closest<HTMLButtonElement>('[data-checkin-schedule]')
  if (checkInButton) {
    const scheduleId = checkInButton.dataset.checkinSchedule
    const index = Number(checkInButton.dataset.checkinIndex)
    const schedule = schedules.find((item) => item.id === scheduleId)
    if (!schedule || schedule.assignedUid !== currentUser?.uid || !Number.isInteger(index) || !schedule.journeys[index]) return
    openCheckInDialog(schedule, index)
    return
  }

  const releaseButton = target.closest<HTMLButtonElement>('[data-release]')
  if (releaseButton) {
    const schedule = schedules.find((item) => item.id === releaseButton.dataset.release)
    if (!schedule || schedule.assignedUid !== currentUser?.uid) return
    void updateDoc(doc(firestore, 'schedules', schedule.id), {
      assignedUid: null,
      assignedName: null,
      checkIns: {},
      completedReports: [],
    }).then(() => showToast('Escala liberada para a equipe.')).catch((error: unknown) => {
      console.error('Não foi possível liberar a escala.', error)
      showToast(`Não foi possível liberar a escala: ${firebaseErrorMessage(error)}`)
    })
  }
})

function readReportAnswers(): TripReportAnswers {
  const form = document.querySelector<HTMLFormElement>('#report-form')!
  const getRadio = (name: string): YesNoAnswer => {
    const checked = form.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)
    return checked?.value === 'sim' ? 'sim' : 'nao'
  }
  return {
    vehicleProblems: getRadio('vehicleProblems'),
    vehicleProblemsDetails: document.querySelector<HTMLTextAreaElement>('#report-vehicle-details')!.value.trim(),
    routeProblems: getRadio('routeProblems'),
    routeProblemsDetails: document.querySelector<HTMLTextAreaElement>('#report-route-details')!.value.trim(),
    hadDelays: getRadio('hadDelays'),
    delaysJustification: document.querySelector<HTMLTextAreaElement>('#report-delays-details')!.value.trim(),
    safetyIssue: getRadio('safetyIssue'),
    safetyReason: document.querySelector<HTMLTextAreaElement>('#report-safety-details')!.value.trim(),
  }
}

function setReportRadio(name: string, value: YesNoAnswer) {
  const input = document.querySelector<HTMLInputElement>(`#report-form input[name="${name}"][value="${value}"]`)
  if (input) input.checked = true
}

function syncReportQuestionnaireUi() {
  const answers = readReportAnswers()

  const vehicleField = document.querySelector<HTMLLabelElement>('#report-vehicle-details-field')!
  const vehicleInput = document.querySelector<HTMLTextAreaElement>('#report-vehicle-details')!
  vehicleField.classList.toggle('is-hidden', answers.vehicleProblems !== 'sim')
  vehicleInput.required = answers.vehicleProblems === 'sim'

  const routeField = document.querySelector<HTMLLabelElement>('#report-route-details-field')!
  const routeInput = document.querySelector<HTMLTextAreaElement>('#report-route-details')!
  routeField.classList.toggle('is-hidden', answers.routeProblems !== 'sim')
  routeInput.required = answers.routeProblems === 'sim'

  const delaysField = document.querySelector<HTMLLabelElement>('#report-delays-details-field')!
  const delaysInput = document.querySelector<HTMLTextAreaElement>('#report-delays-details')!
  delaysField.classList.toggle('is-hidden', answers.hadDelays !== 'sim')
  delaysInput.required = answers.hadDelays === 'sim'

  const safetyWarning = document.querySelector<HTMLDivElement>('#report-safety-warning')!
  const safetyField = document.querySelector<HTMLLabelElement>('#report-safety-details-field')!
  const safetyInput = document.querySelector<HTMLTextAreaElement>('#report-safety-details')!
  const safetyYes = answers.safetyIssue === 'sim'
  safetyWarning.classList.toggle('is-hidden', !safetyYes)
  safetyField.classList.toggle('is-hidden', !safetyYes)
  safetyInput.required = safetyYes

  document.querySelector<HTMLButtonElement>('#report-new-button')!.classList.toggle('is-hidden', !activeReportCanStartNew || safetyYes)
}

function buildReportText(
  schedule: Schedule,
  checkIns: Record<string, JourneyCheckIn>,
  driverName: string,
  answers?: TripReportAnswers,
): string {
  const lines = [
    `RELATÓRIO DE VIAGEM — EXPRESSO HORIZONTE`,
    `Linha: ${schedule.route}`,
    `Empresa: ${schedule.company || 'Expresso Horizonte'}${schedule.prefix ? ` | Carro: ${schedule.prefix}` : ''}`,
    `Data: ${schedule.date ? formatDate(schedule.date) : 'Sem data'} | Motorista: ${driverName}`,
    ``,
    ...schedule.journeys.map((journey, index) => {
      const checkIn = checkIns[String(index)]
      if (!checkIn) return `${index + 1}. ${journey.time} ${journey.note} — Não registrado`
      const base = `${index + 1}. ${journey.time} ${journey.note} — Saiu ${checkIn.actualTime} (${formatPunctualityLabel(checkIn.status, checkIn.diffMinutes)})`
      return checkIn.justification ? `${base} | Justificativa: ${checkIn.justification}` : base
    }),
  ]
  if (answers) {
    lines.push(
      ``,
      `AVALIAÇÃO DA VIAGEM E SEGURANÇA`,
      `- O carro apresenta problemas?: ${answers.vehicleProblems === 'sim' ? `Sim (${answers.vehicleProblemsDetails || 'Sem detalhes'})` : 'Não'}`,
      `- Problema na linha?: ${answers.routeProblems === 'sim' ? `Sim (${answers.routeProblemsDetails || 'Sem detalhes'})` : 'Não'}`,
      `- Houve atrasos?: ${answers.hadDelays === 'sim' ? `Sim (${answers.delaysJustification || 'Sem justificativa'})` : 'Não'}`,
      `- Segurança / Impedimento para continuar?: ${answers.safetyIssue === 'sim' ? `Sim — NÃO CONTINUAR (${answers.safetyReason || 'Sem motivo'})` : 'Não'}`,
    )
  }
  return lines.join('\n')
}

function renderReportExistingPhotos(schedule: Schedule) {
  const container = document.querySelector<HTMLDivElement>('#report-existing-photos')
  if (!container) return
  const allCurrentRecorded = schedule.journeys.length > 0 &&
    schedule.journeys.every((_, index) => Boolean(schedule.checkIns[String(index)]))
  const latestArchived = schedule.completedReports[schedule.completedReports.length - 1]
  const displayCheckIns = allCurrentRecorded
    ? schedule.checkIns
    : (latestArchived?.checkIns ?? schedule.checkIns)

  const photos = collectTripPhotos(
    {
      scheduleId: schedule.id,
      checkIns: displayCheckIns,
      photos: latestArchived?.photos ?? [],
    },
    stagedReportPhotos,
  )
  if (photos.length === 0) {
    container.innerHTML = '<p class="dialog-photo-empty">Nenhuma foto anexada ainda para esta viagem.</p>'
    return
  }
  container.innerHTML = photos.map((photo, idx) => {
    const label = photo.stageLabel || photo.caption || `Foto ${idx + 1}`
    const extUrl = photo.fileId
      ? `https://drive.google.com/file/d/${encodeURIComponent(photo.fileId)}/view`
      : photo.imageUrl
    const previewUrl = getDrivePreviewThumbnailUrl(photo.imageUrl, photo.fileId, 1600)
    return `
      <button
        type="button"
        class="report-existing-photo-chip"
        data-open-lightbox-url="${escapeHtml(previewUrl)}"
        data-open-lightbox-file-id="${escapeHtml(photo.fileId || '')}"
        data-open-lightbox-title="${escapeHtml(`${schedule.route} · ${label}`)}"
        data-open-lightbox-meta="${escapeHtml(`${currentProfile?.displayName || schedule.assignedName || 'Motorista'}`)}"
        data-open-lightbox-ext="${escapeHtml(extUrl)}"
      >
        ${renderPreviewImageTag(photo.imageUrl, photo.fileId, label, 240)}
        <span>${escapeHtml(label)}</span>
      </button>`
  }).join('')
}

function openReportDialog(schedule: Schedule) {
  activeReportScheduleId = schedule.id
  stagedReportPhotos = []
  clearPendingReportPhoto()
  const captionInput = document.querySelector<HTMLInputElement>('#report-photo-caption')
  if (captionInput) captionInput.value = ''
  refreshDriveConnectHints()

  const allCurrentRecorded = schedule.journeys.length > 0 &&
    schedule.journeys.every((_, index) => Boolean(schedule.checkIns[String(index)]))
  activeReportCanStartNew = allCurrentRecorded
  const latestArchived = schedule.completedReports[schedule.completedReports.length - 1]
  const displayCheckIns = allCurrentRecorded
    ? schedule.checkIns
    : (latestArchived?.checkIns ?? schedule.checkIns)

  const subtitleParts = [
    schedule.company || 'Expresso Horizonte',
    schedule.prefix ? `Carro ${schedule.prefix}` : '',
    schedule.date ? formatDate(schedule.date) : '',
    `Motorista: ${currentProfile?.displayName || schedule.assignedName || 'Equipe'}`,
  ].filter(Boolean)

  document.querySelector<HTMLElement>('#report-dialog-title')!.textContent = schedule.route
  document.querySelector<HTMLElement>('#report-dialog-subtitle')!.textContent = subtitleParts.join(' · ')

  const entries = schedule.journeys.map((journey, index) => ({
    journey,
    checkIn: displayCheckIns[String(index)] ?? null,
  }))
  const recordedCount = entries.filter((e) => e.checkIn !== null).length
  const pontualCount = entries.filter((e) => e.checkIn?.status === 'pontual').length
  const adiantadoCount = entries.filter((e) => e.checkIn?.status === 'adiantado').length
  const atrasadoCount = entries.filter((e) => e.checkIn?.status === 'atrasado').length

  document.querySelector<HTMLDivElement>('#report-dialog-summary')!.innerHTML = `
    <div class="report-stat"><span>ETAPAS</span><strong>${recordedCount}/${schedule.journeys.length}</strong></div>
    <div class="report-stat pontual"><span>PONTUAIS</span><strong>${pontualCount}</strong></div>
    <div class="report-stat adiantado"><span>ADIANTADAS</span><strong>${adiantadoCount}</strong></div>
    <div class="report-stat atrasado"><span>ATRASADAS</span><strong>${atrasadoCount}</strong></div>
  `

  document.querySelector<HTMLDivElement>('#report-dialog-stages')!.innerHTML = entries.map(({ journey, checkIn }, index) => {
    const extUrl = checkIn?.photo?.fileId
      ? `https://drive.google.com/file/d/${encodeURIComponent(checkIn.photo.fileId)}/view`
      : (checkIn?.photo?.imageUrl || '')
    return `
    <div class="report-stage-item">
      <div class="report-stage-main">
        <span class="journey-step">${String(index + 1).padStart(2, '0')}</span>
        <div>
          <strong>${escapeHtml(journey.time)} · ${escapeHtml(journey.note)}</strong>
          ${checkIn?.justification ? `<p class="admin-journey-justification">Justificativa: ${escapeHtml(checkIn.justification)}</p>` : ''}
        </div>
      </div>
      <div class="admin-journey-badges">
        ${checkIn?.photo?.imageUrl
          ? `<button type="button" class="stage-photo-chip" data-open-lightbox-url="${escapeHtml(getDrivePreviewThumbnailUrl(checkIn.photo.imageUrl, checkIn.photo.fileId, 1600))}" data-open-lightbox-file-id="${escapeHtml(checkIn.photo.fileId || '')}" data-open-lightbox-title="${escapeHtml(`${schedule.route} · ${journey.time} ${journey.note}`)}" data-open-lightbox-meta="${escapeHtml(`${currentProfile?.displayName || 'Motorista'} · Saída às ${checkIn.actualTime}`)}" data-open-lightbox-ext="${escapeHtml(extUrl)}">📷 Foto</button>`
          : ''}
        ${checkIn
          ? `<span class="checkin-badge ${escapeHtml(checkIn.status)}">Saiu ${escapeHtml(checkIn.actualTime)} · ${escapeHtml(formatPunctualityLabel(checkIn.status, checkIn.diffMinutes))}</span>`
          : '<span class="checkin-badge pending">Não registrado</span>'}
      </div>
    </div>`
  }).join('')

  renderReportExistingPhotos(schedule)

  const historyEl = document.querySelector<HTMLDivElement>('#report-dialog-history')!
  if (schedule.completedReports.length > 0) {
    historyEl.classList.remove('is-hidden')
    historyEl.innerHTML = `
      <span class="section-kicker">HISTÓRICO DE RELATÓRIOS SALVOS (${schedule.completedReports.length})</span>
      <div class="report-history-list">
        ${schedule.completedReports.map((report, idx) => {
          const rEntries = Object.values(report.checkIns)
          const p = rEntries.filter((e) => e.status === 'pontual').length
          const ad = rEntries.filter((e) => e.status === 'adiantado').length
          const at = rEntries.filter((e) => e.status === 'atrasado').length
          const when = (report.completedAt ? formatDateTimeSafe(report.completedAt) : '') || 'Registrado'
          return `<div class="report-history-item"><strong>Relatório #${idx + 1} · ${escapeHtml(when)}</strong><span>${p} pontual · ${ad} adiantado · ${at} atrasado</span></div>`
        }).join('')}
      </div>`
  } else {
    historyEl.classList.add('is-hidden')
    historyEl.innerHTML = ''
  }

  setReportRadio('vehicleProblems', 'nao')
  setReportRadio('routeProblems', 'nao')
  setReportRadio('safetyIssue', 'nao')
  document.querySelector<HTMLTextAreaElement>('#report-vehicle-details')!.value = ''
  document.querySelector<HTMLTextAreaElement>('#report-route-details')!.value = ''
  document.querySelector<HTMLTextAreaElement>('#report-safety-details')!.value = ''

  const lateJustifications = entries
    .filter((item) => item.checkIn?.status === 'atrasado' && item.checkIn.justification)
    .map((item) => `${item.journey.time} ${item.journey.note}: ${item.checkIn!.justification}`)
    .join(' | ')
  setReportRadio('hadDelays', atrasadoCount > 0 ? 'sim' : 'nao')
  document.querySelector<HTMLTextAreaElement>('#report-delays-details')!.value = lateJustifications

  syncReportQuestionnaireUi()
  reportDialog.showModal()
}

async function startNewReport(schedule: Schedule) {
  if (!currentUser || !currentProfile || schedule.assignedUid !== currentUser.uid) return
  const allCurrentRecorded = schedule.journeys.length > 0 &&
    schedule.journeys.every((_, index) => Boolean(schedule.checkIns[String(index)]))
  if (!allCurrentRecorded) return
  if (!window.confirm('Salvar este relatório no histórico e iniciar um novo relatório para esta escala?')) return

  const collectedPhotos = collectTripPhotos(
    { scheduleId: schedule.id, checkIns: schedule.checkIns, photos: [] },
    stagedReportPhotos,
  )
  const nextReports = [
    ...schedule.completedReports,
    {
      id: crypto.randomUUID(),
      completedAt: new Date().toISOString(),
      driverName: currentProfile.displayName,
      checkIns: schedule.checkIns,
      ...(collectedPhotos.length > 0 ? { photos: collectedPhotos } : {}),
    },
  ]
  try {
    await updateDoc(doc(firestore, 'schedules', schedule.id), {
      completedReports: nextReports,
      checkIns: {},
    })
    if (reportDialog.open) reportDialog.close()
    showToast('Relatório salvo! Você pode iniciar um novo relatório.')
  } catch (error) {
    console.error('Não foi possível iniciar um novo relatório.', error)
    showToast(`Não foi possível iniciar novo relatório: ${firebaseErrorMessage(error)}`)
  }
}

document.querySelector<HTMLElement>('#report-questionnaire')!.addEventListener('change', syncReportQuestionnaireUi)
document.querySelector<HTMLButtonElement>('#close-report-dialog')!.addEventListener('click', () => reportDialog.close())
document.querySelector<HTMLButtonElement>('#done-report-dialog')!.addEventListener('click', () => reportDialog.close())
reportDialog.addEventListener('close', () => {
  activeReportScheduleId = null
  activeReportCanStartNew = false
  clearPendingReportPhoto()
  stagedReportPhotos = []
})
reportDialog.addEventListener('click', (event) => {
  const lightboxBtn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-open-lightbox-url]')
  if (!lightboxBtn?.dataset.openLightboxUrl) return
  workspaceUi.openPhotoLightbox({
    imageUrl: lightboxBtn.dataset.openLightboxUrl,
    fileId: lightboxBtn.dataset.openLightboxFileId,
    title: lightboxBtn.dataset.openLightboxTitle || 'Comprovante da viagem',
    meta: lightboxBtn.dataset.openLightboxMeta || '',
    externalUrl: lightboxBtn.dataset.openLightboxExt || lightboxBtn.dataset.openLightboxUrl,
  })
})
document.querySelector<HTMLButtonElement>('#report-connect-drive-btn')?.addEventListener('click', () => {
  void workspaceUi.connectPersonalDrive()
})
document.querySelector<HTMLInputElement>('#report-photo-file')?.addEventListener('change', (event) => {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0]
  if (!file) {
    clearPendingReportPhoto()
    return
  }
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    showToast('Selecione uma imagem JPG, PNG, WebP ou GIF.')
    clearPendingReportPhoto()
    return
  }
  if (file.size > 6 * 1024 * 1024) {
    showToast('A imagem deve ter no máximo 6 MB.')
    clearPendingReportPhoto()
    return
  }
  if (pendingReportPhotoPreviewUrl) URL.revokeObjectURL(pendingReportPhotoPreviewUrl)
  pendingReportPhotoFile = file
  pendingReportPhotoPreviewUrl = URL.createObjectURL(file)
  document.querySelector<HTMLImageElement>('#report-photo-preview-img')!.src = pendingReportPhotoPreviewUrl
  document.querySelector<HTMLElement>('#report-photo-preview-name')!.textContent = file.name
  document.querySelector<HTMLElement>('#report-photo-preview-size')!.textContent = formatBytes(file.size)
  document.querySelector<HTMLDivElement>('#report-photo-preview-row')!.classList.remove('is-hidden')
})
document.querySelector<HTMLButtonElement>('#report-photo-clear')?.addEventListener('click', clearPendingReportPhoto)
document.querySelector<HTMLButtonElement>('#report-add-photo-btn')?.addEventListener('click', () => {
  if (!activeReportScheduleId || !pendingReportPhotoFile) return
  const schedule = schedules.find((item) => item.id === activeReportScheduleId)
  if (!schedule) return
  const addBtn = document.querySelector<HTMLButtonElement>('#report-add-photo-btn')!
  if (addBtn.disabled) return
  const captionInput = document.querySelector<HTMLInputElement>('#report-photo-caption')
  const caption = captionInput?.value.trim() || 'Foto do relatório final'
  const preferredMode = (document.querySelector<HTMLSelectElement>('#report-photo-hosting')?.value || 'auto') as ProofHostingPreference
  const originalLabel = addBtn.textContent || 'Anexar foto'
  addBtn.disabled = true
  addBtn.textContent = 'Aguardando...'
  void workspaceUi.uploadTripProofPhoto({
    file: pendingReportPhotoFile,
    route: schedule.route,
    prefix: schedule.prefix,
    caption,
    scheduleId: schedule.id,
    preferredMode,
    onStageChange: (stageLabel) => {
      addBtn.textContent = stageLabel
    },
  }).then((res) => {
    if (!res) return
    stagedReportPhotos.push({
      proofId: res.proofId,
      imageUrl: res.imageUrl,
      fileId: res.fileId,
      hostingMode: res.hostingMode,
      hostOwnerName: res.hostOwnerName,
      caption,
      stageLabel: caption,
      uploadedAt: new Date().toISOString(),
    })
    clearPendingReportPhoto()
    if (captionInput) captionInput.value = ''
    renderReportExistingPhotos(schedule)
    showToast('Foto anexada ao relatório da viagem!')
  }).catch((error: unknown) => {
    showToast(error instanceof Error ? error.message : 'Erro ao enviar foto do relatório.')
  }).finally(() => {
    addBtn.disabled = false
    addBtn.textContent = originalLabel
  })
})

document.querySelector<HTMLButtonElement>('#report-new-button')!.addEventListener('click', () => {
  if (!activeReportScheduleId) return
  if (readReportAnswers().safetyIssue === 'sim') {
    showToast('Por motivo de segurança, não continue com novo relatório. Finalize a viagem.')
    return
  }
  const schedule = schedules.find((item) => item.id === activeReportScheduleId)
  if (schedule) void startNewReport(schedule)
})
document.querySelector<HTMLButtonElement>('#copy-report-button')!.addEventListener('click', () => {
  if (!activeReportScheduleId) return
  const schedule = schedules.find((item) => item.id === activeReportScheduleId)
  if (!schedule) return
  const allCurrentRecorded = schedule.journeys.length > 0 &&
    schedule.journeys.every((_, index) => Boolean(schedule.checkIns[String(index)]))
  const latestArchived = schedule.completedReports[schedule.completedReports.length - 1]
  const checkInsToCopy = allCurrentRecorded ? schedule.checkIns : (latestArchived?.checkIns ?? schedule.checkIns)
  const text = buildReportText(
    schedule,
    checkInsToCopy,
    currentProfile?.displayName || schedule.assignedName || 'Motorista',
    readReportAnswers(),
  )
  void navigator.clipboard.writeText(text).then(() => {
    showToast('Relatório copiado!')
  }).catch(() => {
    showToast('Não foi possível copiar o relatório automaticamente.')
  })
})

document.querySelector<HTMLFormElement>('#report-form')!.addEventListener('submit', (event) => {
  event.preventDefault()
  if (!activeReportScheduleId || !currentUser || !currentProfile) return
  const schedule = schedules.find((item) => item.id === activeReportScheduleId)
  if (!schedule || schedule.assignedUid !== currentUser.uid) return

  const answers = readReportAnswers()
  if (answers.vehicleProblems === 'sim' && !answers.vehicleProblemsDetails) {
    showToast('Descreva os problemas apresentados pelo carro.')
    document.querySelector<HTMLTextAreaElement>('#report-vehicle-details')!.focus()
    return
  }
  if (answers.routeProblems === 'sim' && !answers.routeProblemsDetails) {
    showToast('Descreva o problema encontrado na linha.')
    document.querySelector<HTMLTextAreaElement>('#report-route-details')!.focus()
    return
  }
  if (answers.hadDelays === 'sim' && !answers.delaysJustification) {
    showToast('Informe a justificativa dos atrasos.')
    document.querySelector<HTMLTextAreaElement>('#report-delays-details')!.focus()
    return
  }
  if (answers.safetyIssue === 'sim' && !answers.safetyReason) {
    showToast('Explique o motivo de segurança para não continuar com a viagem.')
    document.querySelector<HTMLTextAreaElement>('#report-safety-details')!.focus()
    return
  }

  const allCurrentRecorded = schedule.journeys.length > 0 &&
    schedule.journeys.every((_, index) => Boolean(schedule.checkIns[String(index)]))
  const latestArchived = schedule.completedReports[schedule.completedReports.length - 1]
  const finalCheckIns = allCurrentRecorded ? schedule.checkIns : (latestArchived?.checkIns ?? schedule.checkIns)

  const finalizeButton = document.querySelector<HTMLButtonElement>('#finalize-trip-button')!
  if (finalizeButton.disabled) return
  const originalFinalizeHtml = finalizeButton.innerHTML
  finalizeButton.disabled = true
  finalizeButton.textContent = pendingReportPhotoFile ? 'Aguardando confirmação...' : 'Finalizando viagem...'
  void (async () => {
    const completedAtIso = new Date().toISOString()
    try {
      if (pendingReportPhotoFile) {
        const caption = document.querySelector<HTMLInputElement>('#report-photo-caption')?.value.trim() || 'Comprovante final da viagem'
        const preferredMode = (document.querySelector<HTMLSelectElement>('#report-photo-hosting')?.value || 'auto') as ProofHostingPreference
        const uploaded = await workspaceUi.uploadTripProofPhoto({
          file: pendingReportPhotoFile,
          route: schedule.route,
          prefix: schedule.prefix,
          caption,
          scheduleId: schedule.id,
          preferredMode,
          onStageChange: (stageLabel) => {
            finalizeButton.textContent = stageLabel
          },
        })
        if (!uploaded) {
          return
        }
        stagedReportPhotos.push({
          proofId: uploaded.proofId,
          imageUrl: uploaded.imageUrl,
          fileId: uploaded.fileId,
          hostingMode: uploaded.hostingMode,
          hostOwnerName: uploaded.hostOwnerName,
          caption,
          stageLabel: caption,
          uploadedAt: completedAtIso,
        })
        clearPendingReportPhoto()
      }

      finalizeButton.textContent = 'Finalizando viagem...'
      const tripPhotos = collectTripPhotos(
        { scheduleId: schedule.id, checkIns: finalCheckIns, photos: latestArchived?.photos ?? [] },
        stagedReportPhotos,
      )

      let finalized = false
      if (!completedTripsRulesPending) {
        try {
          await addDoc(collection(firestore, 'completedTrips'), {
            scheduleId: schedule.id,
            route: schedule.route,
            company: schedule.company,
            date: schedule.date,
            time: schedule.time,
            prefix: schedule.prefix,
            notes: schedule.notes,
            journeys: schedule.journeys,
            driverUid: currentUser.uid,
            driverName: currentProfile.displayName,
            checkIns: finalCheckIns,
            report: answers,
            ...(tripPhotos.length > 0 ? { photos: tripPhotos } : {}),
            completedAt: serverTimestamp(),
          })
          await updateDoc(doc(firestore, 'schedules', schedule.id), {
            assignedUid: null,
            assignedName: null,
            checkIns: {},
            completedReports: [],
            status: 'completed',
          })
          finalized = true
        } catch (error) {
          if (!isPermissionDeniedError(error)) throw error
          completedTripsRulesPending = true
        }
      }

      if (!finalized) {
        const fallbackReportEntry: CompletedTripReport = {
          id: crypto.randomUUID(),
          completedAt: completedAtIso,
          driverUid: currentUser.uid,
          driverName: currentProfile.displayName,
          checkIns: finalCheckIns,
          report: answers,
          ...(tripPhotos.length > 0 ? { photos: tripPhotos } : {}),
        }
        const nextReports = [...schedule.completedReports, fallbackReportEntry]
        try {
          await updateDoc(doc(firestore, 'schedules', schedule.id), {
            assignedUid: null,
            assignedName: null,
            checkIns: {},
            completedReports: nextReports,
            status: 'completed',
          })
        } catch (scheduleError) {
          if (!isPermissionDeniedError(scheduleError)) throw scheduleError
          try {
            await updateDoc(doc(firestore, 'schedules', schedule.id), {
              assignedUid: null,
              assignedName: null,
              checkIns: {},
              completedReports: nextReports,
            })
          } catch (legacyError) {
            if (!isPermissionDeniedError(legacyError)) throw legacyError
            await updateDoc(doc(firestore, 'schedules', schedule.id), {
              assignedUid: null,
              assignedName: null,
            })
            saveLocalCompletedTrips([
              {
                id: fallbackReportEntry.id,
                scheduleId: schedule.id,
                route: schedule.route,
                company: schedule.company,
                date: schedule.date,
                time: schedule.time,
                prefix: schedule.prefix,
                notes: schedule.notes,
                journeys: schedule.journeys,
                driverUid: currentUser.uid,
                driverName: currentProfile.displayName,
                checkIns: finalCheckIns,
                report: answers,
                photos: tripPhotos,
                completedAt: null,
                completedAtIso,
                storageSource: 'local',
              },
              ...localCompletedTrips,
            ])
          }
        }
      }

      reportDialog.close()
      activeView = 'completed'
      render()
      showToast('Viagem finalizada! Relatório enviado para Escalas concluídas.')
    } catch (error) {
      console.error('Não foi possível finalizar a viagem.', error)
      showToast(`Não foi possível finalizar a viagem: ${firebaseErrorMessage(error)}`)
    } finally {
      finalizeButton.disabled = false
      finalizeButton.innerHTML = originalFinalizeHtml
    }
  })()
})

function updateCheckInPreview() {
  if (!activeCheckInTarget) return
  const schedule = schedules.find((item) => item.id === activeCheckInTarget!.scheduleId)
  const journey = schedule?.journeys[activeCheckInTarget.index]
  if (!journey) return
  const timeInput = document.querySelector<HTMLInputElement>('#checkin-actual-time')!
  const preview = document.querySelector<HTMLDivElement>('#checkin-status-preview')!
  const justificationField = document.querySelector<HTMLLabelElement>('#checkin-justification-field')!
  const justificationLabel = document.querySelector<HTMLSpanElement>('#checkin-justification-label')!
  const justificationInput = document.querySelector<HTMLTextAreaElement>('#checkin-justification')!
  const actualTime = timeInput.value.trim()
  if (!actualTime) {
    preview.className = 'checkin-status-preview'
    preview.textContent = 'Informe o horário em que você saiu para calcular a pontualidade.'
    justificationField.classList.add('is-hidden')
    justificationInput.required = false
    return
  }
  const { status, diffMinutes } = evaluatePunctuality(journey.time, actualTime)
  const label = formatPunctualityLabel(status, diffMinutes)
  preview.className = `checkin-status-preview ${status}`
  const durationText = formatDurationMinutes(diffMinutes, true)
  preview.innerHTML = `<strong>${escapeHtml(label)}</strong><span>${
    status === 'pontual'
      ? 'Saída exatamente no horário previsto.'
      : status === 'adiantado'
        ? `Saída ${durationText} antes do horário previsto.`
        : `Saída ${durationText} após o horário previsto. Informe a justificativa abaixo.`
  }</span>`
  const isLate = status === 'atrasado'
  justificationField.classList.remove('is-hidden')
  justificationInput.required = isLate
  justificationLabel.innerHTML = isLate
    ? 'Justificativa do atraso <span class="required-mark" aria-hidden="true">*</span>'
    : 'Observação (opcional)'
}

function openCheckInDialog(schedule: Schedule, index: number) {
  const journey = schedule.journeys[index]
  if (!journey) return
  activeCheckInTarget = { scheduleId: schedule.id, index }
  clearPendingCheckInPhoto()
  refreshDriveConnectHints()
  const existing = schedule.checkIns[String(index)]
  existingCheckInPhoto = existing?.photo ?? null

  document.querySelector<HTMLElement>('#checkin-dialog-title')!.textContent = journey.note
  document.querySelector<HTMLElement>('#checkin-dialog-subtitle')!.textContent = schedule.route
  document.querySelector<HTMLElement>('#checkin-scheduled-time')!.textContent = journey.time
  const actualInput = document.querySelector<HTMLInputElement>('#checkin-actual-time')!
  const justificationInput = document.querySelector<HTMLTextAreaElement>('#checkin-justification')!
  const removeButton = document.querySelector<HTMLButtonElement>('#checkin-remove-button')!
  actualInput.value = existing?.actualTime ?? currentLocalTimeInput()
  justificationInput.value = existing?.justification ?? ''
  removeButton.classList.toggle('is-hidden', !existing)

  const previewRow = document.querySelector<HTMLDivElement>('#checkin-photo-preview-row')!
  if (existingCheckInPhoto?.imageUrl) {
    document.querySelector<HTMLImageElement>('#checkin-photo-preview-img')!.src = existingCheckInPhoto.imageUrl
    document.querySelector<HTMLElement>('#checkin-photo-preview-name')!.textContent = existingCheckInPhoto.stageLabel || 'Foto já anexada na saída'
    document.querySelector<HTMLElement>('#checkin-photo-preview-size')!.textContent =
      existingCheckInPhoto.hostingMode === 'own-drive' ? 'Salva no seu Google Drive' : 'Salva no Drive compartilhado'
    previewRow.classList.remove('is-hidden')
  }

  updateCheckInPreview()
  checkInDialog.showModal()
}

document.querySelector<HTMLInputElement>('#checkin-actual-time')!.addEventListener('input', updateCheckInPreview)
document.querySelector<HTMLButtonElement>('#close-checkin-dialog')!.addEventListener('click', () => checkInDialog.close())
document.querySelector<HTMLButtonElement>('#cancel-checkin-dialog')!.addEventListener('click', () => checkInDialog.close())
checkInDialog.addEventListener('close', () => {
  activeCheckInTarget = null
  existingCheckInPhoto = null
  clearPendingCheckInPhoto()
})
document.querySelector<HTMLButtonElement>('#checkin-connect-drive-btn')?.addEventListener('click', () => {
  void workspaceUi.connectPersonalDrive()
})
document.querySelector<HTMLInputElement>('#checkin-photo-file')?.addEventListener('change', (event) => {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0]
  if (!file) {
    clearPendingCheckInPhoto()
    return
  }
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    showToast('Selecione uma imagem JPG, PNG, WebP ou GIF.')
    clearPendingCheckInPhoto()
    return
  }
  if (file.size > 6 * 1024 * 1024) {
    showToast('A imagem deve ter no máximo 6 MB.')
    clearPendingCheckInPhoto()
    return
  }
  if (pendingCheckInPhotoPreviewUrl) URL.revokeObjectURL(pendingCheckInPhotoPreviewUrl)
  pendingCheckInPhotoFile = file
  pendingCheckInPhotoPreviewUrl = URL.createObjectURL(file)
  document.querySelector<HTMLImageElement>('#checkin-photo-preview-img')!.src = pendingCheckInPhotoPreviewUrl
  document.querySelector<HTMLElement>('#checkin-photo-preview-name')!.textContent = file.name
  document.querySelector<HTMLElement>('#checkin-photo-preview-size')!.textContent = formatBytes(file.size)
  document.querySelector<HTMLDivElement>('#checkin-photo-preview-row')!.classList.remove('is-hidden')
})
document.querySelector<HTMLButtonElement>('#checkin-photo-clear')?.addEventListener('click', () => {
  existingCheckInPhoto = null
  clearPendingCheckInPhoto()
})

document.querySelector<HTMLButtonElement>('#checkin-remove-button')!.addEventListener('click', () => {
  if (!activeCheckInTarget || !currentUser) return
  const schedule = schedules.find((item) => item.id === activeCheckInTarget!.scheduleId)
  if (!schedule || schedule.assignedUid !== currentUser.uid) return
  const nextCheckIns: Record<string, JourneyCheckIn> = {}
  for (const [key, value] of Object.entries(schedule.checkIns)) {
    if (Number(key) < activeCheckInTarget.index) {
      nextCheckIns[key] = value
    }
  }
  const removeButton = document.querySelector<HTMLButtonElement>('#checkin-remove-button')!
  removeButton.disabled = true
  void updateDoc(doc(firestore, 'schedules', schedule.id), { checkIns: nextCheckIns }).then(() => {
    checkInDialog.close()
    showToast('Registro de saída removido.')
  }).catch((error: unknown) => {
    console.error('Não foi possível remover o registro de saída.', error)
    showToast(`Não foi possível remover o registro: ${firebaseErrorMessage(error)}`)
  }).finally(() => {
    removeButton.disabled = false
  })
})

document.querySelector<HTMLFormElement>('#checkin-form')!.addEventListener('submit', (event) => {
  event.preventDefault()
  if (!activeCheckInTarget || !currentUser) return
  const targetStage = activeCheckInTarget
  const schedule = schedules.find((item) => item.id === targetStage.scheduleId)
  const journey = schedule?.journeys[targetStage.index]
  if (!schedule || !journey || schedule.assignedUid !== currentUser.uid) return

  const actualTime = document.querySelector<HTMLInputElement>('#checkin-actual-time')!.value.trim()
  const justification = document.querySelector<HTMLTextAreaElement>('#checkin-justification')!.value.trim()
  if (!actualTime) {
    showToast('Informe o horário em que você saiu.')
    return
  }
  const { status, diffMinutes } = evaluatePunctuality(journey.time, actualTime)
  if (status === 'atrasado' && !justification) {
    showToast('Informe a justificativa do atraso para registrar a saída.')
    return
  }

  const submitButton = document.querySelector<HTMLButtonElement>('#checkin-submit-button')!
  if (submitButton.disabled) return
  const originalSubmitHtml = submitButton.innerHTML
  const preferredMode = (document.querySelector<HTMLSelectElement>('#checkin-photo-hosting')?.value || 'auto') as ProofHostingPreference
  const selectedFile = pendingCheckInPhotoFile
  const keptExistingPhoto = existingCheckInPhoto

  submitButton.disabled = true
  submitButton.textContent = selectedFile ? 'Aguardando confirmação...' : 'Salvando ponto...'

  void (async () => {
    try {
      let attachedPhoto: TripPhotoAttachment | null = keptExistingPhoto
      if (selectedFile) {
        const caption = `Saída ${journey.time} · ${journey.note}`
        const uploaded = await workspaceUi.uploadTripProofPhoto({
          file: selectedFile,
          route: schedule.route,
          prefix: schedule.prefix,
          caption,
          scheduleId: schedule.id,
          preferredMode,
          onStageChange: (stageLabel) => {
            submitButton.textContent = stageLabel
          },
        })
        if (!uploaded) {
          return
        }
        attachedPhoto = {
          proofId: uploaded.proofId,
          imageUrl: uploaded.imageUrl,
          fileId: uploaded.fileId,
          hostingMode: uploaded.hostingMode,
          hostOwnerName: uploaded.hostOwnerName,
          caption,
          stageIndex: targetStage.index,
          stageLabel: caption,
          uploadedAt: new Date().toISOString(),
        }
      }

      submitButton.textContent = 'Salvando ponto...'
      const nextCheckIns: Record<string, JourneyCheckIn> = {
        ...schedule.checkIns,
        [String(targetStage.index)]: {
          actualTime,
          status,
          diffMinutes,
          justification,
          recordedAt: new Date().toISOString(),
          ...(attachedPhoto ? { photo: attachedPhoto } : {}),
        },
      }
      await updateDoc(doc(firestore, 'schedules', schedule.id), { checkIns: nextCheckIns })
      schedule.checkIns = nextCheckIns
      checkInDialog.close()
      render()
      showToast(
        attachedPhoto && selectedFile
          ? `Ponto e foto salvos: ${formatPunctualityLabel(status, diffMinutes)}.`
          : `Ponto registrado: ${formatPunctualityLabel(status, diffMinutes)}.`,
      )
    } catch (error: unknown) {
      console.error('Não foi possível registrar o ponto.', error)
      showToast(`Não foi possível registrar o ponto: ${error instanceof Error ? error.message : firebaseErrorMessage(error)}`)
    } finally {
      submitButton.disabled = false
      submitButton.innerHTML = originalSubmitHtml
    }
  })()
})

document.querySelector<HTMLFormElement>('#schedule-form')!.addEventListener('submit', (event) => {
  event.preventDefault()
  const form = event.currentTarget as HTMLFormElement
  const data = new FormData(form)
  const route = String(data.get('route') ?? '').trim()
  const journeys = [...journeyFields.querySelectorAll<HTMLDivElement>('.journey-form-row')].map((row) => ({
    time: row.querySelector<HTMLInputElement>('input[name="journeyTime"]')!.value,
    note: row.querySelector<HTMLInputElement>('input[name="journeyNote"]')!.value.trim(),
  }))
  if (!route) {
    showToast('Informe a linha ou o destino da escala.')
    return
  }
  if (journeys.length === 0 || journeys.some((journey) => !journey.time || !journey.note)) {
    showToast('Preencha o horário e a atividade de cada etapa da escala.')
    return
  }
  if (!currentUser || !isAdmin) {
    showToast(!currentUser ? 'Entre na sua conta antes de publicar uma escala.' : 'Somente administradores podem publicar escalas.')
    return
  }

  const submitButton = form.querySelector<HTMLButtonElement>('#schedule-submit-button')!
  submitButton.disabled = true
  const baseScheduleData = {
    route,
    company: String(data.get('company') ?? '').trim(),
    date: String(data.get('date') ?? ''),
    time: journeys[0].time,
    prefix: String(data.get('prefix') ?? '').trim(),
    notes: String(data.get('notes') ?? '').trim(),
    journeys,
  }
  const mentionPayload = {
    mentionedUid: selectedMentionUid,
    mentionedName: selectedMentionUid ? selectedMentionName : null,
    pinnedForMentioned: Boolean(selectedMentionUid && mentionPinCheckbox.checked),
  }
  const scheduleId = editingScheduleId
  const creatorUid = currentUser.uid

  const persistSchedule = async () => {
    let savedId = scheduleId ?? ''
    if (!scheduleMentionRulesPending) {
      try {
        if (scheduleId) {
          await updateDoc(doc(firestore, 'schedules', scheduleId), {
            ...baseScheduleData,
            ...mentionPayload,
          })
          savedId = scheduleId
        } else {
          const createdRef = await addDoc(collection(firestore, 'schedules'), {
            ...baseScheduleData,
            ...mentionPayload,
            createdBy: creatorUid,
            createdAt: serverTimestamp(),
            assignedUid: null,
            assignedName: null,
            status: 'open',
          })
          savedId = createdRef.id
        }
        if (savedId) saveLocalMention(savedId, null)
        return
      } catch (error) {
        if (!isPermissionDeniedError(error)) throw error
        scheduleMentionRulesPending = true
      }
    }

    if (scheduleId) {
      await updateDoc(doc(firestore, 'schedules', scheduleId), baseScheduleData)
      savedId = scheduleId
    } else {
      const createdRef = await addDoc(collection(firestore, 'schedules'), {
        ...baseScheduleData,
        createdBy: creatorUid,
        createdAt: serverTimestamp(),
        assignedUid: null,
        assignedName: null,
        status: 'open',
      })
      savedId = createdRef.id
    }
    if (savedId) {
      saveLocalMention(
        savedId,
        mentionPayload.mentionedUid ? mentionPayload : null,
      )
    }
  }

  void persistSchedule().then(() => {
    if (!scheduleId && currentUser) {
      clearScheduleDraft(currentUser.uid)
    }
    form.reset()
    journeyFields.replaceChildren()
    addJourneyRow()
    editingScheduleId = null
    selectedMentionUid = null
    selectedMentionName = null
    mentionSearchInput.value = ''
    mentionPinCheckbox.checked = true
    setPrefixPickerOpen(false)
    activeView = scheduleId ? 'admin' : 'available'
    if (scheduleId) activeAdminPanel = 'schedules'
    render()
    window.scrollTo({ top: 0, behavior: 'smooth' })
    showToast(scheduleId ? 'Alterações da escala salvas.' : 'Escala publicada para a equipe.')
  }).catch((error: unknown) => {
    console.error(scheduleId ? 'Não foi possível atualizar a escala.' : 'Não foi possível publicar a escala.', error)
    showToast(`Não foi possível ${scheduleId ? 'atualizar' : 'publicar'} a escala: ${firebaseErrorMessage(error)}`)
  }).finally(() => {
    submitButton.disabled = false
  })
})

document.querySelector<HTMLButtonElement>('#auth-login-tab')!.addEventListener('click', () => {
  authMode = 'login'
  renderProfileFields()
  setAuthError('')
})
document.querySelector<HTMLButtonElement>('#auth-signup-tab')!.addEventListener('click', () => {
  authMode = 'signup'
  renderProfileFields()
  setAuthError('')
})

document.querySelector<HTMLFormElement>('#auth-form')!.addEventListener('submit', (event) => {
  event.preventDefault()
  const form = event.currentTarget as HTMLFormElement
  const data = new FormData(form)
  const email = String(data.get('email') ?? '').trim()
  const password = String(data.get('password') ?? '')
  const button = document.querySelector<HTMLButtonElement>('#auth-submit')!
  button.disabled = true
  setAuthError('')
  void (async () => {
    try {
      if (authMode === 'login') {
        await signInWithEmailAndPassword(firebaseAuth, email, password)
        return
      }

      const displayName = String(data.get('displayName') ?? '').trim()
      if (!displayName) {
        throw new Error('Informe seu nome completo.')
      }
      registrationInProgress = true
      const credential = await createUserWithEmailAndPassword(firebaseAuth, email, password)
      await updateProfile(credential.user, { displayName })
      const profile = {
        uid: credential.user.uid,
        displayName,
        email: credential.user.email ?? email,
        photoURL: credential.user.photoURL,
        isAdmin: false,
      }
      await setDoc(doc(firestore, 'profiles', credential.user.uid), profileData(credential.user, displayName))
      registrationInProgress = false
      await activateUserSession(credential.user, profile)
    } catch (error) {
      registrationInProgress = false
      console.error('Não foi possível autenticar ou criar a conta.', error)
      if (firebaseAuth.currentUser && !sessionReady) {
        showProfileSetup(firebaseAuth.currentUser)
      }
      setAuthError(firebaseErrorMessage(error))
    } finally {
      button.disabled = false
    }
  })()
})

document.querySelector<HTMLButtonElement>('#forgot-password')!.addEventListener('click', () => {
  const email = document.querySelector<HTMLInputElement>('#auth-form [name="email"]')!.value.trim()
  if (!email) {
    setAuthError('Informe seu e-mail primeiro para receber o link de redefinição.')
    return
  }
  const button = document.querySelector<HTMLButtonElement>('#forgot-password')!
  button.disabled = true
  void sendPasswordResetEmail(firebaseAuth, email).then(() => {
    setAuthError('Enviamos um link de redefinição para seu e-mail.')
  }).catch((error: unknown) => {
    console.error('Não foi possível enviar o link para redefinir a senha.', error)
    setAuthError(firebaseErrorMessage(error))
  }).finally(() => {
    button.disabled = false
  })
})

document.querySelector<HTMLButtonElement>('#google-signin')!.addEventListener('click', (event) => {
  const button = event.currentTarget as HTMLButtonElement
  button.disabled = true
  setAuthError('')
  void signInWithPopup(firebaseAuth, buildWorkspaceGoogleProvider('select')).then((result) => {
    captureGoogleCredentialToken(result, result.user.uid)
  }).catch((error: unknown) => {
    const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : ''
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      setAuthError('Janela do Google fechada antes de concluir o login.')
      return
    }
    console.error('Não foi possível entrar com Google.', error)
    setAuthError(firebaseErrorMessage(error))
  }).finally(() => {
    button.disabled = false
  })
})

document.querySelector<HTMLButtonElement>('#anonymous-signin')!.addEventListener('click', (event) => {
  const button = event.currentTarget as HTMLButtonElement
  button.disabled = true
  setAuthError('')
  void signInAnonymously(firebaseAuth).catch((error: unknown) => {
    console.error('Não foi possível criar uma sessão de visitante.', error)
    setAuthError(firebaseErrorMessage(error))
  }).finally(() => {
    button.disabled = false
  })
})

document.querySelector<HTMLFormElement>('#profile-form')!.addEventListener('submit', (event) => {
  event.preventDefault()
  const user = setupUser
  if (!user) {
    setAuthError('Sua sessão expirou. Entre novamente.')
    return
  }
  const form = event.currentTarget as HTMLFormElement
  const data = new FormData(form)
  const displayName = String(data.get('displayName') ?? '').trim()
  if (!displayName) {
    setAuthError('Informe seu nome completo.')
    return
  }
  const button = document.querySelector<HTMLButtonElement>('#profile-submit')!
  button.disabled = true
  void setDoc(doc(firestore, 'profiles', user.uid), profileData(user, displayName)).then(() => {
    const profile: UserProfile = {
      uid: user.uid,
      displayName,
      email: user.email ?? '',
      photoURL: user.photoURL,
      isAdmin: false,
    }
    setupUser = null
    return activateUserSession(user, profile)
  }).catch((error: unknown) => {
    console.error('Não foi possível salvar o perfil.', error)
    setAuthError(`Não foi possível salvar seu perfil: ${firebaseErrorMessage(error)}`)
  }).finally(() => {
    button.disabled = false
  })
})

document.querySelector<HTMLButtonElement>('#setup-signout')!.addEventListener('click', () => {
  void signOut(firebaseAuth).catch((error: unknown) => {
    console.error('Não foi possível sair da conta.', error)
    setAuthError(firebaseErrorMessage(error))
  })
})
document.querySelector<HTMLButtonElement>('#auth-error-signout')!.addEventListener('click', () => {
  void signOut(firebaseAuth).catch((error: unknown) => {
    console.error('Não foi possível sair da conta.', error)
    setAuthError(firebaseErrorMessage(error))
  })
})
document.querySelector<HTMLButtonElement>('#sign-out')!.addEventListener('click', () => {
  void signOut(firebaseAuth).catch((error: unknown) => {
    console.error('Não foi possível sair da conta.', error)
    showToast(`Não foi possível sair: ${firebaseErrorMessage(error)}`)
  })
})

document.querySelector<HTMLDivElement>('#direct-contacts')!.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  const groupButton = target.closest<HTMLButtonElement>('[data-group-id]')
  if (groupButton?.dataset.groupId) {
    void openGroupChat(groupButton.dataset.groupId)
    return
  }
  const contact = target.closest<HTMLButtonElement>('[data-chat-uid]')
  if (!contact?.dataset.chatUid) return
  void openConversation(contact.dataset.chatUid, 'chat')
})

document.querySelector<HTMLDivElement>('#admin-contacts')!.addEventListener('click', (event) => {
  const contact = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-chat-uid]')
  if (!contact || !isAdmin || !contact.dataset.chatUid) return
  void openConversation(contact.dataset.chatUid, 'admin')
})

document.querySelectorAll<HTMLButtonElement>('[data-chat-filter]').forEach((button) => {
  button.addEventListener('click', () => {
    const nextFilter = button.dataset.chatFilter as 'all' | 'groups' | 'private' | undefined
    if (!nextFilter) return
    chatFilter = nextFilter
    document.querySelectorAll<HTMLButtonElement>('[data-chat-filter]').forEach((tab) => {
      const active = tab.dataset.chatFilter === chatFilter
      tab.classList.toggle('active', active)
      tab.setAttribute('aria-selected', String(active))
    })
    renderDirectContacts('#direct-contacts')
  })
})

document.querySelector<HTMLButtonElement>('#topbar-notification-btn')?.addEventListener('click', () => {
  void handleNotificationToggleClick()
})
document.querySelector<HTMLButtonElement>('#chat-notification-toggle')?.addEventListener('click', () => {
  void handleNotificationToggleClick()
})
document.querySelector<HTMLButtonElement>('#chat-connect-drive-btn')?.addEventListener('click', () => {
  void workspaceUi.connectPersonalDrive()
})

const groupDialog = document.querySelector<HTMLDialogElement>('#group-dialog')!
const groupForm = document.querySelector<HTMLFormElement>('#group-form')!

function openGroupModal(groupToEdit?: GroupChat | null) {
  if (!currentUser) return
  editingGroupId = groupToEdit?.id ?? null
  document.querySelector<HTMLElement>('#group-dialog-title')!.textContent = groupToEdit
    ? `Editar grupo: ${groupToEdit.name}`
    : 'Criar novo grupo'
  document.querySelector<HTMLInputElement>('#group-name-input')!.value = groupToEdit?.name ?? ''
  document.querySelector<HTMLInputElement>('#group-desc-input')!.value = groupToEdit?.description ?? ''

  const selectedSet = new Set(groupToEdit ? groupToEdit.members : [currentUser.uid])
  selectedSet.add(currentUser.uid)
  const picker = document.querySelector<HTMLDivElement>('#group-members-list')!
  const profiles = getAvailableMentionProfiles()
  picker.innerHTML = profiles.map((p) => {
    const isSelf = p.uid === currentUser!.uid
    const checked = selectedSet.has(p.uid)
    return `<label class="group-member-option">
      <input type="checkbox" name="groupMembers" value="${escapeHtml(p.uid)}" ${checked ? 'checked' : ''} ${isSelf ? 'disabled' : ''}>
      <span><strong>${escapeHtml(p.displayName)}</strong><small>${isSelf ? 'Você (sempre participante)' : (p.isAdmin ? 'Admin' : 'Motorista')}</small></span>
    </label>`
  }).join('')
  groupDialog.showModal()
}

document.querySelector<HTMLButtonElement>('#open-create-group')?.addEventListener('click', () => openGroupModal(null))
document.querySelector<HTMLButtonElement>('#manage-group-button')?.addEventListener('click', () => {
  if (selectedChatTarget?.kind !== 'group') return
  const targetGroupId = selectedChatTarget.groupId
  const group = getAllGroupChats().find((item) => item.id === targetGroupId)
  if (group) openGroupModal(group)
})
document.querySelector<HTMLButtonElement>('#close-group-dialog')?.addEventListener('click', () => groupDialog.close())
document.querySelector<HTMLButtonElement>('#cancel-group-dialog')?.addEventListener('click', () => groupDialog.close())
groupDialog.addEventListener('close', () => {
  editingGroupId = null
})

groupForm.addEventListener('submit', (event) => {
  event.preventDefault()
  if (!currentUser || !currentProfile) return
  const name = document.querySelector<HTMLInputElement>('#group-name-input')!.value.trim()
  const description = document.querySelector<HTMLInputElement>('#group-desc-input')!.value.trim()
  if (!name) {
    showToast('Informe o nome do grupo.')
    return
  }

  const checkedMembers = [
    ...groupForm.querySelectorAll<HTMLInputElement>('input[name="groupMembers"]:checked'),
  ].map((input) => input.value)
  const members = [...new Set([currentUser.uid, ...checkedMembers])]
  const submitBtn = document.querySelector<HTMLButtonElement>('#group-submit-button')!
  submitBtn.disabled = true

  const saveGroup = async () => {
    const targetEditId = editingGroupId
    if (!groupChatsRulesPending && !targetEditId?.startsWith('local-group-')) {
      try {
        if (targetEditId) {
          await updateDoc(doc(firestore, 'groupChats', targetEditId), {
            name,
            description,
            members,
          })
          groupDialog.close()
          await openGroupChat(targetEditId)
          showToast('Grupo atualizado!')
          return
        }
        const createdRef = await addDoc(collection(firestore, 'groupChats'), {
          name,
          description,
          members,
          createdBy: currentUser!.uid,
          createdByName: currentProfile!.displayName,
          createdAt: serverTimestamp(),
          lastMessage: '',
          lastSenderUid: '',
          lastSenderName: '',
          lastMentionedUids: [],
          lastMessageAt: serverTimestamp(),
        })
        groupDialog.close()
        groupChats = [
          {
            id: createdRef.id,
            name,
            description,
            members,
            createdBy: currentUser!.uid,
            createdAt: null,
            lastMessage: '',
            lastSenderUid: '',
            lastSenderName: '',
            lastMentionedUids: [],
            lastMessageAt: null,
          },
          ...groupChats.filter((g) => g.id !== createdRef.id),
        ]
        await openGroupChat(createdRef.id)
        showToast('Grupo criado para a equipe!')
        return
      } catch (error) {
        if (!isPermissionDeniedError(error)) throw error
        groupChatsRulesPending = true
      }
    }

    if (targetEditId) {
      saveLocalGroupChats(localGroupChats.map((g) => (g.id === targetEditId ? { ...g, name, description, members } : g)))
      groupDialog.close()
      await openGroupChat(targetEditId)
      showToast('Grupo atualizado neste dispositivo!')
      return
    }
    const localId = `local-group-${crypto.randomUUID()}`
    const newGroup: GroupChat = {
      id: localId,
      name,
      description,
      members,
      createdBy: currentUser!.uid,
      createdAt: null,
      lastMessage: '',
      lastSenderUid: '',
      lastSenderName: '',
      lastMentionedUids: [],
      lastMessageAt: null,
    }
    saveLocalGroupChats([newGroup, ...localGroupChats])
    groupDialog.close()
    await openGroupChat(localId)
    showToast('Grupo criado neste dispositivo!')
  }

  void saveGroup().catch((error: unknown) => {
    console.error('Não foi possível salvar o grupo.', error)
    showToast(`Erro ao salvar grupo: ${firebaseErrorMessage(error)}`)
  }).finally(() => {
    submitBtn.disabled = false
  })
})

function handleMessageListClick(event: Event) {
  const target = event.target as HTMLElement
  const replyBtn = target.closest<HTMLButtonElement>('[data-reply-msg]')
  if (replyBtn?.dataset.replyMsg) {
    const allMsgs = [...legacyChatMessages, ...chatMessages]
    const msg = allMsgs.find((m) => m.id === replyBtn.dataset.replyMsg)
    if (msg) {
      if (activeView !== 'chat' && selectedChatUid) {
        void openConversation(selectedChatUid, 'chat').then(() => setReplyTarget(msg))
      } else {
        setReplyTarget(msg)
      }
    }
    return
  }

  const photoBtn = target.closest<HTMLButtonElement>('[data-open-chat-photo]')
  if (photoBtn?.dataset.openChatPhoto) {
    const allMsgs = [...legacyChatMessages, ...chatMessages]
    const msg = allMsgs.find((m) => m.id === photoBtn.dataset.openChatPhoto)
    if (msg?.photoUrl) {
      const title = msg.proofRoute ? `Linha ${msg.proofRoute}${msg.proofPrefix ? ` · Carro ${msg.proofPrefix}` : ''}` : `Foto enviada por ${msg.senderName}`
      const meta = `${msg.senderName} · ${msg.photoHosting === 'own-drive' ? `Google Drive de ${msg.photoHostName || msg.senderName}` : `Drive compartilhado (${msg.photoHostName || 'Administração'})`}`
      workspaceUi.openPhotoLightbox({
        imageUrl: msg.photoUrl,
        fileId: msg.photoFileId,
        title,
        meta,
        externalUrl: msg.photoFileId ? `https://drive.google.com/file/d/${msg.photoFileId}/view` : msg.photoUrl,
      })
    }
    return
  }

  const deleteBtn = target.closest<HTMLButtonElement>('[data-delete-msg]')
  if (deleteBtn?.dataset.deleteMsg && currentUser) {
    const msg = chatMessages.find((m) => m.id === deleteBtn.dataset.deleteMsg)
    if (!msg || (!isAdmin && msg.senderUid !== currentUser.uid)) return
    if (!window.confirm('Excluir esta mensagem da conversa?')) return

    const targetGroup = selectedChatTarget?.kind === 'group' ? selectedChatTarget.groupId : null
    if (targetGroup && (groupChatsRulesPending || targetGroup.startsWith('local-group-') || msg.id.startsWith('lg-'))) {
      const next = loadLocalGroupMessages(targetGroup).filter((item) => item.id !== msg.id)
      saveLocalGroupMessages(targetGroup, next)
      chatMessages = next
      renderChatMessages()
      showToast('Mensagem excluída.')
      return
    }

    const msgRef = targetGroup
      ? doc(firestore, 'groupChats', targetGroup, 'messages', msg.id)
      : selectedChatUid
        ? doc(firestore, 'conversations', conversationIdFor(currentUser.uid, selectedChatUid), 'messages', msg.id)
        : null
    if (!msgRef) return

    void (async () => {
      await deleteDoc(msgRef)
      if (msg.photoHosting === 'own-drive' && msg.photoFileId && msg.senderUid === currentUser!.uid && hasGoogleWorkspaceToken()) {
        const shouldDeleteDrive = await confirmWorkspaceAction({
          title: 'Excluir também a foto no Google Drive?',
          description: 'A mensagem foi apagada do chat. Deseja mover o arquivo da foto para a lixeira do seu Google Drive?',
          details: [`Arquivo ID: ${msg.photoFileId}`],
          confirmLabel: 'Excluir do Drive',
          cancelLabel: 'Manter no Drive',
          dangerous: true,
        })
        if (shouldDeleteDrive) {
          await deletePersonalDriveFile(msg.photoFileId)
        }
      }
      showToast('Mensagem excluída.')
    })().catch((error: unknown) => {
      console.error('Não foi possível excluir a mensagem.', error)
      showToast(`Erro ao excluir mensagem: ${firebaseErrorMessage(error)}`)
    })
  }
}

document.querySelector<HTMLDivElement>('#driver-messages')!.addEventListener('click', handleMessageListClick)
document.querySelector<HTMLDivElement>('#admin-messages')!.addEventListener('click', handleMessageListClick)
document.querySelector<HTMLButtonElement>('#chat-reply-cancel')?.addEventListener('click', clearReplyPreview)

document.querySelector<HTMLButtonElement>('#toggle-photo-proof')?.addEventListener('click', () => {
  document.querySelector<HTMLDivElement>('#chat-photo-drawer')?.classList.toggle('is-hidden')
})
document.querySelector<HTMLButtonElement>('#chat-photo-close')?.addEventListener('click', () => {
  document.querySelector<HTMLDivElement>('#chat-photo-drawer')?.classList.add('is-hidden')
})
document.querySelector<HTMLButtonElement>('#chat-photo-clear')?.addEventListener('click', clearPendingPhoto)

document.querySelector<HTMLInputElement>('#chat-photo-file')?.addEventListener('change', (event) => {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0]
  if (!file) {
    clearPendingPhoto()
    return
  }
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    showToast('Selecione uma imagem JPG, PNG, WebP ou GIF.')
    clearPendingPhoto()
    return
  }
  if (file.size > 6 * 1024 * 1024) {
    showToast('A imagem deve ter no máximo 6 MB.')
    clearPendingPhoto()
    return
  }
  if (pendingPhotoPreviewUrl) URL.revokeObjectURL(pendingPhotoPreviewUrl)
  pendingPhotoFile = file
  pendingPhotoPreviewUrl = URL.createObjectURL(file)
  const previewImg = document.querySelector<HTMLImageElement>('#chat-photo-preview-img')!
  const previewName = document.querySelector<HTMLElement>('#chat-photo-preview-name')!
  const previewSize = document.querySelector<HTMLElement>('#chat-photo-preview-size')!
  const previewRow = document.querySelector<HTMLDivElement>('#chat-photo-preview-row')!
  previewImg.src = pendingPhotoPreviewUrl
  previewName.textContent = file.name
  previewSize.textContent = formatBytes(file.size)
  previewRow.classList.remove('is-hidden')
})

const driverChatInput = document.querySelector<HTMLTextAreaElement>('#driver-chat-input')!
const mentionPopover = document.querySelector<HTMLDivElement>('#chat-mention-popover')!

function renderMentionPopover() {
  if (mentionPopoverMatches.length === 0) {
    closeMentionPopover()
    return
  }
  mentionPopover.innerHTML = mentionPopoverMatches.map((profile, idx) => `
    <button type="button" class="chat-mention-option ${idx === mentionPopoverActiveIndex ? 'active' : ''}" role="option" aria-selected="${idx === mentionPopoverActiveIndex}" data-chat-mention-uid="${escapeHtml(profile.uid)}">
      <span class="mention-avatar">${escapeHtml(profile.displayName.charAt(0).toUpperCase())}</span>
      <span class="chat-mention-option-info">
        <strong>@${escapeHtml(profile.displayName)}</strong>
        <small>${profile.isAdmin ? 'Administração' : 'Motorista'}</small>
      </span>
    </button>
  `).join('')
  mentionPopover.classList.remove('is-hidden')
}

function insertChatMention(profile: UserProfile) {
  if (!mentionQueryRange) return
  const before = driverChatInput.value.slice(0, mentionQueryRange.start)
  const after = driverChatInput.value.slice(mentionQueryRange.end)
  const inserted = `@${profile.displayName} `
  driverChatInput.value = `${before}${inserted}${after}`
  const cursor = before.length + inserted.length
  driverChatInput.focus()
  driverChatInput.setSelectionRange(cursor, cursor)
  closeMentionPopover()
}

function refreshChatMentionQuery() {
  const pos = driverChatInput.selectionStart ?? driverChatInput.value.length
  const beforeCursor = driverChatInput.value.slice(0, pos)
  const match = /(^|\s)@([^\s@]*)$/.exec(beforeCursor)
  if (!match) {
    closeMentionPopover()
    return
  }
  const atIndex = beforeCursor.lastIndexOf('@')
  const queryNorm = normalizeSearch(match[2] ?? '')
  const candidates = getAvailableMentionProfiles().filter((p) => {
    if (p.uid === currentUser?.uid) return false
    return !queryNorm || normalizeSearch(p.displayName).includes(queryNorm)
  }).slice(0, 8)
  if (candidates.length === 0) {
    closeMentionPopover()
    return
  }
  mentionQueryRange = { start: atIndex, end: pos }
  mentionPopoverMatches = candidates
  mentionPopoverActiveIndex = 0
  renderMentionPopover()
}

driverChatInput.addEventListener('input', refreshChatMentionQuery)
driverChatInput.addEventListener('keydown', (event) => {
  if (mentionPopover.classList.contains('is-hidden') || mentionPopoverMatches.length === 0) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    mentionPopoverActiveIndex = (mentionPopoverActiveIndex + 1) % mentionPopoverMatches.length
    renderMentionPopover()
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    mentionPopoverActiveIndex = (mentionPopoverActiveIndex - 1 + mentionPopoverMatches.length) % mentionPopoverMatches.length
    renderMentionPopover()
  } else if (event.key === 'Enter' || event.key === 'Tab') {
    event.preventDefault()
    const picked = mentionPopoverMatches[mentionPopoverActiveIndex]
    if (picked) insertChatMention(picked)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    closeMentionPopover()
  }
})

mentionPopover.addEventListener('click', (event) => {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-chat-mention-uid]')
  if (!btn?.dataset.chatMentionUid) return
  const picked = mentionPopoverMatches.find((p) => p.uid === btn.dataset.chatMentionUid)
  if (picked) insertChatMention(picked)
})

document.querySelector<HTMLButtonElement>('#insert-mention-btn')?.addEventListener('click', () => {
  if (driverChatInput.disabled) return
  const pos = driverChatInput.selectionStart ?? driverChatInput.value.length
  const needsSpace = pos > 0 && !/\s$/.test(driverChatInput.value.slice(0, pos))
  const token = needsSpace ? ' @' : '@'
  driverChatInput.setRangeText(token, pos, pos, 'end')
  driverChatInput.focus()
  refreshChatMentionQuery()
})

const lightboxDialog = document.querySelector<HTMLDialogElement>('#photo-lightbox-dialog')!
document.querySelector<HTMLButtonElement>('#close-lightbox-dialog')?.addEventListener('click', () => lightboxDialog.close())
lightboxDialog.addEventListener('click', (event) => {
  if (event.target === lightboxDialog) lightboxDialog.close()
})
lightboxDialog.addEventListener('close', () => {
  document.querySelector<HTMLImageElement>('#lightbox-image')?.removeAttribute('src')
  document.querySelector<HTMLIFrameElement>('#lightbox-iframe')?.removeAttribute('src')
})

document.addEventListener('error', (event) => {
  const target = event.target
  if (!(target instanceof HTMLImageElement) || target.dataset.drivePreviewImg !== '1') return
  const remaining = (target.dataset.driveFallbacks || '').split('|').filter(Boolean)
  if (remaining.length > 0) {
    const [nextSrc, ...rest] = remaining
    target.dataset.driveFallbacks = rest.join('|')
    target.src = nextSrc
    return
  }
  target.classList.add('is-hidden')
  const triggerBtn = target.closest('button')
  if (triggerBtn && !triggerBtn.querySelector('.preview-fallback-badge')) {
    triggerBtn.classList.add('is-preview-fallback')
    const badge = document.createElement('span')
    badge.className = 'preview-fallback-badge'
    badge.textContent = '📷 Abrir prévia no Drive'
    triggerBtn.append(badge)
  }
}, true)

document.querySelector<HTMLButtonElement>('#admin-schedules-tab')!.addEventListener('click', () => {
  activeAdminPanel = 'schedules'
  render()
})
document.querySelector<HTMLButtonElement>('#admin-conversations-tab')!.addEventListener('click', () => {
  activeAdminPanel = 'conversations'
  render()
})
document.querySelector<HTMLButtonElement>('#admin-dev-drive-tab')!.addEventListener('click', () => {
  if (!isDeveloper) return
  activeAdminPanel = 'dev-drive'
  render()
})
document.querySelector<HTMLButtonElement>('#admin-filter-in-use')!.addEventListener('click', () => {
  activeAdminScheduleTab = 'in-use'
  syncSessionUiStorage()
  renderAdminSchedules()
})
document.querySelector<HTMLButtonElement>('#admin-filter-free')!.addEventListener('click', () => {
  activeAdminScheduleTab = 'free'
  syncSessionUiStorage()
  renderAdminSchedules()
})
document.querySelector<HTMLButtonElement>('#admin-filter-completed')!.addEventListener('click', () => {
  activeAdminScheduleTab = 'completed'
  syncSessionUiStorage()
  renderAdminSchedules()
})
document.querySelector<HTMLButtonElement>('#admin-filter-proofs')!.addEventListener('click', () => {
  activeAdminScheduleTab = 'proofs'
  syncSessionUiStorage()
  renderAdminSchedules()
})

function deleteCompletedTripRecord(tripId: string) {
  if (!isAdmin) return
  const trip = getAllCompletedTrips('team').find((item) => item.id === tripId)
  if (!trip) return
  if (!window.confirm(`Excluir o registro concluído "${trip.route}" de ${trip.driverName}? Esta ação não pode ser desfeita.`)) return

  if (trip.storageSource === 'local') {
    saveLocalCompletedTrips(localCompletedTrips.filter((item) => item.id !== trip.id))
    render()
    showToast('Registro de viagem concluída excluído.')
    return
  }

  if (trip.storageSource === 'schedule') {
    const schedule = schedules.find((item) => item.id === trip.scheduleId)
    if (!schedule) return
    const nextReports = schedule.completedReports.filter((item) => item.id !== trip.id)
    void updateDoc(doc(firestore, 'schedules', schedule.id), {
      completedReports: nextReports,
    }).then(() => {
      showToast('Registro de viagem concluída excluído.')
    }).catch((error: unknown) => {
      console.error('Não foi possível excluir a viagem concluída.', error)
      showToast(`Não foi possível excluir o registro: ${firebaseErrorMessage(error)}`)
    })
    return
  }

  void deleteDoc(doc(firestore, 'completedTrips', trip.id)).then(() => {
    showToast('Registro de viagem concluída excluído.')
  }).catch((error: unknown) => {
    console.error('Não foi possível excluir a viagem concluída.', error)
    showToast(`Não foi possível excluir o registro: ${firebaseErrorMessage(error)}`)
  })
}

document.querySelector<HTMLDivElement>('#completed-list')!.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  const lightboxBtn = target.closest<HTMLButtonElement>('[data-open-lightbox-url]')
  if (lightboxBtn?.dataset.openLightboxUrl) {
    workspaceUi.openPhotoLightbox({
      imageUrl: lightboxBtn.dataset.openLightboxUrl,
      fileId: lightboxBtn.dataset.openLightboxFileId,
      title: lightboxBtn.dataset.openLightboxTitle || 'Comprovante da viagem',
      meta: lightboxBtn.dataset.openLightboxMeta || '',
      externalUrl: lightboxBtn.dataset.openLightboxExt || lightboxBtn.dataset.openLightboxUrl,
    })
    return
  }
  if (!isAdmin) return
  const deleteTripButton = target.closest<HTMLButtonElement>('[data-delete-completed-trip]')
  if (deleteTripButton?.dataset.deleteCompletedTrip) {
    deleteCompletedTripRecord(deleteTripButton.dataset.deleteCompletedTrip)
  }
})

document.querySelector<HTMLDivElement>('#admin-schedule-list')!.addEventListener('click', (event) => {
  if (!isAdmin) return
  const target = event.target as HTMLElement
  const lightboxBtn = target.closest<HTMLButtonElement>('[data-open-lightbox-url]')
  if (lightboxBtn?.dataset.openLightboxUrl) {
    workspaceUi.openPhotoLightbox({
      imageUrl: lightboxBtn.dataset.openLightboxUrl,
      fileId: lightboxBtn.dataset.openLightboxFileId,
      title: lightboxBtn.dataset.openLightboxTitle || 'Comprovante da viagem',
      meta: lightboxBtn.dataset.openLightboxMeta || '',
      externalUrl: lightboxBtn.dataset.openLightboxExt || lightboxBtn.dataset.openLightboxUrl,
    })
    return
  }
  const deleteProofBtn = target.closest<HTMLButtonElement>('[data-delete-proof]')
  if (deleteProofBtn?.dataset.deleteProof) {
    const proof = workspaceUi.getAllProofs().find((item) => item.id === deleteProofBtn.dataset.deleteProof)
    if (proof) {
      void workspaceUi.deleteProofRecord(proof).catch((error: unknown) => {
        showToast(error instanceof Error ? error.message : firebaseErrorMessage(error))
      })
    }
    return
  }
  const deleteTripButton = target.closest<HTMLButtonElement>('[data-delete-completed-trip]')
  if (deleteTripButton?.dataset.deleteCompletedTrip) {
    deleteCompletedTripRecord(deleteTripButton.dataset.deleteCompletedTrip)
    return
  }
  const editButton = target.closest<HTMLButtonElement>('[data-edit-schedule]')
  if (editButton) {
    const schedule = schedules.find((item) => item.id === editButton.dataset.editSchedule)
    if (schedule) openScheduleEditor(schedule, 'admin')
    return
  }
  const deleteButton = target.closest<HTMLButtonElement>('[data-delete-schedule]')
  if (!deleteButton) return
  const schedule = schedules.find((item) => item.id === deleteButton.dataset.deleteSchedule)
  if (!schedule) return
  const assignment = schedule.assignedName ? ` escolhida por ${schedule.assignedName}` : ''
  if (!window.confirm(`Excluir a escala "${schedule.route}"${assignment}? Esta ação não pode ser desfeita.`)) return
  void deleteDoc(doc(firestore, 'schedules', schedule.id)).then(() => {
    showToast('Escala excluída.')
  }).catch((error: unknown) => {
    console.error('Não foi possível excluir a escala.', error)
    showToast(`Não foi possível excluir a escala: ${firebaseErrorMessage(error)}`)
  })
})

document.querySelector<HTMLFormElement>('#driver-chat-form')!.addEventListener('submit', (event) => {
  event.preventDefault()
  if (!currentUser || !currentProfile || !selectedChatTarget) return
  const form = event.currentTarget as HTMLFormElement
  const input = form.querySelector<HTMLTextAreaElement>('textarea')!
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
  const message = input.value.trim()
  if (!message && !pendingPhotoFile) return

  const targetSnapshot = selectedChatTarget
  const replySnapshot = activeReplyTo
  const photoFile = pendingPhotoFile
  const proofRoute = document.querySelector<HTMLInputElement>('#chat-proof-route')?.value.trim() ?? ''
  const proofPrefix = document.querySelector<HTMLInputElement>('#chat-proof-prefix')?.value.trim() ?? ''
  const preferredMode = (document.querySelector<HTMLSelectElement>('#chat-proof-hosting')?.value ?? 'auto') as ProofHostingPreference

  button.disabled = true
  void (async () => {
    let uploadedPhoto: SendMessageOptions['photo'] = null
    if (photoFile) {
      const uploaded = await workspaceUi.uploadTripProofPhoto({
        file: photoFile,
        route: proofRoute,
        prefix: proofPrefix,
        caption: message,
        groupId: targetSnapshot.kind === 'group' ? targetSnapshot.groupId : undefined,
        preferredMode,
      })
      if (!uploaded) {
        return
      }
      uploadedPhoto = {
        imageUrl: uploaded.imageUrl,
        fileId: uploaded.fileId,
        hostingMode: uploaded.hostingMode,
        hostOwnerName: uploaded.hostOwnerName,
        route: proofRoute,
        prefix: proofPrefix,
      }
    }

    const mentionedUids = extractMentionedUidsFromText(message)
    if (targetSnapshot.kind === 'group') {
      await sendGroupMessage(targetSnapshot.groupId, message, {
        replyTo: replySnapshot,
        photo: uploadedPhoto,
        mentionedUids,
      })
    } else {
      await sendMessage(targetSnapshot.uid, message, {
        replyTo: replySnapshot,
        photo: uploadedPhoto,
        mentionedUids,
      })
    }

    input.value = ''
    clearReplyPreview()
    clearPendingPhoto()
    closeMentionPopover()
    document.querySelector<HTMLDivElement>('#chat-photo-drawer')?.classList.add('is-hidden')
  })().catch((error: unknown) => {
    console.error('Não foi possível enviar a mensagem.', error)
    showToast(`Não foi possível enviar a mensagem: ${firebaseErrorMessage(error)}`)
  }).finally(() => {
    button.disabled = false
  })
})

document.querySelector<HTMLFormElement>('#admin-chat-form')!.addEventListener('submit', (event) => {
  event.preventDefault()
  if (!currentUser || !currentProfile || !isAdmin || !selectedChatUid) return
  const form = event.currentTarget as HTMLFormElement
  const input = form.querySelector<HTMLTextAreaElement>('textarea')!
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
  const message = input.value
  if (!message.trim()) return
  button.disabled = true
  void sendMessage(selectedChatUid, message, {
    mentionedUids: extractMentionedUidsFromText(message),
  }).then(() => {
    input.value = ''
  }).catch((error: unknown) => {
    console.error('Não foi possível enviar a mensagem administrativa.', error)
    showToast(`Não foi possível enviar a mensagem: ${firebaseErrorMessage(error)}`)
  }).finally(() => {
    button.disabled = false
  })
})

renderProfileFields()
onAuthStateChanged(firebaseAuth, (user) => {
  if (registrationInProgress) return
  if (user) {
    onAuthenticatedUser(user)
    return
  }
  clearGoogleWorkspaceToken()
  authRevision += 1
  handledAuthUid = null
  sessionReady = false
  currentUser = null
  currentProfile = null
  isAdmin = false
  isDeveloper = false
  schedules = []
  completedTrips = []
  localCompletedTrips = []
  completedTripsRulesPending = false
  scheduleMentionRulesPending = false
  setupUser = null
  activeView = 'available'
  scheduleEditorReturnView = 'available'
  editingScheduleId = null
  restoredEditingScheduleId = null
  selectedMentionUid = null
  selectedMentionName = null
  scheduleEditorNav.classList.add('is-hidden')
  clearSessionUiState()
  teamProfiles = []
  conversations = new Map()
  groupChats = []
  localGroupChats = []
  groupChatsRulesPending = false
  directoryReady = false
  conversationsReady = false
  activeAdminPanel = 'schedules'
  activeAdminScheduleTab = 'in-use'
  selectedChatUid = null
  selectedChatTarget = null
  chatFilter = 'all'
  chatMessages = []
  legacyChatMessages = []
  scheduleNotifBaselineReady = false
  notifiedScheduleMentions.clear()
  conversationsNotifBaselineReady = false
  seenConversationActivity.clear()
  groupsNotifBaselineReady = false
  seenGroupActivity.clear()
  clearReplyPreview()
  clearPendingPhoto()
  clearPendingCheckInPhoto()
  clearPendingReportPhoto()
  existingCheckInPhoto = null
  stagedReportPhotos = []
  document.querySelector<HTMLButtonElement>('#admin-dev-drive-tab')?.classList.add('is-hidden')
  closeMentionPopover()
  updateNotificationButtonsUi()
  announcements.stop()
  privacySupport.stop()
  workspaceUi.stop()
  void visualPro.syncSession(null, false)
  setComposerEnabled(false, 'Selecione um grupo ou conversa... Use @ para mencionar')
  document.querySelector<HTMLTextAreaElement>('#admin-chat-input')!.disabled = true
  document.querySelector<HTMLButtonElement>('#admin-chat-form button[type="submit"]')!.disabled = true
  clearCloudListeners()
  authMode = 'login'
  document.querySelector<HTMLFormElement>('#auth-form')!.reset()
  renderProfileFields()
  document.querySelector<HTMLElement>('#app-shell')!.classList.add('is-hidden')
  document.querySelector<HTMLElement>('#auth-screen')!.classList.remove('is-hidden')
  showAuthContent('form')
})
