type DriveUploadResult = {
  imageUrl: string
  fileId: string
}

type UploadMessage = {
  type: 'drive-image-upload'
  nonce: string
  ok: boolean
  imageUrl?: string
  fileId?: string
  error?: string
}

const maxImageBytes = 6 * 1024 * 1024
const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Não foi possível ler a imagem selecionada.'))
        return
      }
      const separator = reader.result.indexOf(',')
      if (separator < 0) {
        reject(new Error('O arquivo de imagem está em um formato inválido.'))
        return
      }
      resolve(reader.result.slice(separator + 1))
    }, { once: true })
    reader.addEventListener('error', () => reject(new Error('Não foi possível ler a imagem selecionada.')), { once: true })
    reader.readAsDataURL(file)
  })
}

type DriveUploadPayloadOptions = {
  endpointUrl?: string
  purpose?: 'announcement' | 'trip-proof'
  route?: string
  prefix?: string
  targetFolderId?: string
}

async function performDriveUpload(
  file: File,
  idToken: string,
  options: DriveUploadPayloadOptions = {},
): Promise<DriveUploadResult> {
  const configuredUrl = (options.endpointUrl?.trim() || import.meta.env.VITE_GOOGLE_APPS_SCRIPT_URL || '').trim()
  if (!configuredUrl) {
    throw new Error('O Drive compartilhado da administração ainda não possui uma URL do Apps Script configurada.')
  }
  if (file.size === 0 || file.size > maxImageBytes) {
    throw new Error('A imagem deve ter até 6 MB.')
  }
  if (!allowedImageTypes.has(file.type)) {
    throw new Error('Envie uma imagem JPG, PNG, WebP ou GIF.')
  }

  const endpoint = new URL(configuredUrl)
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.hostname !== 'script.google.com' ||
    !/^\/macros\/s\/[^/]+\/exec$/.test(endpoint.pathname)
  ) {
    throw new Error('O endereço configurado do Apps Script não é uma URL publicada válida.')
  }

  const nonce = crypto.randomUUID()
  const iframe = document.createElement('iframe')
  iframe.name = `drive-upload-${nonce}`
  iframe.title = 'Envio seguro de imagem'
  iframe.hidden = true
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = endpoint.toString()
  form.target = iframe.name
  form.hidden = true
  const payload = document.createElement('input')
  payload.type = 'hidden'
  payload.name = 'payload'
  payload.value = JSON.stringify({
    nonce,
    idToken,
    purpose: options.purpose ?? 'announcement',
    route: options.route ?? '',
    prefix: options.prefix ?? '',
    targetFolderId: options.targetFolderId ?? '',
    fileName: file.name,
    mimeType: file.type,
    base64: await readFileAsBase64(file),
  })
  form.append(payload)

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timeout)
      window.removeEventListener('message', onMessage)
      form.remove()
      iframe.remove()
    }
    const timeout = window.setTimeout(() => {
      cleanup()
      reject(new Error('O Apps Script não respondeu ao envio da imagem. Verifique a implantação e tente novamente.'))
    }, 90000)
    const onMessage = (event: MessageEvent<UploadMessage>) => {
      if (event.origin !== 'null') {
        try {
          const origin = new URL(event.origin)
          if (origin.protocol !== 'https:' || !(
            origin.hostname === 'script.google.com' ||
            origin.hostname.endsWith('.googleusercontent.com')
          )) return
        } catch {
          return
        }
      }
      const message = event.data
      if (!message || message.type !== 'drive-image-upload' || message.nonce !== nonce) return
      cleanup()
      if (!message.ok || !message.imageUrl || !message.fileId) {
        reject(new Error(message.error || 'Não foi possível enviar a imagem para o Google Drive.'))
        return
      }
      const normalizedUrl = /^[\w-]{10,}$/.test(message.fileId)
        ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(message.fileId)}&sz=w1600`
        : message.imageUrl
      resolve({ imageUrl: normalizedUrl, fileId: message.fileId })
    }

    window.addEventListener('message', onMessage)
    document.body.append(iframe, form)
    form.submit()
  })
}

export async function uploadImageToDrive(file: File, idToken: string): Promise<DriveUploadResult> {
  return performDriveUpload(file, idToken, { purpose: 'announcement' })
}

export async function uploadProofToSharedDrive(
  file: File,
  idToken: string,
  options: { endpointUrl?: string; route?: string; prefix?: string; targetFolderId?: string } = {},
): Promise<DriveUploadResult> {
  return performDriveUpload(file, idToken, {
    purpose: 'trip-proof',
    endpointUrl: options.endpointUrl,
    route: options.route,
    prefix: options.prefix,
    targetFolderId: options.targetFolderId,
  })
}

