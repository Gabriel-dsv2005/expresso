import type { DocumentData, Timestamp } from 'firebase/firestore'
import type {
  ChatMessage,
  CheckInStatus,
  CompletedTrip,
  CompletedTripReport,
  GroupChat,
  Journey,
  JourneyCheckIn,
  MessageReplyRef,
  PhotoHostingMode,
  Schedule,
  SharedDriveConfig,
  TripPhotoAttachment,
  TripProof,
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

function parsePhotoAttachment(value: unknown): TripPhotoAttachment | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.imageUrl !== 'string' || !record.imageUrl) return null
  const hostingMode: PhotoHostingMode =
    record.hostingMode === 'own-drive' || record.hostingMode === 'shared-drive' ? record.hostingMode : 'link'
  return {
    ...(typeof record.proofId === 'string' && record.proofId ? { proofId: record.proofId } : {}),
    imageUrl: record.imageUrl,
    ...(typeof record.fileId === 'string' && record.fileId ? { fileId: record.fileId } : {}),
    hostingMode,
    hostOwnerName: typeof record.hostOwnerName === 'string' ? record.hostOwnerName : '',
    ...(typeof record.caption === 'string' && record.caption ? { caption: record.caption } : {}),
    ...(typeof record.stageIndex === 'number' && Number.isFinite(record.stageIndex) ? { stageIndex: Math.trunc(record.stageIndex) } : {}),
    ...(typeof record.stageLabel === 'string' && record.stageLabel ? { stageLabel: record.stageLabel } : {}),
    ...(typeof record.uploadedAt === 'string' && record.uploadedAt ? { uploadedAt: record.uploadedAt } : {}),
  }
}

function parsePhotoAttachments(raw: unknown): TripPhotoAttachment[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map(parsePhotoAttachment)
    .filter((item): item is TripPhotoAttachment => item !== null)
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
  const photo = parsePhotoAttachment(record.photo)
  return {
    actualTime: record.actualTime,
    status,
    diffMinutes,
    justification: typeof record.justification === 'string' ? record.justification : '',
    recordedAt: typeof record.recordedAt === 'string' ? record.recordedAt : '',
    ...(photo ? { photo } : {}),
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
    .map((item, index) => {
      const photos = parsePhotoAttachments(item.photos)
      return {
        id: typeof item.id === 'string' && item.id ? item.id : `report-${index}`,
        completedAt: typeof item.completedAt === 'string' ? item.completedAt : '',
        ...(typeof item.driverUid === 'string' && item.driverUid ? { driverUid: item.driverUid } : {}),
        driverName: typeof item.driverName === 'string' ? item.driverName : 'Motorista',
        checkIns: parseCheckInsMap(item.checkIns),
        ...(item.report && typeof item.report === 'object' ? { report: parseReportAnswers(item.report) } : {}),
        ...(photos.length > 0 ? { photos } : {}),
      }
    })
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
    mentionedUid: typeof data.mentionedUid === 'string' && data.mentionedUid ? data.mentionedUid : null,
    mentionedName: typeof data.mentionedName === 'string' && data.mentionedName ? data.mentionedName : null,
    pinnedForMentioned: typeof data.mentionedUid === 'string' && Boolean(data.mentionedUid)
      ? data.pinnedForMentioned !== false
      : false,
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

  const photos = parsePhotoAttachments(data.photos)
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
    ...(photos.length > 0 ? { photos } : {}),
    completedAt,
  }
}

function parseTimestamp(value: unknown): Timestamp | null {
  if (value && typeof (value as Timestamp).toDate === 'function') {
    return value as Timestamp
  }
  return null
}

function parseStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item)) : []
}

function parseReplyRef(value: unknown): MessageReplyRef | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.senderName !== 'string' || typeof record.text !== 'string') return null
  return {
    messageId: typeof record.messageId === 'string' ? record.messageId : '',
    senderName: record.senderName,
    text: record.text,
  }
}

function parsePhotoHosting(value: unknown): PhotoHostingMode | undefined {
  if (value === 'own-drive' || value === 'shared-drive' || value === 'link') return value
  return undefined
}

