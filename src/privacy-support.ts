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
  updateDoc,
  where,
  type Timestamp,
  type User,
} from './firebase'
import type { UserProfile } from './app-types'
import { firebaseErrorMessage } from './firebase-errors'
import { escapeHtml } from './html'
import { DEVELOPER_EMAIL } from './roles'

type TicketStatus = 'aberto' | 'em_analise' | 'respondido'

interface SupportTicket {
  id: string
  authorUid: string
  authorName: string
  authorEmail: string
  subject: string
  message: string
  status: TicketStatus
  adminReply: string
  repliedBy: string
  repliedByUid: string
  createdAt: Timestamp | null
  updatedAt: Timestamp | null
}

export interface PrivacySupportController {
  start: (user: User, profile: UserProfile, isAdmin: boolean, isDeveloper: boolean) => void
  stop: () => void
  renderPage: () => void
  scrollToSection: (sectionId: 'privacy-policy-section' | 'support-contact-section') => void
}

function asTicketStatus(value: unknown): TicketStatus {
  if (value === 'em_analise' || value === 'respondido') return value
  return 'aberto'
}

function statusLabel(status: TicketStatus): string {
  if (status === 'em_analise') return 'Em análise'
  if (status === 'respondido') return 'Respondido'
  return 'Aberto'
}

