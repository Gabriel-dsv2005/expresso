import {
  GoogleAuthProvider,
  firebaseAuth,
  isFirebaseConfigured,
  linkWithPopup,
  reauthenticateWithPopup,
  signInWithPopup,
  type User,
} from './firebase'

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
] as const

export const MIME_GOOGLE_FOLDER = 'application/vnd.google-apps.folder'

const DEFAULT_PROOF_FOLDER_NAME = 'Expresso Horizonte - Comprovantes'
const DEFAULT_SHARED_FOLDER_NAME = 'Expresso Horizonte - Comprovantes Compartilhados'

export function extractDriveFileId(url: string, explicitFileId?: string): string {
  const direct = (explicitFileId ?? '').trim()
  if (/^[\w-]{10,}$/.test(direct)) return direct
  const raw = (url ?? '').trim()
  if (!raw) return ''
  const pathMatch =
    raw.match(/\/file\/d\/([\w-]{10,})/) ||
    raw.match(/googleusercontent\.com\/d\/([\w-]{10,})/) ||
    raw.match(/[?&]id=([\w-]{10,})/)
  return pathMatch?.[1] ?? ''
}

export function getDriveImageCandidates(url: string, explicitFileId?: string, width = 900): string[] {
  const fileId = extractDriveFileId(url, explicitFileId)
  const raw = (url ?? '').trim()
  const candidates: string[] = []
  if (fileId) {
    const encodedId = encodeURIComponent(fileId)
    candidates.push(`https://drive.google.com/thumbnail?id=${encodedId}&sz=w${width}`)
    candidates.push(`https://lh3.googleusercontent.com/d/${encodedId}=w${width}`)
  }
  if (raw && !candidates.includes(raw) && !/drive\.google\.com\/uc\?/i.test(raw)) {
    candidates.push(raw)
  }
  return candidates
}

export function getDrivePreviewThumbnailUrl(url: string, explicitFileId?: string, width = 900): string {
  return getDriveImageCandidates(url, explicitFileId, width)[0] || url
}

export function getDriveEmbedPreviewUrl(url: string, explicitFileId?: string): string | null {
  const fileId = extractDriveFileId(url, explicitFileId)
  return fileId ? `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview` : null
}

// Token kept strictly in memory only — never written to localStorage or sessionStorage.
let cachedAccessToken: string | null = null
let cachedTokenUid: string | null = null
let cachedTokenExpiresAt = 0
let cachedProofFolder: { uid: string; id: string; webViewLink: string } | null = null

const tokenListeners = new Set<() => void>()

export class WorkspaceAuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WorkspaceAuthError'
  }
}

export class DriveQuotaInsufficientError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DriveQuotaInsufficientError'
  }
}

export class DriveApiDisabledError extends Error {
  readonly projectNumber: string
  readonly enableUrl: string

  constructor(projectNumber: string, enableUrl: string) {
    const projectLabel = projectNumber ? ` (projeto ${projectNumber})` : ''
    super(`A Google Drive API ainda não foi ativada neste projeto Google Cloud${projectLabel}.`)
    this.name = 'DriveApiDisabledError'
    this.projectNumber = projectNumber
    this.enableUrl = enableUrl
  }
}

export type DriveStorageInfo = {
  userDisplayName: string
  emailAddress: string
  limitBytes: number | null
  usageBytes: number
  remainingBytes: number | null
  hasUnlimitedQuota: boolean
  isQuotaLow: boolean
}

export type WorkspaceConfirmOptions = {
  title: string
  description: string
  details?: string[]
  confirmLabel?: string
  cancelLabel?: string
  dangerous?: boolean
}

function notifyTokenListeners() {
  for (const listener of tokenListeners) {
    try {
      listener()
    } catch {
      // Ignore listener errors
    }
  }
}

export function onWorkspaceTokenChange(listener: () => void): () => void {
  tokenListeners.add(listener)
  return () => {
    tokenListeners.delete(listener)
  }
}

