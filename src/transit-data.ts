import { normalizeSearch } from './search'

export type ServiceDay = 'weekdays' | 'saturday' | 'sunday'

export type TransitTrip = {
  id: string
  table: string
  sector: string
  busGroup: string
  serviceDay: ServiceDay
  serviceDayLabel: string
  number: string
  line: string
  departure: string
  arrival: string
  duration: string
  route: string
  searchable: string
}

export function parseTransitData(text: string): TransitTrip[] {
  const dayHeaders: Record<string, { type: ServiceDay; label: string }> = {
    'DIAS ÚTEIS': { type: 'weekdays', label: 'Dias úteis' },
    'SÁBADOS': { type: 'saturday', label: 'Sábados' },
    'DOMINGOS E FERIADOS': { type: 'sunday', label: 'Domingos e feriados' },
  }
  const trips: TransitTrip[] = []
  let table = ''
  let sector = ''
  let busGroup = ''
  let day: { type: ServiceDay; label: string } | null = null
  let tableNumber = 0

  for (const rawLine of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const tableMatch = rawLine.match(/^TABELA:\s*(.+)$/)
    if (tableMatch) {
      table = tableMatch[1].trim()
      sector = ''
      busGroup = ''
      day = null
      tableNumber += 1
      continue
    }

    if (!table) continue
    if (rawLine.startsWith('Setor/TTL:')) {
      sector = rawLine.slice('Setor/TTL:'.length).trim()
      continue
    }
    if (rawLine.startsWith('Grupo de ônibus:')) {
      busGroup = rawLine.slice('Grupo de ônibus:'.length).trim()
      continue
    }

    const dayHeader = dayHeaders[rawLine.trim()]
    if (dayHeader) {
      day = dayHeader
      continue
    }

    if (!day || !/^\s*\d{3}\s*\|/.test(rawLine)) continue
    const columns = rawLine.split('|').map((column) => column.trim())
    if (columns.length < 6 || !/^\d{3}$/.test(columns[0]) || !/^\d{2}:\d{2}:\d{2}$/.test(columns[2])) continue

    const [number, line, departure, arrival, duration, route] = columns
    const searchable = normalizeSearch(`${table} ${sector} ${busGroup} ${line} ${route}`)
    trips.push({
      id: `${tableNumber}-${day.type}-${number}`,
      table,
      sector,
      busGroup,
      serviceDay: day.type,
      serviceDayLabel: day.label,
      number,
      line,
      departure,
      arrival,
      duration,
      route,
      searchable,
    })
  }

  return trips
}

export function timeToSeconds(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/)
  if (!match) return null
  const hours = Number(match[1])
  if (hours > 48) return null
  return hours * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0)
}

export function serviceDayFromDate(date: string): ServiceDay | null {
  if (!date) return null
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
  if (weekday === 0) return 'sunday'
  if (weekday === 6) return 'saturday'
  return 'weekdays'
}

export function formatServiceDate(date: string): string {
  if (!date) return ''
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`))
}
