import {
  MIME_GOOGLE_DOC,
  MIME_GOOGLE_SHEET,
  DriveQuotaInsufficientError,
  WorkspaceAuthError,
  appendRowsToSheet,
  appendToOperationalDoc,
  confirmWorkspaceAction,
  connectGoogleWorkspace,
  createControlSpreadsheet,
  createOperationalDoc,
  createSharedFolderInOwnDrive,
  deletePersonalDriveFile,
  formatBytes,
  getDocContent,
  getDriveStorageInfo,
  getSheetValues,
  getSpreadsheetMetadata,
  hasGoogleWorkspaceToken,
  listWorkspaceFiles,
  onWorkspaceTokenChange,
  uploadProofToPersonalDrive,
  type DriveStorageInfo,
  type SpreadsheetMetadata,
  type WorkspaceFileItem,
} from './google-workspace'
import type {
  CompletedTrip,
  PhotoHostingMode,
  Schedule,
  SharedDriveConfig,
  TripProof,
  UserProfile,
} from './app-types'
import { formatDate } from './date-format'
import { uploadProofToSharedDrive as bridgeUploadProof } from './drive-upload'
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  firestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type User,
} from './firebase'
import { firebaseErrorMessage } from './firebase-errors'
import { getSharedDriveConfig, getTripProof } from './firestore-mappers'
import { escapeHtml } from './html'
import {
  getNotificationPermission,
  isNotificationsEnabled,
  requestSystemNotificationPermission,
  setNotificationsEnabled,
} from './notifications'

export interface WorkspaceDataContext {
  getSchedules: () => Schedule[]
  getCompletedTrips: () => CompletedTrip[]
}

export type ProofHostingPreference = 'auto' | 'own-drive' | 'shared-drive'

export interface UploadProofInput {
  file: File
  route?: string
  prefix?: string
  caption?: string
  scheduleId?: string
  groupId?: string
  preferredMode?: ProofHostingPreference
}

export interface UploadedProofResult {
  proofId: string
  imageUrl: string
  fileId: string
  hostingMode: PhotoHostingMode
  hostOwnerName: string
}

const LOCAL_PROOFS_KEY = 'expresso-horizonte-local-proofs-v1'
const LOCAL_SHARED_CONFIG_KEY = 'expresso-horizonte-shared-drive-config-v1'
const SHARED_CONFIG_DOC_ID = 'sharedDrive'

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