export function clearGoogleWorkspaceToken(): void {
  const hadToken = cachedAccessToken !== null
  cachedAccessToken = null
  cachedTokenUid = null
  cachedTokenExpiresAt = 0
  cachedProofFolder = null
  if (hadToken) notifyTokenListeners()
}

export function captureGoogleCredentialToken(result: unknown, uid?: string | null): string | null {
  try {
    const credential = GoogleAuthProvider.credentialFromResult(result as never)
    const token = credential?.accessToken ?? null
    if (token) {
      cachedAccessToken = token
      cachedTokenUid = uid ?? firebaseAuth.currentUser?.uid ?? null
      cachedTokenExpiresAt = Date.now() + 50 * 60 * 1000
      notifyTokenListeners()
    }
    return token
  } catch {
    return null
  }
}

function captureTokenFromAuthError(error: unknown, uid?: string | null): string | null {
  try {
    const credential = GoogleAuthProvider.credentialFromError(error as never)
    const token = credential?.accessToken ?? null
    if (token) {
      cachedAccessToken = token
      cachedTokenUid = uid ?? firebaseAuth.currentUser?.uid ?? null
      cachedTokenExpiresAt = Date.now() + 50 * 60 * 1000
      notifyTokenListeners()
    }
    return token
  } catch {
    return null
  }
}

export function hasGoogleWorkspaceToken(uid?: string | null): boolean {
  if (!cachedAccessToken) return false
  if (Date.now() >= cachedTokenExpiresAt) {
    clearGoogleWorkspaceToken()
    return false
  }
  const targetUid = uid ?? firebaseAuth.currentUser?.uid ?? null
  if (targetUid && cachedTokenUid && cachedTokenUid !== targetUid) {
    clearGoogleWorkspaceToken()
    return false
  }
  return true
}

export function getWorkspaceAccessToken(): string {
  if (!hasGoogleWorkspaceToken()) {
    throw new WorkspaceAuthError('Conecte sua conta Google para enviar fotos pelo seu Google Drive.')
  }
  return cachedAccessToken!
}

export function buildWorkspaceGoogleProvider(
  promptMode: 'consent' | 'select' | 'reauth' = 'consent',
  loginHint?: string | null,
) {
  const provider = new GoogleAuthProvider()
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope)
  }
  const params: Record<string, string> = {
    prompt:
      promptMode === 'reauth'
        ? 'consent'
        : promptMode === 'consent'
          ? 'consent select_account'
          : 'select_account',
  }
  if (loginHint) {
    params.login_hint = loginHint
  }
  provider.setCustomParameters(params)
  return provider
}

function userHasGoogleProvider(user: User): boolean {
  return Array.isArray(user.providerData) && user.providerData.some((item) => item?.providerId === 'google.com')
}

function authErrorCode(error: unknown): string {
  return typeof error === 'object' && error && 'code' in error
    ? String((error as { code: unknown }).code)
    : ''
}

