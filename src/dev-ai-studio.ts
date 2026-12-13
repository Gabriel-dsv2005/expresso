import {
  getFirebaseTemplateModel,
  getSavedAppCheckDebugToken,
  isFirebaseConfigured,
  isLocalOrPreviewHost,
  setSavedAppCheckDebugToken,
} from './firebase'
import { escapeHtml } from './html'
import { renderMarkdown } from './markdown'

export type DevAiJourneyDraft = {
  departure: string
  place: string
}

export type DevAiScheduleDraft = {
  route: string
  company: string
  notes: string
  journeys: DevAiJourneyDraft[]
}

export type DevAiAnnouncementDraft = {
  title: string
  markdown: string
}

export type DevAiIncidentOption = {
  id: string
  label: string
  rawText: string
}

type DevAiTaskMode = 'escala' | 'atualizacao' | 'triagem'

type DevAiUsage = {
  promptTokens: number
  outputTokens: number
  totalTokens: number
}

type DevAiHistoryEntry = {
  id: string
  mode: DevAiTaskMode
  templateId: string
  inputPreview: string
  rawOutput: string
  scheduleDraft?: DevAiScheduleDraft
  announcementDraft?: DevAiAnnouncementDraft
  usage: DevAiUsage | null
  createdAt: string
}

type DevAiStudioOptions = {
  showToast: (message: string) => void
  onApplyScheduleDraft: (draft: DevAiScheduleDraft) => void
  onOpenAnnouncementDraft: (draft: DevAiAnnouncementDraft) => void
  getRecentIncidents: () => DevAiIncidentOption[]
}

const TEMPLATE_ID_STORAGE_KEY = 'expresso_dev_ai_template_id'
const HISTORY_STORAGE_KEY = 'expresso_dev_ai_history_v1'
const DEFAULT_TEMPLATE_ID = (import.meta.env.VITE_FIREBASE_AI_TEMPLATE_ID || 'entrada-instrues-do-sistema').trim()

const TASK_META: Record<
  DevAiTaskMode,
  {
    label: string
    subtitle: string
    placeholder: string
    buttonLabel: string
    samples: Array<{ label: string; text: string }>
  }
> = {
  escala: {
    label: 'Gerar escala',
    subtitle: 'Transforma texto livre ou trecho do Mapa Transcol em etapas estruturadas prontas para publicar.',
    placeholder: 'Ex.: Linha 506 Terminal Itaciba, empresa Serramar, saída 06:00, intervalo 07:30 Laranjeiras, recolhe 09:10',
    buttonLabel: 'Gerar escala estruturada',
    samples: [
      {
        label: 'Linha 506 · Serramar',
        text: 'Linha 506 Terminal Itaciba, empresa Serramar, saída 06:00 no Terminal Itaciba, retorno 07:30 em Terminal Laranjeiras, recolhe 09:10 na garagem.',
      },
      {
        label: 'Linha 500 · Praia Sol',
        text: 'Linha 500 Terminal Vila Velha x Terminal Itaciba, Praia Sol, saída 13:20 Terminal Vila Velha, ponto 14:15 Terminal Itaciba, intervalo 15:05, última viagem 16:40.',
      },
    ],
  },
  atualizacao: {
    label: 'Redigir atualização',
    subtitle: 'Converte anotações técnicas em comunicado limpo em Markdown pronto para a aba Atualizações.',
    placeholder: 'Ex.: Adicionei 20 temas no Visual Pro, corrigi fallback de chamados e conectei geração de escalas para o dev.',
    buttonLabel: 'Gerar comunicado Markdown',
    samples: [
      {
        label: 'Notas do Visual Pro',
        text: 'Lançamento de 20 novos temas no Visual Pro com filtros por categoria, ajuste de contraste claro e escuro, e correção de fallback local no envio de chamados.',
      },
      {
        label: 'Melhoria de escalas',
        text: 'Adicionado histórico individual de escalas concluídas com soma automática de duração em horas e acesso administrativo completo.',
      },
    ],
  },
  triagem: {
    label: 'Resumir ocorrência',
    subtitle: 'Sintetiza diários de bordo com avarias ou atrasos em resumo executivo e próxima ação operacional.',
    placeholder: 'Selecione uma ocorrência concluída abaixo ou cole os detalhes de atraso, defeito mecânico ou problema na via.',
    buttonLabel: 'Resumir ocorrência',
    samples: [
      {
        label: 'Exemplo de ocorrência',
        text: 'Carro 12045 na linha 506 apresentou vibração no freio dianteiro após 07:30 e atrasou 18 min devido a obra na BR-262.',
      },
    ],
  },
}

