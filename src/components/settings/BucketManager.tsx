import { useEffect, useState } from 'react'
import { Plus, Save, Trash2 } from 'lucide-react'
import type { CustomBucket, CustomBucketKey } from '../../types/finance'
import { deleteCustomBucket, fetchCustomBuckets, saveCustomBucket } from '../../services/financeService'

const defaults: Array<{ keyName: Exclude<CustomBucketKey, 'custom'>; name: string; icon: string }> = [
  { keyName: 'survival', name: 'Sobrevivência', icon: '🧡' },
  { keyName: 'future', name: 'Futuro', icon: '💛' },
  { keyName: 'free', name: 'Livre', icon: '🌸' },
  { keyName: 'tithe', name: 'Dízimo', icon: '🌿' },
]

export function BucketManager({ onChanged }: { onChanged: () => void }) {
  const [buckets, setBuckets] = useState<CustomBucket[]>([])
  const [newName, setNewName] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  async function load() { setBuckets(await fetchCustomBuckets()) }
  useEffect(() => { void load() }, [])
  async function saveDefault(keyName: Exclude<CustomBucketKey, 'custom'>, name: string, icon: string) {
    const current = buckets.find((bucket) => bucket.keyName === keyName)
    setIsSaving(true)
    const result = await saveCustomBucket({ id: current?.id, keyName, name, icon, targetPercentage: 0 })
    setIsSaving(false)
    if (result.success) { await load(); onChanged() }
  }
  async function addCustom() {
    if (!newName.trim()) return
    setIsSaving(true)
    const result = await saveCustomBucket({ keyName: 'custom', name: newName.trim(), icon: '🏺', targetPercentage: 0 })
    setIsSaving(false)
    if (result.success) { setNewName(''); await load(); onChanged() }
  }
  return <section className="p-5 rounded-card bg-theme-surface border border-theme-border shadow-card space-y-4">
    <div><h3 className="font-bold text-base text-theme-primary">Seus potes</h3><p className="text-xs text-theme-secondary mt-1">Dê nomes que façam sentido para você e crie outros quando precisar.</p></div>
    <div className="space-y-2">{defaults.map((preset) => {
      const saved = buckets.find((bucket) => bucket.keyName === preset.keyName)
      return <div key={preset.keyName} className="flex gap-2"><span className="self-center text-lg">{saved?.icon ?? preset.icon}</span><input defaultValue={saved?.name ?? preset.name} aria-label={`Nome do pote ${preset.name}`} onBlur={(event) => { const name = event.target.value.trim(); if (name && name !== (saved?.name ?? preset.name)) void saveDefault(preset.keyName, name, saved?.icon ?? preset.icon) }} className="min-w-0 flex-1 px-3 py-2 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm" /><button type="button" onClick={() => void saveDefault(preset.keyName, saved?.name ?? preset.name, saved?.icon ?? preset.icon)} disabled={isSaving} className="p-2 rounded-xl text-theme-sage"><Save size={16} /></button></div>
    })}</div>
    {buckets.filter((bucket) => bucket.keyName === 'custom').map((bucket) => <div key={bucket.id} className="flex gap-2"><span className="self-center text-lg">{bucket.icon}</span><input defaultValue={bucket.name} onBlur={(event) => { const name = event.target.value.trim(); if (name && name !== bucket.name) void saveCustomBucket({ id: bucket.id, keyName: bucket.keyName, name, icon: bucket.icon, targetPercentage: bucket.targetPercentage }).then(() => { void load(); onChanged() }) }} className="min-w-0 flex-1 px-3 py-2 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm" /><button type="button" onClick={() => void deleteCustomBucket(bucket.id).then(() => { void load(); onChanged() })} className="p-2 rounded-xl text-theme-danger"><Trash2 size={16} /></button></div>)}
    <div className="flex gap-2"><input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Novo pote (ex: Estudos)" className="min-w-0 flex-1 px-3 py-2 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm" /><button type="button" onClick={() => void addCustom()} disabled={!newName.trim() || isSaving} className="px-3 py-2 rounded-xl bg-theme-sage text-white font-bold text-xs flex items-center gap-1 disabled:opacity-50"><Plus size={16} />Adicionar</button></div>
  </section>
}