export async function connectGoogleWorkspace(): Promise<{ user: User; token: string | null }> {
  if (!isFirebaseConfigured) {
    throw new WorkspaceAuthError(
      'A integração com o Google Drive exige o Firebase Auth configurado com provedor Google neste projeto.',
    )
  }

  const currentUser = firebaseAuth.currentUser
  let result: Awaited<ReturnType<typeof signInWithPopup>> | null = null
  let errorToken: string | null = null

  try {
    if (currentUser && !currentUser.isAnonymous) {
      if (userHasGoogleProvider(currentUser)) {
        const provider = buildWorkspaceGoogleProvider('reauth', currentUser.email)
        result = await reauthenticateWithPopup(currentUser, provider)
      } else {
        const provider = buildWorkspaceGoogleProvider('consent', currentUser.email)
        try {
          result = await linkWithPopup(currentUser, provider)
        } catch (err) {
          const code = authErrorCode(err)
          if (code === 'auth/provider-already-linked') {
            result = await reauthenticateWithPopup(currentUser, buildWorkspaceGoogleProvider('reauth', currentUser.email))
          } else if (code === 'auth/credential-already-in-use' || code === 'auth/account-exists-with-different-credential') {
            errorToken = captureTokenFromAuthError(err, currentUser.uid)
            if (!errorToken) {
              throw new WorkspaceAuthError(
                'Essa conta Google já está vinculada a outro usuário no app. Você pode usar o Drive compartilhado automaticamente ou entrar com o botão Google na tela inicial.',
              )
            }
          } else if (code === 'auth/email-already-in-use') {
            errorToken = captureTokenFromAuthError(err, currentUser.uid)
            if (!errorToken) {
              throw new WorkspaceAuthError(
                'Já existe um cadastro com esse e-mail Google. Entre pelo botão Google na tela inicial ou use o Drive compartilhado.',
              )
            }
          } else {
            throw err
          }
        }
      }
    } else {
      result = await signInWithPopup(firebaseAuth, buildWorkspaceGoogleProvider('select'))
    }
  } catch (err) {
    if (err instanceof WorkspaceAuthError) throw err
    const code = authErrorCode(err)
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new WorkspaceAuthError('Janela do Google fechada antes de concluir. Tente novamente quando quiser.')
    }
    if (code === 'auth/user-mismatch') {
      const expected = currentUser?.email ? ` (${currentUser.email})` : ''
      throw new WorkspaceAuthError(
        `Você selecionou uma conta Google diferente da sessão atual${expected}. Escolha a mesma conta ou use o Drive compartilhado.`,
      )
    }
    if (code === 'auth/popup-blocked') {
      throw new WorkspaceAuthError('O navegador bloqueou a janela do Google. Libere popups para este site e tente novamente.')
    }
    if (code === 'auth/operation-not-allowed') {
      throw new WorkspaceAuthError('O login com Google não está habilitado neste projeto Firebase.')
    }
    if (code === 'auth/unauthorized-domain') {
      throw new WorkspaceAuthError('Este domínio ainda não está autorizado no Firebase Authentication.')
    }
    throw err
  }

  if (errorToken && currentUser) {
    return { user: currentUser, token: errorToken }
  }

  const token = result ? captureGoogleCredentialToken(result, result.user.uid) : null
  if (!token || !result) {
    throw new WorkspaceAuthError('Não foi possível obter a autorização do Google Drive. Tente novamente.')
  }
  return { user: result.user, token }
}

export function confirmWorkspaceAction(options: WorkspaceConfirmOptions): Promise<boolean> {
  const dialog = document.querySelector<HTMLDialogElement>('#workspace-confirm-dialog')
  const titleEl = document.querySelector<HTMLElement>('#workspace-confirm-title')
  const descEl = document.querySelector<HTMLElement>('#workspace-confirm-description')
  const listEl = document.querySelector<HTMLUListElement>('#workspace-confirm-details')
  const confirmBtn = document.querySelector<HTMLButtonElement>('#workspace-confirm-accept')
  const cancelBtn = document.querySelector<HTMLButtonElement>('#workspace-confirm-cancel')

  if (!dialog || !titleEl || !descEl || !listEl || !confirmBtn || !cancelBtn) {
    return Promise.resolve(false)
  }

  titleEl.textContent = options.title
  descEl.textContent = options.description
  listEl.replaceChildren()
  if (options.details && options.details.length > 0) {
    listEl.hidden = false
    for (const detail of options.details) {
      const li = document.createElement('li')
      li.textContent = detail
      listEl.append(li)
    }
  } else {
    listEl.hidden = true
  }

  confirmBtn.textContent = options.confirmLabel || 'Confirmar ação'
  cancelBtn.textContent = options.cancelLabel || 'Cancelar'
  confirmBtn.classList.toggle('danger', Boolean(options.dangerous))

  return new Promise((resolve) => {
    let settled = false
    const finish = (accepted: boolean) => {
      if (settled) return
      settled = true
      confirmBtn.removeEventListener('click', onConfirm)
      cancelBtn.removeEventListener('click', onCancel)
      dialog.removeEventListener('cancel', onCancelEvent)
      if (dialog.open) dialog.close()
      resolve(accepted)
    }
    const onConfirm = () => finish(true)
    const onCancel = () => finish(false)
    const onCancelEvent = (event: Event) => {
      event.preventDefault()
      finish(false)
    }

    confirmBtn.addEventListener('click', onConfirm)
    cancelBtn.addEventListener('click', onCancel)
    dialog.addEventListener('cancel', onCancelEvent)
    dialog.showModal()
  })
}

