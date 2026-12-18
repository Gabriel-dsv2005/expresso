function parseScheduleDate(date: unknown): Date | null {
  if (typeof date !== 'string') return null
  const trimmed = date.trim()
  if (!trimmed) return null

  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T|\s)/)
  if (isoMatch) {
    const year = Number(isoMatch[1])
    const month = Number(isoMatch[2])
    const day = Number(isoMatch[3])
    const parsed = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
    if (
      !Number.isNaN(parsed.getTime()) &&
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    ) {
      return parsed
    }
    return null
  }

  const brMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (brMatch) {
    const day = Number(brMatch[1])
    const month = Number(brMatch[2])
    const year = Number(brMatch[3])
    const parsed = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
    if (
      !Number.isNaN(parsed.getTime()) &&
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    ) {
      return parsed
    }
    return null
  }

  const fallback = new Date(trimmed)
  return Number.isNaN(fallback.getTime()) ? null : fallback
}

export function formatDate(date: string): string {
  const trimmed = typeof date === 'string' ? date.trim() : ''
  if (!trimmed) return 'Data a combinar'
  const parsed = parseScheduleDate(trimmed)
  if (!parsed) return trimmed
  try {
    return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
      .format(parsed)
      .replace('.', '')
  } catch {
    return trimmed
  }
}

export function formatDatePart(date: string, part: Intl.DateTimeFormatOptions): string {
  const parsed = parseScheduleDate(date)
  if (!parsed) return '—'
  try {
    return new Intl.DateTimeFormat('pt-BR', { ...part, timeZone: 'UTC' })
      .format(parsed)
      .replace('.', '')
  } catch {
    return '—'
  }
}

export function formatDateTimeSafe(value: string): string {
  if (typeof value !== 'string' || !value.trim()) return ''
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  try {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(parsed)
  } catch {
    return ''
  }
}
