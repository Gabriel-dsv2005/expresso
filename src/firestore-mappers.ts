import type { DocumentData, Timestamp } from 'firebase/firestore'
import type {
  CheckInStatus,
  CompletedTrip,
  CompletedTripReport,
  Journey,
  JourneyCheckIn,
  Schedule,
  TripReportAnswers,
  UserProfile,
  YesNoAnswer,
} from './app-types'

function parseJourneys(raw: unknown): Journey[] {
  return Array.isArray(raw)
    ? raw.filter((journey): journey is Journey =>
      Boolean(journey) &&
      typeof journey === 'object' &&
      typeof journey.time === 'string' &&
      typeof journey.note === 'string',
    )
    : []
}

function parseCheckIn(value: unknown): JourneyCheckIn | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.actualTime !== 'string' || !record.actualTime) return null
  const status: CheckInStatus =
    record.status === 'adiantado' || record.status === 'atrasado' ? record.status : 'pontual'
  const diffMinutes = typeof record.diffMinutes === 'number' && Number.isFinite(record.diffMinutes)
    ? Math.trunc(record.diffMinutes)
    : 0
  return {
    actualTime: record.actualTime,
    status,
    diffMinutes,
    justification: typeof record.justification === 'string' ? record.justification : '',
    recordedAt: typeof record.recordedAt === 'string' ? record.recordedAt : '',
  }
}

function parseCheckInsMap(raw: unknown): Record<string, JourneyCheckIn> {
  const result: Record<string, JourneyCheckIn> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result
  for (const [key, rawCheckIn] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(key)) continue
    const parsed = parseCheckIn(rawCheckIn)
    if (parsed) result[key] = parsed
  }
  return result
}

function parseCompletedReports(raw: unknown): CompletedTripReport[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, index) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `report-${index}`,
      completedAt: typeof item.completedAt === 'string' ? item.completedAt : '',
      ...(typeof item.driverUid === 'string' && item.driverUid ? { driverUid: item.driverUid } : {}),
      driverName: typeof item.driverName === 'string' ? item.driverName : 'Motorista',
      checkIns: parseCheckInsMap(item.checkIns),
      ...(item.report && typeof item.report === 'object' ? { report: parseReportAnswers(item.report) } : {}),
    }))
}

function parseYesNo(value: unknown): YesNoAnswer {
  return value === 'sim' ? 'sim' : 'nao'
}

function parseReportAnswers(raw: unknown): TripReportAnswers {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    vehicleProblems: parseYesNo(record.vehicleProblems),
    vehicleProblemsDetails: typeof record.vehicleProblemsDetails === 'string' ? record.vehicleProblemsDetails : '',
    routeProblems: parseYesNo(record.routeProblems),
    routeProblemsDetails: typeof record.routeProblemsDetails === 'string' ? record.routeProblemsDetails : '',
    hadDelays: parseYesNo(record.hadDelays),
    delaysJustification: typeof record.delaysJustification === 'string' ? record.delaysJustification : '',
    safetyIssue: parseYesNo(record.safetyIssue),
    safetyReason: typeof record.safetyReason === 'string' ? record.safetyReason : '',
  }
}

export function getProfile(uid: string, data: DocumentData): UserProfile | null {
  if (typeof data.displayName !== 'string') return null

  return {
    uid,
    displayName: data.displayName,
    email: typeof data.email === 'string' ? data.email : '',
    photoURL: typeof data.photoURL === 'string' ? data.photoURL : null,
    isAdmin: data.isAdmin === true,
  }
}

export function getSchedule(snapshot: { id: string; data: () => DocumentData }): Schedule {
  const data = snapshot.data()
  const journeys = parseJourneys(data.journeys)

  return {
    id: snapshot.id,
    route: typeof data.route === 'string' ? data.route : '',
    company: typeof data.company === 'string' ? data.company : '',
    date: typeof data.date === 'string' ? data.date : '',
    time: typeof data.time === 'string' ? data.time : journeys[0]?.time ?? '',
    prefix: typeof data.prefix === 'string' ? data.prefix : '',
    notes: typeof data.notes === 'string' ? data.notes : '',
    journeys,
    assignedUid: typeof data.assignedUid === 'string' ? data.assignedUid : null,
    assignedName: typeof data.assignedName === 'string' ? data.assignedName : null,
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : '',
    status: data.status === 'completed' ? 'completed' : 'open',
    checkIns: parseCheckInsMap(data.checkIns),
    completedReports: parseCompletedReports(data.completedReports),
  }
}

export function getCompletedTrip(snapshot: { id: string; data: () => DocumentData }): CompletedTrip {
  const data = snapshot.data()
  const journeys = parseJourneys(data.journeys)
  const completedAt = data.completedAt && typeof (data.completedAt as Timestamp).toDate === 'function'
    ? (data.completedAt as Timestamp)
    : null

  return {
    id: snapshot.id,
    scheduleId: typeof data.scheduleId === 'string' ? data.scheduleId : '',
    route: typeof data.route === 'string' ? data.route : '',
    company: typeof data.company === 'string' ? data.company : '',
    date: typeof data.date === 'string' ? data.date : '',
    time: typeof data.time === 'string' ? data.time : journeys[0]?.time ?? '',
    prefix: typeof data.prefix === 'string' ? data.prefix : '',
    notes: typeof data.notes === 'string' ? data.notes : '',
    journeys,
    driverUid: typeof data.driverUid === 'string' ? data.driverUid : '',
    driverName: typeof data.driverName === 'string' ? data.driverName : 'Motorista',
    checkIns: parseCheckInsMap(data.checkIns),
    report: parseReportAnswers(data.report),
    completedAt,
  }
}