export function initializeWorkspace(
  showToast: (message: string) => void,
  context: WorkspaceDataContext,
) {
  let currentUser: User | null = null
  let currentProfile: UserProfile | null = null
  let isAdmin = false
  let isDeveloper = false
  let proofFilter: 'all' | 'mine' | 'own-drive' | 'shared-drive' = 'all'

  let sharedConfig: SharedDriveConfig = loadLocalSharedConfig()
  let cloudProofs: TripProof[] = []
  let localProofs: TripProof[] = loadLocalProofs()
  let proofsRulesPending = false
  let sharedConfigRulesPending = false

  let storageInfo: DriveStorageInfo | null = null
  let storageLoading = false
  let storageError = ''

  let docFiles: WorkspaceFileItem[] = []
  let docsLoading = false
  let docsError = ''
  let activeDoc: { documentId: string; title: string; text: string; webViewLink: string } | null = null

  let sheetFiles: WorkspaceFileItem[] = []
  let sheetsLoading = false
  let sheetsError = ''
  let activeSpreadsheet: SpreadsheetMetadata | null = null
  let activeSheetTab = ''
  let activeSheetRows: string[][] = []
  let sheetValuesLoading = false

  let unsubProofs: (() => void) | null = null
  let unsubConfig: (() => void) | null = null
  let unsubToken: (() => void) | null = null

  function isPermissionDenied(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false
    const code = 'code' in error && typeof error.code === 'string' ? error.code : ''
    const message = 'message' in error && typeof error.message === 'string' ? error.message : ''
    return code === 'permission-denied' ||
      code === 'firestore/permission-denied' ||
      message.toLowerCase().includes('missing or insufficient permissions')
  }

  function loadLocalProofs(): TripProof[] {
    try {
      const raw = localStorage.getItem(LOCAL_PROOFS_KEY)
      if (!raw) return []
      const parsed: unknown = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      return parsed
        .filter((item): item is TripProof => Boolean(item) && typeof item === 'object' && typeof (item as TripProof).id === 'string')
        .map((item) => ({ ...item, createdAt: null, storageSource: 'local' as const }))
    } catch {
      return []
    }
  }

  function saveLocalProofs(items: TripProof[]) {
    localProofs = items.slice(0, 120)
    try {
      localStorage.setItem(LOCAL_PROOFS_KEY, JSON.stringify(localProofs))
    } catch {
      // Ignore storage quota errors
    }
  }

  function loadLocalSharedConfig(): SharedDriveConfig {
    try {
      const raw = localStorage.getItem(LOCAL_SHARED_CONFIG_KEY)
      if (!raw) {
        return {
          enabled: Boolean(import.meta.env.VITE_GOOGLE_APPS_SCRIPT_URL),
          appsScriptUrl: (import.meta.env.VITE_GOOGLE_APPS_SCRIPT_URL || '').trim(),
          sharedFolderId: '',
          sharedFolderUrl: '',
          ownerName: 'Gabriel (Administração)',
        }
      }
      const parsed = JSON.parse(raw) as Partial<SharedDriveConfig>
      return {
        enabled: parsed.enabled !== false,
        appsScriptUrl: typeof parsed.appsScriptUrl === 'string' ? parsed.appsScriptUrl : '',
        sharedFolderId: typeof parsed.sharedFolderId === 'string' ? parsed.sharedFolderId : '',
        sharedFolderUrl: typeof parsed.sharedFolderUrl === 'string' ? parsed.sharedFolderUrl : '',
        ownerName: typeof parsed.ownerName === 'string' && parsed.ownerName ? parsed.ownerName : 'Gabriel (Administração)',
      }
    } catch {
      return {
        enabled: Boolean(import.meta.env.VITE_GOOGLE_APPS_SCRIPT_URL),
        appsScriptUrl: (import.meta.env.VITE_GOOGLE_APPS_SCRIPT_URL || '').trim(),
        sharedFolderId: '',
        sharedFolderUrl: '',
        ownerName: 'Gabriel (Administração)',
      }
    }
  }

  function saveLocalSharedConfig(config: SharedDriveConfig) {
    try {
      localStorage.setItem(LOCAL_SHARED_CONFIG_KEY, JSON.stringify(config))
    } catch {
      // Ignore storage errors
    }
  }

  function getEffectiveAppsScriptUrl(): string {
    return (sharedConfig.appsScriptUrl || import.meta.env.VITE_GOOGLE_APPS_SCRIPT_URL || '').trim()
  }

  function getAllProofs(): TripProof[] {
    const byId = new Map<string, TripProof>()
    for (const p of localProofs) byId.set(p.id, { ...p, storageSource: 'local' })
    for (const p of cloudProofs) byId.set(p.id, { ...p, storageSource: 'cloud' })
    return [...byId.values()].sort((a, b) => {
      const aMs = a.createdAt ? a.createdAt.toMillis() : (a.createdAtIso ? Date.parse(a.createdAtIso) || 0 : 0)
      const bMs = b.createdAt ? b.createdAt.toMillis() : (b.createdAtIso ? Date.parse(b.createdAtIso) || 0 : 0)
      return bMs - aMs
    })
  }

  function listenWorkspaceData() {
    unsubProofs?.()
    unsubConfig?.()
    proofsRulesPending = false
    sharedConfigRulesPending = false

    const proofsQuery = query(collection(firestore, 'tripProofs'), orderBy('createdAt', 'desc'), limit(100))
    unsubProofs = onSnapshot(proofsQuery, (snapshot) => {
      proofsRulesPending = false
      cloudProofs = snapshot.docs.map(getTripProof)
      renderPage()
    }, (error) => {
      if (isPermissionDenied(error)) {
        proofsRulesPending = true
        unsubProofs?.()
        unsubProofs = null
        renderPage()
        return
      }
      console.error('Erro ao carregar comprovantes:', error)
    })

    unsubConfig = onSnapshot(collection(firestore, 'workspaceConfig'), (snapshot) => {
      sharedConfigRulesPending = false
      const configDoc = snapshot.docs.find((d) => d.id === SHARED_CONFIG_DOC_ID)
      if (configDoc) {
        sharedConfig = getSharedDriveConfig(configDoc.data())
        saveLocalSharedConfig(sharedConfig)
      }
      renderPage()
    }, (error) => {
      if (isPermissionDenied(error)) {
        sharedConfigRulesPending = true
        unsubConfig?.()
        unsubConfig = null
        renderPage()
        return
      }
      console.error('Erro ao carregar configuração de Drive compartilhado:', error)
    })
  }

  async function refreshDriveQuotaAndLists() {
    if (!hasGoogleWorkspaceToken(currentUser?.uid)) {
      storageInfo = null
      renderPage()
      return
    }
    storageLoading = true
    storageError = ''
    renderPage()
    try {
      storageInfo = await getDriveStorageInfo()
    } catch (error) {
      storageError = error instanceof Error ? error.message : 'Erro ao ler espaço do Google Drive.'
      storageInfo = null
    } finally {
      storageLoading = false
      renderPage()
    }
  }

  async function handleConnectGoogle() {
    try {
      await connectGoogleWorkspace()
      showToast('Google Workspace conectado com sucesso!')
      await refreshDriveQuotaAndLists()
    } catch (error) {
      if (!(error instanceof WorkspaceAuthError)) {
        console.error('Erro ao conectar Google Workspace:', error)
      }
      showToast(error instanceof Error ? error.message : firebaseErrorMessage(error))
    }
  }

  async function saveProofRecord(input: UploadProofInput, upload: {
    imageUrl: string
    fileId: string
    hostingMode: PhotoHostingMode
    hostOwnerName: string
  }): Promise<string> {
    if (!currentUser || !currentProfile) throw new Error('Entre na sua conta para salvar o comprovante.')
    const route = (input.route ?? '').trim().slice(0, 120)
    const prefix = (input.prefix ?? '').trim().slice(0, 24)
    const caption = (input.caption ?? '').trim().slice(0, 300)
    const scheduleId = (input.scheduleId ?? '').trim().slice(0, 128)
    const groupId = (input.groupId ?? '').trim().slice(0, 128)

    if (!proofsRulesPending) {
      try {
        const ref = await addDoc(collection(firestore, 'tripProofs'), {
          driverUid: currentUser.uid,
          driverName: currentProfile.displayName,
          route,
          prefix,
          caption,
          imageUrl: upload.imageUrl,
          driveFileId: upload.fileId,
          hostingMode: upload.hostingMode,
          hostOwnerName: upload.hostOwnerName,
          scheduleId,
          groupId,
          createdAt: serverTimestamp(),
        })
        return ref.id
      } catch (error) {
        if (!isPermissionDenied(error)) throw error
        proofsRulesPending = true
      }
    }

    const id = `local-proof-${crypto.randomUUID().slice(0, 12)}`
    const localRecord: TripProof = {
      id,
      driverUid: currentUser.uid,
      driverName: currentProfile.displayName,
      route,
      prefix,
      caption,
      imageUrl: upload.imageUrl,
      driveFileId: upload.fileId,
      hostingMode: upload.hostingMode,
      hostOwnerName: upload.hostOwnerName,
      scheduleId,
      groupId,
      createdAt: null,
      createdAtIso: new Date().toISOString(),
      storageSource: 'local',
    }
    saveLocalProofs([localRecord, ...localProofs])
    renderPage()
    return id
  }

  async function uploadTripProofPhoto(input: UploadProofInput): Promise<UploadedProofResult | null> {
    if (!currentUser || !currentProfile) {
      throw new Error('Entre na sua conta antes de enviar fotos.')
    }
    const { file } = input
    if (file.size === 0 || file.size > 6 * 1024 * 1024) {
      throw new Error('Selecione uma imagem de até 6 MB.')
    }
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      throw new Error('Envie uma imagem JPG, PNG, WebP ou GIF.')
    }

    const preferred = input.preferredMode ?? 'auto'
    const ownConnected = hasGoogleWorkspaceToken(currentUser.uid)
    const scriptUrl = getEffectiveAppsScriptUrl()
    const sharedAvailable = Boolean(scriptUrl) && sharedConfig.enabled !== false
    const ownerLabel = sharedConfig.ownerName || 'Administração'
    const route = (input.route ?? '').trim()
    const prefix = (input.prefix ?? '').trim()

    const useSharedDrive = async (reasonLabel: string): Promise<UploadedProofResult | null> => {
      if (!sharedAvailable) {
        throw new Error(
          'O Drive compartilhado da administração ainda não foi configurado. Conecte seu próprio Google Drive ou peça a um administrador para configurar o Apps Script em "Drive, Docs & Sheets".',
        )
      }
      const confirmed = await confirmWorkspaceAction({
        title: 'Hospedar comprovante no Drive compartilhado',
        description: reasonLabel,
        details: [
          `Arquivo: ${file.name} (${formatBytes(file.size)})`,
          route ? `Linha: ${route}` : 'Linha: não informada',
          prefix ? `Carro/Prefixo: ${prefix}` : 'Carro/Prefixo: não informado',
          `Destino: Google Drive compartilhado de ${ownerLabel}`,
        ],
        confirmLabel: 'Enviar para Drive compartilhado',
      })
      if (!confirmed) return null

      const idToken = await currentUser!.getIdToken()
      const result = await bridgeUploadProof(file, idToken, {
        endpointUrl: scriptUrl,
        route,
        prefix,
        targetFolderId: sharedConfig.sharedFolderId,
      })
      const proofId = await saveProofRecord(input, {
        imageUrl: result.imageUrl,
        fileId: result.fileId,
        hostingMode: 'shared-drive',
        hostOwnerName: ownerLabel,
      })
      return {
        proofId,
        imageUrl: result.imageUrl,
        fileId: result.fileId,
        hostingMode: 'shared-drive',
        hostOwnerName: ownerLabel,
      }
    }

    if (preferred === 'shared-drive') {
      return useSharedDrive(`A foto será hospedada no Google Drive compartilhado de ${ownerLabel}.`)
    }

    if (preferred === 'own-drive' && !ownConnected) {
      await handleConnectGoogle()
      if (!hasGoogleWorkspaceToken(currentUser.uid)) {
        return null
      }
    }

    if (hasGoogleWorkspaceToken(currentUser.uid)) {
      const confirmed = await confirmWorkspaceAction({
        title: 'Enviar foto para seu Google Drive',
        description: 'Esta foto será salva na pasta "Expresso Horizonte - Comprovantes" do seu Google Drive e compartilhada com link de visualização para a equipe.',
        details: [
          `Arquivo: ${file.name} (${formatBytes(file.size)})`,
          route ? `Linha: ${route}` : 'Linha: não informada',
          prefix ? `Carro/Prefixo: ${prefix}` : 'Carro/Prefixo: não informado',
          'Destino: Seu Google Drive pessoal',
        ],
        confirmLabel: 'Enviar para meu Drive',
      })
      if (!confirmed) return null

      try {
        const result = await uploadProofToPersonalDrive(file, { route, prefix })
        const proofId = await saveProofRecord(input, {
          imageUrl: result.imageUrl,
          fileId: result.fileId,
          hostingMode: 'own-drive',
          hostOwnerName: result.ownerName || currentProfile.displayName,
        })
        void refreshDriveQuotaAndLists()
        return {
          proofId,
          imageUrl: result.imageUrl,
          fileId: result.fileId,
          hostingMode: 'own-drive',
          hostOwnerName: result.ownerName || currentProfile.displayName,
        }
      } catch (error) {
        if (error instanceof DriveQuotaInsufficientError && preferred === 'auto' && sharedAvailable) {
          return useSharedDrive(
            `Seu Google Drive está sem espaço suficiente para esta foto. Deseja hospedá-la automaticamente no Drive compartilhado de ${ownerLabel}?`,
          )
        }
        throw error
      }
    }

    // preferred === 'auto' and user's personal Google Drive is not connected yet
    if (sharedAvailable) {
      return useSharedDrive(
        `Seu Google Drive não está conectado no momento. Deseja enviar a foto usando o Drive compartilhado de ${ownerLabel}?`,
      )
    }

    throw new WorkspaceAuthError(
      'Conecte seu Google Drive ou configure o Drive compartilhado na aba "Drive, Docs & Sheets" para hospedar fotos.',
    )
  }

  function openPhotoLightbox(opts: { imageUrl: string; title: string; meta: string; externalUrl?: string }) {
    const dialog = document.querySelector<HTMLDialogElement>('#photo-lightbox-dialog')
    const img = document.querySelector<HTMLImageElement>('#lightbox-image')
    const titleEl = document.querySelector<HTMLElement>('#lightbox-title')
    const metaEl = document.querySelector<HTMLElement>('#lightbox-meta')
    const linkEl = document.querySelector<HTMLAnchorElement>('#lightbox-external-link')
    if (!dialog || !img || !titleEl || !metaEl || !linkEl) return
    titleEl.textContent = opts.title || 'Comprovante da viagem'
    metaEl.textContent = opts.meta || ''
    img.src = opts.imageUrl
    linkEl.href = opts.externalUrl || opts.imageUrl
    dialog.showModal()
  }

  function buildOperationalReportText(source: 'schedules' | 'completed' | 'proofs' | 'all'): {
    defaultTitle: string
    body: string
  } {
    const allSchedules = context.getSchedules()
    const completed = context.getCompletedTrips()
    const proofs = getAllProofs()
    const nowLabel = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date())

    const sections: string[] = [
      `EXPRESSO HORIZONTE — RELATÓRIO OPERACIONAL`,
      `Gerado em: ${nowLabel} por ${currentProfile?.displayName || 'Equipe'}`,
      '',
    ]

    if (source === 'schedules' || source === 'all') {
      sections.push(`=== ESCALAS (${allSchedules.length}) ===`)
      if (allSchedules.length === 0) {
        sections.push('Nenhuma escala cadastrada no momento.')
      } else {
        for (const s of allSchedules.slice(0, 40)) {
          const status = s.assignedName ? `Em uso por ${s.assignedName}` : 'Livre'
          sections.push(
            `• ${s.date ? formatDate(s.date) : 'Sem data'} ${s.time} | ${s.route} | ${s.company || 'Expresso Horizonte'}${s.prefix ? ` (Carro ${s.prefix})` : ''} — ${status}`,
          )
        }
      }
      sections.push('')
    }

    if (source === 'completed' || source === 'all') {
      sections.push(`=== VIAGENS CONCLUÍDAS (${completed.length}) ===`)
      if (completed.length === 0) {
        sections.push('Nenhuma viagem concluída registrada.')
      } else {
        for (const trip of completed.slice(0, 40)) {
          const alerts = [
            trip.report.vehicleProblems === 'sim' ? 'Problema no carro' : '',
            trip.report.routeProblems === 'sim' ? 'Problema na linha' : '',
            trip.report.hadDelays === 'sim' ? 'Atrasos' : '',
            trip.report.safetyIssue === 'sim' ? 'Bloqueio de segurança' : '',
          ].filter(Boolean).join(', ') || 'Sem ocorrências'
          sections.push(
            `• ${trip.route} (${trip.date ? formatDate(trip.date) : 'Sem data'}) — Motorista: ${trip.driverName} | ${alerts}`,
          )
        }
      }
      sections.push('')
    }

    if (source === 'proofs' || source === 'all') {
      sections.push(`=== COMPROVANTES DE VIAGEM NO DRIVE (${proofs.length}) ===`)
      if (proofs.length === 0) {
        sections.push('Nenhum comprovante enviado ainda.')
      } else {
        for (const proof of proofs.slice(0, 40)) {
          const hostLabel = proof.hostingMode === 'own-drive'
            ? `Drive de ${proof.hostOwnerName || proof.driverName}`
            : `Drive compartilhado (${proof.hostOwnerName || 'Administração'})`
          sections.push(
            `• ${proof.driverName}${proof.route ? ` | Linha ${proof.route}` : ''}${proof.prefix ? ` | Carro ${proof.prefix}` : ''} — ${hostLabel} (${proof.imageUrl})`,
          )
        }
      }
    }

    const titleMap = {
      schedules: `Escalas Expresso Horizonte — ${new Date().toLocaleDateString('pt-BR')}`,
      completed: `Viagens Concluídas — ${new Date().toLocaleDateString('pt-BR')}`,
      proofs: `Comprovantes de Viagem — ${new Date().toLocaleDateString('pt-BR')}`,
      all: `Relatório Operacional Expresso Horizonte — ${new Date().toLocaleDateString('pt-BR')}`,
    }

    return {
      defaultTitle: titleMap[source],
      body: sections.join('\n'),
    }
  }

  function buildSheetTabsData(): Array<{ title: string; rows: string[][] }> {
    const allSchedules = context.getSchedules()
    const completed = context.getCompletedTrips()
    const proofs = getAllProofs()

    const scheduleRows: string[][] = [
      ['Linha / Destino', 'Empresa', 'Data', 'Saída', 'Prefixo', 'Status', 'Motorista / Mencionado'],
      ...allSchedules.map((s) => [
        s.route,
        s.company || 'Expresso Horizonte',
        s.date,
        s.time,
        s.prefix,
        s.assignedName ? 'Em uso' : s.status === 'completed' ? 'Concluída' : 'Livre',
        s.assignedName || (s.mentionedName ? `@${s.mentionedName}` : '—'),
      ]),
    ]

    const completedRows: string[][] = [
      ['Linha', 'Empresa', 'Data', 'Prefixo', 'Motorista', 'Carro com problema', 'Problema na linha', 'Atrasos', 'Risco segurança'],
      ...completed.map((t) => [
        t.route,
        t.company || 'Expresso Horizonte',
        t.date,
        t.prefix,
        t.driverName,
        t.report.vehicleProblems === 'sim' ? `Sim: ${t.report.vehicleProblemsDetails}` : 'Não',
        t.report.routeProblems === 'sim' ? `Sim: ${t.report.routeProblemsDetails}` : 'Não',
        t.report.hadDelays === 'sim' ? `Sim: ${t.report.delaysJustification}` : 'Não',
        t.report.safetyIssue === 'sim' ? `Sim: ${t.report.safetyReason}` : 'Não',
      ]),
    ]

    const proofRows: string[][] = [
      ['Motorista', 'Linha', 'Prefixo', 'Legenda', 'Hospedagem', 'Responsável Drive', 'Link da Foto'],
      ...proofs.map((p) => [
        p.driverName,
        p.route,
        p.prefix,
        p.caption,
        p.hostingMode === 'own-drive' ? 'Drive pessoal' : 'Drive compartilhado',
        p.hostOwnerName || '—',
        p.imageUrl,
      ]),
    ]

    return [
      { title: 'Escalas', rows: scheduleRows },
      { title: 'Viagens Concluidas', rows: completedRows },
      { title: 'Comprovantes Drive', rows: proofRows },
    ]
  }

  function renderGoogleSignInButtonHtml(label: string, id: string): string {
    return `
      <button type="button" class="gsi-material-button" id="${id}">
        <div class="gsi-material-button-state"></div>
        <div class="gsi-material-button-content-wrapper">
          <div class="gsi-material-button-icon">
            <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style="display:block;">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
              <path fill="none" d="M0 0h48v48H0z"></path>
            </svg>
          </div>
          <span class="gsi-material-button-contents">${escapeHtml(label)}</span>
        </div>
      </button>`
  }

  function renderPage() {
    const root = document.querySelector<HTMLDivElement>('#workspace-root')
    if (!root) return

    const connected = hasGoogleWorkspaceToken(currentUser?.uid)
    const notifPerm = getNotificationPermission()
    const notifOn = isNotificationsEnabled()
    const scriptUrl = getEffectiveAppsScriptUrl()
    const sharedReady = Boolean(scriptUrl) && sharedConfig.enabled !== false

    const proofs = getAllProofs()
    const filteredProofs = proofs.filter((proof) => {
      if (proofFilter === 'mine') return proof.driverUid === currentUser?.uid
      if (proofFilter === 'own-drive') return proof.hostingMode === 'own-drive'
      if (proofFilter === 'shared-drive') return proof.hostingMode === 'shared-drive'
      return true
    })

    const quotaPercent = storageInfo && storageInfo.limitBytes
      ? Math.min(100, Math.round((storageInfo.usageBytes / storageInfo.limitBytes) * 100))
      : 0

    const allSchedules = context.getSchedules()
    const activeDocMeta = activeDoc
    const currentSheetMeta = activeSpreadsheet

    root.innerHTML = `
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> GOOGLE WORKSPACE &amp; COMPROVAÇÃO</div>
          <h1>Drive, Docs &amp; Sheets<span class="heading-period">.</span></h1>
          <p class="page-description">Hospede fotos de comprovante no seu Google Drive (ou no Drive compartilhado da administração se estiver sem espaço), gere relatórios no Google Docs e sincronize tabelas no Google Sheets.</p>
        </div>
        <div class="workspace-header-tools">
          <button type="button" class="secondary-button" id="ws-notif-toggle">
            ${notifPerm === 'unsupported'
              ? 'Notificações indisponíveis'
              : notifPerm === 'denied'
                ? 'Notificações bloqueadas no navegador'
                : notifOn
                  ? 'Notificações do sistema ativas'
                  : 'Ativar notificações do sistema'}
          </button>
        </div>
      </section>

      <section class="workspace-top-grid">
        <article class="workspace-card">
          <div class="workspace-card-head">
            <div>
              <span class="section-kicker">CONEXÃO GOOGLE DRIVE</span>
              <h2>Sua conta Google</h2>
            </div>
            <span class="workspace-status-text ${connected ? 'is-connected' : 'is-idle'}">
              ${connected ? 'Conectado nesta aba' : 'Aguardando autorização'}
            </span>
          </div>
          <p class="workspace-card-desc">
            Quem entra pelo botão <strong>Entrar com Google</strong> já conecta o Drive automaticamente na mesma sessão. Se você entrou com e-mail e senha ou recarregou a página, autorize aqui com 1 clique (a chave fica apenas na memória por segurança).
          </p>
          <div class="workspace-connect-actions">
            ${renderGoogleSignInButtonHtml(
              connected ? 'Atualizar autorização Google' : 'Autorizar meu Google Drive',
              'ws-connect-google',
            )}
            ${connected ? '<button type="button" class="secondary-button" id="ws-refresh-quota">Atualizar espaço</button>' : ''}
          </div>
          ${connected
            ? storageLoading
              ? '<p class="workspace-muted">Consultando espaço livre do Google Drive...</p>'
              : storageError
                ? `<p class="workspace-error">${escapeHtml(storageError)}</p>`
                : storageInfo
                  ? `<div class="drive-quota-box">
                      <div class="drive-quota-meta">
                        <strong>${escapeHtml(storageInfo.userDisplayName)}</strong>
                        <span>${escapeHtml(storageInfo.emailAddress)}</span>
                      </div>
                      <div class="drive-quota-bar" aria-label="Uso do Google Drive">
                        <div class="drive-quota-fill ${storageInfo.isQuotaLow ? 'is-low' : ''}" style="width:${quotaPercent}%"></div>
                      </div>
                      <div class="drive-quota-numbers">
                        <span>Usado: <strong>${escapeHtml(formatBytes(storageInfo.usageBytes))}</strong></span>
                        <span>Livre: <strong>${escapeHtml(storageInfo.hasUnlimitedQuota ? 'Ilimitado' : formatBytes(storageInfo.remainingBytes))}</strong></span>
                        <span>Total: <strong>${escapeHtml(formatBytes(storageInfo.limitBytes))}</strong></span>
                      </div>
                      ${storageInfo.isQuotaLow
                        ? '<p class="workspace-warning">Seu espaço livre no Drive está baixo (&lt; 50 MB). Novas fotos podem usar o Drive compartilhado da administração automaticamente.</p>'
                        : ''}
                    </div>`
                  : ''
            : '<p class="workspace-muted">Não precisa conectar se preferir enviar comprovantes usando o Drive compartilhado da administração.</p>'
          }
        </article>

        <article class="workspace-card">
          <div class="workspace-card-head">
            <div>
              <span class="section-kicker">ARMAZENAMENTO RESERVA</span>
              <h2>Drive compartilhado da administração</h2>
            </div>
            <span class="workspace-status-text ${sharedReady ? 'is-connected' : 'is-idle'}">
              ${sharedReady ? 'Ativo para a equipe' : 'Aguardando configuração'}
            </span>
          </div>
          <p class="workspace-card-desc">
            Quando um motorista não tiver espaço no próprio Google Drive ou não tiver conectado a conta Google, as fotos de comprovante enviadas nos grupos ou abaixo são guardadas automaticamente no Drive de <strong>${escapeHtml(sharedConfig.ownerName || 'Gabriel (Administração)')}</strong>.
          </p>
          ${sharedConfig.sharedFolderUrl
            ? `<div class="workspace-inline-links"><a class="secondary-button" href="${escapeHtml(sharedConfig.sharedFolderUrl)}" target="_blank" rel="noopener noreferrer">Abrir pasta de comprovantes no Drive</a></div>`
            : ''}
          ${(isAdmin || isDeveloper)
            ? `<details class="workspace-advanced-details" ${!sharedReady ? 'open' : ''}>
                <summary>Configurações técnicas do Drive reserva (somente Admin)</summary>
                <form id="ws-shared-config-form" class="workspace-shared-form">
                  <label class="mention-pin-toggle">
                    <input type="checkbox" id="ws-shared-enabled" ${sharedConfig.enabled ? 'checked' : ''}>
                    <span>
                      <strong>Permitir que motoristas usem este Drive compartilhado como reserva</strong>
                      <small>Usado automaticamente quando o motorista estiver sem espaço ou sem Drive conectado.</small>
                    </span>
                  </label>
                  <div class="workspace-shared-grid">
                    <label class="form-field">
                      <span class="form-field-label">Nome exibido para a equipe</span>
                      <input id="ws-shared-owner" type="text" maxlength="80" value="${escapeHtml(sharedConfig.ownerName)}" placeholder="Ex.: Gabriel (Administração)">
                    </label>
                    <label class="form-field">
                      <span class="form-field-label">URL do Apps Script (/exec)</span>
                      <input id="ws-shared-script" type="url" maxlength="500" value="${escapeHtml(sharedConfig.appsScriptUrl)}" placeholder="https://script.google.com/macros/s/.../exec">
                    </label>
                    <label class="form-field">
                      <span class="form-field-label">ID da pasta no Google Drive</span>
                      <input id="ws-shared-folder-id" type="text" maxlength="200" value="${escapeHtml(sharedConfig.sharedFolderId)}" placeholder="Opcional — usa a pasta padrão do script se vazio">
                    </label>
                    <label class="form-field">
                      <span class="form-field-label">Link da pasta compartilhada</span>
                      <input id="ws-shared-folder-url" type="url" maxlength="500" value="${escapeHtml(sharedConfig.sharedFolderUrl)}" placeholder="https://drive.google.com/drive/folders/...">
                    </label>
                  </div>
                  <div class="workspace-shared-actions">
                    ${connected ? '<button type="button" class="secondary-button" id="ws-create-shared-folder">Criar pasta no meu Drive</button>' : ''}
                    <button type="submit" class="primary-button">Salvar configuração</button>
                  </div>
                </form>
              </details>`
            : '<p class="workspace-muted">Esta área é automática para motoristas — basta enviar sua foto de comprovante abaixo ou direto nos grupos.</p>'}
        </article>
      </section>

      <section class="workspace-card workspace-proofs-section">
        <div class="workspace-card-head">
          <div>
            <span class="section-kicker">SISTEMA DE COMPROVAÇÃO</span>
            <h2>Fotos e comprovantes de viagem</h2>
          </div>
          <div class="chat-filter-tabs" role="tablist" aria-label="Filtrar comprovantes">
            <button type="button" class="chat-filter-tab ${proofFilter === 'all' ? 'active' : ''}" data-proof-filter="all">Todos (${proofs.length})</button>
            <button type="button" class="chat-filter-tab ${proofFilter === 'mine' ? 'active' : ''}" data-proof-filter="mine">Meus</button>
            <button type="button" class="chat-filter-tab ${proofFilter === 'own-drive' ? 'active' : ''}" data-proof-filter="own-drive">Drive pessoal</button>
            <button type="button" class="chat-filter-tab ${proofFilter === 'shared-drive' ? 'active' : ''}" data-proof-filter="shared-drive">Drive compartilhado</button>
          </div>
        </div>

        <form id="ws-proof-upload-form" class="workspace-proof-form">
          <div class="workspace-proof-grid">
            <label class="form-field">
              <span class="form-field-label">Foto do ônibus / viagem <span class="required-mark" aria-hidden="true">*</span></span>
              <input id="ws-proof-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" required>
            </label>
            <label class="form-field">
              <span class="form-field-label">Linha</span>
              <input id="ws-proof-route" type="text" maxlength="100" placeholder="Ex.: 756 ou 506">
            </label>
            <label class="form-field">
              <span class="form-field-label">Carro / Prefixo</span>
              <input id="ws-proof-prefix" type="text" maxlength="20" placeholder="Ex.: 22357">
            </label>
            <label class="form-field">
              <span class="form-field-label">Escala vinculada (opcional)</span>
              <select id="ws-proof-schedule">
                <option value="">Sem vínculo específico</option>
                ${allSchedules.slice(0, 30).map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.route)} · ${escapeHtml(s.date ? formatDate(s.date) : '')}</option>`).join('')}
              </select>
            </label>
            <label class="form-field">
              <span class="form-field-label">Hospedagem</span>
              <select id="ws-proof-hosting">
                <option value="auto">Automático (meu Drive ou Drive compartilhado)</option>
                <option value="own-drive">Meu Google Drive</option>
                <option value="shared-drive">Drive compartilhado da administração</option>
              </select>
            </label>
            <label class="form-field field-wide">
              <span class="form-field-label">Legenda / horário da saída</span>
              <input id="ws-proof-caption" type="text" maxlength="240" placeholder="Ex.: Saída às 21:30 no Terminal Itaparica">
            </label>
          </div>
          <div class="workspace-proof-actions">
            <button type="submit" class="primary-button" id="ws-proof-submit">Enviar comprovante para o Drive</button>
          </div>
        </form>

        <div class="workspace-proof-gallery">
          ${filteredProofs.length === 0
            ? '<div class="empty-state"><span class="empty-icon">📷</span><h3>Nenhum comprovante encontrado</h3><p>Envie uma foto pelo formulário acima ou diretamente nos chats e grupos da equipe.</p></div>'
            : filteredProofs.map((proof) => {
              const canDelete = isAdmin || proof.driverUid === currentUser?.uid
              const when = proof.createdAt
                ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(proof.createdAt.toDate())
                : proof.createdAtIso
                  ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(proof.createdAtIso))
                  : 'Agora'
              const hostLabel = proof.hostingMode === 'own-drive'
                ? `Drive de ${proof.hostOwnerName || proof.driverName}`
                : `Drive compartilhado (${proof.hostOwnerName || 'Administração'})`
              return `
                <article class="proof-card">
                  <button type="button" class="proof-thumb-btn" data-open-lightbox="${escapeHtml(proof.id)}">
                    <img src="${escapeHtml(proof.imageUrl)}" alt="Comprovante ${escapeHtml(proof.route || proof.driverName)}" loading="lazy">
                  </button>
                  <div class="proof-card-body">
                    <div class="proof-card-meta">
                      <strong>${escapeHtml(proof.driverName)}</strong>
                      <time>${escapeHtml(when)}</time>
                    </div>
                    <p class="proof-card-route">
                      ${proof.route ? `Linha ${escapeHtml(proof.route)}` : 'Comprovante de viagem'}${proof.prefix ? ` · Carro ${escapeHtml(proof.prefix)}` : ''}
                    </p>
                    ${proof.caption ? `<p class="proof-card-caption">${escapeHtml(proof.caption)}</p>` : ''}
                    <small class="proof-card-host">${escapeHtml(hostLabel)}</small>
                    <div class="proof-card-actions">
                      <a class="text-button" href="${escapeHtml(proof.imageUrl)}" target="_blank" rel="noopener noreferrer">Abrir no Drive</a>
                      ${canDelete ? `<button type="button" class="text-button danger-text" data-delete-proof="${escapeHtml(proof.id)}">Excluir</button>` : ''}
                    </div>
                  </div>
                </article>`
            }).join('')}
        </div>
      </section>

      <section class="workspace-two-col">
        <article class="workspace-card">
          <div class="workspace-card-head">
            <div>
              <span class="section-kicker">GOOGLE DOCS (OPCIONAL)</span>
              <h2>Documentos e Relatórios</h2>
            </div>
            <button type="button" class="secondary-button" id="ws-docs-list-btn" ${connected ? '' : 'disabled'}>
              ${docsLoading ? 'Carregando...' : 'Atualizar lista'}
            </button>
          </div>
          <p class="workspace-card-desc">Ferramenta opcional para transformar escalas, viagens concluídas e comprovantes em relatórios no Google Docs (só salva algo quando você confirmar).</p>
          ${!connected
            ? '<p class="workspace-muted">Conecte sua conta Google acima somente se quiser listar, visualizar ou gerar documentos no Google Docs.</p>'
            : `
              <div class="workspace-subpanel">
                <span class="section-kicker">CRIAR NOVO GOOGLE DOC</span>
                <div class="workspace-doc-create-grid">
                  <label class="form-field">
                    <span class="form-field-label">Conteúdo base do painel</span>
                    <select id="ws-doc-source">
                      <option value="all">Resumo operacional completo</option>
                      <option value="schedules">Escalas atuais</option>
                      <option value="completed">Viagens concluídas</option>
                      <option value="proofs">Comprovantes de viagem</option>
                    </select>
                  </label>
                  <label class="form-field">
                    <span class="form-field-label">Título do Google Doc</span>
                    <input id="ws-doc-title" type="text" maxlength="120" value="${escapeHtml(buildOperationalReportText('all').defaultTitle)}">
                  </label>
                </div>
                <div class="workspace-inline-links">
                  <button type="button" class="primary-button" id="ws-doc-create-btn">Criar Google Doc no meu Drive</button>
                </div>
              </div>

              ${docsError ? `<p class="workspace-error">${escapeHtml(docsError)}</p>` : ''}
              <div class="workspace-file-list" id="ws-doc-files">
                ${docFiles.length === 0
                  ? '<p class="workspace-muted">Clique em "Atualizar lista" para carregar seus documentos do Google Docs.</p>'
                  : docFiles.map((file) => `
                    <button type="button" class="workspace-file-item ${activeDocMeta?.documentId === file.id ? 'active' : ''}" data-open-doc="${escapeHtml(file.id)}">
                      <strong>${escapeHtml(file.name)}</strong>
                      <small>${file.modifiedTime ? escapeHtml(new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(file.modifiedTime))) : ''}</small>
                    </button>`).join('')}
              </div>

              ${activeDocMeta ? `
                <div class="workspace-doc-viewer">
                  <div class="workspace-viewer-head">
                    <strong>${escapeHtml(activeDocMeta.title)}</strong>
                    <div class="workspace-inline-links">
                      <button type="button" class="secondary-button" id="ws-doc-append-btn">Anexar resumo atual ao Doc</button>
                      <a class="secondary-button" href="${escapeHtml(activeDocMeta.webViewLink)}" target="_blank" rel="noopener noreferrer">Abrir no Docs</a>
                    </div>
                  </div>
                  <pre class="workspace-doc-body">${escapeHtml(activeDocMeta.text || '(Documento vazio)')}</pre>
                </div>` : ''}
            `}
        </article>

        <article class="workspace-card">
          <div class="workspace-card-head">
            <div>
              <span class="section-kicker">GOOGLE SHEETS (OPCIONAL)</span>
              <h2>Planilhas de Controle</h2>
            </div>
            <button type="button" class="secondary-button" id="ws-sheets-list-btn" ${connected ? '' : 'disabled'}>
              ${sheetsLoading ? 'Carregando...' : 'Atualizar lista'}
            </button>
          </div>
          <p class="workspace-card-desc">Ferramenta opcional para organizar escalas, viagens concluídas e links das fotos em uma planilha do Google Sheets.</p>
          ${!connected
            ? '<p class="workspace-muted">Conecte sua conta Google acima somente se quiser abrir ou exportar dados para o Google Sheets.</p>'
            : `
              <div class="workspace-subpanel">
                <span class="section-kicker">NOVA PLANILHA DE CONTROLE</span>
                <div class="workspace-doc-create-grid">
                  <label class="form-field field-wide">
                    <span class="form-field-label">Título da planilha</span>
                    <input id="ws-sheet-title" type="text" maxlength="120" value="Controle Operacional Expresso Horizonte — ${escapeHtml(new Date().toLocaleDateString('pt-BR'))}">
                  </label>
                </div>
                <div class="workspace-inline-links">
                  <button type="button" class="primary-button" id="ws-sheet-create-btn">Criar planilha completa no Sheets</button>
                </div>
              </div>

              ${sheetsError ? `<p class="workspace-error">${escapeHtml(sheetsError)}</p>` : ''}
              <div class="workspace-file-list" id="ws-sheet-files">
                ${sheetFiles.length === 0
                  ? '<p class="workspace-muted">Clique em "Atualizar lista" para carregar suas planilhas do Google Sheets.</p>'
                  : sheetFiles.map((file) => `
                    <button type="button" class="workspace-file-item ${currentSheetMeta?.spreadsheetId === file.id ? 'active' : ''}" data-open-sheet="${escapeHtml(file.id)}">
                      <strong>${escapeHtml(file.name)}</strong>
                      <small>${file.modifiedTime ? escapeHtml(new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(file.modifiedTime))) : ''}</small>
                    </button>`).join('')}
              </div>

              ${currentSheetMeta ? `
                <div class="workspace-sheet-viewer">
                  <div class="workspace-viewer-head">
                    <strong>${escapeHtml(currentSheetMeta.title)}</strong>
                    <a class="secondary-button" href="${escapeHtml(currentSheetMeta.webViewLink)}" target="_blank" rel="noopener noreferrer">Abrir no Sheets</a>
                  </div>
                  <div class="workspace-sheet-toolbar">
                    <label class="form-field">
                      <span class="form-field-label">Aba da planilha</span>
                      <select id="ws-sheet-tab-select">
                        ${currentSheetMeta.sheets.map((tab) => `<option value="${escapeHtml(tab.title)}" ${tab.title === activeSheetTab ? 'selected' : ''}>${escapeHtml(tab.title)}</option>`).join('')}
                      </select>
                    </label>
                    <label class="form-field">
                      <span class="form-field-label">Dados para anexar na aba</span>
                      <select id="ws-sheet-export-kind">
                        <option value="schedules">Escalas atuais</option>
                        <option value="completed">Viagens concluídas</option>
                        <option value="proofs">Comprovantes Drive</option>
                      </select>
                    </label>
                    <button type="button" class="secondary-button" id="ws-sheet-append-btn">Anexar linhas na aba</button>
                  </div>
                  ${sheetValuesLoading
                    ? '<p class="workspace-muted">Lendo linhas da aba selecionada...</p>'
                    : activeSheetRows.length === 0
                      ? '<p class="workspace-muted">Esta aba ainda não possui células preenchidas.</p>'
                      : `<div class="workspace-sheet-table-wrap">
                          <table class="workspace-sheet-table">
                            <tbody>
                              ${activeSheetRows.slice(0, 35).map((row, rowIndex) => `
                                <tr>
                                  ${row.slice(0, 10).map((cell) => rowIndex === 0
                                    ? `<th>${escapeHtml(cell)}</th>`
                                    : `<td>${escapeHtml(cell)}</td>`).join('')}
                                </tr>`).join('')}
                            </tbody>
                          </table>
                        </div>`}
                </div>` : ''}
            `}
        </article>
      </section>

      <footer class="page-footer"><span>GOOGLE WORKSPACE · EXPRESSO HORIZONTE</span><span>Drive, Docs e Sheets com confirmação explícita antes de cada alteração.</span></footer>
    `

    bindPageEvents(root)
  }

  function bindPageEvents(root: HTMLDivElement) {
    root.querySelector<HTMLButtonElement>('#ws-notif-toggle')?.addEventListener('click', () => {
      void (async () => {
        const perm = getNotificationPermission()
        if (perm === 'unsupported') {
          showToast('Seu navegador não suporta notificações do sistema.')
          return
        }
        if (perm === 'denied') {
          showToast('Permissão bloqueada no navegador. Libere notificações nas configurações do site.')
          return
        }
        if (perm === 'granted') {
          const next = !isNotificationsEnabled()
          setNotificationsEnabled(next)
          showToast(next ? 'Notificações do sistema ativadas.' : 'Notificações do sistema pausadas.')
          renderPage()
          return
        }
        const res = await requestSystemNotificationPermission()
        showToast(res === 'granted' ? 'Notificações ativadas!' : 'Permissão de notificações não concedida.')
        renderPage()
      })()
    })

    root.querySelector<HTMLButtonElement>('#ws-connect-google')?.addEventListener('click', () => {
      void handleConnectGoogle()
    })
    root.querySelector<HTMLButtonElement>('#ws-refresh-quota')?.addEventListener('click', () => {
      void refreshDriveQuotaAndLists()
    })

    root.querySelector<HTMLButtonElement>('#ws-create-shared-folder')?.addEventListener('click', () => {
      void (async () => {
        try {
          const confirmed = await confirmWorkspaceAction({
            title: 'Criar pasta compartilhada no seu Google Drive',
            description: 'Uma pasta pública de leitura será criada no seu Google Drive para hospedar comprovantes da equipe.',
            details: ['Nome da pasta: Expresso Horizonte - Comprovantes Compartilhados'],
            confirmLabel: 'Criar pasta no Drive',
          })
          if (!confirmed) return
          const folder = await createSharedFolderInOwnDrive()
          const idInput = root.querySelector<HTMLInputElement>('#ws-shared-folder-id')
          const urlInput = root.querySelector<HTMLInputElement>('#ws-shared-folder-url')
          if (idInput) idInput.value = folder.id
          if (urlInput) urlInput.value = folder.webViewLink
          showToast('Pasta compartilhada criada! Clique em "Salvar configuração".')
        } catch (error) {
          showToast(error instanceof Error ? error.message : 'Erro ao criar pasta compartilhada.')
        }
      })()
    })

    root.querySelector<HTMLFormElement>('#ws-shared-config-form')?.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!isAdmin && !isDeveloper) return
      const next: SharedDriveConfig = {
        enabled: root.querySelector<HTMLInputElement>('#ws-shared-enabled')?.checked !== false,
        ownerName: root.querySelector<HTMLInputElement>('#ws-shared-owner')?.value.trim() || 'Gabriel (Administração)',
        appsScriptUrl: root.querySelector<HTMLInputElement>('#ws-shared-script')?.value.trim() || '',
        sharedFolderId: root.querySelector<HTMLInputElement>('#ws-shared-folder-id')?.value.trim() || '',
        sharedFolderUrl: root.querySelector<HTMLInputElement>('#ws-shared-folder-url')?.value.trim() || '',
      }
      sharedConfig = next
      saveLocalSharedConfig(next)

      if (sharedConfigRulesPending) {
        showToast('Configuração salva localmente neste navegador.')
        renderPage()
        return
      }
      void setDoc(doc(firestore, 'workspaceConfig', SHARED_CONFIG_DOC_ID), {
        ...next,
        updatedAt: serverTimestamp(),
      }, { merge: true }).then(() => {
        showToast('Configuração de Drive compartilhado salva para toda a equipe.')
      }).catch((error: unknown) => {
        if (isPermissionDenied(error)) {
          sharedConfigRulesPending = true
          showToast('Configuração salva localmente (aguardando publicação das regras do Firestore).')
          return
        }
        showToast(`Erro ao salvar configuração: ${firebaseErrorMessage(error)}`)
      })
    })

    root.querySelectorAll<HTMLButtonElement>('[data-proof-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.proofFilter as typeof proofFilter | undefined
        if (!next) return
        proofFilter = next
        renderPage()
      })
    })

    root.querySelector<HTMLFormElement>('#ws-proof-upload-form')?.addEventListener('submit', (event) => {
      event.preventDefault()
      const fileInput = root.querySelector<HTMLInputElement>('#ws-proof-file')
      const file = fileInput?.files?.[0]
      if (!file) {
        showToast('Selecione uma imagem do ônibus ou viagem.')
        return
      }
      const route = root.querySelector<HTMLInputElement>('#ws-proof-route')?.value ?? ''
      const prefix = root.querySelector<HTMLInputElement>('#ws-proof-prefix')?.value ?? ''
      const scheduleId = root.querySelector<HTMLSelectElement>('#ws-proof-schedule')?.value ?? ''
      const preferredMode = (root.querySelector<HTMLSelectElement>('#ws-proof-hosting')?.value || 'auto') as ProofHostingPreference
      const caption = root.querySelector<HTMLInputElement>('#ws-proof-caption')?.value ?? ''
      const submitBtn = root.querySelector<HTMLButtonElement>('#ws-proof-submit')
      if (submitBtn) submitBtn.disabled = true

      void uploadTripProofPhoto({
        file,
        route,
        prefix,
        scheduleId,
        caption,
        preferredMode,
      }).then((res) => {
        if (!res) return
        if (fileInput) fileInput.value = ''
        showToast(
          res.hostingMode === 'own-drive'
            ? 'Comprovante enviado para seu Google Drive!'
            : 'Comprovante enviado para o Drive compartilhado da administração!',
        )
        renderPage()
      }).catch((error: unknown) => {
        showToast(error instanceof Error ? error.message : 'Erro ao enviar comprovante.')
      }).finally(() => {
        if (submitBtn) submitBtn.disabled = false
      })
    })

    root.querySelectorAll<HTMLButtonElement>('[data-open-lightbox]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const proof = getAllProofs().find((item) => item.id === btn.dataset.openLightbox)
        if (!proof) return
        openPhotoLightbox({
          imageUrl: proof.imageUrl,
          title: proof.route ? `Linha ${proof.route}${proof.prefix ? ` · Carro ${proof.prefix}` : ''}` : 'Comprovante de viagem',
          meta: `${proof.driverName}${proof.caption ? ` — ${proof.caption}` : ''}`,
          externalUrl: proof.imageUrl,
        })
      })
    })

    root.querySelectorAll<HTMLButtonElement>('[data-delete-proof]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const proof = getAllProofs().find((item) => item.id === btn.dataset.deleteProof)
        if (!proof) return
        void (async () => {
          const canRemoveFromPersonalDrive =
            proof.hostingMode === 'own-drive' &&
            Boolean(proof.driveFileId) &&
            proof.driverUid === currentUser?.uid &&
            hasGoogleWorkspaceToken(currentUser?.uid)

          const confirmed = await confirmWorkspaceAction({
            title: 'Excluir comprovante',
            description: canRemoveFromPersonalDrive
              ? 'Deseja remover este registro e excluir o arquivo correspondente do seu Google Drive?'
              : 'Deseja remover este registro de comprovante da galeria da equipe?',
            details: [
              proof.route ? `Linha: ${proof.route}` : 'Comprovante sem linha informada',
              `Enviado por: ${proof.driverName}`,
            ],
            confirmLabel: 'Excluir comprovante',
            dangerous: true,
          })
          if (!confirmed) return

          try {
            if (canRemoveFromPersonalDrive) {
              await deletePersonalDriveFile(proof.driveFileId)
            }
            if (proof.storageSource === 'local') {
              saveLocalProofs(localProofs.filter((item) => item.id !== proof.id))
            } else {
              await deleteDoc(doc(firestore, 'tripProofs', proof.id))
            }
            showToast('Comprovante excluído.')
            renderPage()
          } catch (error) {
            showToast(error instanceof Error ? error.message : firebaseErrorMessage(error))
          }
        })()
      })
    })

    root.querySelector<HTMLSelectElement>('#ws-doc-source')?.addEventListener('change', (event) => {
      const source = (event.currentTarget as HTMLSelectElement).value as 'schedules' | 'completed' | 'proofs' | 'all'
      const titleInput = root.querySelector<HTMLInputElement>('#ws-doc-title')
      if (titleInput) titleInput.value = buildOperationalReportText(source).defaultTitle
    })

    root.querySelector<HTMLButtonElement>('#ws-docs-list-btn')?.addEventListener('click', () => {
      void (async () => {
        docsLoading = true
        docsError = ''
        renderPage()
        try {
          docFiles = await listWorkspaceFiles(MIME_GOOGLE_DOC)
        } catch (error) {
          docsError = error instanceof Error ? error.message : 'Erro ao listar documentos.'
        } finally {
          docsLoading = false
          renderPage()
        }
      })()
    })

    root.querySelector<HTMLButtonElement>('#ws-doc-create-btn')?.addEventListener('click', () => {
      void (async () => {
        const source = (root.querySelector<HTMLSelectElement>('#ws-doc-source')?.value || 'all') as 'schedules' | 'completed' | 'proofs' | 'all'
        const customTitle = root.querySelector<HTMLInputElement>('#ws-doc-title')?.value.trim()
        const { defaultTitle, body } = buildOperationalReportText(source)
        const title = customTitle || defaultTitle
        const confirmed = await confirmWorkspaceAction({
          title: 'Criar novo Google Doc',
          description: 'Um novo documento será criado na sua conta Google Docs com os dados operacionais atuais.',
          details: [
            `Título: ${title}`,
            `Conteúdo: ${body.split('\n').length} linhas`,
          ],
          confirmLabel: 'Criar Google Doc',
        })
        if (!confirmed) return
        try {
          const created = await createOperationalDoc(title, body)
          activeDoc = {
            documentId: created.documentId,
            title: created.title,
            text: body,
            webViewLink: created.webViewLink,
          }
          docFiles = [
            { id: created.documentId, name: created.title, modifiedTime: new Date().toISOString(), webViewLink: created.webViewLink },
            ...docFiles.filter((d) => d.id !== created.documentId),
          ]
          showToast('Google Doc criado com sucesso!')
          renderPage()
        } catch (error) {
          showToast(error instanceof Error ? error.message : 'Erro ao criar Google Doc.')
        }
      })()
    })

    root.querySelectorAll<HTMLButtonElement>('[data-open-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const docId = btn.dataset.openDoc
        if (!docId) return
        void (async () => {
          try {
            activeDoc = await getDocContent(docId)
            renderPage()
          } catch (error) {
            showToast(error instanceof Error ? error.message : 'Erro ao abrir documento.')
          }
        })()
      })
    })

    root.querySelector<HTMLButtonElement>('#ws-doc-append-btn')?.addEventListener('click', () => {
      if (!activeDoc) return
      const targetDoc = activeDoc
      const source = (root.querySelector<HTMLSelectElement>('#ws-doc-source')?.value || 'all') as 'schedules' | 'completed' | 'proofs' | 'all'
      const { body } = buildOperationalReportText(source)
      void (async () => {
        const confirmed = await confirmWorkspaceAction({
          title: 'Anexar relatório ao Google Doc',
          description: `O resumo selecionado será inserido ao final do documento "${targetDoc.title}".`,
          details: [`Documento: ${targetDoc.title}`, `Linhas adicionadas: ${body.split('\n').length}`],
          confirmLabel: 'Anexar ao documento',
        })
        if (!confirmed) return
        try {
          await appendToOperationalDoc(targetDoc.documentId, body)
          activeDoc = await getDocContent(targetDoc.documentId)
          showToast('Conteúdo anexado ao Google Doc!')
          renderPage()
        } catch (error) {
          showToast(error instanceof Error ? error.message : 'Erro ao atualizar Google Doc.')
        }
      })()
    })

    root.querySelector<HTMLButtonElement>('#ws-sheets-list-btn')?.addEventListener('click', () => {
      void (async () => {
        sheetsLoading = true
        sheetsError = ''
        renderPage()
        try {
          sheetFiles = await listWorkspaceFiles(MIME_GOOGLE_SHEET)
        } catch (error) {
          sheetsError = error instanceof Error ? error.message : 'Erro ao listar planilhas.'
        } finally {
          sheetsLoading = false
          renderPage()
        }
      })()
    })

    root.querySelector<HTMLButtonElement>('#ws-sheet-create-btn')?.addEventListener('click', () => {
      const title = root.querySelector<HTMLInputElement>('#ws-sheet-title')?.value.trim() || 'Controle Expresso Horizonte'
      const tabs = buildSheetTabsData()
      void (async () => {
        const confirmed = await confirmWorkspaceAction({
          title: 'Criar planilha no Google Sheets',
          description: 'Será criada uma nova planilha na sua conta Google Sheets com abas preenchidas do painel.',
          details: [
            `Título: ${title}`,
            `Abas: ${tabs.map((t) => `${t.title} (${t.rows.length - 1} registros)`).join(', ')}`,
          ],
          confirmLabel: 'Criar planilha',
        })
        if (!confirmed) return
        try {
          const meta = await createControlSpreadsheet(title, tabs)
          activeSpreadsheet = meta
          activeSheetTab = meta.sheets[0]?.title ?? ''
          activeSheetRows = tabs[0]?.rows ?? []
          sheetFiles = [
            { id: meta.spreadsheetId, name: meta.title, modifiedTime: new Date().toISOString(), webViewLink: meta.webViewLink },
            ...sheetFiles.filter((s) => s.id !== meta.spreadsheetId),
          ]
          showToast('Planilha criada no Google Sheets!')
          renderPage()
        } catch (error) {
          showToast(error instanceof Error ? error.message : 'Erro ao criar planilha.')
        }
      })()
    })

    root.querySelectorAll<HTMLButtonElement>('[data-open-sheet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const spreadsheetId = btn.dataset.openSheet
        if (!spreadsheetId) return
        void (async () => {
          sheetValuesLoading = true
          renderPage()
          try {
            const meta = await getSpreadsheetMetadata(spreadsheetId)
            activeSpreadsheet = meta
            activeSheetTab = meta.sheets[0]?.title ?? ''
            activeSheetRows = activeSheetTab ? await getSheetValues(spreadsheetId, activeSheetTab) : []
          } catch (error) {
            showToast(error instanceof Error ? error.message : 'Erro ao abrir planilha.')
          } finally {
            sheetValuesLoading = false
            renderPage()
          }
        })()
      })
    })

    root.querySelector<HTMLSelectElement>('#ws-sheet-tab-select')?.addEventListener('change', (event) => {
      const nextTab = (event.currentTarget as HTMLSelectElement).value
      if (!activeSpreadsheet || !nextTab) return
      activeSheetTab = nextTab
      void (async () => {
        sheetValuesLoading = true
        renderPage()
        try {
          activeSheetRows = await getSheetValues(activeSpreadsheet!.spreadsheetId, nextTab)
        } catch (error) {
          showToast(error instanceof Error ? error.message : 'Erro ao carregar aba.')
        } finally {
          sheetValuesLoading = false
          renderPage()
        }
      })()
    })

    root.querySelector<HTMLButtonElement>('#ws-sheet-append-btn')?.addEventListener('click', () => {
      if (!activeSpreadsheet || !activeSheetTab) return
      const targetSheet = activeSpreadsheet
      const targetTab = activeSheetTab
      const exportKind = (root.querySelector<HTMLSelectElement>('#ws-sheet-export-kind')?.value || 'schedules') as 'schedules' | 'completed' | 'proofs'
      const allTabs = buildSheetTabsData()
      const chosen = exportKind === 'completed' ? allTabs[1] : exportKind === 'proofs' ? allTabs[2] : allTabs[0]
      const rowsToAppend = activeSheetRows.length === 0 ? chosen.rows : chosen.rows.slice(1)
      if (rowsToAppend.length === 0) {
        showToast('Não há linhas disponíveis nesta categoria para anexar.')
        return
      }
      void (async () => {
        const confirmed = await confirmWorkspaceAction({
          title: 'Anexar linhas no Google Sheets',
          description: `As linhas selecionadas serão adicionadas à aba "${targetTab}" da planilha "${targetSheet.title}".`,
          details: [
            `Planilha: ${targetSheet.title}`,
            `Aba selecionada: ${targetTab}`,
            `Quantidade de linhas: ${rowsToAppend.length}`,
          ],
          confirmLabel: 'Anexar na planilha',
        })
        if (!confirmed) return
        try {
          await appendRowsToSheet(targetSheet.spreadsheetId, targetTab, rowsToAppend)
          activeSheetRows = await getSheetValues(targetSheet.spreadsheetId, targetTab)
          showToast('Linhas adicionadas ao Google Sheets!')
          renderPage()
        } catch (error) {
          showToast(error instanceof Error ? error.message : 'Erro ao anexar linhas.')
        }
      })()
    })
  }

  return {
    start(user: User, profile: UserProfile, adminFlag: boolean, devFlag: boolean) {
      currentUser = user
      currentProfile = profile
      isAdmin = adminFlag
      isDeveloper = devFlag
      unsubToken?.()
      unsubToken = onWorkspaceTokenChange(() => {
        if (hasGoogleWorkspaceToken(currentUser?.uid)) {
          void refreshDriveQuotaAndLists()
        } else {
          storageInfo = null
          renderPage()
        }
      })
      listenWorkspaceData()
      if (hasGoogleWorkspaceToken(user.uid)) {
        void refreshDriveQuotaAndLists()
      }
      renderPage()
    },
    stop() {
      unsubProofs?.()
      unsubConfig?.()
      unsubToken?.()
      unsubProofs = null
      unsubConfig = null
      unsubToken = null
      currentUser = null
      currentProfile = null
      isAdmin = false
      isDeveloper = false
      cloudProofs = []
      storageInfo = null
      docFiles = []
      activeDoc = null
      sheetFiles = []
      activeSpreadsheet = null
      activeSheetTab = ''
      activeSheetRows = []
    },
    renderPage,
    uploadTripProofPhoto,
    openPhotoLightbox,
    getSharedDriveConfig: () => sharedConfig,
    isSharedDriveReady: () => Boolean(getEffectiveAppsScriptUrl()) && sharedConfig.enabled !== false,
  }
}
