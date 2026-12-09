import { useState, useEffect } from 'react'
import {
  Palette,
  User,
  Volume2,
  Vibrate,
  Download,
  LogOut,
  Smartphone,
  Check,
  Plus,
  Trash2,
  Save,
  Sparkles,
  ShieldCheck,
  Share2,
  BellRing,
} from 'lucide-react'
import type { UserProfile, FixedExpense, Transaction, ImpulseItem, IncomeType } from '../../types/finance'
import { THEMES, type ThemeId } from '../../theme'
import {
  addFixedExpense,
  deleteFixedExpense,
  saveUserProfile,
  updateFixedExpenseDueDay,
} from '../../services/financeService'
import { fromCents, sumMoney, toCents } from '../../domain/financialCore'
import {
  isSoundEnabled,
  setSoundEnabled,
  isHapticEnabled,
  setHapticEnabled,
  playSuccessChime,
  triggerHaptic,
} from '../../utils/feedback'
import { usePWAInstall } from '../../hooks/usePWAInstall'
import { exportUserDataAsJSON } from '../../utils/exportData'
import { BucketManager } from './BucketManager'
import { SubscriptionReviewModal } from '../subscriptions/SubscriptionReviewModal'
import { ResetConfirmationModal } from './ResetConfirmationModal'
import { isBudgetReminderEnabled, setBudgetReminderEnabled } from '../../services/notificationService'
import { resetUserData } from '../../services/userService'
import { getActiveUserId } from '../../services/financeService'

interface SettingsScreenProps {
  currentTheme: ThemeId
  onThemeChange: (theme: ThemeId) => void
  profile: UserProfile | null
  fixedExpenses: FixedExpense[]
  transactions: Transaction[]
  impulseItems: ImpulseItem[]
  onProfileUpdated: () => void
  userEmail?: string | null
  onSignOut?: () => void
}

