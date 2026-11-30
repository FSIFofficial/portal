'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/kouhou/ui/button'
import { Dialog, Field, Input } from '@/components/kouhou/kit/primitives'
import { toastResult } from '@/components/kouhou/kit/toast'
import { runAction } from '@/lib/kouhou/store/store'
import { episodes, saveEpisode, shittokuSettings, type EpisodeInput } from '@/lib/kouhou/domain/shittoku'
import type { AppState, CalendarEvent } from '@/lib/kouhou/domain/types'

export function nextEpisodeInput(s: AppState): EpisodeInput {
  const cfg = shittokuSettings(s)
  const last = episodes(s).at(-1)?.shittoku?.number ?? 0
  return { number: last + 1, date: '', startTime: cfg.startTime, endTime: cfg.endTime, theme: '', format: '', location: 'Cosmo Base の Discord ボイスチャンネル（VC）' }
}

export function episodeInputOf(ev: CalendarEvent): EpisodeInput {
  return {
    id: ev.id,
    number: ev.shittoku!.number,
    date: ev.at.slice(0, 10),
    startTime: ev.at.slice(11, 16),
    endTime: ev.endAt?.slice(11, 16) ?? '',
    theme: ev.shittoku!.theme,
    format: ev.shittoku!.format,
    location: ev.location ?? '',
  }
}

export function EpisodeEditor({ initial, onClose }: { initial: EpisodeInput; onClose: () => void }) {
  const router = useRouter()
  const [v, setV] = useState(initial)
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<EpisodeInput>) => setV((x) => ({ ...x, ...p }))
  const save = async () => {
    setBusy(true)
    const r = await toastResult(runAction(saveEpisode, v))
    setBusy(false)
    if (!r.ok) return
    onClose()
    if (!initial.id && r.id) router.push(`/kouhou/events/shittoku?id=${r.id}`)
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={initial.id ? '回を編集' : '宇宙知っトクの回を追加'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            キャンセル
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? '保存中…' : '保存'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="回（#）" htmlFor="ep-num" required>
            <Input id="ep-num" type="number" min={1} value={v.number} onChange={(e) => set({ number: Number(e.target.value) })} />
          </Field>
          <Field label="開催日" htmlFor="ep-date" required>
            <Input id="ep-date" type="date" value={v.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <Field label="開始" htmlFor="ep-start">
            <Input id="ep-start" type="time" value={v.startTime} onChange={(e) => set({ startTime: e.target.value })} />
          </Field>
          <Field label="終了" htmlFor="ep-end">
            <Input id="ep-end" type="time" value={v.endTime} onChange={(e) => set({ endTime: e.target.value })} />
          </Field>
        </div>
        <Field label="テーマ" htmlFor="ep-theme" required>
          <Input id="ep-theme" value={v.theme} onChange={(e) => set({ theme: e.target.value })} placeholder="例：宇宙庁ってなに？" />
        </Field>
        <Field label="形式" htmlFor="ep-format" hint="例：講演・講座／ニュース解説&座談会／振り返り">
          <Input id="ep-format" list="ep-formats" value={v.format} onChange={(e) => set({ format: e.target.value })} />
          <datalist id="ep-formats">
            {['講演・講座', 'ニュース解説&座談会', '振り返り', '企画', 'CB説明会'].map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </Field>
        <Field label="会場" htmlFor="ep-loc">
          <Input id="ep-loc" value={v.location} onChange={(e) => set({ location: e.target.value })} />
        </Field>
      </div>
    </Dialog>
  )
}
