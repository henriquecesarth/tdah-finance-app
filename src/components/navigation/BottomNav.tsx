/**
 * BottomNav.tsx — Barra de Navegação Inferior
 *
 * Acessível, acolhedora e estilo Cottagecore:
 * - Área de toque grande (mínimo 48x48px).
 * - Indicadores visuais claros de aba ativa.
 * - Badge dinâmico no ícone de Quarentena.
 */

import { Sprout, BookOpen, Clock, Settings } from 'lucide-react'

export type NavTab = 'home' | 'history' | 'quarantine' | 'settings'

interface BottomNavProps {
  activeTab: NavTab
  onTabChange: (tab: NavTab) => void
  pendingQuarantineCount: number
}

export function BottomNav({
  activeTab,
  onTabChange,
  pendingQuarantineCount,
}: BottomNavProps) {
  const navItems: Array<{
    id: NavTab
    label: string
    Icon: typeof Sprout
    badge?: number
  }> = [
    { id: 'home', label: 'Home', Icon: Sprout },
    { id: 'history', label: 'Histórico', Icon: BookOpen },
    {
      id: 'quarantine',
      label: 'Quarentena',
      Icon: Clock,
      badge: pendingQuarantineCount > 0 ? pendingQuarantineCount : undefined,
    },
    { id: 'settings', label: 'Ajustes', Icon: Settings },
  ]

  return (
    <nav
      aria-label="Navegação principal"
      className="fixed bottom-0 left-0 right-0 z-40 border-t shadow-lg transition-colors duration-200"
      style={{
        background: 'var(--color-surface)',
        borderColor: 'var(--color-border)',
        paddingBottom: 'max(env(safe-area-inset-bottom), 8px)',
        paddingTop: '6px',
      }}
    >
      <div className="max-w-md mx-auto flex items-center justify-around px-2">
        {navItems.map(({ id, label, Icon, badge }) => {
          const isActive = activeTab === id
          return (
            <button
              key={id}
              id={`nav-tab-${id}`}
              onClick={() => onTabChange(id)}
              aria-label={label}
              aria-selected={isActive}
              className={`
                relative flex flex-col items-center justify-center min-w-[56px] min-h-[48px] px-2 py-1.5 rounded-2xl
                transition-all duration-200 focus-visible:outline-none active:scale-95
              `}
              style={{
                background: isActive ? 'var(--color-sage-light)' : 'transparent',
              }}
            >
              <div className="relative">
                <Icon
                  size={20}
                  style={{
                    color: isActive
                      ? 'var(--color-sage)'
                      : 'var(--color-text-secondary)',
                    strokeWidth: isActive ? 2.5 : 2,
                  }}
                />

                {/* Badge de itens em quarentena */}
                {badge !== undefined && (
                  <span
                    className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 text-[10px] font-bold text-white rounded-full flex items-center justify-center leading-none"
                    style={{ background: 'var(--color-terra)' }}
                  >
                    {badge}
                  </span>
                )}
              </div>

              <span
                className="text-[10px] font-bold font-sans mt-0.5"
                style={{
                  color: isActive
                    ? 'var(--color-sage-text)'
                    : 'var(--color-text-secondary)',
                }}
              >
                {label}
              </span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