async function googleApiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = getWorkspaceAccessToken()
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(url, { ...init, headers })

  if (response.status === 401) {
    clearGoogleWorkspaceToken()
    throw new WorkspaceAuthError('Sua autorização do Google Drive expirou. Clique para conectar sua conta Google novamente.')
  }
  return response
}

async function parseGoogleErrorMessage(response: Response): Promise<{
  message: string
  reason: string
  disabledProjectNumber?: string
  enableApiUrl?: string
}> {
  try {
    const json = (await response.json()) as {
      error?: {
        message?: string
        errors?: Array<{ reason?: string; message?: string }>
      }
    }
    const reason = json.error?.errors?.[0]?.reason ?? ''
    const message = json.error?.message || `Erro HTTP ${response.status}`
    const disabledMatch = message.match(/has not been used in project (\d+)|disabled.*project[= ](\d+)/i)
    const urlMatch = message.match(/https:\/\/console\.[^\s)]+/i)
    const isApiDisabled =
      reason === 'accessNotConfigured' ||
      reason === 'API_KEY_SERVICE_BLOCKED' ||
      Boolean(disabledMatch) ||
      /drive\.googleapis\.com/i.test(message) && /disabled|not been used/i.test(message)
    const disabledProjectNumber = disabledMatch?.[1] || disabledMatch?.[2] || ''
    const enableApiUrl = isApiDisabled
      ? (urlMatch?.[0] || (disabledProjectNumber
        ? `https://console.cloud.google.com/apis/library/drive.googleapis.com?project=${disabledProjectNumber}`
        : 'https://console.cloud.google.com/apis/library/drive.googleapis.com'))
      : undefined
    return {
      message,
      reason,
      ...(isApiDisabled ? { disabledProjectNumber, enableApiUrl } : {}),
    }
  } catch {
    return { message: `Erro HTTP ${response.status}`, reason: '' }
  }
}

function throwIfDriveApiDisabled(err: { enableApiUrl?: string; disabledProjectNumber?: string }) {
  if (err.enableApiUrl) {
    throw new DriveApiDisabledError(err.disabledProjectNumber ?? '', err.enableApiUrl)
  }
}

export async function getDriveStorageInfo(): Promise<DriveStorageInfo> {
  const response = await googleApiFetch(
    'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)',
  )
  if (!response.ok) {
    const err = await parseGoogleErrorMessage(response)
    throwIfDriveApiDisabled(err)
    throw new Error(`Não foi possível consultar o espaço do Google Drive: ${err.message}`)
  }

  const data = (await response.json()) as {
    user?: { displayName?: string; emailAddress?: string }
    storageQuota?: { limit?: string; usage?: string }
  }

  const usageBytes = Number(data.storageQuota?.usage ?? 0) || 0
  const rawLimit = data.storageQuota?.limit ? Number(data.storageQuota.limit) : null
  const hasUnlimitedQuota = rawLimit === null || !Number.isFinite(rawLimit) || rawLimit <= 0
  const limitBytes = hasUnlimitedQuota ? null : rawLimit
  const remainingBytes = limitBytes === null ? null : Math.max(0, limitBytes - usageBytes)
  const isQuotaLow = remainingBytes !== null && remainingBytes < 50 * 1024 * 1024

  return {
    userDisplayName: data.user?.displayName || 'Conta Google',
    emailAddress: data.user?.emailAddress || '',
    limitBytes,
    usageBytes,
    remainingBytes,
    hasUnlimitedQuota,
    isQuotaLow,
  }
}

