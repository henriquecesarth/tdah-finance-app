/**
 * SkeletonLoaders.tsx — Cottagecore-flavored Skeleton Placeholders
 *
 * Each skeleton mirrors the exact dimensions and layout of its
 * corresponding real component, so the transition from loading → loaded
 * has zero layout shift.
 *
 * The `.skeleton` CSS class (defined in index.css) drives the warm
 * shimmer animation using CSS custom properties.
 */

// ─────────────────────────────────────────────────────────────
// Thermometer Card Skeleton
// ─────────────────────────────────────────────────────────────

export function SkeletonThermometer() {
  return (
    <div
      className="mx-5 mt-4 rounded-3xl border border-theme p-6 space-y-4"
      style={{ background: 'var(--color-surface)' }}
      aria-busy="true"
      aria-label="Carregando saldo disponível"
    >
      {/* Label line */}
      <div className="skeleton h-3 w-36" />
      {/* Value + badge row */}
      <div className="flex items-end gap-3">
        <div className="skeleton h-12 w-40 rounded-2xl" />
        <div className="skeleton h-6 w-20 rounded-full" />
      </div>
      {/* Progress bar */}
      <div className="skeleton h-4 w-full rounded-full" />
      {/* Labels row */}
      <div className="flex justify-between">
        <div className="skeleton h-3 w-32" />
        <div className="skeleton h-3 w-28" />
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Quarantine Card Skeleton
// ─────────────────────────────────────────────────────────────

export function SkeletonQuarantine() {
  return (
    <div
      className="mx-5 mt-4 rounded-2xl border border-theme p-4 space-y-3"
      style={{ background: 'var(--color-surface)' }}
      aria-busy="true"
      aria-label="Carregando quarentena"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="skeleton w-8 h-8 rounded-xl" />
          <div className="skeleton h-4 w-28" />
        </div>
        <div className="skeleton h-6 w-6 rounded-full" />
      </div>
      <div
        className="rounded-xl px-3 py-2.5 flex items-center justify-between"
        style={{ background: 'var(--color-surface-alt)' }}
      >
        <div className="space-y-1.5 flex-1">
          <div className="skeleton h-4 w-40" />
          <div className="skeleton h-3 w-20" />
        </div>
        <div className="skeleton h-4 w-16 ml-3" />
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Bucket Card Skeleton
// ─────────────────────────────────────────────────────────────

export function SkeletonBucketCard() {
  return (
    <div
      className="rounded-2xl border border-theme p-4 space-y-3"
      style={{ background: 'var(--color-surface)' }}
      aria-busy="true"
    >
      {/* Header: icon + label + emoji */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="skeleton w-8 h-8 rounded-xl" />
          <div className="skeleton h-4 w-24" />
        </div>
        <div className="skeleton w-6 h-6 rounded-full" />
      </div>
      {/* Amount */}
      <div className="skeleton h-8 w-28 rounded-xl" />
      {/* Sub-label */}
      <div className="skeleton h-3 w-36" />
      {/* Progress bar */}
      <div className="skeleton h-2 w-full rounded-full" />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Buckets Grid Skeleton (3 cards)
// ─────────────────────────────────────────────────────────────

export function SkeletonBucketsGrid() {
  return (
    <section className="px-5 mt-5" aria-busy="true" aria-label="Carregando potes">
      {/* Section label */}
      <div className="skeleton h-3 w-20 mb-3" />
      <div className="grid grid-cols-1 gap-3">
        {[0, 1, 2].map((i) => (
          <SkeletonBucketCard key={i} />
        ))}
      </div>
    </section>
  )
}
