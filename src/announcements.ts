import type { Timestamp } from 'firebase/firestore'
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  firebaseAuth,
  firestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from './firebase'
import { uploadImageToDrive } from './drive-upload'
import { firebaseErrorMessage } from './firebase-errors'
import { escapeHtml } from './html'
import { renderMarkdown } from './markdown'

type Announcement = {
  id: string
  title: string
  markdown: string
  imageUrl: string
  imageAlt: string
  authorUid: string
  createdAt: Timestamp | null
}

export function initializeAnnouncements(showToast: (message: string) => void) {
  let announcements: Announcement[] = []
  let isDeveloper = false
  let unsubscribe: (() => void) | null = null
  let previewObjectUrl: string | null = null

  const status = document.querySelector<HTMLParagraphElement>('#announcements-status')!
  const list = document.querySelector<HTMLDivElement>('#announcements-list')!
  const createButton = document.querySelector<HTMLButtonElement>('#create-announcement')!
  const dialog = document.querySelector<HTMLDialogElement>('#announcement-dialog')!
  const form = document.querySelector<HTMLFormElement>('#announcement-form')!
  const titleInput = document.querySelector<HTMLInputElement>('#announcement-title')!
  const markdownInput = document.querySelector<HTMLTextAreaElement>('#announcement-markdown')!
  const imageInput = document.querySelector<HTMLInputElement>('#announcement-image')!
  const imageUrlInput = document.querySelector<HTMLInputElement>('#announcement-image-url')!
  const imageAltInput = document.querySelector<HTMLInputElement>('#announcement-image-alt')!
  const imagePreview = document.querySelector<HTMLImageElement>('#announcement-image-preview')!
  const imagePreviewEmpty = document.querySelector<HTMLElement>('#announcement-image-empty')!
  const imageStatus = document.querySelector<HTMLElement>('#announcement-image-status')!
  const markdownPreview = document.querySelector<HTMLDivElement>('#announcement-preview')!
  const submitButton = document.querySelector<HTMLButtonElement>('#announcement-submit')!

  function render() {
    createButton.classList.toggle('is-hidden', !isDeveloper)
    if (announcements.length === 0) {
      list.innerHTML = '<div class="empty-state"><span class="empty-icon">✦</span><h3>Nenhuma atualização publicada</h3><p>Os avisos e novidades do desenvolvedor aparecerão aqui.</p></div>'
      return
    }

    list.innerHTML = announcements.map((announcement) => {
      const date = announcement.createdAt
        ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(announcement.createdAt.toDate())
        : 'Publicando...'
      const image = announcement.imageUrl
        ? `<img class="announcement-image" src="${escapeHtml(announcement.imageUrl)}" alt="${escapeHtml(announcement.imageAlt)}" loading="lazy" referrerpolicy="no-referrer">`
        : ''
      const actions = isDeveloper
        ? `<div class="announcement-actions">
            <button type="button" class="secondary-button" data-edit-announcement="${escapeHtml(announcement.id)}">Editar</button>
            <button type="button" class="admin-delete-button" data-delete-announcement="${escapeHtml(announcement.id)}">Excluir</button>
          </div>`
        : ''
      return `<article class="announcement-card">
        <div class="announcement-heading">
          <div><span class="section-kicker">ATUALIZAÇÃO DO DESENVOLVEDOR</span><h2>${escapeHtml(announcement.title)}</h2><time>${escapeHtml(date)}</time></div>
          ${actions}
        </div>
        ${image}
        <div class="announcement-markdown">${renderMarkdown(announcement.markdown)}</div>
      </article>`
    }).join('')
  }

  function showEditor(announcement?: Announcement) {
    if (!isDeveloper) {
      showToast('Somente o desenvolvedor pode publicar ou editar atualizações.')
      return
    }
    releasePreviewUrl()
    form.reset()
    form.dataset.announcementId = announcement?.id ?? ''
    titleInput.value = announcement?.title ?? ''
    markdownInput.value = announcement?.markdown ?? ''
    imageUrlInput.value = announcement?.imageUrl ?? ''
    imageAltInput.value = announcement?.imageAlt ?? ''
    imageInput.value = ''
    imageStatus.textContent = announcement?.imageUrl
      ? 'A imagem atual será mantida até você selecionar outra ou removê-la.'
      : 'Imagem opcional. Até 6 MB; JPG, PNG, WebP ou GIF.'
    document.querySelector<HTMLElement>('#announcement-dialog-title')!.textContent =
      announcement ? 'Editar atualização' : 'Nova atualização'
    document.querySelector<HTMLElement>('#announcement-submit')!.textContent =
      announcement ? 'Salvar alterações' : 'Publicar atualização'
    updateImagePreview(imageUrlInput.value)
    updateMarkdownPreview()
    dialog.showModal()
  }

  function updateImagePreview(url: string) {
    imagePreview.hidden = !url
    imagePreviewEmpty.hidden = Boolean(url)
    if (url) imagePreview.src = url
    else imagePreview.removeAttribute('src')
  }

  function updateMarkdownPreview() {
    markdownPreview.innerHTML = markdownInput.value.trim()
      ? renderMarkdown(markdownInput.value)
      : '<p class="announcement-preview-empty">A prévia do Markdown aparecerá aqui.</p>'
  }

  function releasePreviewUrl() {
    if (!previewObjectUrl) return
    URL.revokeObjectURL(previewObjectUrl)
    previewObjectUrl = null
  }

  function start(canEdit: boolean) {
    isDeveloper = canEdit
    unsubscribe?.()
    announcements = []
    status.textContent = 'Carregando atualizações...'
    list.replaceChildren()
    render()
    unsubscribe = onSnapshot(
      query(collection(firestore, 'announcements'), orderBy('createdAt', 'desc'), limit(50)),
      (snapshot) => {
        announcements = snapshot.docs.map((item) => {
          const data = item.data()
          return {
            id: item.id,
            title: typeof data.title === 'string' ? data.title : '',
            markdown: typeof data.markdown === 'string' ? data.markdown : '',
            imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
            imageAlt: typeof data.imageAlt === 'string' ? data.imageAlt : '',
            authorUid: typeof data.authorUid === 'string' ? data.authorUid : '',
            createdAt: data.createdAt && typeof data.createdAt.toDate === 'function'
              ? data.createdAt as Timestamp
              : null,
          }
        })
        status.textContent = announcements.length
          ? `${announcements.length} ${announcements.length === 1 ? 'atualização publicada' : 'atualizações publicadas'}.`
          : 'Ainda não há atualizações.'
        render()
      },
      (error) => {
        console.error('Não foi possível carregar as atualizações.', error)
        status.textContent = `Erro ao carregar atualizações: ${firebaseErrorMessage(error)}`
        announcements = []
        render()
        showToast('Não foi possível carregar as atualizações.')
      },
    )
  }

  function stop() {
    unsubscribe?.()
    unsubscribe = null
    announcements = []
    isDeveloper = false
    render()
  }

  createButton.addEventListener('click', () => showEditor())
  document.querySelector<HTMLButtonElement>('#close-announcement-dialog')!.addEventListener('click', () => dialog.close())
  document.querySelector<HTMLButtonElement>('#cancel-announcement')!.addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', releasePreviewUrl)
  markdownInput.addEventListener('input', updateMarkdownPreview)
  imageInput.addEventListener('change', () => {
    const file = imageInput.files?.[0]
    if (!file) return
    releasePreviewUrl()
    previewObjectUrl = URL.createObjectURL(file)
    updateImagePreview(previewObjectUrl)
    imageUrlInput.value = ''
    imageStatus.textContent = `${file.name} será enviada ao Google Drive ao publicar.`
  })
  document.querySelector<HTMLButtonElement>('#remove-announcement-image')!.addEventListener('click', () => {
    releasePreviewUrl()
    imageInput.value = ''
    imageUrlInput.value = ''
    imageAltInput.value = ''
    imageStatus.textContent = 'A imagem será removida desta atualização.'
    updateImagePreview('')
  })
  list.addEventListener('click', (event) => {
    const target = event.target as HTMLElement
    const editButton = target.closest<HTMLButtonElement>('[data-edit-announcement]')
    if (editButton && isDeveloper) {
      const announcement = announcements.find((item) => item.id === editButton.dataset.editAnnouncement)
      if (announcement) showEditor(announcement)
      return
    }
    const deleteButton = target.closest<HTMLButtonElement>('[data-delete-announcement]')
    if (!deleteButton || !isDeveloper) return
    const announcement = announcements.find((item) => item.id === deleteButton.dataset.deleteAnnouncement)
    if (!announcement || !window.confirm(`Excluir a atualização "${announcement.title}"?`)) return
    void deleteDoc(doc(firestore, 'announcements', announcement.id)).then(() => {
      showToast('Atualização excluída.')
    }).catch((error: unknown) => {
      console.error('Não foi possível excluir a atualização.', error)
      showToast(`Não foi possível excluir a atualização: ${firebaseErrorMessage(error)}`)
    })
  })

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!isDeveloper) {
      showToast('Somente o desenvolvedor pode publicar ou editar atualizações.')
      return
    }
    const user = firebaseAuth.currentUser
    if (!user) {
      showToast('Entre novamente para publicar uma atualização.')
      return
    }
    const title = titleInput.value.trim()
    const markdown = markdownInput.value.trim()
    if (!title || !markdown) {
      showToast('Informe um título e o conteúdo da atualização.')
      return
    }

    submitButton.disabled = true
    void (async () => {
      try {
        let imageUrl = imageUrlInput.value
        const image = imageInput.files?.[0]
        if (image) {
          imageStatus.textContent = 'Enviando imagem ao Google Drive...'
          const result = await uploadImageToDrive(image, await user.getIdToken())
          imageUrl = result.imageUrl
        }

        const imageAlt = imageAltInput.value.trim()
        const update = {
          title,
          markdown,
          imageUrl,
          imageAlt,
          updatedAt: serverTimestamp(),
        }
        const announcementId = form.dataset.announcementId
        if (announcementId) {
          await updateDoc(doc(firestore, 'announcements', announcementId), update)
        } else {
          await addDoc(collection(firestore, 'announcements'), {
            ...update,
            authorUid: user.uid,
            createdAt: serverTimestamp(),
          })
        }
        dialog.close()
        showToast(announcementId ? 'Atualização salva.' : 'Atualização publicada.')
      } catch (error) {
        console.error('Não foi possível salvar a atualização.', error)
        showToast(`Não foi possível salvar a atualização: ${firebaseErrorMessage(error)}`)
      } finally {
        submitButton.disabled = false
      }
    })()
  })

  function openDraftEditor(draft: { title: string; markdown: string }) {
    if (!isDeveloper) {
      showToast('Somente o desenvolvedor pode publicar ou editar atualizações.')
      return
    }
    showEditor()
    titleInput.value = draft.title.slice(0, 120)
    markdownInput.value = draft.markdown.slice(0, 20000)
    updateMarkdownPreview()
  }

  return { start, stop, openDraftEditor }
}
