import type { Timestamp } from 'firebase/firestore'

export type UserProfile = {
  uid: string
  displayName: string
  email: string
  photoURL: string | null
  isAdmin: boolean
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
  createdBy: string
}

export type Journey = {
  time: string
  note: string
}

export type ChatMessage = {
  id: string
  senderUid: string
  senderName: string
  senderRole: 'admin' | 'member'
  text: string
  createdAt: Timestamp | null
}

export type ConversationSummary = {
  id: string
  participants: string[]
  lastMessage: string
  lastMessageAt: Timestamp | null
}
