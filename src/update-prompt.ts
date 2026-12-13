type VersionResponse = {
  version: string
}

function isVersionResponse(value: unknown): value is VersionResponse {
  return typeof value === 'object' &&
    value !== null &&
    'version' in value &&
    typeof value.version === 'string' &&
    value.version.length > 0
}

export function startUpdatePrompt() {
  if (import.meta.env.DEV) return

  const prompt = document.createElement('aside')
  prompt.className = 'update-prompt'
  prompt.setAttribute('role', 'status')
  prompt.setAttribute('aria-live', 'polite')
  prompt.hidden = true

  const copy = document.createElement('div')
  copy.className = 'update-prompt-copy'

  const title = document.createElement('strong')
  title.textContent = 'Atualização disponível'

  const message = document.createElement('span')
  message.textContent = 'Uma nova versão do site está pronta.'

  const updateButton = document.createElement('button')
  updateButton.type = 'button'
  updateButton.textContent = 'Atualizar agora'
  updateButton.addEventListener('click', () => window.location.reload())

  copy.append(title, message)
  prompt.append(copy, updateButton)
  document.body.append(prompt)

  let checkInProgress = false
  const versionUrl = new URL(`${import.meta.env.BASE_URL}version.json`, window.location.origin)

  async function checkForUpdate() {
    if (checkInProgress || document.visibilityState === 'hidden') return
    checkInProgress = true

    try {
      const requestUrl = new URL(versionUrl)
      requestUrl.searchParams.set('check', String(Date.now()))
      const response = await fetch(requestUrl, { cache: 'no-store' })
      if (!response.ok) throw new Error(`A verificação de atualização respondeu com HTTP ${response.status}.`)

      const payload: unknown = await response.json()
      if (!isVersionResponse(payload)) throw new Error('O arquivo version.json não contém uma versão válida.')

      if (payload.version !== __APP_VERSION__) {
        prompt.hidden = false
        prompt.classList.add('visible')
      }
    } catch (error) {
      console.error('Não foi possível verificar se há uma atualização do site.', error)
    } finally {
      checkInProgress = false
    }
  }

  void checkForUpdate()
  window.setInterval(() => void checkForUpdate(), 60_000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdate()
  })
}
