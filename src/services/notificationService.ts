const ENABLED_KEY = 'tdah_budget_reminders_enabled'
const SENT_PREFIX = 'tdah_budget_reminder_sent_'

export function isBudgetReminderEnabled(): boolean {
  return localStorage.getItem(ENABLED_KEY) === 'true'
}

export async function setBudgetReminderEnabled(enabled: boolean): Promise<boolean> {
  if (!enabled) { localStorage.setItem(ENABLED_KEY, 'false'); return false }
  if (!('Notification' in window)) return false
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission
  const granted = permission === 'granted'
  localStorage.setItem(ENABLED_KEY, String(granted))
  return granted
}

function notifyOnce(key: string, title: string, body: string) {
  if (!isBudgetReminderEnabled() || !('Notification' in window) || Notification.permission !== 'granted') return
  if (localStorage.getItem(`${SENT_PREFIX}${key}`)) return
  new Notification(title, { body, icon: '/pwa-192x192.png', tag: key })
  localStorage.setItem(`${SENT_PREFIX}${key}`, 'true')
}

export function checkBudgetReminders(dailyAllowance: number, now = new Date()) {
  const dateKey = now.toISOString().slice(0, 10)
  const weekday = now.getDay()
  const hour = now.getHours()
  if (weekday === 5 && hour === 17) notifyOnce(`${dateKey}-weekend`, 'O fim de semana chegou! 🌿', `Sua cota livre disponível para aproveitar o fim de semana é de ${dailyAllowance.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}. Curta com paz de espírito!`)
  if (weekday === 1 && hour === 9) notifyOnce(`${dateKey}-monday`, 'Nova semana começando ✨', 'Quer registrar alguma conta do fim de semana por voz rapidinho?')
  if (now.getDate() === 25 && hour === 9) notifyOnce(`${dateKey}-cleanup`, 'Hora da Limpeza de Primavera 🧹', 'Que tal dar uma olhadinha se tem alguma assinatura que você não usou este mês?')
}

/** Runs an immediate check plus minute-level checks while the app/PWA is open. */
export function startBudgetReminders(dailyAllowance: number) {
  checkBudgetReminders(dailyAllowance)
  const timer = window.setInterval(() => checkBudgetReminders(dailyAllowance), 60_000)
  return () => window.clearInterval(timer)
}
