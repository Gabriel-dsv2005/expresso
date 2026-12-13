import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore'
import type { Journey, Schedule, UserProfile } from './app-types'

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

export function getSchedule(snapshot: QueryDocumentSnapshot<DocumentData>): Schedule {
  const data = snapshot.data()
  const journeys = Array.isArray(data.journeys)
    ? data.journeys.filter((journey): journey is Journey =>
      Boolean(journey) &&
      typeof journey === 'object' &&
      typeof journey.time === 'string' &&
      typeof journey.note === 'string',
    )
    : []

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
  }
}