function formatCurrency(val: number) {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function SettingsScreen({
  currentTheme,
  onThemeChange,
  profile,
  fixedExpenses,
  transactions,
  impulseItems,
  onProfileUpdated,
  userEmail,
  onSignOut,
}: SettingsScreenProps) {
  // ── Financial profile local edit state ────────────────────────────
  const [incomeType, setIncomeType] = useState<'fixed' | 'variable_hourly' | 'sporadic'>(
    profile?.incomeType ?? 'fixed'
  )
  const [income, setIncome] = useState<string>(profile ? String(profile.monthlyIncome) : '3500')
  const [workHours, setWorkHours] = useState<string>(
    profile ? String(profile.monthlyHours ?? profile.workHoursPerMonth ?? 220) : '220'
  )
  const [savingsGoal, setSavingsGoal] = useState<number>(profile ? profile.savingsGoalPercent : 10)
  const [enableTithe, setEnableTithe] = useState<boolean>(profile?.enableTithe ?? false)
  const [tithePercentage, setTithePercentage] = useState<number>(profile?.tithePercentage ?? 10)
  const [isSavingFinancials, setIsSavingFinancials] = useState(false)
  const [financialSavedSuccess, setFinancialSavedSuccess] = useState(false)

  // ── Display Name local edit state ─────────────────────────────────
  const [displayNameInput, setDisplayNameInput] = useState<string>(profile?.displayName ?? '')
  const [isSavingName, setIsSavingName] = useState(false)
  const [nameSavedSuccess, setNameSavedSuccess] = useState(false)

  // ── Add fixed expense local state ──────────────────────────────────
  const [newExpenseTitle, setNewExpenseTitle] = useState('')
  const [newExpenseAmount, setNewExpenseAmount] = useState('')
  const [newExpenseDueDay, setNewExpenseDueDay] = useState('')
  const [newExpenseCategory, setNewExpenseCategory] = useState<FixedExpense['category']>('other')
  const [isAddingExpense, setIsAddingExpense] = useState(false)
  const [editingDueExpenseId, setEditingDueExpenseId] = useState<string | null>(null)
  const [editingDueDayValue, setEditingDueDayValue] = useState('')
  const [isSubscriptionReviewOpen, setIsSubscriptionReviewOpen] = useState(false)
  const [isResetModalOpen, setIsResetModalOpen] = useState(false)

  // ── ADHD Sensitivity Toggles state ────────────────────────────────
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled())
  const [hapticsOn, setHapticsOn] = useState<boolean>(() => isHapticEnabled())
  const [budgetRemindersOn, setBudgetRemindersOn] = useState<boolean>(() => isBudgetReminderEnabled())

  // ── PWA Install Hook ──────────────────────────────────────────────
  const { isStandalone, isIOS, canInstallAndroid, triggerInstallPrompt } = usePWAInstall()

  // Sync profile when loaded
  useEffect(() => {
    if (profile) {
      setIncomeType(profile.incomeType ?? 'fixed')
      setIncome(String(profile.monthlyIncome))
      setWorkHours(String(profile.monthlyHours ?? profile.workHoursPerMonth ?? 220))
      setSavingsGoal(profile.savingsGoalPercent)
      setEnableTithe(profile.enableTithe ?? false)
      setTithePercentage(profile.tithePercentage ?? 10)
      setDisplayNameInput(profile.displayName ?? '')
    }
  }, [profile])

  // ── Toggle Sound ──────────────────────────────────────────────────
  function handleToggleSound() {
    const next = !soundOn
    setSoundOn(next)
    setSoundEnabled(next)
    if (next) playSuccessChime()
  }

  // ── Toggle Haptics ────────────────────────────────────────────────
  function handleToggleHaptics() {
    const next = !hapticsOn
    setHapticsOn(next)
    setHapticEnabled(next)
    if (next) triggerHaptic(100)
  }

  async function handleToggleBudgetReminders() {
    const enabled = await setBudgetReminderEnabled(!budgetRemindersOn)
    setBudgetRemindersOn(enabled)
    if (enabled) triggerHaptic(40)
  }

  // ── Save Financial Settings ────────────────────────────────────────
  async function handleSaveFinancials(e: React.FormEvent) {
    e.preventDefault()
    setIsSavingFinancials(true)
    triggerHaptic(40)

    const numIncome = parseFloat(income.replace(',', '.')) || 0
    const numHours = parseInt(workHours, 10) || 220
    const hourlyRate = numIncome > 0 && numHours > 0 ? numIncome / numHours : 0

    const res = await saveUserProfile({
      incomeType,
      monthlyIncome: numIncome,
      workHoursPerMonth: numHours,
      monthlyHours: numHours,
      hourlyRate,
      savingsGoalPercent: savingsGoal,
      enableTithe,
      tithePercentage,
      onboardingCompleted: true,
      theme: currentTheme,
    })

    setIsSavingFinancials(false)

    if (res.success) {
      playSuccessChime()
      setFinancialSavedSuccess(true)
      onProfileUpdated()
      setTimeout(() => setFinancialSavedSuccess(false), 2500)
    }
  }

  // ── Save Display Name ─────────────────────────────────────────────
  async function handleSaveDisplayName(e: React.FormEvent) {
    e.preventDefault()
    setIsSavingName(true)
    triggerHaptic(40)

    const res = await saveUserProfile({
      displayName: displayNameInput.trim() || 'por aqui',
    })

    setIsSavingName(false)

    if (res.success) {
      playSuccessChime()
      setNameSavedSuccess(true)
      onProfileUpdated()  // propagates to App → Header instantly
      setTimeout(() => setNameSavedSuccess(false), 2500)
    }
  }

  // ── Add Fixed Expense ──────────────────────────────────────────────
  async function handleAddExpense(e: React.FormEvent) {
    e.preventDefault()
    if (!newExpenseTitle.trim() || !newExpenseAmount) return

    const amt = parseFloat(newExpenseAmount.replace(',', '.')) || 0
    if (amt <= 0) return

    const rawDue = parseInt(newExpenseDueDay.trim(), 10)
    const parsedDueDay =
      Number.isInteger(rawDue) && rawDue >= 1 && rawDue <= 31 ? rawDue : null

    setIsAddingExpense(true)
    const res = await addFixedExpense(newExpenseTitle, amt, parsedDueDay, newExpenseCategory)
    setIsAddingExpense(false)

    if (res.success) {
      setNewExpenseTitle('')
      setNewExpenseAmount('')
      setNewExpenseDueDay('')
      setNewExpenseCategory('other')
      playSuccessChime()
      triggerHaptic(30)
      onProfileUpdated()
    }
  }

  async function handleSaveInlineDueDay(expenseId: string) {
    const raw = parseInt(editingDueDayValue.trim(), 10)
    const nextDueDay = Number.isInteger(raw) && raw >= 1 && raw <= 31 ? raw : null
    const res = await updateFixedExpenseDueDay(expenseId, nextDueDay)
    setEditingDueExpenseId(null)
    if (res.success) {
      triggerHaptic(25)
      onProfileUpdated()
    }
  }

  // ── Delete Fixed Expense ───────────────────────────────────────────
  async function handleDeleteExpense(id: string) {
    triggerHaptic(40)
    const res = await deleteFixedExpense(id)
    if (res.success) {
      onProfileUpdated()
    }
  }

  // ── Export JSON ───────────────────────────────────────────────────
  function handleExportData() {
    triggerHaptic(50)
    playSuccessChime()
    exportUserDataAsJSON({
      profile,
      fixedExpenses,
      transactions,
      impulseItems,
    })
  }

  // ── Logout ────────────────────────────────────────────────────────
  function handleLogout() {
    triggerHaptic(60)
    if (onSignOut) {
      onSignOut()
    } else {
      alert('Sessão encerrada com carinho! Volte quando quiser. 🌿')
    }
  }

  async function handleResetUserData() {
    const userId = await getActiveUserId()
    const result = await resetUserData(userId)
    if (!result.success) throw new Error(result.error)
    setIsResetModalOpen(false)
    onProfileUpdated()
  }

  return (
    <div className="px-5 mt-4 pb-6 space-y-6 font-sans animate-modal-slide-up">
      {/* Title */}
      <div>
        <h2 className="text-xl font-bold text-theme-primary">Configurações & Ajustes</h2>
        <p className="text-xs text-theme-secondary">
          Personalize o app no seu ritmo: zero julgamentos, zero estresse. 🌿
        </p>
      </div>

      {/* 🎨 1. SEÇÃO DE APARÊNCIA (THEME SWITCHER) */}
      <section className="p-5 rounded-card bg-theme-surface border border-theme-border shadow-card space-y-4">
        <div className="flex items-center gap-2 text-theme-primary">
          <Palette className="w-5 h-5 text-theme-sage" />
          <h3 className="font-bold text-base">Aparência e Tema</h3>
        </div>
        <p className="text-xs text-theme-secondary">
          Escolha a paleta de cores que te traz mais calma e foco.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {([THEMES.cottagecore, THEMES['dark-cozy']] as const).map((palette) => {
            const isSelected = currentTheme === palette.id
            return (
              <button
                key={palette.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  triggerHaptic(30)
                  onThemeChange(palette.id)
                }}
                className="relative text-left p-4 rounded-2xl border transition-all duration-200"
                style={{
                  backgroundColor: palette.colorSurface,
                  borderColor: isSelected ? palette.colorAccentSage : palette.colorBorderStrong,
                  color: palette.colorTextPrimary,
                  boxShadow: isSelected ? `0 0 0 2px ${palette.colorAccentSage}` : undefined,
                }}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-sm" style={{ color: palette.colorTextPrimary }}>
                    {palette.label}
                  </span>
                  {isSelected && (
                    <div
                      className="w-6 h-6 rounded-full flex items-center justify-center text-white"
                      style={{ backgroundColor: palette.colorAccentSage }}
                    >
                      <Check size={14} strokeWidth={3} />
                    </div>
                  )}
                </div>
                <p className="text-xs mb-3 leading-relaxed" style={{ color: palette.colorTextSecondary }}>
                  {palette.description}
                </p>
                {/* Color Swatches */}
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-5 h-5 rounded-full border"
                    style={{ backgroundColor: palette.colorBg, borderColor: palette.colorBorderStrong }}
                  />
                  <span className="w-5 h-5 rounded-full" style={{ backgroundColor: palette.colorAccentSage }} />
                  <span className="w-5 h-5 rounded-full" style={{ backgroundColor: palette.colorAccentTerra }} />
                  <span className="w-5 h-5 rounded-full" style={{ backgroundColor: palette.colorAccentRose }} />
                </div>
              </button>
            )
          })}
        </div>
      </section>

      <SubscriptionReviewModal
        isOpen={isSubscriptionReviewOpen}
        expenses={fixedExpenses.filter((expense) => ['assinatura', 'streaming', 'serviço'].includes(expense.category ?? 'other'))}
        onClose={() => setIsSubscriptionReviewOpen(false)}
        onUpdated={onProfileUpdated}
      />

      <ResetConfirmationModal
        isOpen={isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        onConfirm={handleResetUserData}
      />

      <BucketManager onChanged={onProfileUpdated} />

      {/* 👤 2. SEÇÃO DE PERFIL E FINANÇAS */}
      <section className="p-5 rounded-card bg-theme-surface border border-theme-border shadow-card space-y-4">
        <div className="flex items-center gap-2 text-theme-primary">
          <User className="w-5 h-5 text-theme-sage" />
          <h3 className="font-bold text-base">Perfil e Finanças</h3>
        </div>
        <p className="text-xs text-theme-secondary">
          Ajuste seu apelido, renda mensal, horas de trabalho e despesas do Pote Sobrevivência.
        </p>

        {/* Nome Preferido */}
        <form onSubmit={handleSaveDisplayName} className="space-y-3 pb-4 border-b border-theme-border">
          <div>
            <label className="block text-xs font-semibold text-theme-primary mb-1">
              Como prefere ser chamado(a)
            </label>
            <input
              type="text"
              value={displayNameInput}
              onChange={(e) => setDisplayNameInput(e.target.value)}
              placeholder="Seu nome ou apelido (ex: Leo, Carol, Babi...)"
              className="w-full px-3 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
            />
          </div>

          <button
            type="submit"
            disabled={isSavingName}
            className="w-full py-2.5 px-4 rounded-xl bg-theme-sage text-white font-bold text-sm hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-sm"
          >
            {nameSavedSuccess ? (
              <>
                <Check size={16} strokeWidth={3} />
                <span>Nome salvo! 🌿</span>
              </>
            ) : (
              <>
                <Save size={16} />
                <span>{isSavingName ? 'Salvando...' : 'Salvar Nome'}</span>
              </>
            )}
          </button>
        </form>

        <form onSubmit={handleSaveFinancials} className="space-y-3 pt-1">
          <div className="rounded-2xl border border-theme-sage/30 bg-theme-sage-light p-3.5 space-y-2">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-xs font-bold text-theme-sage-text">Separar Dízimo/Contribuição automaticamente?</span>
              <input
                type="checkbox"
                checked={enableTithe}
                onChange={(e) => setEnableTithe(e.target.checked)}
                className="h-5 w-5 accent-theme-sage cursor-pointer"
                style={{ accentColor: 'var(--color-sage)' }}
              />
            </label>
            {enableTithe && (
              <div className="flex items-center gap-2 text-xs text-theme-sage-text">
                <span>Percentual</span>
                <input type="number" min="0" max="100" step="0.5" value={tithePercentage} onChange={(e) => setTithePercentage(Number(e.target.value))} className="w-16 px-2 py-1 rounded-lg border border-theme-sage/40 bg-theme-bg text-theme-primary" />
                <span>% da renda, separado antes dos outros potes.</span>
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-semibold text-theme-primary mb-1">
              Modelo de Renda
            </label>
            <select
              value={incomeType}
              onChange={(e) => setIncomeType(e.target.value as IncomeType)}
              className="w-full px-3 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
            >
              <option value="fixed">🟢 Salário / Renda Fixa</option>
              <option value="variable_hourly">🟢 Ganho por Hora / Carga Horária Variável</option>
              <option value="sporadic">🟢 Entradas Avulsas / Sem Rotina Fixo</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-theme-primary mb-1">
                Renda Mensal Estimada (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={income}
                onChange={(e) => setIncome(e.target.value)}
                placeholder="Ex: 3500"
                className="w-full px-3 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-theme-primary mb-1">
                Carga Horária Mensal (Horas)
              </label>
              <input
                type="number"
                min="1"
                max="400"
                value={workHours}
                onChange={(e) => setWorkHours(e.target.value)}
                placeholder="220 (Padrão CLT)"
                className="w-full px-3 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="text-xs font-semibold text-theme-primary">
                Meta de Poupança (Pote Futuro)
              </label>
              <span className="text-xs font-bold text-theme-sage">{savingsGoal}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="50"
              step="5"
              value={savingsGoal}
              onChange={(e) => setSavingsGoal(Number(e.target.value))}
              className="w-full accent-theme-sage cursor-pointer h-2"
              style={{ accentColor: 'var(--color-sage)' }}
            />
          </div>

          <button
            type="submit"
            disabled={isSavingFinancials}
            className="w-full py-2.5 px-4 rounded-xl bg-theme-sage text-white font-bold text-sm hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-sm"
          >
            {financialSavedSuccess ? (
              <>
                <Check size={16} strokeWidth={3} />
                <span>Salvo com sucesso! 🌿</span>
              </>
            ) : (
              <>
                <Save size={16} />
                <span>{isSavingFinancials ? 'Salvando...' : 'Salvar Alterações'}</span>
              </>
            )}
          </button>
        </form>

        <button
          type="button"
          onClick={() => setIsSubscriptionReviewOpen(true)}
          className="w-full px-4 py-3.5 rounded-2xl border border-theme-sage bg-theme-sage-light text-theme-sage font-bold text-sm leading-snug whitespace-normal break-words text-center hover:opacity-90 transition-all"
        >
          🧹 Limpeza de Primavera — revisar assinaturas
        </button>

        {/* Dynamic List of Fixed Expenses */}
        <div className="pt-3 border-t border-theme-border space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-xs uppercase tracking-wider text-theme-secondary">
              Contas Fixas (Pote Sobrevivência)
            </h4>
            <span className="text-xs font-bold text-theme-primary">
              Total: {formatCurrency(fromCents(sumMoney(fixedExpenses.map((e) => toCents(e.amount)))))}
            </span>
          </div>

          {fixedExpenses.length === 0 ? (
            <p className="text-xs text-theme-muted italic">Nenhuma conta fixa cadastrada ainda.</p>
          ) : (
            <div className="space-y-2">
              {fixedExpenses.map((exp) => (
                <div
                  key={exp.id}
                  className="flex items-center justify-between gap-2 p-3 rounded-xl bg-theme-surface-alt border border-theme-border"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-theme-primary truncate">{exp.title}</p>
                    <p className="text-[11px] text-theme-secondary">
                      {formatCurrency(exp.amount)} / mês
                      {exp.dueDay ? ` · Vence dia ${exp.dueDay}` : ' · Sem dia fixo'}
                    </p>
                    {editingDueExpenseId === exp.id && (
                      <div className="mt-2 flex items-center gap-1.5">
                        <input
                          type="number"
                          min="1"
                          max="31"
                          placeholder="Dia (1-31)"
                          value={editingDueDayValue}
                          onChange={(e) => setEditingDueDayValue(e.target.value)}
                          className="w-24 px-2 py-1 text-xs rounded-lg border border-theme-border bg-theme-bg text-theme-primary"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveInlineDueDay(exp.id)}
                          className="px-2 py-1 rounded-lg bg-theme-sage text-white text-[11px] font-bold"
                        >
                          Salvar
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDueExpenseId(null)}
                          className="px-2 py-1 rounded-lg border border-theme-border text-theme-secondary text-[11px] font-bold"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {editingDueExpenseId !== exp.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDueExpenseId(exp.id)
                          setEditingDueDayValue(exp.dueDay ? String(exp.dueDay) : '')
                        }}
                        className="px-2 py-1 text-[10px] font-bold rounded-lg border border-theme-border text-theme-secondary hover:text-theme-primary hover:bg-theme-bg"
                      >
                        {exp.dueDay ? `Dia ${exp.dueDay}` : '+ Dia'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteExpense(exp.id)}
                      className="p-1.5 text-theme-muted hover:text-theme-danger transition-colors rounded-lg hover:bg-theme-bg"
                      title="Excluir conta fixa"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Add Fixed Expense Form */}
          <form onSubmit={handleAddExpense} className="space-y-2 pt-1">
            <input
              type="text"
              placeholder="Ex: Luz, Internet"
              value={newExpenseTitle}
              onChange={(e) => setNewExpenseTitle(e.target.value)}
              className="w-full min-w-0 px-3 py-2.5 text-xs rounded-xl border border-theme-border bg-theme-bg text-theme-primary focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newExpenseCategory}
                onChange={(e) => setNewExpenseCategory(e.target.value as FixedExpense['category'])}
                aria-label="Categoria da despesa fixa"
                className="min-w-0 w-full px-2.5 py-2.5 text-xs rounded-xl border border-theme-border bg-theme-bg text-theme-primary"
              >
                <option value="other">Conta</option>
                <option value="assinatura">Assinatura</option>
                <option value="streaming">Streaming</option>
                <option value="serviço">Serviço</option>
              </select>
              <input
                type="number"
                step="0.01"
                placeholder="R$ Valor"
                value={newExpenseAmount}
                onChange={(e) => setNewExpenseAmount(e.target.value)}
                className="min-w-0 w-full px-3 py-2.5 text-xs rounded-xl border border-theme-border bg-theme-bg text-theme-primary focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
              />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <input
                type="number"
                min="1"
                max="31"
                placeholder="Dia de vencimento (1–31, opcional)"
                value={newExpenseDueDay}
                onChange={(e) => setNewExpenseDueDay(e.target.value)}
                aria-label="Dia de vencimento opcional"
                className="min-w-0 w-full px-3 py-2.5 text-xs rounded-xl border border-theme-border bg-theme-bg text-theme-primary focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
              />
              <button
                type="submit"
                disabled={isAddingExpense || !newExpenseTitle.trim() || !newExpenseAmount}
                className="px-4 py-2.5 rounded-xl bg-theme-sage text-white hover:opacity-90 disabled:opacity-50 transition-all flex items-center justify-center gap-1 min-h-[40px] text-xs font-bold"
                title="Adicionar conta fixa"
                aria-label="Adicionar conta fixa"
              >
                <Plus size={16} />
                <span>Adicionar</span>
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* 🔔 3. SEÇÃO DE SENSIBILIDADE E FEEDBACK (TDAH) */}
      <section className="p-5 rounded-card bg-theme-surface border border-theme-border shadow-card space-y-4">
        <div className="flex items-center gap-2 text-theme-primary">
          <Sparkles className="w-5 h-5 text-theme-sage" />
          <h3 className="font-bold text-base">Sensibilidade & Dopamina</h3>
        </div>
        <p className="text-xs text-theme-secondary">
          Ative ou desative retornos táteis e sonoros de acordo com o seu nível de estimulação ideal.
        </p>

        <div className="space-y-3 pt-1">
          {/* Sound Toggle */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-theme-surface-alt border border-theme-border">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-theme-sage-light text-theme-sage-text">
                <Volume2 size={18} />
              </div>
              <div>
                <p className="text-xs font-bold text-theme-primary">Efeitos Sonoros</p>
                <p className="text-[11px] text-theme-secondary">
                  Sons suaves de confirmação e vitória (Web Audio)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleSound}
              className={`
                w-12 h-6 rounded-full transition-colors p-0.5 flex items-center
                ${soundOn ? 'bg-theme-sage justify-end' : 'bg-theme-border justify-start'}
              `}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
            </button>
          </div>

          {/* Haptics Toggle */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-theme-surface-alt border border-theme-border">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-theme-terra-light text-theme-terra-text">
                <Vibrate size={18} />
              </div>
              <div>
                <p className="text-xs font-bold text-theme-primary">Vibração Tátil (Android)</p>
                <p className="text-[11px] text-theme-secondary">
                  Pequeno pulso de resposta ao tocar em botões
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleHaptics}
              className={`
                w-12 h-6 rounded-full transition-colors p-0.5 flex items-center
                ${hapticsOn ? 'bg-theme-sage justify-end' : 'bg-theme-border justify-start'}
              `}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
            </button>
          </div>

          <div className="flex items-center justify-between p-3.5 rounded-xl bg-theme-surface-alt border border-theme-border">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-theme-gold-light text-theme-gold-text"><BellRing size={18} /></div>
              <div>
                <p className="text-xs font-bold text-theme-primary">Receber lembretes carinhosos sobre meu orçamento</p>
                <p className="text-[11px] text-theme-secondary">Prometemos enviar apenas 2 notificações por semana para te manter no controle sem estresse.</p>
              </div>
            </div>
            <button type="button" onClick={() => void handleToggleBudgetReminders()} aria-pressed={budgetRemindersOn} className={`w-12 h-6 rounded-full transition-colors p-0.5 flex items-center ${budgetRemindersOn ? 'bg-theme-sage justify-end' : 'bg-theme-border justify-start'}`}>
              <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
            </button>
          </div>
        </div>
      </section>

      {/* 📱 4. GUIA DE INSTALAÇÃO PWA */}
      <section className="p-5 rounded-card bg-theme-surface border border-theme-border shadow-card space-y-3">
        <div className="flex items-center gap-2 text-theme-primary">
          <Smartphone className="w-5 h-5 text-theme-sage" />
          <h3 className="font-bold text-base">Instalação do Aplicativo</h3>
        </div>

        {isStandalone ? (
          <div className="flex items-center gap-3 p-3.5 rounded-xl bg-theme-sage-light border border-theme-sage/30 text-theme-sage-text">
            <ShieldCheck size={22} className="shrink-0" />
            <div>
              <p className="text-xs font-bold">App instalado e rodando em modo standalone! 🌿</p>
              <p className="text-[11px] opacity-90">
                Você está utilizando a experiência PWA completa com suporte offline.
              </p>
            </div>
          </div>
        ) : canInstallAndroid ? (
          <div className="space-y-2">
            <p className="text-xs text-theme-secondary leading-relaxed">
              Instale o Minhas Finanças na sua tela inicial para acesso instantâneo sem abrir o navegador.
            </p>
            <button
              type="button"
              onClick={triggerInstallPrompt}
              className="w-full py-2.5 px-4 rounded-xl bg-theme-sage text-white font-bold text-sm hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-sm"
            >
              <Smartphone size={16} />
              <span>Instalar Aplicativo na Tela Inicial</span>
            </button>
          </div>
        ) : isIOS ? (
          <div className="p-3.5 rounded-xl bg-theme-surface-alt border border-theme-border space-y-2">
            <p className="text-xs font-bold text-theme-primary flex items-center gap-1.5">
              <span>📱 Como instalar no iOS (iPhone / iPad):</span>
            </p>
            <ol className="text-xs text-theme-secondary space-y-1.5 pl-4 list-decimal leading-relaxed">
              <li>
                Toque no ícone de <strong>Compartilhar</strong> <Share2 size={12} className="inline mx-0.5" /> do Safari na barra inferior.
              </li>
              <li>
                Role para baixo e selecione <strong>"Adicionar à Tela de Início"</strong>.
              </li>
            </ol>
          </div>
        ) : (
          <p className="text-xs text-theme-secondary leading-relaxed">
            Dica: Para instalar como aplicativo no computador ou celular, clique no ícone de download/instalação na barra de endereço do seu navegador.
          </p>
        )}
      </section>

      {/* 🔒 5. SEÇÃO DE SEGURANÇA E DADOS */}
      <section className="p-5 rounded-card bg-theme-surface border border-theme-border shadow-card space-y-4">
        <div className="flex items-center gap-2 text-theme-primary">
          <ShieldCheck className="w-5 h-5 text-theme-sage" />
          <h3 className="font-bold text-base">Privacidade e Conta</h3>
        </div>

        <div className="p-3 rounded-xl bg-theme-surface-alt border border-theme-border text-xs text-theme-secondary space-y-1">
          <p className="font-bold text-theme-primary">Conta Conectada:</p>
          <p className="font-mono text-[11px] text-theme-muted">
            {userEmail ? `${userEmail} (Supabase Auth)` : 'alicia@exemplo.com (Modo Demonstrativo)'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {/* Export JSON button */}
          <button
            type="button"
            onClick={handleExportData}
            className="py-2.5 px-4 rounded-xl border border-theme-border bg-theme-surface hover:bg-theme-surface-alt text-theme-primary font-semibold text-xs transition-all flex items-center justify-center gap-2"
          >
            <Download size={15} className="text-theme-sage" />
            <span>Exportar Meus Dados (JSON)</span>
          </button>

          {/* Logout button */}
          <button
            type="button"
            onClick={handleLogout}
            className="py-2.5 px-4 rounded-xl border border-theme-danger-light bg-theme-danger-light/30 hover:bg-theme-danger-light text-theme-danger font-semibold text-xs transition-all flex items-center justify-center gap-2"
          >
            <LogOut size={15} />
            <span>Sair da Conta</span>
          </button>
        </div>
      </section>

      <section className="p-5 rounded-card bg-theme-surface border border-theme-border shadow-card space-y-3">
        <h3 className="font-bold text-base text-theme-primary">Área de Recomeço</h3>
        <p className="text-xs text-theme-secondary leading-relaxed">Apaga seu histórico e permite refazer o questionário inicial com a página totalmente em branco.</p>
        <button type="button" onClick={() => setIsResetModalOpen(true)} className="w-full px-4 py-3 rounded-2xl border border-theme-terra bg-theme-terra-light text-theme-terra font-bold text-sm hover:opacity-90 transition-all">
          Recomeçar do Zero 🌿
        </button>
      </section>
    </div>
  )
}
