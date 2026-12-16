const NOTIFICATIONS_ENABLED_KEY = 'expresso-horizonte-notifications-enabled-v1'
const recentNotificationTags = new Map<string, number>()

export type NotificationPermissionState = NotificationPermission | 'unsupported'

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && typeof Notification !== 'undefined'
}

export function getNotificationPermission(): NotificationPermissionState {
  if (!isNotificationSupported()) return 'unsupported'
  return Notification.permission
}

export function isNotificationsEnabled(): boolean {
  if (!isNotificationSupported()) return false
  if (Notification.permission !== 'granted') return false
  try {
    const saved = localStorage.getItem(NOTIFICATIONS_ENABLED_KEY)
    return saved !== 'false'
  } catch {
    return true
  }
}

export function setNotificationsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(NOTIFICATIONS_ENABLED_KEY, enabled ? 'true' : 'false')
  } catch {
    // Ignore storage restriction
  }
}

export async function requestSystemNotificationPermission(): Promise<NotificationPermissionState> {
  if (!isNotificationSupported()) return 'unsupported'
  try {
    const permission = await Notification.requestPermission()
    if (permission === 'granted') {
      setNotificationsEnabled(true)
    }
    return permission
  } catch {
    return getNotificationPermission()
  }
}

export interface SystemNotificationOptions {
  title: string
  body: string
  tag?: string
  onClick?: () => void
}

export function notifySystem(options: SystemNotificationOptions): boolean {
  if (!isNotificationSupported()) return false
  if (Notification.permission !== 'granted') return false
  if (!isNotificationsEnabled()) return false

  const tag = options.tag?.trim() || ''
  if (tag) {
    const now = Date.now()
    const previous = recentNotificationTags.get(tag) ?? 0
    if (now - previous < 12_000) {
      return false
    }
    recentNotificationTags.set(tag, now)
    if (recentNotificationTags.size > 150) {
      for (const [key, timestamp] of recentNotificationTags.entries()) {
        if (now - timestamp > 60_000) {
          recentNotificationTags.delete(key)
        }
      }
    }
  }

  try {
    const notification = new Notification(options.title, {
      body: options.body,
      ...(tag ? { tag } : {}),
    })
    notification.onclick = () => {
      try {
        window.focus()
      } catch {
        // Ignore window focus restrictions
      }
      options.onClick?.()
      notification.close()
    }
    return true
  } catch {
    return false
  }
}
