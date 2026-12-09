import { useState, useEffect, useRef } from 'react'
import { Header } from './components/Header'
import { ThermometerCard } from './components/ThermometerCard'
import { BucketsGrid } from './components/BucketsGrid'
import { QuarantineCard } from './components/QuarantineCard'
import { VoiceFAB } from './components/VoiceFAB'
import { VoiceInputModal, type VoiceInputModalHandle } from './components/VoiceInputModal'
import { ImpulseListModal } from './components/ImpulseListModal'
import { OnboardingWizard } from './components/onboarding/OnboardingWizard'
import { BottomNav, type NavTab } from './components/navigation/BottomNav'
import { TransactionHistory } from './components/history/TransactionHistory'
import { ImpulseQuarantinePanel } from './components/impulse/ImpulseQuarantinePanel'
import { SettingsScreen } from './components/settings/SettingsScreen'
import { AuthGuard } from './components/auth/AuthGuard'
import { OfflineBanner } from './components/ui/OfflineBanner'
import { RolloverCelebrationModal } from './components/rollover/RolloverCelebrationModal'
import { MonthlyReportModal } from './components/reports/MonthlyReportModal'
import { PurchaseDecisionModal } from './components/decision/PurchaseDecisionModal'
import { BreathingRoomCard } from './components/BreathingRoomCard'
import { FutureBucketScreen } from './components/future/FutureBucketScreen'
import { ZeroGuiltAdjustModal } from './components/budget/ZeroGuiltAdjustModal'
import { AddIncomeModal } from './components/AddIncomeModal'
import { MonthOverviewCard } from './components/MonthOverviewCard'
import { QuickActionsBar } from './components/QuickActionsBar'
import { QuickManualEntryModal } from './components/QuickManualEntryModal'
import { BucketDetailModal } from './components/buckets/BucketDetailModal'
import { Sparkles, X, AlertCircle } from 'lucide-react'
import {
  SkeletonThermometer,
  SkeletonQuarantine,
  SkeletonBucketsGrid,
} from './components/SkeletonLoaders'
import { useHomeData } from './hooks/useHomeData'
import { useTheme } from './hooks/useTheme'
import { useAuth } from './hooks/useAuth'
import { useOnlineStatus } from './hooks/useOnlineStatus'
import {
  flushOfflineQueue,
  getOfflineQueueSummary,
  retryFailedOfflineCommands,
  subscribeToOfflineQueue,
} from './services/offlineSync'
import type { OfflineQueueSummary } from './services/offlineQueue'
import { checkAndProcessMonthRollover } from './services/monthRollover'
import { calculateBreathingDays, getDaysInCurrentMonth } from './services/financeEngine'
import { startBudgetReminders } from './services/notificationService'
import { playSuccessChime, triggerHaptic } from './utils/feedback'
import { addTransaction, PLACEHOLDER_USER_ID } from './services/financeService'
import { consumeVoiceShortcutUrl } from './domain/voiceCapture'
import { getTransactionSaveErrorMessage } from './domain/voiceConfirmation'
import type { ParsedTransaction } from './types/finance'

const EMPTY_QUEUE_SUMMARY: OfflineQueueSummary = {
  pending: 0,
  syncing: 0,
  synced: 0,
  failedTemporary: 0,
  failedValidation: 0,
  retryExhausted: 0,
  active: 0,
}

export default function App() {
  return (
    <AuthGuard>
      <MainAppContent />
    </AuthGuard>
  )
}