export function initializePrivacySupport(
  showToast: (message: string) => void,
): PrivacySupportController {
  let currentUser: User | null = null
  let currentProfile: UserProfile | null = null
  let canModerateTickets = false
  let isDevUser = false
  let tickets: SupportTicket[] = []
  let loadingTickets = false
  let unsubscribeTickets: (() => void) | null = null

  function mapTicket(id: string, data: Record<string, unknown>): SupportTicket {
    return {
      id,
      authorUid: typeof data.authorUid === 'string' ? data.authorUid : '',
      authorName: typeof data.authorName === 'string' ? data.authorName : 'Motorista',
      authorEmail: typeof data.authorEmail === 'string' ? data.authorEmail : '',
      subject: typeof data.subject === 'string' ? data.subject : 'Contato',
      message: typeof data.message === 'string' ? data.message : '',
      status: asTicketStatus(data.status),
      adminReply: typeof data.adminReply === 'string' ? data.adminReply : '',
      repliedBy: typeof data.repliedBy === 'string' ? data.repliedBy : '',
      repliedByUid: typeof data.repliedByUid === 'string' ? data.repliedByUid : '',
      createdAt: (data.createdAt as Timestamp | null) ?? null,
      updatedAt: (data.updatedAt as Timestamp | null) ?? null,
    }
  }

  function stop() {
    unsubscribeTickets?.()
    unsubscribeTickets = null
    currentUser = null
    currentProfile = null
    canModerateTickets = false
    isDevUser = false
    tickets = []
    loadingTickets = false
  }

  function start(user: User, profile: UserProfile, isAdmin: boolean, isDeveloper: boolean) {
    unsubscribeTickets?.()
    currentUser = user
    currentProfile = profile
    canModerateTickets = isAdmin || isDeveloper
    isDevUser = isDeveloper
    loadingTickets = true

    const ticketQuery = canModerateTickets
      ? query(collection(firestore, 'supportTickets'), orderBy('createdAt', 'desc'), limit(100))
      : query(collection(firestore, 'supportTickets'), where('authorUid', '==', user.uid))

    unsubscribeTickets = onSnapshot(ticketQuery, (snapshot) => {
      loadingTickets = false
      tickets = snapshot.docs
        .map((item) => mapTicket(item.id, item.data()))
        .sort((left, right) => (right.createdAt?.toMillis() ?? 0) - (left.createdAt?.toMillis() ?? 0))
        .slice(0, 100)
      renderPage()
    }, (error) => {
      loadingTickets = false
      console.error('Não foi possível carregar os atendimentos ao cliente.', error)
      renderPage()
    })
  }

  function formatTimestamp(ts: Timestamp | null): string {
    if (!ts) return 'Agora'
    try {
      return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(ts.toDate())
    } catch {
      return 'Registrado'
    }
  }

  function renderPage() {
    const root = document.querySelector<HTMLDivElement>('#privacy-root')
    if (!root) return

    const defaultName = currentProfile?.displayName ?? ''
    const defaultEmail = currentUser?.email ?? ''

    const ticketsHtml = loadingTickets
      ? '<div class="chat-empty">Carregando seus chamados de atendimento...</div>'
      : tickets.length === 0
        ? `<div class="empty-state privacy-empty-state">
            <span class="empty-icon">✉</span>
            <h3>Nenhum atendimento registrado</h3>
            <p>Envie uma dúvida, solicitação de privacidade ou suporte pelo formulário ao lado.</p>
          </div>`
        : tickets.map((ticket) => {
          const canDelete = isDevUser || (currentUser !== null && ticket.authorUid === currentUser.uid)
          const replySection = canModerateTickets
            ? `<form class="ticket-reply-form" data-ticket-reply-form="${escapeHtml(ticket.id)}">
                <div class="ticket-reply-controls">
                  <label class="form-field">
                    <span class="form-field-label">Status</span>
                    <select name="status">
                      <option value="aberto" ${ticket.status === 'aberto' ? 'selected' : ''}>Aberto</option>
                      <option value="em_analise" ${ticket.status === 'em_analise' ? 'selected' : ''}>Em análise</option>
                      <option value="respondido" ${ticket.status === 'respondido' ? 'selected' : ''}>Respondido</option>
                    </select>
                  </label>
                </div>
                <label class="form-field">
                  <span class="form-field-label">Resposta ao cliente</span>
                  <textarea name="adminReply" rows="2" maxlength="1500" placeholder="Escreva a resposta para o cliente...">${escapeHtml(ticket.adminReply)}</textarea>
                </label>
                <div class="ticket-card-actions">
                  <button type="submit" class="primary-button">Salvar resposta</button>
                  ${canDelete ? `<button type="button" class="admin-delete-button" data-delete-ticket="${escapeHtml(ticket.id)}">Excluir</button>` : ''}
                </div>
              </form>`
            : `${ticket.adminReply
                ? `<div class="ticket-official-reply">
                    <strong>Resposta da equipe${ticket.repliedBy ? ` (${escapeHtml(ticket.repliedBy)})` : ''}:</strong>
                    <p>${escapeHtml(ticket.adminReply)}</p>
                  </div>`
                : ''}
              ${canDelete
                ? `<div class="ticket-card-actions">
                    <button type="button" class="admin-delete-button" data-delete-ticket="${escapeHtml(ticket.id)}">Excluir chamado</button>
                  </div>`
                : ''}`

          return `
            <article class="support-ticket-card">
              <div class="support-ticket-head">
                <div>
                  <span class="section-kicker">${escapeHtml(formatTimestamp(ticket.createdAt))}</span>
                  <h3>${escapeHtml(ticket.subject)}</h3>
                  <p class="support-ticket-author">
                    ${escapeHtml(ticket.authorName)}${ticket.authorEmail ? ` · ${escapeHtml(ticket.authorEmail)}` : ''}
                  </p>
                </div>
                <span class="ticket-status-pill is-${escapeHtml(ticket.status)}">${escapeHtml(statusLabel(ticket.status))}</span>
              </div>
              <p class="support-ticket-message">${escapeHtml(ticket.message)}</p>
              ${replySection}
            </article>`
        }).join('')

    root.innerHTML = `
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> TRANSPARÊNCIA &amp; SUPORTE</div>
          <h1>Privacidade e Contato<span class="heading-period">.</span></h1>
          <p class="page-description">Política de Privacidade (LGPD), regras de acesso em produção e canal direto de atendimento ao cliente.</p>
        </div>
        <a class="secondary-button privacy-direct-mail" href="mailto:${escapeHtml(DEVELOPER_EMAIL)}?subject=Atendimento%20Expresso%20Horizonte">
          E-mail: ${escapeHtml(DEVELOPER_EMAIL)}
        </a>
      </section>

      <section class="privacy-policy-section" id="privacy-policy-section" aria-label="Política de Privacidade">
        <div class="section-heading">
          <div>
            <div class="section-kicker">POLÍTICA DE PRIVACIDADE · LGPD</div>
            <h2>Como seus dados são protegidos</h2>
          </div>
        </div>
        <div class="privacy-grid">
          <article class="privacy-card">
            <span class="section-kicker">01 · DADOS DE OPERAÇÃO</span>
            <h3>Conta, escalas e diário de bordo</h3>
            <p>Armazenamos apenas o necessário para identificação da equipe (nome de exibição, e-mail autenticado, escalas escolhidas, registros de saída e relatórios operacionais). Seus relatórios concluídos são visíveis apenas para você e administradores autorizados.</p>
          </article>
          <article class="privacy-card">
            <span class="section-kicker">02 · PAGAMENTOS STRIPE</span>
            <h3>Ambiente oficial de produção</h3>
            <p>Pagamentos do Visual Pro são processados diretamente em ambiente seguro da Stripe. Não coletamos nem armazenamos número de cartão, CVV ou dados bancários nos servidores do Expresso Horizonte.</p>
          </article>
          <article class="privacy-card">
            <span class="section-kicker">03 · REGRAS DE ACESSO</span>
            <h3>Segurança no Firebase Firestore</h3>
            <p>Todas as coleções operam com negação padrão e validação de esquema nas regras do Firestore. Contas de desenvolvedor têm acesso liberado para testes e manutenção sem cobrança, enquanto clientes têm acesso privado aos próprios chamados e compras.</p>
          </article>
          <article class="privacy-card">
            <span class="section-kicker">04 · SEUS DIREITOS (LGPD)</span>
            <h3>Acesso, correção e exclusão</h3>
            <p>Você pode consultar, atualizar ou solicitar a remoção de seus registros operacionais e chamados de atendimento a qualquer momento pelo formulário abaixo ou pelo e-mail oficial <strong>${escapeHtml(DEVELOPER_EMAIL)}</strong>.</p>
          </article>
        </div>
      </section>

      <section class="support-contact-section" id="support-contact-section" aria-label="Contato ao cliente">
        <div class="section-heading">
          <div>
            <div class="section-kicker">ATENDIMENTO AO CLIENTE</div>
            <h2>Fale com o suporte e equipe técnica</h2>
          </div>
          <span class="transit-result-count">${tickets.length} ${tickets.length === 1 ? 'chamado' : 'chamados'}</span>
        </div>

        <div class="support-layout">
          <form class="support-panel support-ticket-form" id="support-ticket-form">
            <div>
              <span class="section-kicker">ABRIR CHAMADO</span>
              <h3>Enviar mensagem ao cliente / suporte</h3>
              <p class="support-form-note">Use este canal para dúvidas sobre pagamentos Stripe, Visual Pro, privacidade de dados ou suporte operacional.</p>
            </div>

            <label class="form-field">
              <span class="form-field-label">Seu nome <span class="required-mark" aria-hidden="true">*</span></span>
              <input id="support-name" name="authorName" maxlength="60" required value="${escapeHtml(defaultName)}" placeholder="Nome completo">
            </label>

            <label class="form-field">
              <span class="form-field-label">E-mail de contato</span>
              <input id="support-email" name="authorEmail" type="email" maxlength="160" value="${escapeHtml(defaultEmail)}" placeholder="voce@exemplo.com">
            </label>

            <label class="form-field">
              <span class="form-field-label">Assunto <span class="required-mark" aria-hidden="true">*</span></span>
              <input id="support-subject" name="subject" maxlength="100" required placeholder="Ex.: Dúvida sobre Visual Pro, privacidade ou escala">
            </label>

            <label class="form-field">
              <span class="form-field-label">Mensagem <span class="required-mark" aria-hidden="true">*</span></span>
              <textarea id="support-message" name="message" rows="5" minlength="5" maxlength="1500" required placeholder="Descreva sua dúvida ou solicitação com detalhes (mínimo 5 caracteres)..."></textarea>
            </label>

            <div class="support-form-actions">
              <button type="submit" class="primary-button" id="support-submit-button">Enviar atendimento →</button>
            </div>
          </form>

          <div class="support-tickets-column">
            <div class="support-tickets-header">
              <div>
                <span class="section-kicker">${canModerateTickets ? 'FILA DE ATENDIMENTO' : 'SEUS CHAMADOS'}</span>
                <h3>${canModerateTickets ? 'Todos os chamados recebidos' : 'Acompanhe suas solicitações'}</h3>
              </div>
            </div>
            <div class="support-ticket-list" id="support-ticket-list">
              ${ticketsHtml}
            </div>
          </div>
        </div>
      </section>

      <footer class="page-footer"><span>PRIVACIDADE &amp; CONTATO</span><span>Atendimento oficial Expresso Horizonte · ${escapeHtml(DEVELOPER_EMAIL)}</span></footer>
    `

    const form = root.querySelector<HTMLFormElement>('#support-ticket-form')
    form?.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!currentUser) {
        showToast('Entre na sua conta para enviar um chamado.')
        return
      }
      const authorName = (root.querySelector<HTMLInputElement>('#support-name')?.value ?? '').trim()
      const authorEmail = (root.querySelector<HTMLInputElement>('#support-email')?.value ?? '').trim()
      const subject = (root.querySelector<HTMLInputElement>('#support-subject')?.value ?? '').trim()
      const message = (root.querySelector<HTMLTextAreaElement>('#support-message')?.value ?? '').trim()

      if (!authorName || authorName.length > 60) {
        showToast('Informe um nome válido (até 60 caracteres).')
        return
      }
      if (!subject || subject.length > 100) {
        showToast('Informe o assunto do contato (até 100 caracteres).')
        return
      }
      if (message.length < 5 || message.length > 1500) {
        showToast('A mensagem deve ter entre 5 e 1500 caracteres.')
        return
      }

      const submitBtn = root.querySelector<HTMLButtonElement>('#support-submit-button')
      if (submitBtn) submitBtn.disabled = true

      void addDoc(collection(firestore, 'supportTickets'), {
        authorUid: currentUser.uid,
        authorName,
        authorEmail: authorEmail.slice(0, 160),
        subject,
        message,
        status: 'aberto',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).then(() => {
        showToast('Chamado enviado com sucesso! Nossa equipe responderá por aqui.')
        const subjectEl = root.querySelector<HTMLInputElement>('#support-subject')
        const messageEl = root.querySelector<HTMLTextAreaElement>('#support-message')
        if (subjectEl) subjectEl.value = ''
        if (messageEl) messageEl.value = ''
      }).catch((error: unknown) => {
        console.error('Não foi possível enviar o chamado.', error)
        showToast(`Não foi possível enviar: ${firebaseErrorMessage(error)}`)
      }).finally(() => {
        if (submitBtn) submitBtn.disabled = false
      })
    })

    root.querySelectorAll<HTMLFormElement>('[data-ticket-reply-form]').forEach((replyForm) => {
      replyForm.addEventListener('submit', (event) => {
        event.preventDefault()
        if (!currentUser || !canModerateTickets) return
        const ticketId = replyForm.dataset.ticketReplyForm
        if (!ticketId) return

        const statusSelect = replyForm.querySelector<HTMLSelectElement>('select[name="status"]')
        const replyTextarea = replyForm.querySelector<HTMLTextAreaElement>('textarea[name="adminReply"]')
        const status = asTicketStatus(statusSelect?.value)
        const adminReply = (replyTextarea?.value ?? '').trim().slice(0, 1500)
        const submitBtn = replyForm.querySelector<HTMLButtonElement>('button[type="submit"]')
        if (submitBtn) submitBtn.disabled = true

        void updateDoc(doc(firestore, 'supportTickets', ticketId), {
          status,
          adminReply,
          repliedBy: (currentProfile?.displayName || 'Equipe').slice(0, 60),
          repliedByUid: currentUser.uid,
          updatedAt: serverTimestamp(),
        }).then(() => {
          showToast('Resposta e status do chamado atualizados.')
        }).catch((error: unknown) => {
          console.error('Não foi possível atualizar o chamado.', error)
          showToast(`Erro ao atualizar chamado: ${firebaseErrorMessage(error)}`)
        }).finally(() => {
          if (submitBtn) submitBtn.disabled = false
        })
      })
    })

    root.querySelectorAll<HTMLButtonElement>('[data-delete-ticket]').forEach((deleteBtn) => {
      deleteBtn.addEventListener('click', () => {
        const ticketId = deleteBtn.dataset.deleteTicket
        if (!ticketId) return
        if (!window.confirm('Excluir este chamado de atendimento?')) return
        deleteBtn.disabled = true
        void deleteDoc(doc(firestore, 'supportTickets', ticketId)).then(() => {
          showToast('Chamado excluído.')
        }).catch((error: unknown) => {
          console.error('Não foi possível excluir o chamado.', error)
          showToast(`Não foi possível excluir: ${firebaseErrorMessage(error)}`)
          deleteBtn.disabled = false
        })
      })
    })
  }

  function scrollToSection(sectionId: 'privacy-policy-section' | 'support-contact-section') {
    window.requestAnimationFrame(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  return {
    start,
    stop,
    renderPage,
    scrollToSection,
  }
}
