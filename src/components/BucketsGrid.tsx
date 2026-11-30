import { BucketCard } from './BucketCard'
import type { Bucket } from '../types/finance'

interface BucketsGridProps {
  buckets: Bucket[]
  onBucketClick?: (bucketId: string) => void
}

export function BucketsGrid({ buckets, onBucketClick }: BucketsGridProps) {
  return (
    <section aria-label="Seus potes financeiros" className="px-5 mt-5">
      <h2 className="text-xs font-bold text-theme-muted uppercase tracking-widest mb-3 font-sans">
        Seus Potes
      </h2>
      <div className="grid grid-cols-1 gap-3">
        {buckets.map((bucket) => (
          <BucketCard
            key={bucket.id}
            bucket={bucket}
            onClick={() => onBucketClick?.(bucket.id)}
          />
        ))}
      </div>
    </section>
  )
}
