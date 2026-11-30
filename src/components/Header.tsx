import { Settings } from 'lucide-react'

interface HeaderProps {
  userName: string
  avatarInitial: string
  onSettingsClick?: () => void
}

export function Header({ userName, avatarInitial, onSettingsClick }: HeaderProps) {
  const hour = new Date().getHours()
  const greeting =
    hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'
  const greetingEmoji =
    hour < 12 ? '🌿' : hour < 18 ? '☀️' : '🌙'

  return (
    <header className="flex items-center justify-between px-5 pt-safe-top pt-6 pb-2">
      {/* Left: Avatar + Greeting */}
      <div className="flex items-center gap-3">
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center shadow-theme-card"
          style={{ background: 'var(--color-sage)' }}
        >
          <span className="font-bold text-base leading-none" style={{ color: '#fff' }}>
            {avatarInitial}
          </span>
        </div>
        <div>
          <p className="text-xs text-theme-muted leading-none mb-0.5 font-sans">
            {greeting} {greetingEmoji}
          </p>
          <h1 className="text-base font-bold text-theme-primary leading-none font-sans">
            Olá, {userName}!
          </h1>
        </div>
      </div>

      {/* Right: Settings Button */}
      <button
        id="btn-settings"
        aria-label="Abrir configurações"
        onClick={onSettingsClick}
        className="w-12 h-12 rounded-2xl bg-theme-surface border border-theme flex items-center justify-center text-theme-secondary hover:text-theme-primary hover:bg-theme-surface-alt active:scale-95 transition-all duration-200 shadow-theme-card"
      >
        <Settings size={20} />
      </button>
    </header>
  )
}
