import './style.css'
import { initializeAnnouncements } from './announcements'
import { createAppTemplate } from './app-template'
import type {
  ChatMessage,
  CheckInStatus,
  CompletedTrip,
  CompletedTripReport,
  ConversationSummary,
  Journey,
  JourneyCheckIn,
  Schedule,
  TripReportAnswers,
  UserProfile,
  YesNoAnswer,
} from './app-types'
import { enableEnterToSend } from './chat-input'
import { formatDate, formatDatePart } from './date-format'
import { firebaseErrorMessage } from './firebase-errors'
import { getCompletedTrip, getProfile, getSchedule } from './firestore-mappers'
import { escapeHtml } from './html'
import { initializeThemeToggle } from './theme'
import { startUpdatePrompt } from './update-prompt'
import { initializeTransitSearch } from './transit-search'
import { initializeVisualPro } from './visual-pro'
import { initializePrivacySupport } from './privacy-support'
import {
  generateScheduleDraftWithDevAi,
  initializeDevAiStudio,
  type DevAiScheduleDraft,
} from './dev-ai-studio'
import { prefixCompanies, prefixEntries, type PrefixEntry } from './prefix-directory'
import { normalizeSearch } from './search'
import { isDeveloperAccount } from './roles'
import {
  GoogleAuthProvider,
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
let activeView: 'available' | 'mine' | 'completed' | 'transit' | 'announcements' | 'chat' | 'visual-pro' | 'privacy' | 'dev-ai' | 'admin' = 'available'
let activeAdminPanel: 'schedules' | 'conversations' = 'schedules'
let activeAdminScheduleTab: 'in-use' | 'free' | 'completed' = 'in-use'
let authMode: 'login' | 'signup' = 'login'
let setupUser: User | null = null
let registrationInProgress = false
let handledAuthUid: string | null = null
let authRevision = 0
let sessionReady = false
let selectedChatUid: string | null = null
let editingScheduleId: string | null = null
let activeCheckInTarget: { scheduleId: string; index: number } | null = null
let activeReportScheduleId: string | null = null
let activeReportCanStartNew = false
let chatMessages: ChatMessage[] = []
let legacyChatMessages: ChatMessage[] = []
let teamProfiles: UserProfile[] = []
let conversations = new Map<string, ConversationSummary>()
let directoryReady = false
let conversationsReady = false
let unsubscribeSchedules: (() => void) | null = null
let unsubscribeCompletedTrips: (() => void) | null = null
let unsubscribeMessages: (() => void) | null = null
let unsubscribeLegacyMessages: (() => void) | null = null
let unsubscribeDirectory: (() => void) | null = null
let unsubscribeConversations: (() => void) | null = null
let searchFilters = { term: '', date: '', from: '', to: '', company: '', prefix: '' }
let activePrefixCompany = 'all'
let visiblePrefixMatches: PrefixEntry[] = []
let activePrefixIndex = -1
const prefixSuggestionLimit = 50

app.innerHTML = createAppTemplate(prefixEntries.length.toLocaleString('pt-BR'), prefixCompanies.length)
enableEnterToSend()
const transitSearch = initializeTransitSearch()

const scheduleList = document.querySelector<HTMLDivElement>('#schedule-list')!
const dialog = document.querySelector<HTMLDialogElement>('#schedule-dialog')!
const checkInDialog = document.querySelector<HTMLDialogElement>('#checkin-dialog')!
const reportDialog = document.querySelector<HTMLDialogElement>('#report-dialog')!
const toast = document.querySelector<HTMLDivElement>('#toast')!
const searchInput = document.querySelector<HTMLInputElement>('#schedule-search')!
const journeyFields = document.querySelector<HTMLDivElement>('#journey-fields')!
const prefixInput = document.querySelector<HTMLInputElement>('#prefix-input')!
const prefixOptions = document.querySelector<HTMLDivElement>('#prefix-options')!
const prefixToggle = document.querySelector<HTMLButtonElement>('#prefix-toggle')!
const menuToggle = document.querySelector<HTMLButtonElement>('#menu-toggle')!
const sidebarBackdrop = document.querySelector<HTMLButtonElement>('#sidebar-backdrop')!
const visualPro = initializeVisualPro(showToast)
initializeThemeToggle(() => visualPro.resetToDefaultIfPro())
const announcements = initializeAnnouncements(showToast)
const privacySupport = initializePrivacySupport(showToast)
const devAiStudio = initializeDevAiStudio({
  showToast,
  onApplyScheduleDraft: (draft) => openScheduleDialogWithDraft(draft),
  onOpenAnnouncementDraft: (draft) => announcements.openDraftEditor(draft),
  getRecentIncidents: () =>
    getAllCompletedTrips('team')
      .filter(
        (trip) =>
          trip.report.vehicleProblems === 'sim' ||
          trip.report.routeProblems === 'sim' ||
          trip.report.hadDelays === 'sim' ||
          trip.report.safetyIssue === 'sim',
      )
      .slice(0, 12)
      .map((trip) => {
        const parts: string[] = [
          `Linha: ${trip.route}`,
          `Empresa: ${trip.company || 'Não informada'}`,
          `Prefixo: ${trip.prefix || 'Não informado'}`,
          `Motorista: ${trip.driverName}`,
          `Data: ${trip.date}`,
        ]
        if (trip.report.vehicleProblems === 'sim') {
          parts.push(`Problema no carro: ${trip.report.vehicleProblemsDetails || 'Sim'}`)
        }
        if (trip.report.routeProblems === 'sim') {
          parts.push(`Problema na linha: ${trip.report.routeProblemsDetails || 'Sim'}`)
        }
        if (trip.report.hadDelays === 'sim') {
          parts.push(`Atrasos: ${trip.report.delaysJustification || 'Sim'}`)
        }
        if (trip.report.safetyIssue === 'sim') {
          parts.push(`Risco de segurança: ${trip.report.safetyReason || 'Sim'}`)
        }
        return {
          id: trip.id,
          label: `${trip.route} · ${trip.date} · ${trip.driverName}`,
          rawText: parts.join(' | '),
        }
      }),
})

function setPrefixPickerOpen(open: boolean) {
  prefixOptions.hidden = !open
  prefixInput.setAttribute('aria-expanded', String(open))
  prefixToggle.setAttribute('aria-expanded', String(open))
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
  unsubscribeSchedules = null
  unsubscribeCompletedTrips = null
  unsubscribeMessages = null
  unsubscribeLegacyMessages = null
  unsubscribeDirectory = null
  unsubscribeConversations = null
}

function listenSchedules() {
  unsubscribeSchedules?.()
  unsubscribeSchedules = onSnapshot(collection(firestore, 'schedules'), (snapshot) => {
    schedules = snapshot.docs.map(getSchedule)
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
      .map((message) => {
        const data = message.data()
        return {
          id: message.id,
          senderUid: typeof data.senderUid === 'string' ? data.senderUid : '',
          senderName: typeof data.senderName === 'string' ? data.senderName : 'Equipe',
          senderRole: data.senderRole === 'admin' ? 'admin' as const : 'member' as const,
          text: typeof data.text === 'string' ? data.text : '',
          createdAt: data.createdAt ?? null,
        }
      })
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
      .map((message) => {
        const data = message.data()
        return {
          id: `legacy-${message.id}`,
          senderUid: typeof data.senderUid === 'string' ? data.senderUid : '',
          senderName: typeof data.senderName === 'string' ? data.senderName : 'Equipe',
          senderRole: data.senderRole === 'admin' ? 'admin' as const : 'member' as const,
          text: typeof data.text === 'string' ? data.text : '',
          createdAt: data.createdAt ?? null,
        }
      })
      .sort((left, right) => (left.createdAt?.toMillis() ?? 0) - (right.createdAt?.toMillis() ?? 0))
      .slice(-150)
    renderChatMessages()
  }, (error) => {
    console.error('Não foi possível carregar o histórico de mensagens anterior.', error)
    showToast(`Erro ao carregar histórico anterior: ${firebaseErrorMessage(error)}`)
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
  const conversationQuery = isAdmin
    ? query(collection(firestore, 'conversations'))
    : query(collection(firestore, 'conversations'), where('participants', 'array-contains', currentUser.uid))
  unsubscribeConversations = onSnapshot(conversationQuery, (snapshot) => {
    conversations = new Map(snapshot.docs.map((item) => {
      const data = item.data()
      return [item.id, {
        id: item.id,
        participants: Array.isArray(data.participants)
          ? data.participants.filter((uid): uid is string => typeof uid === 'string')
          : [],
        lastMessage: typeof data.lastMessage === 'string' ? data.lastMessage : '',
        lastMessageAt: data.lastMessageAt ?? null,
      }]
    }))
    conversationsReady = true
    render()
  }, (error) => {
    console.error('Não foi possível sincronizar a lista de conversas.', error)
    showToast(`Erro ao carregar conversas: ${firebaseErrorMessage(error)}`)
  })
}

function renderChatMessages() {
  const driverMessages = document.querySelector<HTMLDivElement>('#driver-messages')!
  const adminMessages = document.querySelector<HTMLDivElement>('#admin-messages')!
  const messages = [...legacyChatMessages, ...chatMessages]
    .sort((left, right) => (left.createdAt?.toMillis() ?? 0) - (right.createdAt?.toMillis() ?? 0))
    .slice(-150)
  const content = messages.length === 0
    ? '<div class="chat-empty">Nenhuma mensagem ainda. Envie uma mensagem para iniciar a conversa.</div>'
    : messages.map((message) => {
      const own = message.senderUid === currentUser?.uid
      const date = message.createdAt
        ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(message.createdAt.toDate())
        : 'Enviando...'
      return `<article class="chat-message ${own ? 'own' : ''}">
        <div class="chat-message-meta"><strong>${escapeHtml(own ? 'Você' : message.senderName)}</strong><time>${escapeHtml(date)}</time></div>
        <p>${escapeHtml(message.text)}</p>
      </article>`
    }).join('')
  const selected = Boolean(selectedChatUid)
  driverMessages.innerHTML = selected && !isAdmin
    ? content
    : '<div class="chat-empty">Escolha alguém da equipe para ver ou iniciar uma conversa.</div>'
  adminMessages.innerHTML = selected && isAdmin
    ? content
    : '<div class="chat-empty">Selecione uma pessoa para ver ou iniciar a conversa.</div>'
  driverMessages.scrollTop = driverMessages.scrollHeight
  adminMessages.scrollTop = adminMessages.scrollHeight
}

function renderDirectContacts(listId: string) {
  const list = document.querySelector<HTMLDivElement>(listId)
  if (!list) return
  if (!directoryReady || !conversationsReady) {
    list.innerHTML = '<div class="chat-empty">Carregando equipe e conversas...</div>'
    return
  }
  const profiles = teamProfiles
    .filter((profile) => profile.uid !== currentUser?.uid)
    .sort((left, right) => {
      const leftTime = conversations.get(conversationIdFor(currentUser!.uid, left.uid))?.lastMessageAt?.toMillis() ?? 0
      const rightTime = conversations.get(conversationIdFor(currentUser!.uid, right.uid))?.lastMessageAt?.toMillis() ?? 0
      return rightTime - leftTime || left.displayName.localeCompare(right.displayName, 'pt-BR')
    })
  if (profiles.length === 0) {
    list.innerHTML = '<div class="chat-empty">Ainda não há outras pessoas cadastradas.</div>'
    return
  }
  list.innerHTML = profiles.map((profile) => {
    const conversation = conversations.get(conversationIdFor(currentUser!.uid, profile.uid))
    return `<button type="button" class="admin-contact ${selectedChatUid === profile.uid ? 'active' : ''}" data-chat-uid="${escapeHtml(profile.uid)}">
      <span class="contact-avatar">${escapeHtml(profile.displayName.charAt(0).toUpperCase())}</span>
      <span class="contact-info"><strong>${escapeHtml(profile.displayName)}</strong><small>${conversation?.lastMessage ? escapeHtml(conversation.lastMessage) : 'Iniciar conversa'}</small></span>
      ${conversation ? '<span class="contact-status" aria-label="Conversa iniciada"></span>' : ''}
    </button>`
  }).join('')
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
    return `
      <div class="admin-journey-row recorded">
        <div class="admin-journey-place"><time>${escapeHtml(journey.time)}</time><span>${escapeHtml(journey.note)}</span></div>
        <div class="admin-journey-result">
          <span class="checkin-badge ${escapeHtml(checkIn.status)}">Saiu ${escapeHtml(checkIn.actualTime)} · ${escapeHtml(formatPunctualityLabel(checkIn.status, checkIn.diffMinutes))}</span>
          ${checkIn.justification ? `<p class="admin-journey-justification"><strong>Justificativa:</strong> ${escapeHtml(checkIn.justification)}</p>` : ''}
        </div>
      </div>`
  }).join('')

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

  const inUseButton = document.querySelector<HTMLButtonElement>('#admin-filter-in-use')
  const freeButton = document.querySelector<HTMLButtonElement>('#admin-filter-free')
  const completedButton = document.querySelector<HTMLButtonElement>('#admin-filter-completed')
  const inUseCountEl = document.querySelector<HTMLElement>('#admin-in-use-count')
  const freeCountEl = document.querySelector<HTMLElement>('#admin-free-count')
  const completedCountEl = document.querySelector<HTMLElement>('#admin-completed-count')
  const kickerEl = document.querySelector<HTMLElement>('#admin-schedules-kicker')
  const titleEl = document.querySelector<HTMLElement>('#admin-schedules-title')
  const countEl = document.querySelector<HTMLElement>('#admin-schedule-count')

  if (inUseCountEl) inUseCountEl.textContent = String(inUseSchedules.length)
  if (freeCountEl) freeCountEl.textContent = String(freeSchedules.length)
  if (completedCountEl) completedCountEl.textContent = String(allCompleted.length)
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
    if (!showingInUse) {
      return `
        <article class="admin-schedule-card">
          <div class="admin-schedule-info">
            <span class="section-kicker">${escapeHtml(schedule.date ? formatDate(schedule.date) : 'Sem data')} · ${escapeHtml(schedule.company || 'Expresso Horizonte')}</span>
            <h3>${escapeHtml(schedule.route)}</h3>
            <p>${schedule.prefix ? `Carro ${escapeHtml(schedule.prefix)} · ` : ''}${schedule.journeys.length} ${schedule.journeys.length === 1 ? 'etapa' : 'etapas'}</p>
            <span class="admin-assignment">Escala livre</span>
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
      return `
        <div class="admin-journey-row recorded">
          <div class="admin-journey-place">
            <time>${escapeHtml(journey.time)}</time>
            <span>${escapeHtml(journey.note)}</span>
          </div>
          <div class="admin-journey-result">
            <span class="checkin-badge ${escapeHtml(checkIn.status)}">Saiu ${escapeHtml(checkIn.actualTime)} · ${escapeHtml(formatPunctualityLabel(checkIn.status, checkIn.diffMinutes))}</span>
            ${checkIn.justification ? `<p class="admin-journey-justification"><strong>Justificativa:</strong> ${escapeHtml(checkIn.justification)}</p>` : ''}
          </div>
        </div>`
    }).join('')

    const allStagesRecorded = schedule.journeys.length > 0 && recordedEntries.length === schedule.journeys.length
    const archivedReportsHtml = schedule.completedReports.length > 0
      ? `<div class="admin-archived-reports">
          <span class="admin-archived-title">Relatórios anteriores salvos (${schedule.completedReports.length})</span>
          ${schedule.completedReports.map((report, reportIdx) => {
            const entries = Object.values(report.checkIns)
            const p = entries.filter((e) => e.status === 'pontual').length
            const ad = entries.filter((e) => e.status === 'adiantado').length
            const at = entries.filter((e) => e.status === 'atrasado').length
            const when = report.completedAt
              ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(report.completedAt))
              : ''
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
        ${archivedReportsHtml}
      </article>`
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
    activeAdminPanel = 'schedules'
    activeAdminScheduleTab = 'in-use'
    teamProfiles = []
    conversations = new Map()
    directoryReady = false
    conversationsReady = false
    chatMessages = []
    legacyChatMessages = []
    document.querySelector<HTMLElement>('#driver-chat-title')!.textContent = 'Escolha uma pessoa'
    document.querySelector<HTMLElement>('#driver-chat-subtitle')!.textContent = 'As mensagens são visíveis apenas aos participantes.'
    document.querySelector<HTMLTextAreaElement>('#driver-chat-input')!.disabled = true
    document.querySelector<HTMLButtonElement>('#driver-chat-form button[type="submit"]')!.disabled = true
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
    document.querySelector<HTMLButtonElement>('#dev-ai-nav')!.classList.toggle('is-hidden', !isDeveloper)
    document.querySelector<HTMLButtonElement>('#admin-nav')!.classList.toggle('is-hidden', !isAdmin)
    activeView = 'available'
    clearCloudListeners()
    listenSchedules()
    listenCompletedTrips()
    listenTeamDirectory()
    listenConversations()
    announcements.start(isDeveloper)
    privacySupport.start(user, profile, isAdmin, isDeveloper)
    devAiStudio.start(isDeveloper)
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

async function sendMessage(otherUid: string, text: string) {
  if (!currentUser || !currentProfile) throw new Error('Entre novamente para enviar mensagens.')
  const message = text.trim()
  if (!message || message.length > 1000) throw new Error('A mensagem deve ter entre 1 e 1000 caracteres.')

  await ensureConversation(otherUid)
  const batch = writeBatch(firestore)
  const conversationId = conversationIdFor(currentUser.uid, otherUid)
  const conversationRef = doc(firestore, 'conversations', conversationId)
  const messageRef = doc(collection(firestore, 'conversations', conversationId, 'messages'))
  const now = serverTimestamp()
  batch.set(conversationRef, {
    participants: [currentUser.uid, otherUid].sort(),
    lastMessage: message,
    lastMessageAt: now,
  }, { merge: true })
  batch.set(messageRef, {
    senderUid: currentUser.uid,
    senderName: currentProfile.displayName,
    senderRole: isAdmin ? 'admin' : 'member',
    text: message,
    createdAt: now,
  })
  await batch.commit()
}

async function openConversation(otherUid: string) {
  const profile = teamProfiles.find((item) => item.uid === otherUid)
  if (!profile || !currentUser || otherUid === currentUser.uid) return

  selectedChatUid = otherUid
  chatMessages = []
  legacyChatMessages = []
  unsubscribeMessages?.()
  unsubscribeMessages = null
  if (isAdmin) {
    activeView = 'admin'
    activeAdminPanel = 'conversations'
    document.querySelector<HTMLElement>('#admin-chat-title')!.textContent = profile.displayName
    document.querySelector<HTMLElement>('#admin-chat-subtitle')!.textContent = 'Conversa privada'
    document.querySelector<HTMLTextAreaElement>('#admin-chat-input')!.disabled = true
    document.querySelector<HTMLButtonElement>('#admin-chat-form button[type="submit"]')!.disabled = true
  } else {
    activeView = 'chat'
    document.querySelector<HTMLElement>('#driver-chat-title')!.textContent = profile.displayName
    document.querySelector<HTMLElement>('#driver-chat-subtitle')!.textContent = 'Conversa privada entre vocês.'
    document.querySelector<HTMLTextAreaElement>('#driver-chat-input')!.disabled = true
    document.querySelector<HTMLButtonElement>('#driver-chat-form button[type="submit"]')!.disabled = true
  }
  render()

  try {
    await ensureConversation(otherUid)
    if (selectedChatUid !== otherUid || currentUser?.uid === otherUid) return
    listenMessages(otherUid)
    const formId = isAdmin ? '#admin-chat-form' : '#driver-chat-form'
    document.querySelector<HTMLTextAreaElement>(`${formId} textarea`)!.disabled = false
    document.querySelector<HTMLButtonElement>(`${formId} button[type="submit"]`)!.disabled = false
    render()
  } catch (error) {
    console.error('Não foi possível abrir a conversa privada.', error)
    showToast(`Não foi possível abrir a conversa: ${firebaseErrorMessage(error)}`)
  }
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
  const visibleSchedules = (activeView === 'available' ? available : mine).filter((schedule) => {
    const search = searchFilters.term.trim().toLocaleLowerCase('pt-BR')
    const matchesText = !search ||
      `${schedule.route} ${schedule.company} ${schedule.prefix} ${schedule.notes} ${schedule.journeys.map((journey) => journey.note).join(' ')}`.toLocaleLowerCase('pt-BR').includes(search)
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
  const isAvailableView = activeView === 'available'
  const isScheduleView = activeView === 'available' || activeView === 'mine'
  document.querySelector('#schedule-page')!.classList.toggle('is-hidden', !isScheduleView)
  document.querySelector('#completed-page')!.classList.toggle('is-hidden', activeView !== 'completed')
  document.querySelector('#transit-page')!.classList.toggle('is-hidden', !isTransitView)
  document.querySelector('#announcements-page')!.classList.toggle('is-hidden', activeView !== 'announcements')
  document.querySelector('#chat-page')!.classList.toggle('is-hidden', activeView !== 'chat')
  document.querySelector('#visual-pro-page')!.classList.toggle('is-hidden', activeView !== 'visual-pro')
  document.querySelector('#privacy-page')!.classList.toggle('is-hidden', activeView !== 'privacy')
  document.querySelector('#dev-ai-page')!.classList.toggle('is-hidden', activeView !== 'dev-ai')
  document.querySelector('#admin-page')!.classList.toggle('is-hidden', activeView !== 'admin')
  document.querySelector<HTMLButtonElement>('#add-schedule')!.classList.toggle('is-hidden', !(isAvailableView && isAdmin))
  document.querySelector('#breadcrumb-current')!.textContent = ({
    available: 'Escalas livres',
    mine: 'Minhas escalas',
    completed: 'Escalas concluídas',
    transit: 'Horários Transcol',
    announcements: 'Atualizações',
    chat: 'Conversas privadas',
    'visual-pro': 'Visual Pro',
    privacy: 'Privacidade e Contato',
    'dev-ai': 'Estúdio IA (Dev)',
    admin: 'Painel administrativo',
  })[activeView]
  document.querySelectorAll<HTMLButtonElement>('.nav-link').forEach((button) => {
    button.classList.toggle('active', button.dataset.view === activeView)
  })
  if (activeView === 'visual-pro') {
    visualPro.renderPage()
    return
  }
  if (activeView === 'privacy') {
    privacySupport.renderPage()
    return
  }
  if (activeView === 'dev-ai') {
    if (!isDeveloper) {
      activeView = 'available'
      render()
      return
    }
    devAiStudio.renderPage()
    return
  }
  if (activeView === 'completed') {
    renderCompletedTripsView()
    return
  }
  if (activeView === 'chat') {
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
    document.querySelector<HTMLElement>('#admin-schedules-panel')!.classList.toggle('is-hidden', activeAdminPanel !== 'schedules')
    document.querySelector<HTMLElement>('#admin-conversations-panel')!.classList.toggle('is-hidden', activeAdminPanel !== 'conversations')
    document.querySelector<HTMLButtonElement>('#admin-schedules-tab')!.classList.toggle('active', activeAdminPanel === 'schedules')
    document.querySelector<HTMLButtonElement>('#admin-conversations-tab')!.classList.toggle('active', activeAdminPanel === 'conversations')
    document.querySelector<HTMLButtonElement>('#admin-schedules-tab')!.setAttribute('aria-selected', String(activeAdminPanel === 'schedules'))
    document.querySelector<HTMLButtonElement>('#admin-conversations-tab')!.setAttribute('aria-selected', String(activeAdminPanel === 'conversations'))
    renderAdminSchedules()
    renderDirectContacts('#admin-contacts')
    renderChatMessages()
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
      const firstUnrecordedIndex = !isAvailableView
        ? schedule.journeys.findIndex((_, index) => !schedule.checkIns[String(index)])
        : -1
      const journeyItemsHtml = schedule.journeys.map((journey, index) => {
        if (isAvailableView) {
          return `<div class="journey-item"><time>${escapeHtml(journey.time)}</time><span>${escapeHtml(journey.note)}</span></div>`
        }
        const checkIn = schedule.checkIns[String(index)]
        const canCheckIn = index === firstUnrecordedIndex
        return `
          <div class="journey-item journey-item-checklist ${checkIn ? 'is-recorded' : ''}">
            <time>${escapeHtml(journey.time)}</time>
            <div class="journey-stage-body">
              <div class="journey-stage-row">
                <span>${escapeHtml(journey.note)}</span>
                ${checkIn
                  ? `<div class="journey-checkin-actions">
                      <span class="checkin-badge ${escapeHtml(checkIn.status)}">Saiu ${escapeHtml(checkIn.actualTime)} · ${escapeHtml(formatPunctualityLabel(checkIn.status, checkIn.diffMinutes))}</span>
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
        <article class="schedule-card">
          <div class="date-block" title="${escapeHtml(formatDate(schedule.date))}"><span>${escapeHtml(formatDatePart(schedule.date, { day: '2-digit' }))}</span><strong>${escapeHtml(formatDatePart(schedule.date, { month: 'short' }))}</strong></div>
          <div class="schedule-main">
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
              ? `<span class="open-badge"><span></span> LIVRE</span><button class="choose-button" data-choose="${escapeHtml(schedule.id)}" type="button">Escolher escala <span aria-hidden="true">→</span></button>`
              : `<span class="assigned-badge"><span>✓</span> COM VOCÊ</span><button class="release-button" data-release="${escapeHtml(schedule.id)}" type="button">Liberar escala</button>`}
          </div>
        </article>`
    }).join('')
  }
}

document.querySelectorAll<HTMLButtonElement>('.nav-link').forEach((button) => {
  button.addEventListener('click', () => {
    setMobileMenuOpen(false)
    const nextView = button.dataset.view as 'available' | 'mine' | 'completed' | 'transit' | 'announcements' | 'chat' | 'visual-pro' | 'privacy' | 'dev-ai' | 'admin'
    if (nextView === 'admin' && !isAdmin) return
    if (nextView === 'dev-ai' && !isDeveloper) return
    if (nextView === activeView) return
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

function normalizeTimeForInput(raw: string): string {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return ''
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return ''
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function applyDraftToScheduleForm(draft: DevAiScheduleDraft) {
  const form = document.querySelector<HTMLFormElement>('#schedule-form')!
  const setField = (name: string, value: string) => {
    const field = form.elements.namedItem(name)
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      field.value = value
    }
  }
  if (draft.route) setField('route', draft.route.slice(0, 100))
  if (draft.company) setField('company', draft.company.slice(0, 60))
  if (draft.notes) setField('notes', draft.notes.slice(0, 300))

  const dateField = form.elements.namedItem('date')
  if (dateField instanceof HTMLInputElement && !dateField.value) {
    const now = new Date()
    const y = now.getFullYear()
    const m = String(now.getMonth() + 1).padStart(2, '0')
    const d = String(now.getDate()).padStart(2, '0')
    dateField.value = `${y}-${m}-${d}`
  }

  if (draft.journeys.length > 0) {
    journeyFields.replaceChildren()
    draft.journeys.forEach((journey) => {
      addJourneyRow(normalizeTimeForInput(journey.departure), journey.place.slice(0, 100))
    })
  }
}

function openScheduleDialogWithDraft(draft: DevAiScheduleDraft) {
  if (!isDeveloper) return
  openScheduleDialog()
  applyDraftToScheduleForm(draft)
  showToast('Escala preenchida pela IA. Confira os campos e publique.')
}

function openScheduleDialog(schedule?: Schedule) {
  if (!isAdmin) {
    showToast('Somente administradores podem criar ou editar escalas.')
    return
  }

  const form = document.querySelector<HTMLFormElement>('#schedule-form')!
  form.reset()
  setPrefixPickerOpen(false)
  activePrefixCompany = 'all'
  journeyFields.replaceChildren()
  editingScheduleId = schedule?.id ?? null
  document.querySelector<HTMLElement>('#dev-schedule-ai-box')?.classList.toggle('is-hidden', !isDeveloper || Boolean(schedule))
  if (schedule) {
    const values = [
      ['route', schedule.route],
      ['company', schedule.company],
      ['date', schedule.date],
      ['prefix', schedule.prefix],
      ['notes', schedule.notes],
    ] as const
    for (const [name, value] of values) {
      const field = form.elements.namedItem(name)
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.value = value
    }
    schedule.journeys.forEach((journey) => addJourneyRow(journey.time, journey.note))
  } else {
    addJourneyRow()
  }
  document.querySelector<HTMLElement>('#schedule-dialog-kicker')!.textContent = schedule ? 'GERENCIAR ESCALA' : 'NOVA OPORTUNIDADE'
  document.querySelector<HTMLElement>('#schedule-dialog-title')!.textContent = schedule ? 'Editar escala' : 'Adicionar escala livre'
  document.querySelector<HTMLElement>('#schedule-dialog-description')!.textContent = schedule
    ? 'Atualize os dados da escala; a atribuição atual será preservada.'
    : 'Preencha os dados da viagem para que outro motorista possa escolhê-la.'
  document.querySelector<HTMLButtonElement>('#schedule-submit-button')!.innerHTML = schedule
    ? 'Salvar alterações <span aria-hidden="true">→</span>'
    : 'Publicar escala <span aria-hidden="true">→</span>'
  dialog.showModal()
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
})
document.addEventListener('click', (event) => {
  if (event.target instanceof Element && !event.target.closest('.prefix-picker')) {
    setPrefixPickerOpen(false)
  }
})

document.querySelector<HTMLButtonElement>('#add-schedule')!.addEventListener('click', () => {
  if (isAdmin) openScheduleDialog()
})
document.querySelector<HTMLButtonElement>('#dev-schedule-ai-fill')?.addEventListener('click', () => {
  if (!isDeveloper) return
  const inputEl = document.querySelector<HTMLInputElement>('#dev-schedule-ai-input')
  const buttonEl = document.querySelector<HTMLButtonElement>('#dev-schedule-ai-fill')
  const text = inputEl?.value.trim() ?? ''
  if (text.length < 5) {
    showToast('Descreva linha e horários com pelo menos 5 caracteres.')
    return
  }
  if (buttonEl) {
    buttonEl.disabled = true
    buttonEl.textContent = 'Preenchendo...'
  }
  void generateScheduleDraftWithDevAi(text)
    .then(({ draft }) => {
      applyDraftToScheduleForm(draft)
      showToast('Campos preenchidos pelo Firebase AI Logic.')
    })
    .catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : 'Não foi possível preencher com IA.')
    })
    .finally(() => {
      if (buttonEl) {
        buttonEl.disabled = false
        buttonEl.textContent = 'Preencher com IA'
      }
    })
})
document.querySelector<HTMLButtonElement>('#close-dialog')!.addEventListener('click', () => dialog.close())
document.querySelector<HTMLButtonElement>('#cancel-dialog')!.addEventListener('click', () => dialog.close())
dialog.addEventListener('close', () => {
  editingScheduleId = null
  setPrefixPickerOpen(false)
})
document.querySelector<HTMLButtonElement>('#add-journey')!.addEventListener('click', () => addJourneyRow())
journeyFields.addEventListener('click', (event) => {
  const removeButton = (event.target as HTMLElement).closest<HTMLButtonElement>('.remove-journey')
  if (!removeButton || removeButton.disabled) return
  removeButton.closest('.journey-form-row')?.remove()
  updateJourneyRowLabels()
})
scheduleList.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  const openButton = target.closest<HTMLButtonElement>('[data-open-dialog]')
  if (openButton) {
    openScheduleDialog()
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

function openReportDialog(schedule: Schedule) {
  activeReportScheduleId = schedule.id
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

  document.querySelector<HTMLDivElement>('#report-dialog-stages')!.innerHTML = entries.map(({ journey, checkIn }, index) => `
    <div class="report-stage-item">
      <div class="report-stage-main">
        <span class="journey-step">${String(index + 1).padStart(2, '0')}</span>
        <div>
          <strong>${escapeHtml(journey.time)} · ${escapeHtml(journey.note)}</strong>
          ${checkIn?.justification ? `<p class="admin-journey-justification">Justificativa: ${escapeHtml(checkIn.justification)}</p>` : ''}
        </div>
      </div>
      ${checkIn
        ? `<span class="checkin-badge ${escapeHtml(checkIn.status)}">Saiu ${escapeHtml(checkIn.actualTime)} · ${escapeHtml(formatPunctualityLabel(checkIn.status, checkIn.diffMinutes))}</span>`
        : '<span class="checkin-badge pending">Não registrado</span>'}
    </div>
  `).join('')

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
          const when = report.completedAt
            ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(report.completedAt))
            : 'Registrado'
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

  const nextReports = [
    ...schedule.completedReports,
    {
      id: crypto.randomUUID(),
      completedAt: new Date().toISOString(),
      driverName: currentProfile.displayName,
      checkIns: schedule.checkIns,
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
  finalizeButton.disabled = true
  void (async () => {
    const completedAtIso = new Date().toISOString()
    try {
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
  const existing = schedule.checkIns[String(index)]
  document.querySelector<HTMLElement>('#checkin-dialog-title')!.textContent = journey.note
  document.querySelector<HTMLElement>('#checkin-dialog-subtitle')!.textContent = schedule.route
  document.querySelector<HTMLElement>('#checkin-scheduled-time')!.textContent = journey.time
  const actualInput = document.querySelector<HTMLInputElement>('#checkin-actual-time')!
  const justificationInput = document.querySelector<HTMLTextAreaElement>('#checkin-justification')!
  const removeButton = document.querySelector<HTMLButtonElement>('#checkin-remove-button')!
  actualInput.value = existing?.actualTime ?? currentLocalTimeInput()
  justificationInput.value = existing?.justification ?? ''
  removeButton.classList.toggle('is-hidden', !existing)
  updateCheckInPreview()
  checkInDialog.showModal()
}

document.querySelector<HTMLInputElement>('#checkin-actual-time')!.addEventListener('input', updateCheckInPreview)
document.querySelector<HTMLButtonElement>('#close-checkin-dialog')!.addEventListener('click', () => checkInDialog.close())
document.querySelector<HTMLButtonElement>('#cancel-checkin-dialog')!.addEventListener('click', () => checkInDialog.close())
checkInDialog.addEventListener('close', () => {
  activeCheckInTarget = null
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
  const schedule = schedules.find((item) => item.id === activeCheckInTarget!.scheduleId)
  const journey = schedule?.journeys[activeCheckInTarget.index]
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
  submitButton.disabled = true
  const nextCheckIns: Record<string, JourneyCheckIn> = {
    ...schedule.checkIns,
    [String(activeCheckInTarget.index)]: {
      actualTime,
      status,
      diffMinutes,
      justification,
      recordedAt: new Date().toISOString(),
    },
  }
  void updateDoc(doc(firestore, 'schedules', schedule.id), { checkIns: nextCheckIns }).then(() => {
    checkInDialog.close()
    showToast(`Ponto registrado: ${formatPunctualityLabel(status, diffMinutes)}.`)
  }).catch((error: unknown) => {
    console.error('Não foi possível registrar o ponto.', error)
    showToast(`Não foi possível registrar o ponto: ${firebaseErrorMessage(error)}`)
  }).finally(() => {
    submitButton.disabled = false
  })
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
  const scheduleData = {
    route,
    company: String(data.get('company') ?? '').trim(),
    date: String(data.get('date') ?? ''),
    time: journeys[0].time,
    prefix: String(data.get('prefix') ?? '').trim(),
    notes: String(data.get('notes') ?? '').trim(),
    journeys,
  }
  const scheduleId = editingScheduleId
  const saveOperation = scheduleId
    ? updateDoc(doc(firestore, 'schedules', scheduleId), scheduleData)
    : addDoc(collection(firestore, 'schedules'), {
      ...scheduleData,
      createdBy: currentUser.uid,
      createdAt: serverTimestamp(),
      assignedUid: null,
      assignedName: null,
      status: 'open',
    })
  void saveOperation.then(() => {
    form.reset()
    journeyFields.replaceChildren()
    addJourneyRow()
    editingScheduleId = null
    dialog.close()
    activeView = scheduleId ? 'admin' : 'available'
    if (scheduleId) activeAdminPanel = 'schedules'
    render()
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
  void signInWithPopup(firebaseAuth, new GoogleAuthProvider()).catch((error: unknown) => {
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
  const contact = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-chat-uid]')
  if (!contact || isAdmin || !contact.dataset.chatUid) return
  void openConversation(contact.dataset.chatUid)
})

document.querySelector<HTMLDivElement>('#admin-contacts')!.addEventListener('click', (event) => {
  const contact = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-chat-uid]')
  if (!contact || !isAdmin || !contact.dataset.chatUid) return
  void openConversation(contact.dataset.chatUid)
})

document.querySelector<HTMLButtonElement>('#admin-schedules-tab')!.addEventListener('click', () => {
  activeAdminPanel = 'schedules'
  render()
})
document.querySelector<HTMLButtonElement>('#admin-conversations-tab')!.addEventListener('click', () => {
  activeAdminPanel = 'conversations'
  render()
})
document.querySelector<HTMLButtonElement>('#admin-filter-in-use')!.addEventListener('click', () => {
  activeAdminScheduleTab = 'in-use'
  renderAdminSchedules()
})
document.querySelector<HTMLButtonElement>('#admin-filter-free')!.addEventListener('click', () => {
  activeAdminScheduleTab = 'free'
  renderAdminSchedules()
})
document.querySelector<HTMLButtonElement>('#admin-filter-completed')!.addEventListener('click', () => {
  activeAdminScheduleTab = 'completed'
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
  if (!isAdmin) return
  const deleteTripButton = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-delete-completed-trip]')
  if (deleteTripButton?.dataset.deleteCompletedTrip) {
    deleteCompletedTripRecord(deleteTripButton.dataset.deleteCompletedTrip)
  }
})

document.querySelector<HTMLDivElement>('#admin-schedule-list')!.addEventListener('click', (event) => {
  if (!isAdmin) return
  const target = event.target as HTMLElement
  const deleteTripButton = target.closest<HTMLButtonElement>('[data-delete-completed-trip]')
  if (deleteTripButton?.dataset.deleteCompletedTrip) {
    deleteCompletedTripRecord(deleteTripButton.dataset.deleteCompletedTrip)
    return
  }
  const editButton = target.closest<HTMLButtonElement>('[data-edit-schedule]')
  if (editButton) {
    const schedule = schedules.find((item) => item.id === editButton.dataset.editSchedule)
    if (schedule) openScheduleDialog(schedule)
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
  if (!currentUser || !currentProfile || isAdmin || !selectedChatUid) return
  const form = event.currentTarget as HTMLFormElement
  const input = form.querySelector<HTMLTextAreaElement>('textarea')!
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
  const message = input.value
  if (!message.trim()) return
  button.disabled = true
  void sendMessage(selectedChatUid, message).then(() => {
    input.value = ''
  }).catch((error: unknown) => {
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
  void sendMessage(selectedChatUid, message).then(() => {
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
  setupUser = null
  activeView = 'available'
  teamProfiles = []
  conversations = new Map()
  directoryReady = false
  conversationsReady = false
  activeAdminPanel = 'schedules'
  activeAdminScheduleTab = 'in-use'
  selectedChatUid = null
  chatMessages = []
  announcements.stop()
  privacySupport.stop()
  devAiStudio.stop()
  document.querySelector<HTMLButtonElement>('#dev-ai-nav')!.classList.add('is-hidden')
  void visualPro.syncSession(null, false)
  document.querySelector<HTMLTextAreaElement>('#driver-chat-input')!.disabled = true
  document.querySelector<HTMLButtonElement>('#driver-chat-form button[type="submit"]')!.disabled = true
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
