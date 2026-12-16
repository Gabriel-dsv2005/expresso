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
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/documents.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
] as const

export const MIME_GOOGLE_DOC = 'application/vnd.google-apps.document'
export const MIME_GOOGLE_SHEET = 'application/vnd.google-apps.spreadsheet'
export const MIME_GOOGLE_FOLDER = 'application/vnd.google-apps.folder'

const DEFAULT_PROOF_FOLDER_NAME = 'Expresso Horizonte - Comprovantes'
const DEFAULT_SHARED_FOLDER_NAME = 'Expresso Horizonte - Comprovantes Compartilhados'

// Token kept strictly in memory only — never written to localStorage or sessionStorage.
let cachedAccessToken: string | null = null
let cachedTokenUid: string | null = null
let cachedTokenExpiresAt = 0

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

export type DriveStorageInfo = {
  userDisplayName: string
  emailAddress: string
  limitBytes: number | null
  usageBytes: number
  remainingBytes: number | null
  hasUnlimitedQuota: boolean
  isQuotaLow: boolean
}

export type WorkspaceFileItem = {
  id: string
  name: string
  modifiedTime: string
  webViewLink: string
}

export type SpreadsheetTabInfo = {
  sheetId: number
  title: string
}

export type SpreadsheetMetadata = {
  spreadsheetId: string
  title: string
  sheets: SpreadsheetTabInfo[]
  webViewLink: string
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
    throw new WorkspaceAuthError('Conecte sua conta Google Workspace para acessar o Drive, Docs e Planilhas.')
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
      'A integração com Google Drive, Docs e Sheets exige o Firebase Auth configurado com provedor Google neste projeto.',
    )
  }

  const currentUser = firebaseAuth.currentUser
  let result: Awaited<ReturnType<typeof signInWithPopup>>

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
          } else if (code === 'auth/credential-already-in-use') {
            result = await signInWithPopup(firebaseAuth, buildWorkspaceGoogleProvider('select'))
          } else {
            throw err
          }
        }
      }
    } else {
      result = await signInWithPopup(firebaseAuth, buildWorkspaceGoogleProvider('select'))
    }
  } catch (err) {
    const code = authErrorCode(err)
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new WorkspaceAuthError('Janela do Google fechada antes de concluir. Tente novamente quando quiser.')
    }
    if (code === 'auth/user-mismatch') {
      const expected = currentUser?.email ? ` (${currentUser.email})` : ''
      throw new WorkspaceAuthError(
        `Você selecionou outra conta Google diferente da sua sessão atual${expected}. Selecione a mesma conta ou saia e entre com a conta desejada.`,
      )
    }
    if (code === 'auth/popup-blocked') {
      throw new WorkspaceAuthError('O navegador bloqueou o popup do Google. Libere popups para este site e tente novamente.')
    }
    throw err
  }

  const token = captureGoogleCredentialToken(result, result.user.uid)
  if (!token) {
    throw new WorkspaceAuthError('Não foi possível obter a permissão do Google Workspace. Tente conectar novamente.')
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
    throw new WorkspaceAuthError('Sua autorização do Google Workspace expirou. Clique em "Conectar Google Workspace" para renovar.')
  }
  return response
}

async function parseGoogleErrorMessage(response: Response): Promise<{ message: string; reason: string }> {
  try {
    const json = (await response.json()) as {
      error?: {
        message?: string
        errors?: Array<{ reason?: string; message?: string }>
      }
    }
    const reason = json.error?.errors?.[0]?.reason ?? ''
    const message = json.error?.message || `Erro HTTP ${response.status}`
    return { message, reason }
  } catch {
    return { message: `Erro HTTP ${response.status}`, reason: '' }
  }
}