function getSavedTemplateId(): string {
  try {
    return localStorage.getItem(TEMPLATE_ID_STORAGE_KEY)?.trim() || DEFAULT_TEMPLATE_ID
  } catch {
    return DEFAULT_TEMPLATE_ID
  }
}

function saveTemplateId(templateId: string): string {
  const clean = templateId.trim() || DEFAULT_TEMPLATE_ID
  try {
    localStorage.setItem(TEMPLATE_ID_STORAGE_KEY, clean)
  } catch {
    // ignore storage errors
  }
  return clean
}

function loadHistory(): DevAiHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as DevAiHistoryEntry[]).slice(0, 8) : []
  } catch {
    return []
  }
}

function saveHistory(entries: DevAiHistoryEntry[]): void {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 8)))
  } catch {
    // ignore storage errors
  }
}

function stripJsonFences(rawText: string): string {
  const trimmed = rawText.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (fenced?.[1]) return fenced[1].trim()

  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1)
  }
  return trimmed
}

function stripMarkdownFences(rawText: string): string {
  const trimmed = rawText.trim()
  const fenced = trimmed.match(/^```(?:markdown|md)?\s*([\s\S]*?)\s*```$/i)
  return fenced?.[1] ? fenced[1].trim() : trimmed
}

function parseScheduleDraft(rawText: string): DevAiScheduleDraft {
  const jsonText = stripJsonFences(rawText)
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw new Error('A IA não retornou um JSON válido para a escala. Confira o modelo no Firebase AI Logic.')
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Resposta de escala em formato inesperado.')
  }

  const record = parsed as Record<string, unknown>
  const route = typeof record.route === 'string' ? record.route.trim() : ''
  const company = typeof record.company === 'string' ? record.company.trim() : ''
  const notes = typeof record.notes === 'string' ? record.notes.trim() : ''
  const rawJourneys = Array.isArray(record.journeys) ? record.journeys : []

  const journeys: DevAiJourneyDraft[] = rawJourneys
    .map((item) => {
      if (typeof item !== 'object' || item === null) return null
      const entry = item as Record<string, unknown>
      const departure = typeof entry.departure === 'string'
        ? entry.departure.trim()
        : typeof entry.time === 'string'
          ? entry.time.trim()
          : ''
      const place = typeof entry.place === 'string'
        ? entry.place.trim()
        : typeof entry.note === 'string'
          ? entry.note.trim()
          : ''
      if (!departure && !place) return null
      return { departure, place }
    })
    .filter((item): item is DevAiJourneyDraft => item !== null)

  if (!route && journeys.length === 0) {
    throw new Error('O JSON retornado não trouxe linha ou etapas preenchidas.')
  }

  return { route, company, notes, journeys }
}

function extractAnnouncementDraft(rawText: string): DevAiAnnouncementDraft {
  const cleanMarkdown = stripMarkdownFences(rawText)
  const lines = cleanMarkdown.split(/\r?\n/)
  let title = 'Atualização do sistema'
  let bodyStart = 0

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim()
    if (!line) continue
    const headingMatch = line.match(/^#{1,3}\s+(.+)$/)
    if (headingMatch?.[1]) {
      title = headingMatch[1].replace(/\*\*/g, '').trim().slice(0, 120)
      bodyStart = i + 1
    }
    break
  }

  const remaining = lines.slice(bodyStart).join('\n').trim()
  return {
    title,
    markdown: remaining || cleanMarkdown,
  }
}

