import type { Timestamp } from 'firebase/firestore'

export type UserProfile = {
  uid: string
  displayName: string
  email: string
  photoURL: string | null
  isAdmin: boolean
}

export type CheckInStatus = 'pontual' | 'adiantado' | 'atrasado'

export type TripPhotoAttachment = {
  proofId?: string
  imageUrl: string
  fileId?: string
  hostingMode: PhotoHostingMode
  hostOwnerName: string
  caption?: string
  stageIndex?: number
  stageLabel?: string
  uploadedAt?: string
}

export type JourneyCheckIn = {
  actualTime: string
  status: CheckInStatus
  diffMinutes: number
  justification: string
  recordedAt: string
  photo?: TripPhotoAttachment | null
}

export type CompletedTripReport = {
  id: string
  completedAt: string
  driverUid?: string
  driverName: string
  checkIns: Record<string, JourneyCheckIn>
  report?: TripReportAnswers
  photos?: TripPhotoAttachment[]
}

export type YesNoAnswer = 'sim' | 'nao'

export type TripReportAnswers = {
  vehicleProblems: YesNoAnswer
  vehicleProblemsDetails: string
  routeProblems: YesNoAnswer
  routeProblemsDetails: string
  hadDelays: YesNoAnswer
  delaysJustification: string
  safetyIssue: YesNoAnswer
  safetyReason: string
}

export type CompletedTrip = {
  id: string
  scheduleId: string
  route: string
  company: string
  date: string
  time: string
  prefix: string
  notes: string
  journeys: Journey[]
  driverUid: string
  driverName: string
  checkIns: Record<string, JourneyCheckIn>
  report: TripReportAnswers
  photos?: TripPhotoAttachment[]
  completedAt: Timestamp | null
  completedAtIso?: string
  storageSource?: 'collection' | 'schedule' | 'local'
}

export type Schedule = {
  id: string
  route: string
  company: string
  date: string
  time: string
  prefix: string
  notes: string
  journeys: Journey[]
  assignedUid: string | null
  assignedName: string | null
  mentionedUid: string | null
  mentionedName: string | null
  pinnedForMentioned: boolean
  createdBy: string
  status: 'open' | 'completed'
  checkIns: Record<string, JourneyCheckIn>
  completedReports: CompletedTripReport[]
}

export type Journey = {
  time: string
  note: string
}

export type MessageReplyRef = {
  messageId: string
  senderName: string
  text: string
}

export type PhotoHostingMode = 'own-drive' | 'shared-drive' | 'link'

export type ChatMessage = {
  id: string
  senderUid: string
  senderName: string
  senderRole: 'admin' | 'member'
  text: string
  createdAt: Timestamp | null
  createdAtIso?: string
  mentionedUids?: string[]
  replyTo?: MessageReplyRef | null
  photoUrl?: string
  photoFileId?: string
  photoHosting?: PhotoHostingMode
  photoHostName?: string
  proofRoute?: string
  proofPrefix?: string
}

export type ConversationSummary = {
  id: string
  participants: string[]
  lastMessage: string
  lastSenderUid?: string
  lastSenderName?: string
  lastMentionedUids?: string[]
  lastMessageAt: Timestamp | null
}

export type GroupChat = {
  id: string
  name: string
  description: string
  members: string[]
  createdBy: string
  createdAt: Timestamp | null
  lastMessage: string
  lastSenderUid?: string
  lastSenderName?: string
  lastMentionedUids?: string[]
  lastMessageAt: Timestamp | null
}

export type TripProof = {
  id: string
  driverUid: string
  driverName: string
  route: string
  prefix: string
  caption: string
  imageUrl: string
  driveFileId: string
  hostingMode: PhotoHostingMode
  hostOwnerName: string
  scheduleId: string
  groupId: string
  createdAt: Timestamp | null
  createdAtIso?: string
  storageSource?: 'cloud' | 'local'
}

export type SharedDriveConfig = {
  enabled: boolean
  appsScriptUrl: string
  sharedFolderId: string
  sharedFolderUrl: string
  ownerName: string
}

