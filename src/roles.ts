export const DEVELOPER_UID = 'qXTuHJhV2JXsSIFFenTI4MG2HDd2'
export const DEVELOPER_EMAIL = 'gabr.dsv.gabriel@gmail.com'

export function isDeveloperAccount(
  user: { uid: string; email?: string | null; emailVerified?: boolean } | null,
): boolean {
  if (!user) return false
  if (user.uid === DEVELOPER_UID) return true
  return Boolean(user.emailVerified && user.email?.trim().toLowerCase() === DEVELOPER_EMAIL)
}