export async function getDriveStorageInfo(): Promise<DriveStorageInfo> {
  const response = await googleApiFetch(
    'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)',
  )
  if (!response.ok) {
    const err = await parseGoogleErrorMessage(response)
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

export async function uploadProofToPersonalDrive(
  file: File,
  meta: { route?: string; prefix?: string },
): Promise<{ fileId: string; imageUrl: string; webViewLink: string; ownerName: string }> {
  const storage = await getDriveStorageInfo()
  if (
    !storage.hasUnlimitedQuota &&
    storage.remainingBytes !== null &&
    storage.remainingBytes < file.size + 512 * 1024
  ) {
    throw new DriveQuotaInsufficientError('Espaço insuficiente no seu Google Drive pessoal.')
  }

  const folder = await findOrCreateFolder(DEFAULT_PROOF_FOLDER_NAME)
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
    imageUrl: `https://drive.google.com/uc?export=view&id=${encodeURIComponent(uploaded.id)}`,
    webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
    ownerName: storage.userDisplayName,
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

export async function listWorkspaceFiles(mimeType: string): Promise<WorkspaceFileItem[]> {
  const q = `mimeType='${mimeType}' and trashed=false`
  const res = await googleApiFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&pageSize=25&fields=files(id,name,modifiedTime,webViewLink)`,
  )
  if (!res.ok) {
    const err = await parseGoogleErrorMessage(res)
    throw new Error(`Erro ao listar arquivos do Google Drive: ${err.message}`)
  }
  const data = (await res.json()) as {
    files?: Array<{ id: string; name?: string; modifiedTime?: string; webViewLink?: string }>
  }
  return (data.files ?? []).map((item) => ({
    id: item.id,
    name: item.name || 'Sem título',
    modifiedTime: item.modifiedTime || '',
    webViewLink: item.webViewLink || '',
  }))
}

type DocStructuralElement = {
  endIndex?: number
  paragraph?: {
    elements?: Array<{
      textRun?: { content?: string }
    }>
  }
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{
        content?: DocStructuralElement[]
      }>
    }>
  }
}

function extractTextFromDocElements(elements: DocStructuralElement[] | undefined): string {
  if (!Array.isArray(elements)) return ''
  const parts: string[] = []
  for (const el of elements) {
    if (el.paragraph?.elements) {
      let line = ''
      for (const run of el.paragraph.elements) {
        if (typeof run.textRun?.content === 'string') {
          line += run.textRun.content
        }
      }
      if (line) parts.push(line)
    } else if (el.table?.tableRows) {
      for (const row of el.table.tableRows) {
        const cellTexts = (row.tableCells ?? []).map((cell) => extractTextFromDocElements(cell.content).trim())
        if (cellTexts.some(Boolean)) {
          parts.push(`${cellTexts.join(' | ')}\n`)
        }
      }
    }
  }
  return parts.join('')
}

export async function getDocContent(docId: string): Promise<{
  documentId: string
  title: string
  text: string
  endIndex: number
  webViewLink: string
}> {
  const res = await googleApiFetch(`https://docs.googleapis.com/v1/documents/${encodeURIComponent(docId)}`)
  if (!res.ok) {
    const err = await parseGoogleErrorMessage(res)
    throw new Error(`Não foi possível abrir o Google Doc: ${err.message}`)
  }
  const doc = (await res.json()) as {
    documentId: string
    title?: string
    body?: { content?: DocStructuralElement[] }
  }
  const content = doc.body?.content ?? []
  const lastEl = content[content.length - 1]
  const endIndex = Math.max(1, (lastEl?.endIndex ?? 2) - 1)
  return {
    documentId: doc.documentId,
    title: doc.title || 'Documento sem título',
    text: extractTextFromDocElements(content).trim(),
    endIndex,
    webViewLink: `https://docs.google.com/document/d/${encodeURIComponent(doc.documentId)}/edit`,
  }
}

export async function createOperationalDoc(title: string, bodyText: string): Promise<{
  documentId: string
  title: string
  webViewLink: string
}> {
  const createRes = await googleApiFetch('https://docs.googleapis.com/v1/documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  })
  if (!createRes.ok) {
    const err = await parseGoogleErrorMessage(createRes)
    throw new Error(`Não foi possível criar o Google Doc: ${err.message}`)
  }
  const created = (await createRes.json()) as { documentId: string; title?: string }

  if (bodyText.trim()) {
    const updateRes = await googleApiFetch(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(created.documentId)}:batchUpdate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: [
            {
              insertText: {
                location: { index: 1 },
                text: bodyText,
              },
            },
          ],
        }),
      },
    )
    if (!updateRes.ok) {
      const err = await parseGoogleErrorMessage(updateRes)
      throw new Error(`Documento criado, mas houve erro ao preencher o texto: ${err.message}`)
    }
  }

  return {
    documentId: created.documentId,
    title: created.title || title,
    webViewLink: `https://docs.google.com/document/d/${encodeURIComponent(created.documentId)}/edit`,
  }
}