function formatAiError(error: unknown, templateId: string): string {
  const message = error instanceof Error ? error.message : String(error)
  const lower = message.toLowerCase()

  if (lower.includes('appcheck') || lower.includes('app-check') || lower.includes('403') || lower.includes('permission')) {
    return `App Check bloqueou a requisição neste domínio. Registre o Debug Token no Console do Firebase (App Check) ou teste no domínio autorizado (${message}).`
  }
  if (lower.includes('not found') || lower.includes('404') || lower.includes('template')) {
    return `Modelo "${templateId}" não encontrado no Firebase AI Logic. Confirme o ID exato salvo no painel.`
  }
  return message || 'Não foi possível executar o modelo no Firebase AI Logic.'
}

export async function runDevTemplatePrompt(
  tarefa: 'escala' | 'atualizacao',
  entrada: string,
  templateIdOverride?: string,
): Promise<{ text: string; usage: DevAiUsage | null; templateId: string }> {
  const model = getFirebaseTemplateModel()
  if (!model) {
    throw new Error('Firebase não está configurado neste ambiente.')
  }

  const primaryId = (templateIdOverride || getSavedTemplateId()).trim() || DEFAULT_TEMPLATE_ID
  const candidateIds = Array.from(new Set([primaryId, DEFAULT_TEMPLATE_ID, 'entrada-instrues-do-sistema', 'dev-assistente-producao']))

  let lastError: unknown = null
  for (const templateId of candidateIds) {
    try {
      const result = await model.generateContent({
        templateId,
        templateVariables: {
          tarefa,
          entrada,
        },
      })

      const text = result.response.text()
      const meta = result.response.usageMetadata
      const usage: DevAiUsage | null = meta
        ? {
            promptTokens: meta.promptTokenCount ?? 0,
            outputTokens: meta.candidatesTokenCount ?? 0,
            totalTokens: meta.totalTokenCount ?? 0,
          }
        : null

      return { text, usage, templateId }
    } catch (error) {
      lastError = error
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase()
      // If it's not a not-found / template / 401 error, throw immediately
      if (!msg.includes('not found') && !msg.includes('404') && !msg.includes('template') && !msg.includes('401') && !msg.includes('unauthorized')) {
        throw new Error(formatAiError(error, templateId))
      }
    }
  }

  // Fallback: direct Gemini API REST call using VITE_FIREBASE_API_KEY (or Gemini API key)
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY
  if (apiKey) {
    try {
      const promptText = `Tarefa: ${tarefa}\nEntrada: ${entrada}\nResponda estritamente conforme o esperado (JSON para escala ou Markdown para atualização).`
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          systemInstruction: {
            parts: [{ text: 'Você é um assistente interno de produção do sistema Expresso Horizonte. Nunca converse como chatbot. Responda em português do Brasil apenas com o resultado final.' }]
          }
        })
      })
      if (res.ok) {
        const data = await res.json() as any
        const candidateText = data?.candidates?.[0]?.content?.parts?.[0]?.text
        if (candidateText) {
          return {
            text: candidateText,
            usage: null,
            templateId: 'direto-gemini-fallback',
          }
        }
      }
    } catch (fallbackErr) {
      console.warn('Fallback direto para Gemini API falhou:', fallbackErr)
    }
  }

  throw new Error(formatAiError(lastError, primaryId))
}

export async function generateScheduleDraftWithDevAi(
  entrada: string,
): Promise<{ draft: DevAiScheduleDraft; usage: DevAiUsage | null }> {
  const { text, usage } = await runDevTemplatePrompt('escala', entrada)
  return {
    draft: parseScheduleDraft(text),
    usage,
  }
}