export function getChatMessage(id: string, data: DocumentData): ChatMessage {
  return {
    id,
    senderUid: typeof data.senderUid === 'string' ? data.senderUid : '',
    senderName: typeof data.senderName === 'string' ? data.senderName : 'Membro',
    senderRole: data.senderRole === 'admin' ? 'admin' : 'member',
    text: typeof data.text === 'string' ? data.text : '',
    createdAt: parseTimestamp(data.createdAt),
    ...(typeof data.createdAtIso === 'string' ? { createdAtIso: data.createdAtIso } : {}),
    mentionedUids: parseStringArray(data.mentionedUids),
    replyTo: parseReplyRef(data.replyTo),
    ...(typeof data.photoUrl === 'string' && data.photoUrl ? { photoUrl: data.photoUrl } : {}),
    ...(typeof data.photoFileId === 'string' && data.photoFileId ? { photoFileId: data.photoFileId } : {}),
    ...(parsePhotoHosting(data.photoHosting) ? { photoHosting: parsePhotoHosting(data.photoHosting) } : {}),
    ...(typeof data.photoHostName === 'string' && data.photoHostName ? { photoHostName: data.photoHostName } : {}),
    ...(typeof data.proofRoute === 'string' && data.proofRoute ? { proofRoute: data.proofRoute } : {}),
    ...(typeof data.proofPrefix === 'string' && data.proofPrefix ? { proofPrefix: data.proofPrefix } : {}),
  }
}

export function getGroupChat(snapshot: { id: string; data: () => DocumentData }): GroupChat {
  const data = snapshot.data()
  return {
    id: snapshot.id,
    name: typeof data.name === 'string' ? data.name : 'Grupo sem nome',
    description: typeof data.description === 'string' ? data.description : '',
    members: parseStringArray(data.members),
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : '',
    createdAt: parseTimestamp(data.createdAt),
    lastMessage: typeof data.lastMessage === 'string' ? data.lastMessage : '',
    ...(typeof data.lastSenderUid === 'string' ? { lastSenderUid: data.lastSenderUid } : {}),
    ...(typeof data.lastSenderName === 'string' ? { lastSenderName: data.lastSenderName } : {}),
    lastMentionedUids: parseStringArray(data.lastMentionedUids),
    lastMessageAt: parseTimestamp(data.lastMessageAt),
  }
}

export function getTripProof(snapshot: { id: string; data: () => DocumentData }): TripProof {
  const data = snapshot.data()
  return {
    id: snapshot.id,
    driverUid: typeof data.driverUid === 'string' ? data.driverUid : '',
    driverName: typeof data.driverName === 'string' ? data.driverName : 'Motorista',
    route: typeof data.route === 'string' ? data.route : '',
    prefix: typeof data.prefix === 'string' ? data.prefix : '',
    caption: typeof data.caption === 'string' ? data.caption : '',
    imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
    driveFileId: typeof data.driveFileId === 'string' ? data.driveFileId : '',
    hostingMode: parsePhotoHosting(data.hostingMode) ?? 'link',
    hostOwnerName: typeof data.hostOwnerName === 'string' ? data.hostOwnerName : '',
    scheduleId: typeof data.scheduleId === 'string' ? data.scheduleId : '',
    groupId: typeof data.groupId === 'string' ? data.groupId : '',
    createdAt: parseTimestamp(data.createdAt),
    ...(typeof data.createdAtIso === 'string' ? { createdAtIso: data.createdAtIso } : {}),
  }
}

export function getSharedDriveConfig(data: DocumentData | undefined): SharedDriveConfig {
  if (!data) {
    return {
      enabled: false,
      appsScriptUrl: '',
      sharedFolderId: '',
      sharedFolderUrl: '',
      ownerName: 'Gabriel (Administração)',
    }
  }
  return {
    enabled: data.enabled !== false,
    appsScriptUrl: typeof data.appsScriptUrl === 'string' ? data.appsScriptUrl : '',
    sharedFolderId: typeof data.sharedFolderId === 'string' ? data.sharedFolderId : '',
    sharedFolderUrl: typeof data.sharedFolderUrl === 'string' ? data.sharedFolderUrl : '',
    ownerName: typeof data.ownerName === 'string' && data.ownerName ? data.ownerName : 'Gabriel (Administração)',
  }
}