export async function appendToOperationalDoc(docId: string, textToAppend: string): Promise<void> {
  const current = await getDocContent(docId)
  const prefix = current.text.length > 0 ? '\n\n' : ''
  const res = await googleApiFetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(docId)}:batchUpdate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [
          {
            insertText: {
              location: { index: current.endIndex },
              text: `${prefix}${textToAppend}`,
            },
          },
        ],
      }),
    },
  )
  if (!res.ok) {
    const err = await parseGoogleErrorMessage(res)
    throw new Error(`Não foi possível atualizar o Google Doc: ${err.message}`)
  }
}

export async function getSpreadsheetMetadata(spreadsheetId: string): Promise<SpreadsheetMetadata> {
  const res = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
  )
  if (!res.ok) {
    const err = await parseGoogleErrorMessage(res)
    throw new Error(`Não foi possível carregar os metadados da planilha: ${err.message}`)
  }
  const data = (await res.json()) as {
    spreadsheetId: string
    spreadsheetUrl?: string
    properties?: { title?: string }
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>
  }
  const sheets: SpreadsheetTabInfo[] = (data.sheets ?? [])
    .filter((s) => typeof s.properties?.title === 'string' && Boolean(s.properties.title))
    .map((s, idx) => ({
      sheetId: typeof s.properties?.sheetId === 'number' ? s.properties.sheetId : idx,
      title: s.properties!.title!,
    }))

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Planilha sem título',
    sheets,
    webViewLink: data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${encodeURIComponent(data.spreadsheetId)}/edit`,
  }
}

export async function getSheetValues(
  spreadsheetId: string,
  sheetTitle: string,
  range = 'A1:Z150',
): Promise<string[][]> {
  const escapedTab = sheetTitle.replace(/'/g, "''")
  const fullRange = `'${escapedTab}'!${range}`
  const res = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(fullRange)}`,
  )
  if (!res.ok) {
    const err = await parseGoogleErrorMessage(res)
    throw new Error(`Não foi possível ler os dados da aba "${sheetTitle}": ${err.message}`)
  }
  const data = (await res.json()) as { values?: unknown[][] }
  return (data.values ?? []).map((row) => row.map((cell) => (cell == null ? '' : String(cell))))
}

export async function createControlSpreadsheet(
  title: string,
  tabs: Array<{ title: string; rows: string[][] }>,
): Promise<SpreadsheetMetadata> {
  const safeTabs = tabs.length > 0 ? tabs : [{ title: 'Resumo', rows: [['Registro']] }]
  const createRes = await googleApiFetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title },
      sheets: safeTabs.map((tab) => ({
        properties: { title: tab.title },
      })),
    }),
  })
  if (!createRes.ok) {
    const err = await parseGoogleErrorMessage(createRes)
    throw new Error(`Não foi possível criar a planilha no Google Sheets: ${err.message}`)
  }
  const created = (await createRes.json()) as {
    spreadsheetId: string
    spreadsheetUrl?: string
    properties?: { title?: string }
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>
  }

  const valueData = safeTabs
    .filter((tab) => tab.rows.length > 0)
    .map((tab) => ({
      range: `'${tab.title.replace(/'/g, "''")}'!A1`,
      values: tab.rows,
    }))

  if (valueData.length > 0) {
    const batchRes = await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(created.spreadsheetId)}/values:batchUpdate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: valueData,
        }),
      },
    )
    if (!batchRes.ok) {
      const err = await parseGoogleErrorMessage(batchRes)
      throw new Error(`Planilha criada, mas houve erro ao preencher as linhas: ${err.message}`)
    }
  }

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || title,
    sheets: (created.sheets ?? []).map((s, idx) => ({
      sheetId: typeof s.properties?.sheetId === 'number' ? s.properties.sheetId : idx,
      title: s.properties?.title || safeTabs[idx]?.title || `Aba ${idx + 1}`,
    })),
    webViewLink:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${encodeURIComponent(created.spreadsheetId)}/edit`,
  }
}

export async function appendRowsToSheet(
  spreadsheetId: string,
  sheetTitle: string,
  rows: string[][],
): Promise<void> {
  if (rows.length === 0) return
  const escapedTab = sheetTitle.replace(/'/g, "''")
  const range = `'${escapedTab}'!A1`
  const res = await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        values: rows,
      }),
    },
  )
  if (!res.ok) {
    const err = await parseGoogleErrorMessage(res)
    throw new Error(`Não foi possível adicionar linhas na aba "${sheetTitle}": ${err.message}`)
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
