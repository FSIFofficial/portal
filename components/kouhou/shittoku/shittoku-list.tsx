'use client'

// イベント画面の「宇宙知っトク」タブ：回の一覧（進捗確認シートの代わり）

import { useState } from 'react'
import Link from 'next/link'
import { FileDown, FileText, Plus, Settings } from 'lucide-react'
import { Button } from '@/components/kouhou/ui/button'
import { useScope } from '@/lib/kouhou/store/hooks'
import { liveAdmin } from '@/lib/kouhou/store/store'
import { toastResult } from '@/components/kouhou/kit/toast'
import { EmptyState } from '@/components/kouhou/kit/primitives'
import { canEditEvent } from '@/lib/kouhou/domain/events'
import { SLOTS, SLOT_STATE_LABEL, episodes, satisfactionAverage, shittokuSettings, slotState, type SlotState } from '@/lib/kouhou/domain/shittoku'
import { formatDate } from '@/lib/kouhou/domain/time'
import type { AppState, CalendarEvent } from '@/lib/kouhou/domain/types'
import { cn } from '@/lib/utils'
import { EpisodeEditor, nextEpisodeInput } from './episode-editor'
import { ShittokuSettingsDialog } from './settings-dialog'
import { TemplatesDialog } from './templates-dialog'

export const STATE_CLASS: Record<SlotState, string> = {
  none: 'bg-card border-border',
  draft: 'bg-muted-foreground/25 border-transparent',
  review: 'bg-warning border-transparent',
  scheduled: 'bg-primary/60 border-transparent',
  published: 'bg-success border-transparent',
  done: 'bg-success border-transparent',
  failed: 'bg-danger border-transparent',
}

export function SlotDots({ s, ev }: { s: AppState; ev: CalendarEvent }) {
  const groups = [...new Set(SLOTS.map((x) => x.group))]
  return (
    <span className="flex flex-wrap items-center gap-2">
      {groups.map((g) => (
        <span key={g} className="flex items-center gap-0.5" aria-label={g}>
          <span className="mr-0.5 text-[10px] text-muted-foreground">{g === 'Instagram' ? 'IG' : g === 'Discord' ? 'DC' : g === '手動' ? '他' : g}</span>
          {SLOTS.filter((x) => x.group === g).map((x) => {
            const st = slotState(s, ev, x.key)
            return <span key={x.key} title={`${x.group} ${x.label}：${SLOT_STATE_LABEL[st]}`} aria-label={`${x.group} ${x.label}：${SLOT_STATE_LABEL[st]}`} className={cn('inline-block size-3 rounded-sm border', STATE_CLASS[st])} />
          })}
        </span>
      ))}
    </span>
  )
}

export function StateLegend() {
  return (
    <span className="flex flex-wrap gap-3 text-xs text-muted-foreground">
      {(['none', 'draft', 'review', 'scheduled', 'published', 'failed'] as SlotState[]).map((k) => (
        <span key={k} className="flex items-center gap-1">
          <span className={cn('inline-block size-3 rounded-sm border', STATE_CLASS[k])} />
          {k === 'published' ? '公開済み・済み' : SLOT_STATE_LABEL[k]}
        </span>
      ))}
    </span>
  )
}

export function ShittokuTab() {
  const { s, user } = useScope()
  const cfg = shittokuSettings(s)
  const [creating, setCreating] = useState(false)
  const [settings, setSettings] = useState(false)
  const [templates, setTemplates] = useState(false)
  const list = [...episodes(s)].reverse()
  const canEdit = canEditEvent(s, user?.id ?? null, cfg.brandId)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">告知の進み具合は、作った投稿の状態から自動で付きます（手動の告知は回の画面で「済み」にします）。{s.live && '進捗確認のスプレッドシートにも自動で書き戻します。'}</p>
        <div className="flex flex-wrap gap-2">
          {user?.isAdmin && (
            <Button size="sm" variant="outline" className="gap-1" onClick={() => setTemplates(true)}>
              <FileText className="size-4" aria-hidden />
              告知文のひな形
            </Button>
          )}
          {user?.isAdmin && (
            <Button size="sm" variant="outline" className="gap-1" onClick={() => setSettings(true)}>
              <Settings className="size-4" aria-hidden />
              知っトクの設定
            </Button>
          )}
          {user?.isAdmin && s.live && (
            <Button size="sm" variant="outline" className="gap-1" onClick={() => void toastResult(liveAdmin('importShittokuSheet'))}>
              <FileDown className="size-4" aria-hidden />
              進捗シートから取り込む
            </Button>
          )}
          <Button size="sm" className="gap-1" disabled={!canEdit} onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden />
            回を追加
          </Button>
        </div>
      </div>
      <StateLegend />
      {list.length === 0 ? (
        <EmptyState title="宇宙知っトクの回がありません">「回を追加」から登録できます。{s.live && '過去の回は「進捗シートから取り込む」で取り込めます。'}</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">回</th>
                <th className="px-3 py-2 font-medium">開催日</th>
                <th className="px-3 py-2 font-medium">テーマ・形式</th>
                <th className="px-3 py-2 font-medium">告知</th>
                <th className="px-3 py-2 text-right font-medium">参加者</th>
                <th className="px-3 py-2 text-right font-medium">満足度</th>
              </tr>
            </thead>
            <tbody>
              {list.map((ev) => {
                const info = ev.shittoku!
                const avg = satisfactionAverage(info.satisfaction)
                return (
                  <tr key={ev.id} className="border-b last:border-b-0 hover:bg-accent/40">
                    <td className="px-3 py-2.5 font-mono text-xs">
                      <Link href={`/kouhou/events/shittoku?id=${ev.id}`} className="font-bold text-primary hover:underline">
                        #{String(info.number).padStart(3, '0')}
                      </Link>
                    </td>
                    <td className="tabular px-3 py-2.5 whitespace-nowrap">{formatDate(ev.at.slice(0, 10))}</td>
                    <td className="px-3 py-2.5">
                      <Link href={`/kouhou/events/shittoku?id=${ev.id}`} className="font-bold hover:underline">
                        {info.theme || '（テーマ未定）'}
                      </Link>
                      {info.format && <span className="block text-xs text-muted-foreground">{info.format}</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      <SlotDots s={s} ev={ev} />
                    </td>
                    <td className="tabular px-3 py-2.5 text-right">{info.attendees ?? '—'}</td>
                    <td className="tabular px-3 py-2.5 text-right">{avg === null ? '—' : avg.toFixed(1)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {creating && <EpisodeEditor initial={nextEpisodeInput(s)} onClose={() => setCreating(false)} />}
      {settings && <ShittokuSettingsDialog onClose={() => setSettings(false)} />}
      {templates && <TemplatesDialog onClose={() => setTemplates(false)} />}
    </div>
  )
}
