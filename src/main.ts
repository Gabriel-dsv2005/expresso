import './style.css'
import { initializeAnnouncements } from './announcements'
import { createAppTemplate } from './app-template'
import type { ChatMessage, ConversationSummary, Journey, Schedule, UserProfile } from './app-types'
import { enableEnterToSend } from './chat-input'
import { formatDate, formatDatePart } from './date-format'
import { firebaseErrorMessage } from './firebase-errors'
import { getProfile, getSchedule } from './firestore-mappers'
import { escapeHtml } from './html'
import { initializeThemeToggle } from './theme'
import { startUpdatePrompt } from './update-prompt'
import { initializeTransitSearch } from './transit-search'
import { prefixCompanies, prefixEntries, type PrefixEntry } from './prefix-directory'
import { normalizeSearch } from './search'
import { DEVELOPER_UID } from './roles'
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth'
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { firebaseAuth, firestore } from './firebase'

const schedulesKey = 'expresso-horizonte-escalas'
const accountsKey = 'expresso-horizonte-contas'
const app = document.querySelector<HTMLDivElement>('#app')

if (!app) throw new Error('Elemento principal da aplicação não encontrado.')

startUpdatePrompt()

let currentUser: User | null = null
let currentProfile: UserProfile | null = null
let isAdmin = false
let isDeveloper = false
let toastTimer: number | undefined
let schedules: Schedule[] = []
let activeView: 'available' | 'mine' | 'transit' | 'announcements' | 'chat' | 'admin' = 'available'
let activeAdminPanel: 'schedules' | 'conversations' = 'schedules'
let authMode: 'login' | 'signup' = 'login'
let setupUser: User | null = null
let registrationInProgress = false
let handledAuthUid: string | null = null
let authRevision = 0
let sessionReady = false
let selectedChatUid: string | null = null
let editingScheduleId: string | null = null
let chatMessages: ChatMessage[] = []
let legacyChatMessages: ChatMessage[] = []
let teamProfiles: UserProfile[] = []
let conversations = new Map<string, ConversationSummary>()
let directoryReady = false
let conversationsReady = false
let unsubscribeSchedules: (() => void) | null = null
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
const toast = document.querySelector<HTMLDivElement>('#toast')!
const searchInput = document.querySelector<HTMLInputElement>('#schedule-search')!
const journeyFields = document.querySelector<HTMLDivElement>('#journey-fields')!
const prefixInput = document.querySelector<HTMLInputElement>('#prefix-input')!
const prefixOptions = document.querySelector<HTMLDivElement>('#prefix-options')!
const prefixToggle = document.querySelector<HTMLButtonElement>('#prefix-toggle')!
const menuToggle = document.querySelector<HTMLButtonElement>('#menu-toggle')!
const sidebarBackdrop = document.querySelector<HTMLButtonElement>('#sidebar-backdrop')!
initializeThemeToggle()
const announcements = initializeAnnouncements(showToast)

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
      label: company === 'GERAL' ? 'Geral' : company,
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
      <strong>${escapeHtml(prefix.prefix)}</strong><span>${escapeHtml(prefix.company === 'GERAL' ? 'Prefixos gerais' : prefix.company)}</span>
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
  document.querySelector<HTMLInputElement>('#schedule-company')!.value = entry.company === 'GERAL' ? '' : entry.company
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
  unsubscribeMessages?.()
  unsubscribeLegacyMessages?.()
  unsubscribeDirectory?.()
  unsubscribeConversations?.()
  unsubscribeSchedules = null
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

