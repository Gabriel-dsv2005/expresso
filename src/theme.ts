import { COOKIE_THEME_PREF, getCookie, setCookie } from './storage'

const themeStorageKey = 'expresso-horizonte-theme'

export function initializeThemeToggle(onToggle?: () => void) {
  const themeToggle = document.querySelector<HTMLButtonElement>('#theme-toggle')!
  const themeToggleLabel = document.querySelector<HTMLSpanElement>('#theme-toggle-label')!

  function setDarkMode(enabled: boolean, persist = true) {
    document.body.classList.toggle('dark-mode', enabled)
    themeToggle.setAttribute('aria-pressed', String(enabled))
    themeToggle.setAttribute('aria-label', enabled ? 'Ativar modo claro' : 'Ativar modo escuro')
    themeToggleLabel.textContent = enabled ? 'Modo claro' : 'Modo escuro'
    if (!persist) return

    const value = enabled ? 'dark' : 'light'
    setCookie(COOKIE_THEME_PREF, value, 60 * 60 * 24 * 365)
    try {
      localStorage.setItem(themeStorageKey, value)
    } catch (error) {
      console.error('Não foi possível salvar a preferência de tema.', error)
    }
  }

  let darkModePreference = false
  try {
    const savedLocal = localStorage.getItem(themeStorageKey)
    const savedCookie = getCookie(COOKIE_THEME_PREF)
    darkModePreference = (savedLocal ?? savedCookie) === 'dark'
  } catch (error) {
    darkModePreference = getCookie(COOKIE_THEME_PREF) === 'dark'
    console.error('Não foi possível carregar a preferência de tema.', error)
  }
  setDarkMode(darkModePreference, false)
  themeToggle.addEventListener('click', () => {
    setDarkMode(!document.body.classList.contains('dark-mode'))
    onToggle?.()
  })
}
