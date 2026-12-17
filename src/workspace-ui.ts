import {
  DriveApiDisabledError,
  DriveQuotaInsufficientError,
  WorkspaceAuthError,
  confirmWorkspaceAction,
  connectGoogleWorkspace,
  createSharedFolderInOwnDrive,
  deletePersonalDriveFile,
  formatBytes,
  getDriveEmbedPreviewUrl,
  getDriveImageCandidates,
  getDriveStorageInfo,
  hasGoogleWorkspaceToken,
  onWorkspaceTokenChange,
  optimizeImageForUpload,
  uploadProofToPersonalDrive,
  type DriveStorageInfo,
} from './google-workspace'
import type {
  PhotoHostingMode,
  SharedDriveConfig,
  TripProof,
  UserProfile,
} from './app-types'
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

export interface WorkspaceCallbacks {
  onProofsChange?: () => void
  onTokenStateChange?: () => void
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
  onStageChange?: (stageLabel: string) => void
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
  callbacks: WorkspaceCallbacks = {},
) {
  let currentUser: User | null = null
  let currentProfile: UserProfile | null = null
  let isAdmin = false
  let isDeveloper = false

  let sharedConfig: SharedDriveConfig = loadLocalSharedConfig()
  let cloudProofs: TripProof[] = []
  let localProofs: TripProof[] = loadLocalProofs()
  let proofsRulesPending = false
  let sharedConfigRulesPending = false

  let storageInfo: DriveStorageInfo | null = null
  let storageLoading = false
  let storageError = ''
  let disabledApiInfo: { projectNumber: string; enableUrl: string } | null = null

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
          ownerName: 'Gabriel (Desenvolvimento)',
        }
      }
      const parsed = JSON.parse(raw) as Partial<SharedDriveConfig>
      return {
        enabled: parsed.enabled !== false,
        appsScriptUrl: typeof parsed.appsScriptUrl === 'string' ? parsed.appsScriptUrl : '',
        sharedFolderId: typeof parsed.sharedFolderId === 'string' ? parsed.sharedFolderId : '',
        sharedFolderUrl: typeof parsed.sharedFolderUrl === 'string' ? parsed.sharedFolderUrl : '',
        ownerName: typeof parsed.ownerName === 'string' && parsed.ownerName ? parsed.ownerName : 'Gabriel (Desenvolvimento)',
      }
    } catch {
      return {
        enabled: Boolean(import.meta.env.VITE_GOOGLE_APPS_SCRIPT_URL),
        appsScriptUrl: (import.meta.env.VITE_GOOGLE_APPS_SCRIPT_URL || '').trim(),
        sharedFolderId: '',
        sharedFolderUrl: '',
        ownerName: 'Gabriel (Desenvolvimento)',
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

  function getProofsForSchedule(scheduleId: string): TripProof[] {
    if (!scheduleId) return []
    return getAllProofs().filter((p) => p.scheduleId === scheduleId)
  }

  function listenWorkspaceData() {
    unsubProofs?.()
    unsubConfig?.()
    proofsRulesPending = false
    sharedConfigRulesPending = false

    const proofsQuery = query(collection(firestore, 'tripProofs'), orderBy('createdAt', 'desc'), limit(120))
    unsubProofs = onSnapshot(proofsQuery, (snapshot) => {
      proofsRulesPending = false
      cloudProofs = snapshot.docs.map(getTripProof)
      callbacks.onProofsChange?.()
    }, (error) => {
      if (isPermissionDenied(error)) {
        proofsRulesPending = true
        unsubProofs?.()
        unsubProofs = null
        callbacks.onProofsChange?.()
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
      renderDevDrivePanel()
      callbacks.onProofsChange?.()
    }, (error) => {
      if (isPermissionDenied(error)) {
        sharedConfigRulesPending = true
        unsubConfig?.()
        unsubConfig = null
        renderDevDrivePanel()
        return
      }
      console.error('Erro ao carregar configuração de Drive compartilhado:', error)
    })
  }

  async function refreshDriveQuota() {
    if (!hasGoogleWorkspaceToken(currentUser?.uid)) {
      storageInfo = null
      storageError = ''
      renderDevDrivePanel()
      return
    }
    storageLoading = true
    storageError = ''
    disabledApiInfo = null
    renderDevDrivePanel()
    try {
      storageInfo = await getDriveStorageInfo()
    } catch (error) {
      if (error instanceof DriveApiDisabledError) {
        disabledApiInfo = {
          projectNumber: error.projectNumber,
          enableUrl: error.enableUrl,
        }
        storageError = error.message
      } else {
        storageError = error instanceof Error ? error.message : 'Erro ao ler espaço do Google Drive.'
      }
      storageInfo = null
    } finally {
      storageLoading = false
      renderDevDrivePanel()
    }
  }

  async function connectPersonalDrive(): Promise<boolean> {
    try {
      await connectGoogleWorkspace()
      await refreshDriveQuota()
      callbacks.onTokenStateChange?.()
      if (disabledApiInfo && isDeveloper) {
        showToast('Conta autorizada, mas falta ativar a Google Drive API em Painel administrativo → Drive (Dev).')
      } else if (disabledApiInfo) {
        showToast('Conta autorizada, mas o desenvolvedor ainda precisa ativar a Google Drive API no projeto.')
      } else {
        showToast('Google Drive autorizado com sucesso para esta sessão!')
      }
      return hasGoogleWorkspaceToken(currentUser?.uid)
    } catch (error) {
      if (!(error instanceof WorkspaceAuthError)) {
        console.error('Erro ao autorizar Google Drive:', error)
      }
      showToast(error instanceof Error ? error.message : firebaseErrorMessage(error))
      return false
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
    callbacks.onProofsChange?.()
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
    const ownerLabel = sharedConfig.ownerName || 'Desenvolvimento'
    const route = (input.route ?? '').trim()
    const prefix = (input.prefix ?? '').trim()

    const useSharedDrive = async (reasonLabel: string): Promise<UploadedProofResult | null> => {
      if (!sharedAvailable) {
        throw new Error(
          'O Drive reserva ainda não está configurado. Clique em "Conectar meu Drive" para enviar pelo seu próprio Google Drive ou avise o desenvolvedor.',
        )
      }
      const confirmed = await confirmWorkspaceAction({
        title: 'Hospedar comprovante no Drive compartilhado',
        description: reasonLabel,
        details: [
          `Arquivo: ${file.name} (${formatBytes(file.size)})`,
          route ? `Linha: ${route}` : 'Linha: não informada',
          prefix ? `Carro/Prefixo: ${prefix}` : 'Carro/Prefixo: não informado',
          `Destino: Google Drive reserva (${ownerLabel})`,
        ],
        confirmLabel: 'Enviar para Drive compartilhado',
      })
      if (!confirmed) return null

      input.onStageChange?.('Otimizando foto...')
      const preparedFile = await optimizeImageForUpload(file)
      input.onStageChange?.('Enviando para o Drive...')
      const idToken = await currentUser!.getIdToken()
      const result = await bridgeUploadProof(preparedFile, idToken, {
        endpointUrl: scriptUrl,
        route,
        prefix,
        targetFolderId: sharedConfig.sharedFolderId,
      })
      input.onStageChange?.('Salvando comprovante...')
      const proofId = await saveProofRecord(input, {
        imageUrl: result.imageUrl,
        fileId: result.fileId,
        hostingMode: 'shared-drive',
        hostOwnerName: ownerLabel,
      })
      callbacks.onProofsChange?.()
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
      input.onStageChange?.('Conectando Google Drive...')
      const ok = await connectPersonalDrive()
      if (!ok || !hasGoogleWorkspaceToken(currentUser.uid)) {
        return null
      }
    }

    if (hasGoogleWorkspaceToken(currentUser.uid)) {
      input.onStageChange?.('Aguardando confirmação...')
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
        input.onStageChange?.('Otimizando foto...')
        const preparedFile = await optimizeImageForUpload(file)
        input.onStageChange?.('Enviando para o Drive...')
        const result = await uploadProofToPersonalDrive(preparedFile, { route, prefix })
        input.onStageChange?.('Salvando comprovante...')
        const proofId = await saveProofRecord(input, {
          imageUrl: result.imageUrl,
          fileId: result.fileId,
          hostingMode: 'own-drive',
          hostOwnerName: result.ownerName || currentProfile.displayName,
        })
        void refreshDriveQuota()
        callbacks.onProofsChange?.()
        return {
          proofId,
          imageUrl: result.imageUrl,
          fileId: result.fileId,
          hostingMode: 'own-drive',
          hostOwnerName: result.ownerName || currentProfile.displayName,
        }
      } catch (error) {
        if (error instanceof DriveApiDisabledError) {
          disabledApiInfo = {
            projectNumber: error.projectNumber,
            enableUrl: error.enableUrl,
          }
          renderDevDrivePanel()
          if (preferred === 'auto' && sharedAvailable) {
            return useSharedDrive(
              `A Google Drive API do projeto ainda não foi ativada. Deseja enviar a foto pelo Drive reserva de ${ownerLabel}?`,
            )
          }
          throw new Error(
            isDeveloper
              ? `A Google Drive API ainda não está ativada no projeto (${error.projectNumber || 'Firebase'}). Abra Painel administrativo → Drive (Dev) para ativar em 1 clique ou configure o Drive reserva.`
              : 'O envio direto pelo Google Drive ainda não foi ativado pelo desenvolvedor. Você pode registrar a saída sem foto por enquanto.',
          )
        }
        if (error instanceof DriveQuotaInsufficientError && preferred === 'auto' && sharedAvailable) {
          return useSharedDrive(
            `Seu Google Drive está sem espaço suficiente para esta foto. Deseja hospedá-la automaticamente no Drive compartilhado de ${ownerLabel}?`,
          )
        }
        throw error
      }
    }

    if (sharedAvailable) {
      return useSharedDrive(
        `Seu Google Drive não está conectado no momento. Deseja enviar a foto usando o Drive compartilhado de ${ownerLabel}?`,
      )
    }

    throw new WorkspaceAuthError(
      'Clique em "Conectar meu Drive" para autorizar seu Google Drive antes de enviar a foto.',
    )
  }

  async function deleteProofRecord(proof: TripProof): Promise<void> {
    if (!currentUser) return
    const canDelete = isAdmin || proof.driverUid === currentUser.uid
    if (!canDelete) return

    const canRemoveFromPersonalDrive =
      proof.hostingMode === 'own-drive' &&
      Boolean(proof.driveFileId) &&
      proof.driverUid === currentUser.uid &&
      hasGoogleWorkspaceToken(currentUser.uid)

    const confirmed = await confirmWorkspaceAction({
      title: 'Excluir comprovante',
      description: canRemoveFromPersonalDrive
        ? 'Deseja remover este registro e excluir o arquivo correspondente do seu Google Drive?'
        : 'Deseja remover este registro de comprovante da escala e da lista da administração?',
      details: [
        proof.route ? `Linha: ${proof.route}` : 'Comprovante de viagem',
        `Enviado por: ${proof.driverName}`,
      ],
      confirmLabel: 'Excluir comprovante',
      dangerous: true,
    })
    if (!confirmed) return

    if (canRemoveFromPersonalDrive) {
      await deletePersonalDriveFile(proof.driveFileId)
    }
    if (proof.storageSource === 'local') {
      saveLocalProofs(localProofs.filter((item) => item.id !== proof.id))
    } else {
      await deleteDoc(doc(firestore, 'tripProofs', proof.id))
    }
    showToast('Comprovante excluído.')
    callbacks.onProofsChange?.()
  }

  let lightboxSessionToken = 0

  function openPhotoLightbox(opts: { imageUrl: string; title: string; meta: string; externalUrl?: string; fileId?: string }) {
    const dialog = document.querySelector<HTMLDialogElement>('#photo-lightbox-dialog')
    const img = document.querySelector<HTMLImageElement>('#lightbox-image')
    const iframe = document.querySelector<HTMLIFrameElement>('#lightbox-iframe')
    const statusEl = document.querySelector<HTMLDivElement>('#lightbox-status')
    const toggleBtn = document.querySelector<HTMLButtonElement>('#lightbox-toggle-drive-preview')
    const titleEl = document.querySelector<HTMLElement>('#lightbox-title')
    const metaEl = document.querySelector<HTMLElement>('#lightbox-meta')
    const linkEl = document.querySelector<HTMLAnchorElement>('#lightbox-external-link')
    if (!dialog || !img || !titleEl || !metaEl || !linkEl) return

    lightboxSessionToken += 1
    const token = lightboxSessionToken

    const embedUrl = getDriveEmbedPreviewUrl(opts.imageUrl, opts.fileId) ||
      (opts.externalUrl ? getDriveEmbedPreviewUrl(opts.externalUrl, opts.fileId) : null)
    const candidates = getDriveImageCandidates(opts.imageUrl, opts.fileId, 1600)
    if (candidates.length === 0 && opts.imageUrl) candidates.push(opts.imageUrl)

    let candidateIndex = 0
    let showingEmbed = false

    const setStatus = (message: string | null) => {
      if (!statusEl) return
      statusEl.textContent = message || ''
      statusEl.classList.toggle('is-hidden', !message)
    }

    const showEmbedMode = (fallbackNotice?: string) => {
      if (!embedUrl || !iframe) return false
      showingEmbed = true
      img.classList.add('is-hidden')
      img.removeAttribute('src')
      iframe.classList.remove('is-hidden')
      iframe.src = embedUrl
      setStatus(fallbackNotice || null)
      if (toggleBtn) {
        toggleBtn.classList.remove('is-hidden')
        toggleBtn.textContent = 'Ver imagem direta'
      }
      return true
    }

    const tryNextImage = () => {
      if (lightboxSessionToken !== token) return
      if (candidateIndex >= candidates.length) {
        if (!showEmbedMode()) {
          img.classList.add('is-hidden')
          setStatus('Não foi possível carregar a prévia aqui. Clique em "Abrir no Drive" acima.')
        }
        return
      }
      const nextUrl = candidates[candidateIndex]
      candidateIndex += 1
      showingEmbed = false
      if (iframe) {
        iframe.classList.add('is-hidden')
        iframe.removeAttribute('src')
      }
      img.classList.remove('is-hidden')
      setStatus('Carregando visualização...')
      img.src = nextUrl
      if (toggleBtn) {
        toggleBtn.classList.toggle('is-hidden', !embedUrl)
        toggleBtn.textContent = 'Prévia do Drive'
      }
    }

    img.onload = () => {
      if (lightboxSessionToken !== token || showingEmbed) return
      setStatus(null)
    }
    img.onerror = () => {
      if (lightboxSessionToken !== token || showingEmbed) return
      tryNextImage()
    }

    if (toggleBtn) {
      toggleBtn.onclick = () => {
        if (lightboxSessionToken !== token) return
        if (showingEmbed) {
          candidateIndex = 0
          tryNextImage()
        } else {
          showEmbedMode()
        }
      }
    }

    titleEl.textContent = opts.title || 'Comprovante da viagem'
    metaEl.textContent = opts.meta || ''
    linkEl.href = opts.externalUrl || opts.imageUrl
    tryNextImage()
    dialog.showModal()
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

  function renderDevDrivePanel() {
    const root = document.querySelector<HTMLDivElement>('#dev-drive-root')
    if (!root) return

    // Strictly hidden for drivers and non-developer admins
    if (!isDeveloper) {
      root.innerHTML = ''
      return
    }

    const connected = hasGoogleWorkspaceToken(currentUser?.uid)
    const scriptUrl = getEffectiveAppsScriptUrl()
    const sharedReady = Boolean(scriptUrl) && sharedConfig.enabled !== false
    const quotaPercent = storageInfo && storageInfo.limitBytes
      ? Math.min(100, Math.round((storageInfo.usageBytes / storageInfo.limitBytes) * 100))
      : 0

    root.innerHTML = `
      <div class="workspace-top-grid">
        <article class="workspace-card">
          <div class="workspace-card-head">
            <div>
              <span class="section-kicker">DESENVOLVEDOR · DRIVE PESSOAL</span>
              <h2>Autorização do Google Drive</h2>
            </div>
            <span class="workspace-status-text ${connected ? 'is-connected' : 'is-idle'}">
              ${connected ? 'Autorizado nesta sessão' : 'Desconectado'}
            </span>
          </div>
          <p class="workspace-card-desc">
            Solicita apenas a permissão mínima (<code>drive.file</code>) para criar pastas e hospedar imagens enviadas pelo app.
          </p>
          <div class="workspace-connect-actions">
            ${renderGoogleSignInButtonHtml(
              connected ? 'Renovar autorização Drive' : 'Conectar Google Drive',
              'dev-connect-google',
            )}
            ${connected ? '<button type="button" class="secondary-button" id="dev-refresh-quota">Atualizar espaço</button>' : ''}
          </div>
          ${connected
            ? storageLoading
              ? '<p class="workspace-muted">Consultando espaço livre do Google Drive...</p>'
              : disabledApiInfo
                ? `<div class="workspace-warning">
                    <strong>Google Drive API desativada no projeto ${escapeHtml(disabledApiInfo.projectNumber || 'Firebase')}</strong>
                    <p class="workspace-warning-copy">Para permitir envios diretos pelo Google Drive dos motoristas, ative a biblioteca <code>drive.googleapis.com</code> neste projeto do Google Cloud (leva alguns segundos).</p>
                    <div class="workspace-inline-links">
                      <a class="secondary-button" href="${escapeHtml(disabledApiInfo.enableUrl)}" target="_blank" rel="noopener noreferrer">Ativar Google Drive API →</a>
                    </div>
                  </div>`
              : storageError
                ? `<p class="workspace-muted">${escapeHtml(storageError)}</p>`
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
                    </div>`
                  : ''
            : disabledApiInfo
              ? `<div class="workspace-warning">
                  <strong>Google Drive API desativada no projeto ${escapeHtml(disabledApiInfo.projectNumber || 'Firebase')}</strong>
                  <p class="workspace-warning-copy">Ative <code>drive.googleapis.com</code> no Google Cloud Console para liberar o envio direto pelo Drive.</p>
                  <div class="workspace-inline-links">
                    <a class="secondary-button" href="${escapeHtml(disabledApiInfo.enableUrl)}" target="_blank" rel="noopener noreferrer">Ativar Google Drive API →</a>
                  </div>
                </div>`
              : '<p class="workspace-muted">Conecte sua conta Google se quiser criar uma pasta compartilhada diretamente pelo painel.</p>'
          }
        </article>

        <article class="workspace-card">
          <div class="workspace-card-head">
            <div>
              <span class="section-kicker">DESENVOLVEDOR · ARMAZENAMENTO RESERVA</span>
              <h2>Drive reserva da equipe</h2>
            </div>
            <span class="workspace-status-text ${sharedReady ? 'is-connected' : 'is-idle'}">
              ${sharedReady ? 'Ativo para motoristas' : 'Desativado / sem URL'}
            </span>
          </div>
          <p class="workspace-card-desc">
            Quando um motorista enviar foto em <strong>Minhas escalas</strong> ou nos grupos sem Drive conectado ou sem espaço, o envio usa automaticamente o Apps Script abaixo. Esta seção é visível apenas para desenvolvedores.
          </p>
          ${sharedConfig.sharedFolderUrl
            ? `<div class="workspace-inline-links"><a class="secondary-button" href="${escapeHtml(sharedConfig.sharedFolderUrl)}" target="_blank" rel="noopener noreferrer">Abrir pasta no Drive</a></div>`
            : ''}
          <form id="dev-shared-config-form" class="workspace-shared-form">
            <label class="mention-pin-toggle">
              <input type="checkbox" id="dev-shared-enabled" ${sharedConfig.enabled ? 'checked' : ''}>
              <span>
                <strong>Ativar Drive reserva para motoristas</strong>
                <small>Permite hospedar comprovantes quando a conta do motorista estiver sem espaço ou desconectada.</small>
              </span>
            </label>
            <div class="workspace-shared-grid">
              <label class="form-field">
                <span class="form-field-label">Nome exibido no comprovante</span>
                <input id="dev-shared-owner" type="text" maxlength="80" value="${escapeHtml(sharedConfig.ownerName)}" placeholder="Ex.: Gabriel (Desenvolvimento)">
              </label>
              <label class="form-field">
                <span class="form-field-label">URL do Apps Script (/exec)</span>
                <input id="dev-shared-script" type="url" maxlength="500" value="${escapeHtml(sharedConfig.appsScriptUrl)}" placeholder="https://script.google.com/macros/s/.../exec">
              </label>
              <label class="form-field">
                <span class="form-field-label">ID da pasta no Google Drive</span>
                <input id="dev-shared-folder-id" type="text" maxlength="200" value="${escapeHtml(sharedConfig.sharedFolderId)}" placeholder="Opcional — usa a pasta padrão do script">
              </label>
              <label class="form-field">
                <span class="form-field-label">Link da pasta compartilhada</span>
                <input id="dev-shared-folder-url" type="url" maxlength="500" value="${escapeHtml(sharedConfig.sharedFolderUrl)}" placeholder="https://drive.google.com/drive/folders/...">
              </label>
            </div>
            <div class="workspace-shared-actions">
              ${connected ? '<button type="button" class="secondary-button" id="dev-create-shared-folder">Criar pasta no meu Drive</button>' : ''}
              <button type="submit" class="primary-button">Salvar configuração</button>
            </div>
          </form>
        </article>
      </div>
    `

    root.querySelector<HTMLButtonElement>('#dev-connect-google')?.addEventListener('click', () => {
      void connectPersonalDrive()
    })
    root.querySelector<HTMLButtonElement>('#dev-refresh-quota')?.addEventListener('click', () => {
      void refreshDriveQuota()
    })
    root.querySelector<HTMLButtonElement>('#dev-create-shared-folder')?.addEventListener('click', () => {
      void (async () => {
        try {
          const confirmed = await confirmWorkspaceAction({
            title: 'Criar pasta compartilhada no Google Drive',
            description: 'Uma pasta compartilhada de leitura será criada no seu Google Drive para receber comprovantes.',
            details: ['Pasta: Expresso Horizonte - Comprovantes Compartilhados'],
            confirmLabel: 'Criar pasta no Drive',
          })
          if (!confirmed) return
          const folder = await createSharedFolderInOwnDrive()
          const idInput = root.querySelector<HTMLInputElement>('#dev-shared-folder-id')
          const urlInput = root.querySelector<HTMLInputElement>('#dev-shared-folder-url')
          if (idInput) idInput.value = folder.id
          if (urlInput) urlInput.value = folder.webViewLink
          showToast('Pasta criada! Clique em "Salvar configuração" para gravar.')
        } catch (error) {
          showToast(error instanceof Error ? error.message : 'Erro ao criar pasta compartilhada.')
        }
      })()
    })

    root.querySelector<HTMLFormElement>('#dev-shared-config-form')?.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!isDeveloper) return
      const next: SharedDriveConfig = {
        enabled: root.querySelector<HTMLInputElement>('#dev-shared-enabled')?.checked !== false,
        ownerName: root.querySelector<HTMLInputElement>('#dev-shared-owner')?.value.trim() || 'Gabriel (Desenvolvimento)',
        appsScriptUrl: root.querySelector<HTMLInputElement>('#dev-shared-script')?.value.trim() || '',
        sharedFolderId: root.querySelector<HTMLInputElement>('#dev-shared-folder-id')?.value.trim() || '',
        sharedFolderUrl: root.querySelector<HTMLInputElement>('#dev-shared-folder-url')?.value.trim() || '',
      }
      sharedConfig = next
      saveLocalSharedConfig(next)

      if (sharedConfigRulesPending) {
        showToast('Configuração salva localmente neste navegador.')
        renderDevDrivePanel()
        return
      }
      void setDoc(doc(firestore, 'workspaceConfig', SHARED_CONFIG_DOC_ID), {
        ...next,
        updatedAt: serverTimestamp(),
      }, { merge: true }).then(() => {
        showToast('Configuração de Drive reserva salva para a equipe.')
      }).catch((error: unknown) => {
        if (isPermissionDenied(error)) {
          sharedConfigRulesPending = true
          showToast('Configuração salva localmente (aguardando publicação das regras do Firestore).')
          return
        }
        showToast(`Erro ao salvar configuração: ${firebaseErrorMessage(error)}`)
      })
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
        callbacks.onTokenStateChange?.()
        if (hasGoogleWorkspaceToken(currentUser?.uid)) {
          void refreshDriveQuota()
        } else {
          storageInfo = null
          renderDevDrivePanel()
        }
      })
      listenWorkspaceData()
      if (hasGoogleWorkspaceToken(user.uid)) {
        void refreshDriveQuota()
      }
      renderDevDrivePanel()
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
      renderDevDrivePanel()
    },
    renderDevDrivePanel,
    connectPersonalDrive,
    uploadTripProofPhoto,
    deleteProofRecord,
    openPhotoLightbox,
    getAllProofs,
    getProofsForSchedule,
    getSharedDriveConfig: () => sharedConfig,
    isSharedDriveReady: () => Boolean(getEffectiveAppsScriptUrl()) && sharedConfig.enabled !== false,
  }
}