export async function findOrCreateFolder(folderName: string): Promise<{ id: string; webViewLink: string }> {
  const safeQueryName = folderName.replace(/'/g, "\\'")
  const q = `name='${safeQueryName}' and mimeType='${MIME_GOOGLE_FOLDER}' and trashed=false`
  const searchRes = await googleApiFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,webViewLink)&pageSize=5`,
  )
  if (!searchRes.ok) {
    const err = await parseGoogleErrorMessage(searchRes)
    throwIfDriveApiDisabled(err)
    throw new Error(`Erro ao buscar pasta no Google Drive: ${err.message}`)
  }
  const searchJson = (await searchRes.json()) as {
    files?: Array<{ id: string; webViewLink?: string }>
  }
  const existing = searchJson.files?.[0]
  if (existing?.id) {
    return {
      id: existing.id,
      webViewLink: existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
    }
  }

  const createRes = await googleApiFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,webViewLink',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: folderName,
        mimeType: MIME_GOOGLE_FOLDER,
      }),
    },
  )
  if (!createRes.ok) {
    const err = await parseGoogleErrorMessage(createRes)
    throwIfDriveApiDisabled(err)
    if (err.reason === 'storageQuotaExceeded') {
      throw new DriveQuotaInsufficientError('Sem espaço disponível no seu Google Drive.')
    }
    throw new Error(`Erro ao criar pasta no Google Drive: ${err.message}`)
  }

  const created = (await createRes.json()) as { id: string; webViewLink?: string }
  return {
    id: created.id,
    webViewLink: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
  }
}

export async function makeFileReadableByLink(fileId: string): Promise<void> {
  const res = await googleApiFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    },
  )
  if (!res.ok) {
    const err = await parseGoogleErrorMessage(res)
    throwIfDriveApiDisabled(err)
    throw new Error(`Arquivo salvo, mas não foi possível compartilhar o link: ${err.message}`)
  }
}

export async function createSharedFolderInOwnDrive(
  folderName = DEFAULT_SHARED_FOLDER_NAME,
): Promise<{ id: string; webViewLink: string }> {
  const folder = await findOrCreateFolder(folderName)
  try {
    await makeFileReadableByLink(folder.id)
  } catch {
    // Non-fatal if workspace domain restricts anyone-with-link sharing
  }
  return folder
}

export async function optimizeImageForUpload(file: File): Promise<File> {
  if (file.type === 'image/gif' || file.size <= 450 * 1024) {
    return file
  }
  try {
    const bitmap = await createImageBitmap(file)
    try {
      const maxDimension = 1600
      const longestSide = Math.max(bitmap.width, bitmap.height)
      const scale = longestSide > maxDimension ? maxDimension / longestSide : 1
      const targetWidth = Math.max(1, Math.round(bitmap.width * scale))
      const targetHeight = Math.max(1, Math.round(bitmap.height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = targetWidth
      canvas.height = targetHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) return file
      ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight)

      const encode = (mime: string, quality: number) =>
        new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality))

      const webpBlob = await encode('image/webp', 0.86)
      const bestBlob = webpBlob && webpBlob.size > 0 && webpBlob.type === 'image/webp'
        ? webpBlob
        : await encode('image/jpeg', 0.86)
      if (!bestBlob || bestBlob.size >= file.size * 0.92) {
        return file
      }
      const ext = bestBlob.type === 'image/webp' ? 'webp' : 'jpg'
      const base = file.name.replace(/\.[^.]+$/, '') || 'comprovante'
      return new File([bestBlob], `${base}.${ext}`, {
        type: bestBlob.type,
        lastModified: file.lastModified,
      })
    } finally {
      bitmap.close()
    }
  } catch {
    return file
  }
}

async function getProofFolderCached(): Promise<{ id: string; webViewLink: string }> {
  const uid = firebaseAuth.currentUser?.uid ?? 'anon'
  if (cachedProofFolder && cachedProofFolder.uid === uid) {
    return { id: cachedProofFolder.id, webViewLink: cachedProofFolder.webViewLink }
  }
  const folder = await findOrCreateFolder(DEFAULT_PROOF_FOLDER_NAME)
  cachedProofFolder = { uid, id: folder.id, webViewLink: folder.webViewLink }
  return folder
}

export async function uploadProofToPersonalDrive(
  file: File,
  meta: { route?: string; prefix?: string },
): Promise<{ fileId: string; imageUrl: string; webViewLink: string; ownerName: string }> {
  let ownerName = firebaseAuth.currentUser?.displayName || 'Minha conta Google'

  const [storageResult, folderResult] = await Promise.allSettled([
    getDriveStorageInfo(),
    getProofFolderCached(),
  ])

  if (storageResult.status === 'fulfilled') {
    const storage = storageResult.value
    ownerName = storage.userDisplayName || ownerName
    if (
      !storage.hasUnlimitedQuota &&
      storage.remainingBytes !== null &&
      storage.remainingBytes < file.size + 512 * 1024
    ) {
      throw new DriveQuotaInsufficientError('Espaço insuficiente no seu Google Drive pessoal.')
    }
  } else {
    const err = storageResult.reason
    if (
      err instanceof DriveQuotaInsufficientError ||
      err instanceof DriveApiDisabledError ||
      err instanceof WorkspaceAuthError
    ) {
      throw err
    }
  }

  if (folderResult.status === 'rejected') {
    throw folderResult.reason
  }
  const folder = folderResult.value

  const sanitizedBase = file.name.replace(/[^\w.-]/g, '_').slice(0, 70) || 'comprovante.png'
  const prefixTag = meta.prefix ? `${meta.prefix.replace(/[^\w-]/g, '')}_` : ''
  const routeTag = meta.route ? `${meta.route.replace(/[^\w-]/g, '_').slice(0, 28)}_` : ''
  const uploadName = `${routeTag}${prefixTag}${sanitizedBase}`

  const boundary = `expresso_${crypto.randomUUID().replace(/-/g, '')}`
  const metadataPart = JSON.stringify({
    name: uploadName,
    parents: [folder.id],
    description: [
      'Comprovante de viagem — Expresso Horizonte',
      meta.route ? `Linha: ${meta.route}` : '',
      meta.prefix ? `Prefixo: ${meta.prefix}` : '',
    ].filter(Boolean).join(' | '),
  })

  const fileBytes = new Uint8Array(await file.arrayBuffer())
  const encoder = new TextEncoder()
  const headerBytes = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataPart}\r\n` +
    `--${boundary}\r\nContent-Type: ${file.type || 'image/jpeg'}\r\n\r\n`,
  )
  const footerBytes = encoder.encode(`\r\n--${boundary}--`)

  const body = new Uint8Array(headerBytes.length + fileBytes.length + footerBytes.length)
  body.set(headerBytes, 0)
  body.set(fileBytes, headerBytes.length)
  body.set(footerBytes, headerBytes.length + fileBytes.length)

  const uploadRes = await googleApiFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  )

  if (!uploadRes.ok) {
    const err = await parseGoogleErrorMessage(uploadRes)
    throwIfDriveApiDisabled(err)
    if (err.reason === 'storageQuotaExceeded') {
      throw new DriveQuotaInsufficientError('Seu Google Drive atingiu o limite de armazenamento.')
    }
    throw new Error(`Não foi possível enviar a foto para o seu Google Drive: ${err.message}`)
  }

  const uploaded = (await uploadRes.json()) as { id: string; webViewLink?: string }
  try {
    await makeFileReadableByLink(uploaded.id)
  } catch {
    // Non-fatal if Workspace policy blocks public link sharing
  }

  return {
    fileId: uploaded.id,
    imageUrl: getDrivePreviewThumbnailUrl('', uploaded.id, 1600),
    webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
    ownerName,
  }
}

export async function deletePersonalDriveFile(fileId: string): Promise<void> {
  const res = await googleApiFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    { method: 'DELETE' },
  )
  if (!res.ok && res.status !== 404) {
    const err = await parseGoogleErrorMessage(res)
    throw new Error(`Não foi possível excluir o arquivo no Google Drive: ${err.message}`)
  }
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return 'Ilimitado'
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  const mb = kb / 1024
  if (mb < 1024) return `${mb.toFixed(1)} MB`
  const gb = mb / 1024
  return `${gb.toFixed(2)} GB`
}
