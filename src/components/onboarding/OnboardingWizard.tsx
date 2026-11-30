/**
 * OnboardingWizard.tsx — Questionário de Primeiro Acesso em 4 Passos (TDAH-Friendly)
 *
 * Foco em baixa fricção, tom de voz acolhedor (Cottagecore) e zero julgamentos.
 * - Passo 1: Identificação Acolhedora (Nome/Apelido)
 * - Passo 2: Renda e Poder de Compra (Abas Renda Mensal / Valor por Hora)
 * - Passo 3: Pote Sobrevivência (Contas Fixas + Presets + Opção Escape "Adicionar contas depois")
 * - Passo 4: Pote Futuro (Meta de Reserva com Chips & Slider)
 * - Botão "Voltar" disponível em todas as etapas a partir do Passo 2
 * - Touch targets amplos (≥ 52px)
 */

import { useState } from 'react'
import confetti from 'canvas-confetti'
import {
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Plus,
  Trash2,
  CheckCircle2,
  DollarSign,
  Clock,
  Heart,
  Loader2,
  User,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react'
import { completeOnboarding } from '../../services/financeService'
import { triggerHaptic, playSuccessChime } from '../../utils/feedback'
import { useAuth } from '../../hooks/useAuth'
import {
  calculateIncome,
  calculatePercentageAmount,
  fromCents,
  sumMoney,
  toCents,
} from '../../domain/financialCore'

interface OnboardingWizardProps {
  isOpen: boolean
  onComplete: () => void
}

interface DraftFixedExpense {
  id: string
  title: string
  amount: number
  dueDay?: number
}

const PRESET_EXPENSES = [
  { title: 'Aluguel / Moradia', amount: 1200 },
  { title: 'Luz / Energia', amount: 180 },
  { title: 'Internet & Wifi', amount: 110 },
  { title: 'Mercado Mensal', amount: 800 },
  { title: 'Celular / Plano', amount: 60 },
]

export function OnboardingWizard({ isOpen, onComplete }: OnboardingWizardProps) {
  const { user } = useAuth()
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1) // 5 = Conclusão animada
  const [isSubmitting, setIsSubmitting] = useState(false)

  // ── Smart Google OAuth / user email pre-fill ─────────────────────
  const defaultDisplayName = user?.user_metadata?.full_name
    ? user.user_metadata.full_name.split(' ')[0]
    : user?.user_metadata?.name
    ? user.user_metadata.name.split(' ')[0]
    : user?.email
    ? user.email.split('@')[0]
    : ''

  // ── Passo 1 State: Nome / Apelido ────────────────────────────────
  const [displayNameInput, setDisplayNameInput] = useState<string>(defaultDisplayName)

  // ── Passo 2 State: Modelo de Renda & Horas ─────────────────────
  const [incomeType, setIncomeType] = useState<'fixed' | 'variable_hourly' | 'sporadic'>('fixed')
  const [monthlyIncomeInput, setMonthlyIncomeInput] = useState<string>('3500')
  const [hourlyRateInput, setHourlyRateInput] = useState<string>('30')
  const [monthlyHoursInput, setMonthlyHoursInput] = useState<string>('220')

  // ── Passo 3 State: Contas Fixas ──────────────────────────────────
  const [fixedExpenses, setFixedExpenses] = useState<DraftFixedExpense[]>([
    { id: '1', title: 'Aluguel', amount: 1200, dueDay: 5 },
    { id: '2', title: 'Energia & Água', amount: 220, dueDay: 10 },
    { id: '3', title: 'Internet', amount: 120, dueDay: 15 },
  ])
  const [customTitle, setCustomTitle] = useState('')
  const [customAmount, setCustomAmount] = useState('')
  const [customDueDay, setCustomDueDay] = useState('')

  // ── Passo 4 State: Meta de Reserva (Futuro) ──────────────────────
  const [savingsGoalPercent, setSavingsGoalPercent] = useState<number>(10)
  const [enableTithe, setEnableTithe] = useState(false)

  if (!isOpen) return null

  // ── Calculations ──────────────────────────────────────────────────
  const income = calculateIncome({
    incomeType,
    monthlyIncomeCents: toCents(monthlyIncomeInput),
    hourlyRateCents: toCents(hourlyRateInput),
    monthlyHours: monthlyHoursInput,
    fallbackHourlyRateCents: 0n,
  })
  const monthlyHours = income.monthlyHours
  const finalMonthlyIncome = fromCents(income.monthlyIncomeCents)
  const finalHourlyRate = fromCents(income.hourlyRateCents)
  const totalFixedExpenses = fromCents(
    sumMoney(fixedExpenses.map((item) => toCents(item.amount))),
  )
  const futureGoalAmount = fromCents(
    calculatePercentageAmount(income.monthlyIncomeCents, savingsGoalPercent),
  )

  // ── Handlers ─────────────────────────────────────────────────────

  function handleAddPreset(preset: { title: string; amount: number }) {
    triggerHaptic(30)
    setFixedExpenses((prev) => [
      ...prev,
      { id: String(Date.now()), title: preset.title, amount: preset.amount },
    ])
  }

  function handleAddCustomExpense() {
    if (!customTitle.trim() || !customAmount) return
    const amount = parseFloat(customAmount.replace(',', '.'))
    if (isNaN(amount) || amount <= 0) return

    const dueDayNum = customDueDay ? parseInt(customDueDay, 10) : undefined

    triggerHaptic(40)
    setFixedExpenses((prev) => [
      ...prev,
      { id: String(Date.now()), title: customTitle.trim(), amount, dueDay: dueDayNum },
    ])

    setCustomTitle('')
    setCustomAmount('')
    setCustomDueDay('')
  }

  function handleRemoveExpense(id: string) {
    triggerHaptic(30)
    setFixedExpenses((prev) => prev.filter((item) => item.id !== id))
  }

  function handleSkipExpenses() {
    triggerHaptic(40)
    setFixedExpenses([])
    setStep(4)
  }

  async function handleFinishOnboarding() {
    setIsSubmitting(true)

    try {
      const res = await completeOnboarding({
        displayName: displayNameInput.trim() || 'por aqui',
        incomeType,
        monthlyIncome: finalMonthlyIncome,
        hourlyRate: finalHourlyRate,
        workHoursPerMonth: monthlyHours,
        monthlyHours,
        savingsGoalPercent,
        enableTithe,
        tithePercentage: 10,
        fixedExpenses: fixedExpenses.map((exp) => ({
          title: exp.title,
          amount: exp.amount,
          dueDay: exp.dueDay,
        })),
      })

      if (res.success) {
        setStep(5) // Conclusão animada

        triggerHaptic([100, 50, 100])
        playSuccessChime()
        confetti({
          particleCount: 90,
          spread: 80,
          origin: { y: 0.6 },
          colors: ['#87A96B', '#DDA15E', '#F4ACB7', '#C9A84C'],
        })

        setTimeout(() => {
          onComplete()
        }, 2200)
      }
    } catch (err) {
      console.error('[OnboardingWizard] Error completing onboarding:', err)
    } finally {
      setIsSubmitting(false)
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // Render Steps
  // ─────────────────────────────────────────────────────────────────

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
      style={{
        background: 'rgba(30, 27, 24, 0.75)',
        backdropFilter: 'blur(8px)',
      }}
    >
      <div
        className="w-full max-w-lg rounded-3xl p-6 shadow-2xl transition-all duration-300 relative border overflow-hidden font-sans"
        style={{
          background: 'var(--color-bg)',
          borderColor: 'var(--color-border)',
          color: 'var(--color-text-primary)',
        }}
      >
        {/* Step Progress Header */}
        {step <= 4 && (
          <div className="flex items-center justify-between mb-6 pb-4 border-b border-theme-border">
            <div className="flex items-center gap-2">
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => setStep((prev) => (prev - 1) as 1 | 2 | 3 | 4)}
                  className="p-2 -ml-2 rounded-xl text-theme-secondary hover:text-theme-primary hover:bg-theme-surface transition-colors cursor-pointer"
                  aria-label="Voltar etapa"
                >
                  <ArrowLeft size={18} />
                </button>
              )}
              <span className="w-8 h-8 rounded-full bg-theme-sage text-white font-bold flex items-center justify-center text-xs">
                {step}
              </span>
              <span className="text-xs font-bold uppercase tracking-wider text-theme-muted">
                Passo {step} de 4
              </span>
            </div>

            {/* Dots */}
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-2 rounded-full transition-all duration-300"
                  style={{
                    width: i === step ? '24px' : '8px',
                    background: i === step ? 'var(--color-sage)' : 'var(--color-border)',
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {/* ── PASSO 1: IDENTIFICAÇÃO ACOLHEDORA ──────────────────────────── */}
        {step === 1 && (
          <div className="space-y-6 animate-modal-slide-up">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center bg-theme-sage-light">
                <User size={28} style={{ color: 'var(--color-sage)' }} />
              </div>
              <h2 className="text-2xl font-bold text-theme-primary tracking-tight">
                Boas-vindas ao seu espaço seguro 🌿
              </h2>
              <p className="text-sm text-theme-secondary leading-relaxed px-2">
                Aqui cuidamos do seu dinheiro sem julgamentos, estresse ou pressões. Como podemos te chamar?
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold uppercase text-theme-muted">
                Como você gosta de ser chamado(a)?
              </label>
              <input
                type="text"
                autoFocus
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                placeholder="Seu nome ou apelido (ex: Leo, Carol, Babi...)"
                className="w-full px-4 py-4 rounded-2xl font-bold text-base border focus:outline-none transition-all"
                style={{
                  background: 'var(--color-surface)',
                  borderColor: 'var(--color-border)',
                  minHeight: '52px',
                }}
              />
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(40)
                setStep(2)
              }}
              className="w-full py-4 rounded-2xl bg-theme-sage text-white font-bold text-base hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer"
              style={{ minHeight: '52px' }}
            >
              <span>Continuar</span>
              <ArrowRight size={18} />
            </button>
          </div>
        )}

        {/* ── PASSO 2: RENDA E PODER DE COMPRA (3 OPÇÕES) ───────────────── */}
        {step === 2 && (
          <div className="space-y-5 animate-modal-slide-up">
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-theme-sage-light">
                <DollarSign size={24} style={{ color: 'var(--color-sage)' }} />
              </div>
              <h2 className="text-xl font-bold text-theme-primary tracking-tight">
                Como funciona a sua renda?
              </h2>
              <p className="text-xs text-theme-secondary leading-relaxed">
                Escolha a opção que melhor descreve sua rotina para calcularmos sua cota diária. 🌿
              </p>
            </div>

            {/* Income Type Cards */}
            <div className="space-y-2">
              {/* Option 1: Salário / Renda Fixa */}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(30)
                  setIncomeType('fixed')
                }}
                className={`w-full p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                  incomeType === 'fixed'
                    ? 'bg-theme-sage-light border-theme-sage text-theme-sage-text shadow-sm'
                    : 'bg-theme-surface border-theme-border text-theme-primary hover:border-theme-sage/50'
                }`}
              >
                <p className="font-bold text-xs">🟢 Tenho Salário / Renda Fixa</p>
                <p className="text-[11px] opacity-85 mt-0.5">Recebo um valor fixo mensal e tenho horas definidas.</p>
              </button>

              {/* Option 2: Ganho por Hora */}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(30)
                  setIncomeType('variable_hourly')
                }}
                className={`w-full p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                  incomeType === 'variable_hourly'
                    ? 'bg-theme-sage-light border-theme-sage text-theme-sage-text shadow-sm'
                    : 'bg-theme-surface border-theme-border text-theme-primary hover:border-theme-sage/50'
                }`}
              >
                <p className="font-bold text-xs">🟢 Ganho por Hora / Carga Horária Variável</p>
                <p className="text-[11px] opacity-85 mt-0.5">Meu faturamento depende das horas que trabalho no mês.</p>
              </button>

              {/* Option 3: Entradas Avulsas */}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(30)
                  setIncomeType('sporadic')
                }}
                className={`w-full p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                  incomeType === 'sporadic'
                    ? 'bg-theme-sage-light border-theme-sage text-theme-sage-text shadow-sm'
                    : 'bg-theme-surface border-theme-border text-theme-primary hover:border-theme-sage/50'
                }`}
              >
                <p className="font-bold text-xs">🟢 Entradas Avulsas / Sem Rotina Fixo</p>
                <p className="text-[11px] opacity-85 mt-0.5">Vendas, bicos, comissões ou ajuda de custo esporádica.</p>
              </button>
            </div>

            {/* Render fields according to incomeType */}
            {incomeType === 'fixed' && (
              <div className="space-y-3 p-4 rounded-2xl bg-theme-surface border border-theme-border">
                <div>
                  <label className="block text-xs font-bold uppercase text-theme-muted mb-1">
                    Renda Mensal Total (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={monthlyIncomeInput}
                    onChange={(e) => setMonthlyIncomeInput(e.target.value)}
                    placeholder="3500.00"
                    className="w-full px-3.5 py-3 rounded-xl font-bold text-base border focus:outline-none bg-theme-bg text-theme-primary"
                    style={{ minHeight: '48px' }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-theme-muted mb-1">
                    Carga Horária Mensal (Horas)
                  </label>
                  <input
                    type="number"
                    value={monthlyHoursInput}
                    onChange={(e) => setMonthlyHoursInput(e.target.value)}
                    placeholder="220"
                    className="w-full px-3.5 py-3 rounded-xl font-bold text-base border focus:outline-none bg-theme-bg text-theme-primary"
                    style={{ minHeight: '48px' }}
                  />
                  <span className="text-[11px] text-theme-muted mt-1 block">
                    Padrão CLT Brasil: 220h/mês (ajustável para 160h, 180h, etc).
                  </span>
                </div>
                {finalHourlyRate > 0 && (
                  <p className="text-xs text-theme-sage font-bold flex items-center gap-1 pt-1">
                    <Clock size={14} />
                    <span>Sua hora de trabalho: R$ {finalHourlyRate.toFixed(2)}/h</span>
                  </p>
                )}
              </div>
            )}

            {incomeType === 'variable_hourly' && (
              <div className="space-y-3 p-4 rounded-2xl bg-theme-surface border border-theme-border">
                <div>
                  <label className="block text-xs font-bold uppercase text-theme-muted mb-1">
                    Valor por Hora Trabalhada (R$)
                  </label>
                  <input
                    type="number"
                    step="0.50"
                    value={hourlyRateInput}
                    onChange={(e) => setHourlyRateInput(e.target.value)}
                    placeholder="30.00"
                    className="w-full px-3.5 py-3 rounded-xl font-bold text-base border focus:outline-none bg-theme-bg text-theme-primary"
                    style={{ minHeight: '48px' }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-theme-muted mb-1">
                    Horas Estimadas para o Mês
                  </label>
                  <input
                    type="number"
                    value={monthlyHoursInput}
                    onChange={(e) => setMonthlyHoursInput(e.target.value)}
                    placeholder="220"
                    className="w-full px-3.5 py-3 rounded-xl font-bold text-base border focus:outline-none bg-theme-bg text-theme-primary"
                    style={{ minHeight: '48px' }}
                  />
                </div>
                {finalMonthlyIncome > 0 && (
                  <p className="text-xs text-theme-sage font-bold flex items-center gap-1 pt-1">
                    <DollarSign size={14} />
                    <span>Renda mensal estimada: R$ {finalMonthlyIncome.toFixed(2)}</span>
                  </p>
                )}
              </div>
            )}

            {incomeType === 'sporadic' && (
              <div className="space-y-3 p-4 rounded-2xl bg-theme-surface border border-theme-border">
                <div>
                  <label className="block text-xs font-bold uppercase text-theme-muted mb-1">
                    Estimativa de Dinheiro para este Mês (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={monthlyIncomeInput}
                    onChange={(e) => setMonthlyIncomeInput(e.target.value)}
                    placeholder="1500.00"
                    className="w-full px-3.5 py-3 rounded-xl font-bold text-base border focus:outline-none bg-theme-bg text-theme-primary"
                    style={{ minHeight: '48px' }}
                  />
                </div>
                <div className="p-3 rounded-xl bg-theme-sage-light text-theme-sage-text text-xs space-y-1">
                  <p className="font-bold flex items-center gap-1">
                    <Heart size={14} />
                    <span>Sem pressões ou previsões fixas!</span>
                  </p>
                  <p className="opacity-90 leading-relaxed">
                    Se entrar mais dinheiro ao longo do mês, você poderá adicionar com apenas 1 clique no botão "+ Entrou R$" na Home sem complicação! 🌿
                  </p>
                </div>
              </div>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="py-4 px-5 rounded-2xl border border-theme-border text-theme-primary font-bold text-sm hover:bg-theme-surface transition-all cursor-pointer"
                style={{ minHeight: '52px' }}
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(40)
                  setStep(3)
                }}
                className="flex-1 py-4 rounded-2xl bg-theme-sage text-white font-bold text-base hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                style={{ minHeight: '52px' }}
              >
                <span>Próximo Passo</span>
                <ArrowRight size={18} />
              </button>
            </div>
          </div>
        )}

        {/* ── PASSO 3: POTE SOBREVIVÊNCIA (CONTAS FIXAS) ──────────────────── */}
        {step === 3 && (
          <div className="space-y-5 animate-modal-slide-up">
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-theme-terra-light">
                <ShieldCheck size={24} style={{ color: 'var(--color-terra-text)' }} />
              </div>
              <h2 className="text-xl font-bold text-theme-primary tracking-tight">
                Quais são suas contas fixas do mês?
              </h2>
              <p className="text-xs text-theme-secondary leading-relaxed">
                São as despesas inadiáveis (aluguel, luz, wifi). O app protege esse dinheiro no Pote Sobrevivência. 🧡
              </p>
            </div>

            {/* Presets Rápidos */}
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-theme-muted mb-2">
                Toque rápido para adicionar:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_EXPENSES.map((preset) => {
                  const exists = fixedExpenses.some((e) => e.title === preset.title)
                  return (
                    <button
                      key={preset.title}
                      type="button"
                      disabled={exists}
                      onClick={() => handleAddPreset(preset)}
                      className="px-3 py-2 rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                      style={{
                        background: exists ? 'var(--color-surface-alt)' : 'var(--color-surface)',
                        borderColor: 'var(--color-border)',
                        color: 'var(--color-text-primary)',
                        minHeight: '40px',
                      }}
                    >
                      <Plus size={14} className="text-theme-sage" />
                      <span>{preset.title} (R$ {preset.amount})</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Form de Conta Customizada */}
            <div className="p-3.5 rounded-2xl bg-theme-surface-alt border border-theme-border space-y-2.5">
              <p className="text-xs font-bold text-theme-primary">Adicionar outra conta</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Nome (ex: Academia)"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  className="px-3 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-xs font-semibold focus:outline-none"
                  style={{ minHeight: '44px' }}
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Valor (R$)"
                  value={customAmount}
                  onChange={(e) => setCustomAmount(e.target.value)}
                  className="px-3 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-xs font-semibold focus:outline-none"
                  style={{ minHeight: '44px' }}
                />
                <input
                  type="number"
                  min="1"
                  max="31"
                  placeholder="Dia vcto (opcional)"
                  value={customDueDay}
                  onChange={(e) => setCustomDueDay(e.target.value)}
                  className="px-3 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-xs font-semibold focus:outline-none"
                  style={{ minHeight: '44px' }}
                />
              </div>
              <button
                type="button"
                onClick={handleAddCustomExpense}
                disabled={!customTitle.trim() || !customAmount}
                className="w-full py-2.5 rounded-xl bg-theme-terra-text text-white font-bold text-xs disabled:opacity-40 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                style={{ minHeight: '44px' }}
              >
                <Plus size={14} />
                <span>Incluir Conta</span>
              </button>
            </div>

            {/* Lista das Contas Adicionadas */}
            {fixedExpenses.length > 0 && (
              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {fixedExpenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-theme-surface border border-theme-border text-xs"
                  >
                    <div>
                      <span className="font-bold text-theme-primary">{exp.title}</span>
                      {exp.dueDay && (
                        <span className="text-[10px] text-theme-muted ml-2">Vence dia {exp.dueDay}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-theme-terra-text">R$ {exp.amount.toFixed(2)}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveExpense(exp.id)}
                        className="text-theme-muted hover:text-theme-danger transition-colors cursor-pointer p-1"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="text-right text-xs font-bold text-theme-primary pt-1">
                  Total de Contas: <span className="text-theme-terra-text">R$ {totalFixedExpenses.toFixed(2)}</span>
                </div>
              </div>
            )}

            {/* Escape button & navigation */}
            <div className="space-y-2 pt-1">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="py-3.5 px-4 rounded-2xl border border-theme-border text-theme-primary font-bold text-xs hover:bg-theme-surface transition-all cursor-pointer"
                  style={{ minHeight: '52px' }}
                >
                  Voltar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(40)
                    setStep(4)
                  }}
                  className="flex-1 py-3.5 rounded-2xl bg-theme-sage text-white font-bold text-sm hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                  style={{ minHeight: '52px' }}
                >
                  <span>Avançar</span>
                  <ArrowRight size={16} />
                </button>
              </div>

              {/* Botão de Escape TDAH */}
              <button
                type="button"
                onClick={handleSkipExpenses}
                className="w-full text-center text-xs text-theme-muted hover:text-theme-primary transition-colors py-1 cursor-pointer"
              >
                Adicionar contas depois (sem estresse) 🍃
              </button>
            </div>
          </div>
        )}

        {/* ── PASSO 4: POTE FUTURO (META DE RESERVA) ──────────────────────── */}
        {step === 4 && (
          <div className="space-y-6 animate-modal-slide-up">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center bg-theme-gold-light">
                <TrendingUp size={28} style={{ color: 'var(--color-gold-text)' }} />
              </div>
              <h2 className="text-2xl font-bold text-theme-primary tracking-tight">
                Guardar para o seu futuro 💛
              </h2>
              <p className="text-sm text-theme-secondary leading-relaxed">
                Quanto da sua renda livre você quer separar para criar sua reserva aos poucos?
              </p>
            </div>

            {/* Chips de porcentagem */}
            <div className="grid grid-cols-4 gap-2">
              {[5, 10, 15, 20].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    triggerHaptic(30)
                    setSavingsGoalPercent(pct)
                  }}
                  className={`py-3.5 rounded-2xl font-bold text-sm transition-all border cursor-pointer ${
                    savingsGoalPercent === pct
                      ? 'bg-theme-gold-light border-theme-gold text-theme-gold-text shadow-sm'
                      : 'bg-theme-surface border-theme-border text-theme-primary hover:border-theme-gold'
                  }`}
                  style={{ minHeight: '52px' }}
                >
                  {pct}%
                </button>
              ))}
            </div>

            {/* Slider Fino */}
            <div className="space-y-2 p-4 rounded-2xl bg-theme-surface border border-theme-border">
              <div className="flex justify-between items-center text-xs font-bold">
                <span className="text-theme-primary">Porcentagem personalizada</span>
                <span className="text-theme-gold-text text-sm">{savingsGoalPercent}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="40"
                step="1"
                value={savingsGoalPercent}
                onChange={(e) => setSavingsGoalPercent(Number(e.target.value))}
                className="w-full accent-theme-gold cursor-pointer"
              />
              <p className="text-[11px] text-theme-muted text-center">
                Guardando {savingsGoalPercent}% = aprox. <strong>R$ {futureGoalAmount.toFixed(2)}/mês</strong>
              </p>
            </div>

            <label className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-theme-sage-light border border-theme-sage/30 cursor-pointer">
              <span className="text-sm font-bold text-theme-sage-text">Separar Dízimo/Contribuição (10%) automaticamente?</span>
              <input type="checkbox" checked={enableTithe} onChange={(e) => setEnableTithe(e.target.checked)} className="h-5 w-5 accent-theme-sage cursor-pointer" />
            </label>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep(3)}
                className="py-4 px-5 rounded-2xl border border-theme-border text-theme-primary font-bold text-sm hover:bg-theme-surface transition-all cursor-pointer"
                style={{ minHeight: '52px' }}
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleFinishOnboarding}
                className="flex-1 py-4 rounded-2xl bg-theme-sage text-white font-bold text-base hover:opacity-95 active:scale-[0.98] disabled:opacity-50 transition-all flex items-center justify-center gap-2 shadow-md cursor-pointer"
                style={{ minHeight: '52px' }}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={20} className="animate-spin" />
                    <span>Preparando seu espaço...</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={20} />
                    <span>Começar minha jornada 🌿</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* ── PASSO 5: CONCLUSÃO ANIMADA DE BOAS-VINDAS ────────────────────── */}
        {step === 5 && (
          <div className="py-8 text-center space-y-4 animate-modal-slide-up">
            <div className="w-16 h-16 rounded-full bg-theme-sage-light text-theme-sage mx-auto flex items-center justify-center shadow-lg">
              <CheckCircle2 size={36} strokeWidth={2.5} />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-theme-primary font-sans">
                Tudo pronto para você! 🎉
              </h2>
              <p className="text-sm text-theme-secondary mt-1 max-w-xs mx-auto leading-relaxed">
                Seu orçamento foi configurado com sucesso. Vamos cuidar das suas finanças com leveza e clareza! 🌿
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-theme-surface-alt border border-theme-border max-w-xs mx-auto text-xs text-theme-muted flex items-center justify-center gap-2">
              <Heart size={16} className="text-theme-rose shrink-0" />
              <span>Cota diária pronta sem julgamentos.</span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