function renderAdminSchedules() {
  const list = document.querySelector<HTMLDivElement>('#admin-schedule-list')
  if (!list) return
  const orderedSchedules = [...schedules].sort((left, right) =>
    left.date.localeCompare(right.date) || left.time.localeCompare(right.time) || left.route.localeCompare(right.route, 'pt-BR'),
  )
  if (orderedSchedules.length === 0) {
    list.innerHTML = '<div class="empty-state"><span class="empty-icon">↗</span><h3>Nenhuma escala cadastrada</h3><p>As escalas da equipe aparecerão aqui para gerenciamento.</p></div>'
    return
  }
  list.innerHTML = orderedSchedules.map((schedule) => `
    <article class="admin-schedule-card">
      <div class="admin-schedule-info">
        <span class="section-kicker">${escapeHtml(schedule.date ? formatDate(schedule.date) : 'Sem data')} · ${escapeHtml(schedule.company || 'Expresso Horizonte')}</span>
        <h3>${escapeHtml(schedule.route)}</h3>
        <p>${schedule.prefix ? `Carro ${escapeHtml(schedule.prefix)} · ` : ''}${schedule.journeys.length} ${schedule.journeys.length === 1 ? 'etapa' : 'etapas'}</p>
        <span class="admin-assignment ${schedule.assignedUid ? 'assigned' : ''}">${schedule.assignedUid ? `Escolhida por ${escapeHtml(schedule.assignedName || 'membro da equipe')}` : 'Escala livre'}</span>
      </div>
      <div class="admin-schedule-actions">
        <button type="button" class="secondary-button" data-edit-schedule="${escapeHtml(schedule.id)}">Editar</button>
        <button type="button" class="admin-delete-button" data-delete-schedule="${escapeHtml(schedule.id)}">Excluir</button>
      </div>
    </article>
  `).join('')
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
    isDeveloper = user.uid === DEVELOPER_UID
    isAdmin = isDeveloper || adminDocument.exists()
    sessionReady = true
    schedules = []
    selectedChatUid = null
    activeAdminPanel = 'schedules'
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
    document.querySelector<HTMLButtonElement>('#admin-nav')!.classList.toggle('is-hidden', !isAdmin)
    activeView = 'available'
    clearCloudListeners()
    listenSchedules()
    listenTeamDirectory()
    listenConversations()
    announcements.start(isDeveloper)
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

  const available = schedules.filter((schedule) => !schedule.assignedUid)
  const mine = schedules.filter((schedule) => schedule.assignedUid === currentUser!.uid)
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
  document.querySelector('#available-stat')!.textContent = String(available.length).padStart(2, '0')
  document.querySelector('#mine-stat')!.textContent = String(mine.length).padStart(2, '0')
  document.querySelector('#result-count')!.textContent = `${visibleSchedules.length} ${visibleSchedules.length === 1 ? 'escala' : 'escalas'}`

  const isTransitView = activeView === 'transit'
  const isAvailableView = activeView === 'available'
  const isScheduleView = activeView === 'available' || activeView === 'mine'
  document.querySelector('#schedule-page')!.classList.toggle('is-hidden', !isScheduleView)
  document.querySelector('#transit-page')!.classList.toggle('is-hidden', !isTransitView)
  document.querySelector('#announcements-page')!.classList.toggle('is-hidden', activeView !== 'announcements')
  document.querySelector('#chat-page')!.classList.toggle('is-hidden', activeView !== 'chat')
  document.querySelector('#admin-page')!.classList.toggle('is-hidden', activeView !== 'admin')
  document.querySelector<HTMLButtonElement>('#add-schedule')!.classList.toggle('is-hidden', !(isAvailableView && isAdmin))
  document.querySelector('#breadcrumb-current')!.textContent = ({
    available: 'Escalas livres',
    mine: 'Minhas escalas',
    transit: 'Horários Transcol',
    announcements: 'Atualizações',
    chat: 'Conversas privadas',
    admin: 'Painel administrativo',
  })[activeView]
  document.querySelectorAll<HTMLButtonElement>('.nav-link').forEach((button) => {
    button.classList.toggle('active', button.dataset.view === activeView)
  })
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
    document.querySelector<HTMLElement>('#admin-schedule-count')!.textContent = `${schedules.length} ${schedules.length === 1 ? 'escala' : 'escalas'}`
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
    scheduleList.innerHTML = visibleSchedules.map((schedule) => `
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
          <div class="journey-list">
            ${schedule.journeys.map((journey) => `<div class="journey-item"><time>${escapeHtml(journey.time)}</time><span>${escapeHtml(journey.note)}</span></div>`).join('')}
          </div>
        </div>
        <div class="card-action">
          ${isAvailableView
            ? `<span class="open-badge"><span></span> LIVRE</span><button class="choose-button" data-choose="${escapeHtml(schedule.id)}" type="button">Escolher escala <span aria-hidden="true">→</span></button>`
            : `<span class="assigned-badge"><span>✓</span> COM VOCÊ</span><button class="release-button" data-release="${escapeHtml(schedule.id)}" type="button">Liberar escala</button>`}
        </div>
      </article>
    `).join('')
  }
}

document.querySelectorAll<HTMLButtonElement>('.nav-link').forEach((button) => {
  button.addEventListener('click', () => {
    setMobileMenuOpen(false)
    const nextView = button.dataset.view as 'available' | 'mine' | 'transit' | 'announcements' | 'chat' | 'admin'
    if (nextView === 'admin' && !isAdmin) return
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
    if (!schedule || schedule.assignedUid || !currentUser || !currentProfile) return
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

  const releaseButton = target.closest<HTMLButtonElement>('[data-release]')
  if (releaseButton) {
    const schedule = schedules.find((item) => item.id === releaseButton.dataset.release)
    if (!schedule || schedule.assignedUid !== currentUser?.uid) return
    void updateDoc(doc(firestore, 'schedules', schedule.id), {
      assignedUid: null,
      assignedName: null,
    }).then(() => showToast('Escala liberada para a equipe.')).catch((error: unknown) => {
      console.error('Não foi possível liberar a escala.', error)
      showToast(`Não foi possível liberar a escala: ${firebaseErrorMessage(error)}`)
    })
  }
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

document.querySelector<HTMLDivElement>('#admin-schedule-list')!.addEventListener('click', (event) => {
  if (!isAdmin) return
  const target = event.target as HTMLElement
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
  setupUser = null
  activeView = 'available'
  teamProfiles = []
  conversations = new Map()
  directoryReady = false
  conversationsReady = false
  activeAdminPanel = 'schedules'
  selectedChatUid = null
  chatMessages = []
  announcements.stop()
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
