import { escapeHtml } from './html'
import { normalizeSearch } from './search'
import {
  formatServiceDate,
  parseTransitData,
  serviceDayFromDate,
  timeToSeconds,
  type ServiceDay,
  type TransitTrip,
} from './transit-data'
import timetableUrl from '../Linhas_e_Horarios_-_Mapa_Transcol_4.txt?url'

type TransitFilters = {
  term: string
  date: string
  day: string
  from: string
  to: string
}

export function initializeTransitSearch() {
  let transitTrips: TransitTrip[] = []
  let transitStatus: 'idle' | 'loading' | 'loaded' | 'error' = 'idle'
  let transitLoadPromise: Promise<void> | null = null
  let transitPage = 0
  let transitFilters: TransitFilters = { term: '', date: '', day: 'auto', from: '', to: '' }
  const transitPageSize = 40
  const transitSearchInput = document.querySelector<HTMLInputElement>('#transit-search')!

  function render() {
    const results = document.querySelector<HTMLDivElement>('#transit-results')!
    const status = document.querySelector<HTMLParagraphElement>('#transit-status')!
    const count = document.querySelector<HTMLSpanElement>('#transit-result-count')!
    const pagination = document.querySelector<HTMLElement>('#transit-pagination')!
    const error = document.querySelector<HTMLParagraphElement>('#transit-filter-error')!
    const from = transitFilters.from.trim()
    const to = transitFilters.to.trim()
    const fromSeconds = from ? timeToSeconds(from) : null
    const toSeconds = to ? timeToSeconds(to) : null

    error.classList.add('is-hidden')
    error.textContent = ''
    if ((from && fromSeconds === null) || (to && toSeconds === null)) {
      error.textContent = 'Digite o horário como HH:MM ou HH:MM:SS. Para viagens após a meia-noite, use, por exemplo, 24:30.'
      error.classList.remove('is-hidden')
    } else if (fromSeconds !== null && toSeconds !== null && fromSeconds > toSeconds) {
      error.textContent = 'O horário inicial precisa ser anterior ao horário final.'
      error.classList.remove('is-hidden')
    }

    if (transitStatus === 'idle') {
      status.textContent = 'Os horários serão carregados quando você abrir esta consulta.'
      count.textContent = ''
      results.innerHTML = ''
      pagination.innerHTML = ''
      return
    }
    if (transitStatus === 'loading') {
      status.textContent = 'Carregando e preparando a busca no arquivo de horários…'
      count.textContent = ''
      results.innerHTML = ''
      pagination.innerHTML = ''
      return
    }
    if (transitStatus === 'error') {
      status.textContent = 'Não foi possível carregar o arquivo de horários. Confira se ele está disponível e tente atualizar a página.'
      count.textContent = ''
      results.innerHTML = ''
      pagination.innerHTML = ''
      return
    }

    if (error.textContent) {
      status.textContent = 'Corrija os filtros de horário para pesquisar.'
      count.textContent = ''
      results.innerHTML = ''
      pagination.innerHTML = ''
      return
    }

    const queryTerms = normalizeSearch(transitFilters.term).split(/\s+/).filter(Boolean)
    const selectedDay = transitFilters.day === 'auto'
      ? serviceDayFromDate(transitFilters.date)
      : transitFilters.day as ServiceDay
    const matchingTrips = transitTrips.filter((trip) => {
      if (selectedDay && trip.serviceDay !== selectedDay) return false
      if (queryTerms.some((term) => !trip.searchable.includes(term))) return false
      const departureSeconds = timeToSeconds(trip.departure)
      if (departureSeconds === null) return false
      if (fromSeconds !== null && departureSeconds < fromSeconds) return false
      if (toSeconds !== null && departureSeconds > toSeconds) return false
      return true
    })

    const pageCount = Math.max(1, Math.ceil(matchingTrips.length / transitPageSize))
    transitPage = Math.min(transitPage, pageCount - 1)
    const pageStart = transitPage * transitPageSize
    const pageTrips = matchingTrips.slice(pageStart, pageStart + transitPageSize)
    const queryDate = transitFilters.date ? ` para ${formatServiceDate(transitFilters.date)}` : ''
    const pageType = selectedDay ? ` · ${pageTrips[0]?.serviceDayLabel ?? ({
      weekdays: 'dias úteis',
      saturday: 'sábados',
      sunday: 'domingos e feriados',
    }[selectedDay])}` : ''

    count.textContent = `${matchingTrips.length.toLocaleString('pt-BR')} ${matchingTrips.length === 1 ? 'viagem' : 'viagens'}`
    status.textContent = `${matchingTrips.length.toLocaleString('pt-BR')} ${matchingTrips.length === 1 ? 'resultado encontrado' : 'resultados encontrados'}${queryDate}${pageType}.`

    if (pageTrips.length === 0) {
      results.innerHTML = `
        <div class="empty-state transit-empty-state">
          <span class="empty-icon">⌕</span>
          <h3>Nenhuma viagem encontrada</h3>
          <p>Experimente outro nome, número de linha, destino, data ou intervalo de saída.</p>
        </div>`
    } else {
      results.innerHTML = pageTrips.map((trip) => `
        <article class="trip-card">
          <div class="trip-card-heading">
            <div><span class="trip-table-label">TABELA</span><h3>${escapeHtml(trip.table)}</h3></div>
            <span class="service-day-chip">${escapeHtml(trip.serviceDayLabel)}</span>
          </div>
          <p class="trip-route">${escapeHtml(trip.route)}</p>
          <div class="trip-times">
            <span><small>SAÍDA</small><strong>${escapeHtml(trip.departure)}</strong></span>
            <span><small>CHEGADA</small><strong>${escapeHtml(trip.arrival)}</strong></span>
            <span><small>DURAÇÃO</small><strong>${escapeHtml(trip.duration)}</strong></span>
            <span><small>LINHA / SERVIÇO</small><strong>${escapeHtml(trip.line)}</strong></span>
          </div>
          <div class="trip-card-footer">${escapeHtml(trip.sector)} · ${escapeHtml(trip.busGroup)} · Viagem ${escapeHtml(trip.number)}</div>
        </article>
      `).join('')
    }

    pagination.innerHTML = pageCount > 1
      ? `<button type="button" data-trip-page="${transitPage - 1}" ${transitPage === 0 ? 'disabled' : ''}>← Anterior</button><span>Página ${transitPage + 1} de ${pageCount.toLocaleString('pt-BR')}</span><button type="button" data-trip-page="${transitPage + 1}" ${transitPage >= pageCount - 1 ? 'disabled' : ''}>Próxima →</button>`
      : ''
  }

  async function load() {
    if (transitStatus === 'loaded' || transitStatus === 'error') return
    if (transitLoadPromise) return transitLoadPromise

    transitStatus = 'loading'
    render()
    transitLoadPromise = (async () => {
      try {
        const response = await fetch(timetableUrl)
        if (!response.ok) throw new Error(`O arquivo de horários respondeu com HTTP ${response.status}.`)
        const text = await response.text()
        transitTrips = parseTransitData(text)
        if (transitTrips.length === 0) throw new Error('Nenhuma viagem foi reconhecida no arquivo de horários.')
        transitStatus = 'loaded'
        document.querySelector('#transit-nav-count')!.textContent = transitTrips.length.toLocaleString('pt-BR')
        render()
      } catch (loadError) {
        transitStatus = 'error'
        console.error('Não foi possível carregar ou interpretar os horários Transcol.', loadError)
        render()
      }
    })()

    return transitLoadPromise
  }

  transitSearchInput.addEventListener('input', () => {
    transitFilters.term = transitSearchInput.value
    transitPage = 0
    render()
  })
  document.querySelector<HTMLInputElement>('#transit-date')!.addEventListener('change', (event) => {
    transitFilters.date = (event.currentTarget as HTMLInputElement).value
    transitPage = 0
    render()
  })
  document.querySelector<HTMLSelectElement>('#transit-day')!.addEventListener('change', (event) => {
    transitFilters.day = (event.currentTarget as HTMLSelectElement).value
    transitPage = 0
    render()
  })
  document.querySelector<HTMLInputElement>('#transit-from')!.addEventListener('input', (event) => {
    transitFilters.from = (event.currentTarget as HTMLInputElement).value
    transitPage = 0
    render()
  })
  document.querySelector<HTMLInputElement>('#transit-to')!.addEventListener('input', (event) => {
    transitFilters.to = (event.currentTarget as HTMLInputElement).value
    transitPage = 0
    render()
  })
  document.querySelector<HTMLButtonElement>('#clear-transit-filters')!.addEventListener('click', () => {
    transitFilters = { term: '', date: '', day: 'auto', from: '', to: '' }
    transitPage = 0
    transitSearchInput.value = ''
    document.querySelector<HTMLInputElement>('#transit-date')!.value = ''
    document.querySelector<HTMLSelectElement>('#transit-day')!.value = 'auto'
    document.querySelector<HTMLInputElement>('#transit-from')!.value = ''
    document.querySelector<HTMLInputElement>('#transit-to')!.value = ''
    render()
  })
  document.querySelector<HTMLElement>('#transit-pagination')!.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-trip-page]')
    if (!button || button.disabled) return
    transitPage = Number(button.dataset.tripPage)
    render()
  })

  return { load, render }
}