export function initializeDevAiStudio(options: DevAiStudioOptions) {
  const root = document.querySelector<HTMLDivElement>('#dev-ai-root')!
  let isDeveloper = false
  let activeMode: DevAiTaskMode = 'escala'
  let templateId = getSavedTemplateId()
  let inputDraft = ''
  let isLoading = false
  let lastError = ''
  let lastResult: DevAiHistoryEntry | null = null
  let history: DevAiHistoryEntry[] = loadHistory()
  let showConfigDrawer = false

  function start(developer: boolean) {
    isDeveloper = developer
    if (!developer) {
      lastError = ''
      lastResult = null
      root.replaceChildren()
      return
    }
    if (!inputDraft) {
      inputDraft = TASK_META[activeMode].samples[0]?.text ?? ''
    }
    renderPage()
  }

  function stop() {
    isDeveloper = false
    isLoading = false
    lastError = ''
    root.replaceChildren()
  }

  async function executeCurrentTask() {
    if (!isDeveloper || isLoading) return
    const cleaned = inputDraft.trim()
    if (cleaned.length < 5) {
      options.showToast('Descreva o comando com pelo menos 5 caracteres.')
      return
    }

    isLoading = true
    lastError = ''
    renderPage()

    try {
      const apiTask = activeMode === 'escala' ? 'escala' : 'atualizacao'
      const apiInput =
        activeMode === 'triagem'
          ? `Resuma esta ocorrência operacional do diário de bordo em Markdown curto e direto com as seções **Resumo**, **Impacto operacional** e **Ação recomendada**:\n${cleaned}`
          : cleaned

      const { text, usage, templateId: usedTemplateId } = await runDevTemplatePrompt(
        apiTask,
        apiInput,
        templateId,
      )

      const entry: DevAiHistoryEntry = {
        id: crypto.randomUUID(),
        mode: activeMode,
        templateId: usedTemplateId,
        inputPreview: cleaned.slice(0, 96),
        rawOutput: text,
        usage,
        createdAt: new Date().toISOString(),
      }

      if (activeMode === 'escala') {
        entry.scheduleDraft = parseScheduleDraft(text)
      } else {
        entry.announcementDraft = extractAnnouncementDraft(text)
      }

      lastResult = entry
      history = [entry, ...history].slice(0, 8)
      saveHistory(history)
      options.showToast('Resposta gerada pelo Firebase AI Logic.')
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'Erro ao consultar a IA.'
      options.showToast(lastError)
    } finally {
      isLoading = false
      renderPage()
    }
  }

  function renderResultSection(): string {
    if (isLoading) {
      return `
        <section class="dev-ai-result-panel" aria-live="polite">
          <div class="dev-ai-loading">
            <span class="dev-ai-spinner" aria-hidden="true"></span>
            <div>
              <strong>Processando no Firebase AI Logic</strong>
              <p>Executando o modelo "${escapeHtml(templateId)}" com proteção App Check...</p>
            </div>
          </div>
        </section>
      `
    }

    if (lastError) {
      return `
        <section class="dev-ai-result-panel dev-ai-error-panel" role="alert">
          <div class="dev-ai-result-head">
            <div>
              <span class="section-kicker">FALHA NA EXECUÇÃO</span>
              <h3>Não foi possível concluir a geração</h3>
            </div>
          </div>
          <p class="dev-ai-error-text">${escapeHtml(lastError)}</p>
        </section>
      `
    }

    if (!lastResult) {
      return `
        <section class="dev-ai-result-panel dev-ai-empty-panel">
          <span class="section-kicker">PRONTO PARA PRODUÇÃO</span>
          <h3>Nenhuma saída gerada nesta sessão</h3>
          <p>Escolha uma operação acima, ajuste o texto de entrada e clique em <strong>${escapeHtml(TASK_META[activeMode].buttonLabel)}</strong>.</p>
        </section>
      `
    }

    const usageLine = lastResult.usage
      ? `${lastResult.usage.promptTokens} entrada · ${lastResult.usage.outputTokens} saída · ${lastResult.usage.totalTokens} tokens totais`
      : 'Execução concluída'

    if (lastResult.mode === 'escala' && lastResult.scheduleDraft) {
      const draft = lastResult.scheduleDraft
      const rows = draft.journeys
        .map(
          (j, idx) => `
          <tr>
            <td class="dev-ai-num">${String(idx + 1).padStart(2, '0')}</td>
            <td class="dev-ai-mono">${escapeHtml(j.departure || '--:--')}</td>
            <td>${escapeHtml(j.place || 'Etapa sem local')}</td>
          </tr>
        `,
        )
        .join('')

      return `
        <section class="dev-ai-result-panel">
          <div class="dev-ai-result-head">
            <div>
              <span class="section-kicker">ESCALA ESTRUTURADA · ${escapeHtml(usageLine)}</span>
              <h3>${escapeHtml(draft.route || 'Escala sugerida')}</h3>
            </div>
            <div class="dev-ai-result-actions">
              <button type="button" class="secondary-button" id="dev-ai-copy-output">Copiar JSON</button>
              <button type="button" class="primary-button" id="dev-ai-apply-schedule">Preencher formulário de escala</button>
            </div>
          </div>

          <div class="dev-ai-meta-strip">
            <span>Empresa: <strong>${escapeHtml(draft.company || 'Não informada')}</strong></span>
            <span aria-hidden="true">·</span>
            <span>Etapas: <strong class="dev-ai-num">${draft.journeys.length}</strong></span>
            ${draft.notes ? `<span aria-hidden="true">·</span><span>Obs.: <strong>${escapeHtml(draft.notes)}</strong></span>` : ''}
          </div>

          <div class="dev-ai-table-wrap">
            <table class="dev-ai-table">
              <thead>
                <tr>
                  <th>Ordem</th>
                  <th>Saída</th>
                  <th>Terminal / Local / Atividade</th>
                </tr>
              </thead>
              <tbody>${rows || '<tr><td colspan="3">Nenhuma etapa retornada.</td></tr>'}</tbody>
            </table>
          </div>
        </section>
      `
    }

    const cleanMd = stripMarkdownFences(lastResult.rawOutput)
    const isAnnouncement = lastResult.mode === 'atualizacao'
    return `
      <section class="dev-ai-result-panel">
        <div class="dev-ai-result-head">
          <div>
            <span class="section-kicker">${isAnnouncement ? 'COMUNICADO MARKDOWN' : 'RESUMO OPERACIONAL'} · ${escapeHtml(usageLine)}</span>
            <h3>${escapeHtml(lastResult.announcementDraft?.title || 'Resultado gerado')}</h3>
          </div>
          <div class="dev-ai-result-actions">
            <button type="button" class="secondary-button" id="dev-ai-copy-output">Copiar texto</button>
            ${isAnnouncement ? '<button type="button" class="primary-button" id="dev-ai-apply-announcement">Abrir editor de atualização</button>' : ''}
          </div>
        </div>
        <div class="announcement-markdown dev-ai-markdown-preview">${renderMarkdown(cleanMd)}</div>
      </section>
    `
  }

  function renderPage() {
    if (!isDeveloper) {
      root.replaceChildren()
      return
    }

    const meta = TASK_META[activeMode]
    const incidents = activeMode === 'triagem' ? options.getRecentIncidents() : []
    const isPreviewHost = isLocalOrPreviewHost()
    const savedDebugToken = getSavedAppCheckDebugToken()
    const firebaseReady = isFirebaseConfigured

    const sampleButtons = meta.samples
      .map(
        (sample, idx) =>
          `<button type="button" class="dev-ai-sample-btn" data-sample-index="${idx}">${escapeHtml(sample.label)}</button>`,
      )
      .join('')

    const incidentPicker =
      activeMode === 'triagem'
        ? incidents.length > 0
          ? `<div class="dev-ai-incidents-bar">
              <label class="form-field">
                <span class="form-field-label">Carregar ocorrência real dos diários concluídos</span>
                <select id="dev-ai-incident-select">
                  <option value="">Selecione uma viagem com ocorrência ou atraso...</option>
                  ${incidents.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`).join('')}
                </select>
              </label>
            </div>`
          : `<p class="dev-ai-hint">Nenhuma viagem concluída com ocorrência registrada nesta sessão. Cole um relato abaixo ou use o exemplo rápido.</p>`
        : ''

    const historyRows = history.length
      ? history
          .map((item) => {
            const when = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
              new Date(item.createdAt),
            )
            const tokensLabel = item.usage ? `${item.usage.totalTokens} tokens` : 'sem métrica'
            return `
              <div class="dev-ai-history-row">
                <div class="dev-ai-history-info">
                  <strong>${escapeHtml(TASK_META[item.mode].label)}</strong>
                  <span class="dev-ai-history-meta">${escapeHtml(when)} · ${escapeHtml(item.templateId)} · <span class="dev-ai-num">${escapeHtml(tokensLabel)}</span></span>
                  <p>${escapeHtml(item.inputPreview)}</p>
                </div>
                <button type="button" class="secondary-button" data-restore-history="${escapeHtml(item.id)}">Reabrir</button>
              </div>
            `
          })
          .join('')
      : '<p class="dev-ai-hint">As execuções de teste desta conta DEV ficarão registradas aqui para reaproveitamento rápido.</p>'

    root.innerHTML = `
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> ACESSO EXCLUSIVO DO DESENVOLVEDOR</div>
          <h1>Estúdio IA de Produção<span class="heading-period">.</span></h1>
          <p class="page-description">Ferramenta interna conectada ao Firebase AI Logic para gerar escalas, comunicados e resumos sem chat aberto.</p>
        </div>
        <button type="button" class="secondary-button" id="dev-ai-toggle-config" aria-expanded="${String(showConfigDrawer)}">
          ${showConfigDrawer ? 'Ocultar configuração' : 'Configurar modelo'}
        </button>
      </section>

      ${
        !firebaseReady
          ? `<div class="support-rules-notice" role="status"><strong>Modo local sem credenciais Firebase:</strong> configure as variáveis VITE_FIREBASE_* no ambiente para disparar chamadas ao Firebase AI Logic.</div>`
          : ''
      }

      ${
        showConfigDrawer
          ? `<section class="dev-ai-config-panel" aria-label="Configuração do Firebase AI Logic">
              <div class="dev-ai-config-grid">
                <label class="form-field">
                  <span class="form-field-label">ID do modelo no Firebase AI Logic</span>
                  <div class="dev-ai-inline-field">
                    <input id="dev-ai-template-input" type="text" value="${escapeHtml(templateId)}" placeholder="dev-assistente-producao" maxlength="80">
                    <button type="button" class="primary-button" id="dev-ai-save-template">Salvar ID</button>
                  </div>
                  <div class="dev-ai-preset-ids">
                    <button type="button" class="dev-ai-sample-btn" data-preset-id="dev-assistente-producao">dev-assistente-producao</button>
                    <button type="button" class="dev-ai-sample-btn" data-preset-id="entrada-instrues-do-sistema">entrada-instrues-do-sistema</button>
                  </div>
                </label>

                <div class="form-field">
                  <span class="form-field-label">App Check (${isPreviewHost ? 'host de preview/local' : 'domínio publicado'})</span>
                  <div class="dev-ai-inline-field">
                    <input id="dev-ai-debug-token" type="text" value="${escapeHtml(savedDebugToken)}" placeholder="${isPreviewHost ? 'Cole seu Debug Token (opcional)' : 'reCAPTCHA v3 ativo automaticamente'}" ${isPreviewHost ? '' : 'disabled'}>
                    ${isPreviewHost ? '<button type="button" class="secondary-button" id="dev-ai-save-debug">Salvar token</button>' : ''}
                  </div>
                  <small class="form-hint">${
                    isPreviewHost
                      ? 'Em localhost ou *.run.app, deixe vazio para gerar um token automático no Console do navegador (F12) ou cole o Debug Token cadastrado no Firebase App Check.'
                      : 'No domínio oficial expresso-horizonte-b8751.web.app o reCAPTCHA v3 valida automaticamente.'
                  }</small>
                </div>
              </div>
            </section>`
          : ''
      }

      <div class="dev-ai-mode-tabs" role="tablist" aria-label="Ferramentas de produção IA">
        ${(['escala', 'atualizacao', 'triagem'] as const)
          .map(
            (mode) => `
            <button
              type="button"
              role="tab"
              aria-selected="${String(activeMode === mode)}"
              class="dev-ai-mode-tab ${activeMode === mode ? 'active' : ''}"
              data-dev-ai-mode="${mode}"
            >
              ${escapeHtml(TASK_META[mode].label)}
            </button>
          `,
          )
          .join('')}
      </div>

      <section class="dev-ai-composer-panel">
        <div class="dev-ai-composer-head">
          <div>
            <h2>${escapeHtml(meta.label)}</h2>
            <p>${escapeHtml(meta.subtitle)}</p>
          </div>
          <div class="dev-ai-samples">
            ${sampleButtons}
          </div>
        </div>

        ${incidentPicker}

        <label class="form-field">
          <span class="form-field-label">Entrada de produção (${escapeHtml(templateId)})</span>
          <textarea
            id="dev-ai-input"
            rows="4"
            maxlength="4000"
            placeholder="${escapeHtml(meta.placeholder)}"
          >${escapeHtml(inputDraft)}</textarea>
        </label>

        <div class="dev-ai-composer-actions">
          <button type="button" class="secondary-button" id="dev-ai-clear-input">Limpar</button>
          <button type="button" class="primary-button" id="dev-ai-run" ${isLoading ? 'disabled' : ''}>
            ${isLoading ? 'Gerando...' : escapeHtml(meta.buttonLabel)}
          </button>
        </div>
      </section>

      ${renderResultSection()}

      <section class="dev-ai-history-panel">
        <div class="dev-ai-history-head">
          <div>
            <span class="section-kicker">REGISTRO LOCAL DA CONTA DEV</span>
            <h3>Últimas execuções</h3>
          </div>
          ${history.length > 0 ? '<button type="button" class="secondary-button" id="dev-ai-clear-history">Limpar histórico</button>' : ''}
        </div>
        <div class="dev-ai-history-list">${historyRows}</div>
      </section>

      <footer class="page-footer"><span>ESTÚDIO IA · SOMENTE DEV</span><span>Visível apenas para a conta de desenvolvimento autorizada.</span></footer>
    `

    bindEvents()
  }

  function bindEvents() {
    root.querySelector<HTMLButtonElement>('#dev-ai-toggle-config')?.addEventListener('click', () => {
      showConfigDrawer = !showConfigDrawer
      renderPage()
    })

    root.querySelector<HTMLButtonElement>('#dev-ai-save-template')?.addEventListener('click', () => {
      const val = root.querySelector<HTMLInputElement>('#dev-ai-template-input')?.value ?? ''
      templateId = saveTemplateId(val)
      options.showToast(`Modelo definido para "${templateId}".`)
      renderPage()
    })

    root.querySelectorAll<HTMLButtonElement>('[data-preset-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.presetId ?? DEFAULT_TEMPLATE_ID
        templateId = saveTemplateId(preset)
        options.showToast(`Modelo definido para "${templateId}".`)
        renderPage()
      })
    })

    root.querySelector<HTMLButtonElement>('#dev-ai-save-debug')?.addEventListener('click', () => {
      const token = root.querySelector<HTMLInputElement>('#dev-ai-debug-token')?.value ?? ''
      setSavedAppCheckDebugToken(token)
      options.showToast(
        token.trim()
          ? 'Debug Token salvo. Recarregue a página para aplicá-lo no App Check.'
          : 'Debug Token removido; modo automático restaurado ao recarregar.',
      )
    })

    root.querySelectorAll<HTMLButtonElement>('[data-dev-ai-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.devAiMode as DevAiTaskMode | undefined
        if (!nextMode || nextMode === activeMode) return
        activeMode = nextMode
        lastError = ''
        inputDraft = TASK_META[activeMode].samples[0]?.text ?? ''
        renderPage()
      })
    })

    root.querySelectorAll<HTMLButtonElement>('[data-sample-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.sampleIndex)
        const sample = TASK_META[activeMode].samples[idx]
        if (!sample) return
        inputDraft = sample.text
        const textarea = root.querySelector<HTMLTextAreaElement>('#dev-ai-input')
        if (textarea) textarea.value = inputDraft
      })
    })

    root.querySelector<HTMLSelectElement>('#dev-ai-incident-select')?.addEventListener('change', (event) => {
      const selectedId = (event.currentTarget as HTMLSelectElement).value
      if (!selectedId) return
      const incident = options.getRecentIncidents().find((item) => item.id === selectedId)
      if (!incident) return
      inputDraft = incident.rawText
      const textarea = root.querySelector<HTMLTextAreaElement>('#dev-ai-input')
      if (textarea) textarea.value = inputDraft
    })

    root.querySelector<HTMLTextAreaElement>('#dev-ai-input')?.addEventListener('input', (event) => {
      inputDraft = (event.currentTarget as HTMLTextAreaElement).value
    })

    root.querySelector<HTMLButtonElement>('#dev-ai-clear-input')?.addEventListener('click', () => {
      inputDraft = ''
      const textarea = root.querySelector<HTMLTextAreaElement>('#dev-ai-input')
      if (textarea) textarea.value = ''
    })

    root.querySelector<HTMLButtonElement>('#dev-ai-run')?.addEventListener('click', () => {
      void executeCurrentTask()
    })

    root.querySelector<HTMLButtonElement>('#dev-ai-apply-schedule')?.addEventListener('click', () => {
      if (lastResult?.scheduleDraft) {
        options.onApplyScheduleDraft(lastResult.scheduleDraft)
      }
    })

    root.querySelector<HTMLButtonElement>('#dev-ai-apply-announcement')?.addEventListener('click', () => {
      if (lastResult?.announcementDraft) {
        options.onOpenAnnouncementDraft(lastResult.announcementDraft)
      }
    })

    root.querySelector<HTMLButtonElement>('#dev-ai-copy-output')?.addEventListener('click', () => {
      if (!lastResult) return
      const textToCopy =
        lastResult.mode === 'escala' && lastResult.scheduleDraft
          ? JSON.stringify(lastResult.scheduleDraft, null, 2)
          : stripMarkdownFences(lastResult.rawOutput)
      void navigator.clipboard.writeText(textToCopy).then(() => {
        options.showToast('Conteúdo copiado para a área de transferência.')
      })
    })

    root.querySelectorAll<HTMLButtonElement>('[data-restore-history]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = history.find((item) => item.id === btn.dataset.restoreHistory)
        if (!entry) return
        activeMode = entry.mode
        lastError = ''
        lastResult = entry
        renderPage()
      })
    })

    root.querySelector<HTMLButtonElement>('#dev-ai-clear-history')?.addEventListener('click', () => {
      history = []
      saveHistory([])
      renderPage()
    })
  }

  return {
    start,
    stop,
    renderPage,
  }
}