function MainAppContent() {
  const { user, signOut } = useAuth()
  const isOnline = useOnlineStatus()

  // ── Home data (real from Supabase or mock fallback) ───────────────
  const { data, isLoading, refetch, toggleFixedExpensePayment } = useHomeData()

  // ── Theme management hook ─────────────────────────
  const { theme, setTheme } = useTheme(data?.profile?.theme)

  // ── Active Navigation Tab State ──────────────────
  const [activeTab, setActiveTab] = useState<NavTab>('home')

  // ── Modal states ──────────────────────────────────
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false)
  const [voiceAutoStartOnOpen, setVoiceAutoStartOnOpen] = useState(true)
  const voiceModalRef = useRef<VoiceInputModalHandle>(null)
  const [isImpulseModalOpen, setIsImpulseModalOpen] = useState(false)
  const [showOnboardingOverride, setShowOnboardingOverride] = useState(false)
  const [queueSummary, setQueueSummary] = useState<OfflineQueueSummary>(
    EMPTY_QUEUE_SUMMARY,
  )
  const [isAddIncomeModalOpen, setIsAddIncomeModalOpen] = useState(false)
  const [isManualEntryOpen, setIsManualEntryOpen] = useState(false)
  const [isSimulateOpen, setIsSimulateOpen] = useState(false)
  const [selectedBucketId, setSelectedBucketId] = useState<string | null>(null)

  // ── Month Rollover Modal states ───────────────────
  const [isRolloverModalOpen, setIsRolloverModalOpen] = useState(false)
  const [isMonthlyReportOpen, setIsMonthlyReportOpen] = useState(false)
  const [reportMonthKey, setReportMonthKey] = useState<string | undefined>(undefined)
  const [purchaseDecision, setPurchaseDecision] = useState<ParsedTransaction | null>(null)
  const [rolloverLeftover, setRolloverLeftover] = useState(0)
  const [rolloverMonthLabel, setRolloverMonthLabel] = useState('')

  // ── Zero-Guilt Adjust Modal state ─────────────────
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState(false)
  const [isFutureBucketOpen, setIsFutureBucketOpen] = useState(false)

  // Flush on reconnect, observe other tabs and schedule the next bounded retry.
  useEffect(() => {
    const userId = user?.id
    if (!userId) {
      setQueueSummary(EMPTY_QUEUE_SUMMARY)
      return
    }

    let isActive = true
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let isRunning = false
    let rerunRequested = false

    const refreshQueue = async () => {
      if (isRunning) {
        rerunRequested = true
        return
      }
      isRunning = true
      if (retryTimer) clearTimeout(retryTimer)

      try {
        const syncResult = isOnline
          ? await flushOfflineQueue(userId)
          : null
        const summary = await getOfflineQueueSummary(userId)
        if (!isActive) return
        setQueueSummary(summary)
        if ((syncResult?.syncedCount ?? 0) > 0) await refetch()

        if (isOnline && summary.nextRetryAt !== undefined) {
          const delay = Math.max(100, summary.nextRetryAt - Date.now())
          retryTimer = setTimeout(() => {
            void refreshQueue()
          }, delay)
        }
      } catch {
        // Queue operations emit their own allow-listed structured log.
      } finally {
        isRunning = false
        if (rerunRequested && isActive) {
          rerunRequested = false
          void refreshQueue()
        }
      }
    }

    const unsubscribe = subscribeToOfflineQueue(() => {
      void refreshQueue()
    })
    void refreshQueue()

    return () => {
      isActive = false
      if (retryTimer) clearTimeout(retryTimer)
      unsubscribe()
    }
  }, [isOnline, refetch, user?.id])

  // Check month rollover on load when profile is available
  useEffect(() => {
    if (data?.profile && !isLoading) {
      checkAndProcessMonthRollover(data.profile).then((res) => {
        if (res.isNewMonth) {
          setReportMonthKey(undefined)
          setIsMonthlyReportOpen(true)
        }
        if (res.isNewMonth && res.previousLeftover > 0) {
          setRolloverLeftover(res.previousLeftover)
          setRolloverMonthLabel(res.previousMonthLabel)
          setIsRolloverModalOpen(true)
        }
      })
    }
  }, [data?.profile, isLoading])

  useEffect(() => {
    if (isLoading) return
    return startBudgetReminders(data?.dailyBudget.available ?? 0)
  }, [data?.dailyBudget.available, isLoading])

  const displayName = data?.profile?.displayName?.trim() || ''
  const currentUser = {
    name: displayName || (user?.email ? user.email.split('@')[0] : 'por aqui'),
    avatarInitial: (displayName[0] || user?.email?.[0] || '🌿').toUpperCase(),
    id: user?.id ?? PLACEHOLDER_USER_ID,
  }

  const isWizardOpen = Boolean(!isLoading && (data?.needsOnboarding || showOnboardingOverride))

  // Handle PWA shortcut /?action=voice by opening modal in idle (safe for iOS user-gesture rule)
  useEffect(() => {
    if (isLoading || isWizardOpen) return
    const shortcut = consumeVoiceShortcutUrl(
      window.location.search,
      window.location.pathname,
      window.location.hash,
    )
    if (!shortcut.shouldOpenVoice) return
    window.history.replaceState(null, '', shortcut.cleanUrl)
    setVoiceAutoStartOnOpen(false)
    setIsVoiceModalOpen(true)
  }, [isLoading, isWizardOpen])

  const pendingQuarantineCount = data?.impulseItems.filter((i) => i.status === 'pending').length ?? 0
  const breathingDays = calculateBreathingDays(
    data?.summary.monthlyIncome ?? 0,
    data?.summary.totalFixedExpenses ?? 0,
    new Date().getDate(),
    getDaysInCurrentMonth(),
  )

  function handleVoicePress() {
    setVoiceAutoStartOnOpen(true)
    setIsVoiceModalOpen(true)
    voiceModalRef.current?.startFromUserGesture()
  }

  const [incomeToast, setIncomeToast] = useState<{
    amount: number
    description: string
    queued: boolean
  } | null>(null)
  const [impulseToast, setImpulseToast] = useState<string | null>(null)
  const [saveErrorToast, setSaveErrorToast] = useState<string | null>(null)

  function handleModalClose() {
    setIsVoiceModalOpen(false)
    setVoiceAutoStartOnOpen(true)
  }

  async function handleTransactionSaved(transaction: ParsedTransaction) {
    const result = await addTransaction(transaction)
    const errorMessage = getTransactionSaveErrorMessage(result)
    if (errorMessage) {
      setSaveErrorToast(errorMessage)
      setTimeout(() => setSaveErrorToast(null), 6000)
      return
    }

    if (!result.queued) await refetch()
    if (result.isImpulse) {
      setActiveTab('quarantine')
      setImpulseToast(transaction.description)
      setTimeout(() => setImpulseToast(null), 4500)
    } else if (transaction.type === 'income' || transaction.category === 'extra_income') {
      playSuccessChime()
      triggerHaptic([60, 40, 60])
      setIncomeToast({
        amount: transaction.amount,
        description: transaction.description,
        queued: Boolean(result.queued),
      })
      setTimeout(() => setIncomeToast(null), 4500)
    }
  }

  function handleSettingsClick() {
    setActiveTab('settings')
  }

  function handleBucketClick(bucketId: string) {
    if (bucketId === 'future') {
      setIsFutureBucketOpen(true)
      return
    }
    setSelectedBucketId(bucketId)
  }

  function handleQuarantineView() {
    setActiveTab('quarantine')
  }

  async function handleOnboardingComplete() {
    setShowOnboardingOverride(false)
    await refetch()
  }

  async function handleSignOut() {
    await signOut()
    setActiveTab('home')
  }

  async function handleRetryOfflineCommands() {
    if (!user?.id) return
    await retryFailedOfflineCommands(user.id)
    if (isOnline) await flushOfflineQueue(user.id)
  }

  return (
    <div
      data-theme={theme}
      className="min-h-screen font-sans overflow-x-hidden transition-colors duration-300"
      style={{ background: 'var(--color-bg)', color: 'var(--color-text-primary)' }}
    >
      {/* Offline Connectivity Banner */}
      <OfflineBanner
        isOnline={isOnline}
        queueSummary={queueSummary}
        onRetry={handleRetryOfflineCommands}
      />

      {/* Subtle warm texture dots */}
      <div
        className="fixed inset-0 pointer-events-none"
        aria-hidden="true"
        style={{
          backgroundImage:
            'radial-gradient(circle, rgba(135,169,107,0.06) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />

      {/* Gentle ambient glow */}
      <div
        className="fixed top-0 left-0 right-0 h-64 pointer-events-none"
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse 80% 60% at 50% -10%, rgba(135,169,107,0.1) 0%, transparent 70%)',
        }}
      />

      {/* Scrollable content */}
      <div className="relative z-10 max-w-lg mx-auto">
        <Header
          userName={currentUser.name}
          avatarInitial={currentUser.avatarInitial}
          onSettingsClick={handleSettingsClick}
        />

        <main className="pb-app-shell">
          {isFutureBucketOpen ? (
            <FutureBucketScreen
              profile={data?.profile ?? null}
              futureProjections={data?.panorama.whatYouWillHave.futureProjections}
              onBack={() => setIsFutureBucketOpen(false)}
              onUpdated={refetch}
            />
          ) : isLoading ? (
            /* Loading state */
            <>
              <SkeletonThermometer />
              <SkeletonQuarantine />
              <SkeletonBucketsGrid />
            </>
          ) : activeTab === 'home' ? (
            /* Home Tab */
            <>
              {data?.panorama && (
                <MonthOverviewCard
                  panorama={data.panorama}
                  onOpenFuture={() => setIsFutureBucketOpen(true)}
                  onOpenExtract={() => setActiveTab('history')}
                />
              )}

              <BreathingRoomCard
                {...breathingDays}
                paidBillsCount={data?.panorama.whatYouWillHave.paidBillsCount}
                totalBillsCount={data?.panorama.whatYouWillHave.totalBillsCount}
                paidFixedBills={data?.panorama.whatYouWillHave.paidFixedBills}
                pendingFixedBills={data?.panorama.whatYouWillHave.pendingFixedBills}
                nextPendingBill={data?.panorama.whatYouWillHave.nextPendingBill}
                onPayNextBill={
                  data?.panorama.whatYouWillHave.nextPendingBill
                    ? async () => {
                        const bill = data.panorama.whatYouWillHave.nextPendingBill
                        if (bill) {
                          await toggleFixedExpensePayment(bill.id, true)
                        }
                      }
                    : undefined
                }
                onViewAllBills={() => setSelectedBucketId('survival')}
                onSetupFixedExpenses={handleSettingsClick}
              />

              <ThermometerCard
                budget={data?.dailyBudget ?? { total: 200, spent: 0, available: 200 }}
                onOpenAdjustModal={() => setIsAdjustModalOpen(true)}
              />

              <QuickActionsBar
                onVoicePress={handleVoicePress}
                onManualPress={() => setIsManualEntryOpen(true)}
                onAddIncomePress={() => setIsAddIncomeModalOpen(true)}
                onSimulatePress={() => setIsSimulateOpen(true)}
              />

              <QuarantineCard
                items={data?.impulseItems ?? []}
                onViewAll={handleQuarantineView}
              />

              <BucketsGrid
                buckets={data?.buckets ?? []}
                onBucketClick={handleBucketClick}
              />
            </>
          ) : activeTab === 'history' ? (
            /* History / Extrato Tab */
            <TransactionHistory
              transactions={data?.recentTransactions ?? []}
              monthTransactions={data?.monthTransactions ?? []}
              currentMonthKey={data?.currentMonthKey}
              panorama={data?.panorama ?? null}
              profile={data?.profile ?? null}
              fixedExpenses={data?.fixedExpenses ?? []}
              fixedExpensePayments={data?.fixedExpensePayments ?? []}
              futureContributions={data?.futureContributions ?? []}
              impulseItems={data?.impulseItems ?? []}
              onTransactionUpdated={refetch}
              onToggleBillPayment={toggleFixedExpensePayment}
              onViewMonthlyReport={(monthKey) => {
                setReportMonthKey(monthKey)
                setIsMonthlyReportOpen(true)
              }}
            />
          ) : activeTab === 'quarantine' ? (
            /* Quarantine Tab */
            <ImpulseQuarantinePanel
              items={data?.impulseItems ?? []}
              profile={data?.profile ?? null}
              onUpdated={refetch}
            />
          ) : (
            /* Settings Tab */
            <SettingsScreen
              currentTheme={theme}
              onThemeChange={setTheme}
              profile={data?.profile ?? null}
              fixedExpenses={data?.fixedExpenses ?? []}
              transactions={data?.recentTransactions ?? []}
              impulseItems={data?.impulseItems ?? []}
              onProfileUpdated={refetch}
              userEmail={user?.email}
              onSignOut={handleSignOut}
            />
          )}
        </main>
      </div>

      {/* Celebratory Income Toast Feedback (TDAH-friendly) */}
      {incomeToast && (
        <div className="fixed top-5 inset-x-4 z-50 max-w-md mx-auto p-4 rounded-2xl bg-theme-sage text-white font-sans shadow-2xl flex items-center gap-3 animate-slide-down border border-white/20">
          <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
            <Sparkles size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm leading-snug">
              {incomeToast.queued
                ? `Guardamos R$ ${incomeToast.amount.toFixed(2).replace('.', ',')} de '${incomeToast.description}' neste aparelho. 🌿`
                : `Oba! Adicionamos R$ ${incomeToast.amount.toFixed(2).replace('.', ',')} de '${incomeToast.description}' à sua renda do mês! 🌿✨`}
            </p>
            <p className="text-xs text-white/90 mt-0.5">
              {incomeToast.queued
                ? 'A fila cuida da sincronização assim que a conexão estiver pronta.'
                : 'Sua cota diária livre aumentou automaticamente.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIncomeToast(null)}
            className="p-1 rounded-lg text-white/80 hover:text-white shrink-0 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {impulseToast && (
        <div className="fixed top-5 inset-x-4 z-50 max-w-md mx-auto p-4 rounded-2xl bg-theme-sage text-white font-sans shadow-2xl flex items-center gap-3 animate-slide-down border border-white/20">
          <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
            <Sparkles size={20} />
          </div>
          <p className="flex-1 font-bold text-sm leading-snug">
            Guardamos '{impulseToast}' na quarentena para esfriar a cabeça! 🌿
          </p>
          <button type="button" onClick={() => setImpulseToast(null)} className="p-1 rounded-lg text-white/80 hover:text-white shrink-0 cursor-pointer" aria-label="Fechar mensagem">
            <X size={16} />
          </button>
        </div>
      )}

      {saveErrorToast && (
        <div
          role="alert"
          className="fixed top-5 inset-x-4 z-50 max-w-md mx-auto p-4 rounded-2xl font-sans shadow-2xl flex items-center gap-3 animate-slide-down border border-theme-danger/40 bg-theme-danger-light text-theme-danger"
        >
          <div className="w-10 h-10 rounded-full bg-theme-danger/15 flex items-center justify-center shrink-0">
            <AlertCircle size={20} />
          </div>
          <p className="flex-1 font-bold text-sm leading-snug">
            {saveErrorToast}
          </p>
          <button
            type="button"
            onClick={() => setSaveErrorToast(null)}
            className="p-1 rounded-lg opacity-80 hover:opacity-100 shrink-0 cursor-pointer"
            aria-label="Fechar aviso"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Floating Action Button — floats above bottom nav */}
      <VoiceFAB onPress={handleVoicePress} />

      {/* Bottom Navigation Bar */}
      <BottomNav
        activeTab={activeTab}
        onTabChange={(tab) => { setIsFutureBucketOpen(false); setActiveTab(tab) }}
        pendingQuarantineCount={pendingQuarantineCount}
      />

      {/* Voice Input Modal */}
      <VoiceInputModal
        ref={voiceModalRef}
        isOpen={isVoiceModalOpen}
        autoStartOnOpen={voiceAutoStartOnOpen}
        onClose={handleModalClose}
        onTransactionSaved={handleTransactionSaved}
        onPurchaseDecision={setPurchaseDecision}
      />

      <PurchaseDecisionModal
        isOpen={isSimulateOpen}
        decision={purchaseDecision}
        currentDailyAllowance={data?.dailyBudget.available ?? 0}
        daysLeftInMonth={data?.dailyBudget.daysRemainingInMonth ?? 1}
        onClose={() => {
          setPurchaseDecision(null)
          setIsSimulateOpen(false)
        }}
        onConfirmPurchase={handleTransactionSaved}
        onPutInQuarantine={handleTransactionSaved}
      />

      <QuickManualEntryModal
        isOpen={isManualEntryOpen}
        onClose={() => setIsManualEntryOpen(false)}
        onSaveTransaction={handleTransactionSaved}
      />

      <BucketDetailModal
        bucket={data?.buckets.find((b) => b.id === selectedBucketId) ?? null}
        panorama={data?.panorama ?? null}
        monthTransactions={data?.monthTransactions ?? []}
        onClose={() => setSelectedBucketId(null)}
        onToggleBillPayment={(id, shouldPay) => toggleFixedExpensePayment(id, shouldPay)}
        onOpenSettings={() => setActiveTab('settings')}
      />

      {/* Quick Impulse Quarantine Modal (from Home Quick View) */}
      <ImpulseListModal
        isOpen={isImpulseModalOpen}
        items={data?.impulseItems ?? []}
        profile={data?.profile ?? null}
        onClose={() => setIsImpulseModalOpen(false)}
        onItemUpdated={refetch}
      />

      {/* Add Income Extra Modal ("+ Entrou R$") */}
      <AddIncomeModal
        isOpen={isAddIncomeModalOpen}
        onClose={() => setIsAddIncomeModalOpen(false)}
        currentIncome={data?.summary?.monthlyIncome ?? 0}
        onIncomeAdded={refetch}
      />

      {/* Month Rollover Celebration Modal */}
      <RolloverCelebrationModal
        isOpen={isRolloverModalOpen}
        leftoverAmount={rolloverLeftover}
        previousMonthLabel={rolloverMonthLabel}
        onClose={() => setIsRolloverModalOpen(false)}
        onActionComplete={refetch}
      />

      <MonthlyReportModal
        isOpen={isMonthlyReportOpen}
        profile={data?.profile ?? null}
        monthKey={reportMonthKey}
        onClose={() => {
          setIsMonthlyReportOpen(false)
          setReportMonthKey(undefined)
        }}
      />

      {/* Zero-Guilt Budget Re-Adjustment Modal */}
      <ZeroGuiltAdjustModal
        isOpen={isAdjustModalOpen}
        onClose={() => setIsAdjustModalOpen(false)}
        summary={data?.summary ?? null}
        profile={data?.profile ?? null}
        onAdjusted={refetch}
        onOpenSettingsFixedExpenses={() => setActiveTab('settings')}
      />

      {/* Onboarding & Income Setup Wizard */}
      <OnboardingWizard
        isOpen={isWizardOpen}
        onComplete={handleOnboardingComplete}
      />
    </div>
  )
}
