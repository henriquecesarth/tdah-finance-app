import { useState, useEffect } from 'react'
import { getThemeColorMeta, type ThemeId } from '../theme'
import { updateUserProfile } from '../services/financeService'

const LOCAL_STORAGE_THEME_KEY = 'tdah_theme'

function applyThemeToDocument(theme: ThemeId) {
  document.documentElement.setAttribute('data-theme', theme)
  document.documentElement.style.colorScheme = theme === 'dark-cozy' ? 'dark' : 'light'

  const themeColor = getThemeColorMeta(theme)
  let metaThemeColor = document.querySelector('meta[name="theme-color"]')
  if (!metaThemeColor) {
    metaThemeColor = document.createElement('meta')
    metaThemeColor.setAttribute('name', 'theme-color')
    document.head.appendChild(metaThemeColor)
  }
  metaThemeColor.setAttribute('content', themeColor)
}

export function useTheme(initialFromProfile?: string) {
  const [theme, setThemeState] = useState<ThemeId>(() => {
    // 1. Priority: localStorage
    const saved = localStorage.getItem(LOCAL_STORAGE_THEME_KEY)
    if (saved === 'cottagecore' || saved === 'dark-cozy') {
      return saved
    }
    // 2. Priority: profile from database
    if (initialFromProfile === 'cottagecore' || initialFromProfile === 'dark-cozy') {
      return initialFromProfile
    }
    // 3. Fallback: default theme
    return 'cottagecore'
  })

  // Sync state if database profile loads later and localStorage wasn't set yet
  useEffect(() => {
    if (initialFromProfile && !localStorage.getItem(LOCAL_STORAGE_THEME_KEY)) {
      if (initialFromProfile === 'cottagecore' || initialFromProfile === 'dark-cozy') {
        setThemeState(initialFromProfile)
      }
    }
  }, [initialFromProfile])

  // Apply theme to document root element & status bar meta tag
  useEffect(() => {
    applyThemeToDocument(theme)
    localStorage.setItem(LOCAL_STORAGE_THEME_KEY, theme)
  }, [theme])

  async function setTheme(newTheme: ThemeId) {
    setThemeState(newTheme)
    applyThemeToDocument(newTheme)
    localStorage.setItem(LOCAL_STORAGE_THEME_KEY, newTheme)

    // Optional background sync to Supabase profile
    try {
      await updateUserProfile({ theme: newTheme })
    } catch (err) {
      console.warn('[useTheme] Sync theme to profile failed:', err)
    }
  }

  return { theme, setTheme }
}
