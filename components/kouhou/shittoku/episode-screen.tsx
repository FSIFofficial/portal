'use client'

// 宇宙知っトクの回の画面：基本情報・告知の枠・告知文の読み込み・終了後の結果

import { useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, CheckCheck, ClipboardCopy, Copy, ExternalLink, FileUp, PenLine } from 'lucide-react'
import { Button } from '@/components/kouhou/ui/button'
import { EmptyState, Field, Input, Panel, Pill } from '@/components/kouhou/kit/primitives'
import { toast, toastResult } from '@/components/kouhou/kit/toast'
import { PostId } from '@/components/kouhou/domain/tags'
import { runAction } from '@/lib/kouhou/store/store'
import { useScope } from '@/lib/kouhou/store/hooks'
import { canEditEvent } from '@/lib/kouhou/domain/events'
import { approveContent, approveSchedule } from '@/lib/kouhou/domain/actions'
import { canApproveContent, canApproveSchedule } from '@/lib/kouhou/domain/rules'
import {
  SLOTS,
  SLOT_STATE_LABEL,
  claudePrompt,
  satisfactionAverage,
  saveShittokuResult,
  setShittokuManual,
  shittokuName,
  slotPosts,
  slotState,
} from '@/lib/kouhou/domain/shittoku'
import { formatDateTime } from '@/lib/kouhou/domain/time'
import type { AppState, CalendarEvent, ShittokuInfo } from '@/lib/kouhou/domain/types'
import { cn } from '@/lib/utils'
import { STATE_CLASS } from './shittoku-list'
import { EpisodeEditor, episodeInputOf } from './episode-editor'
import { ImportWizard } from './import-wizard'

export function ShittokuEpisodeRoute() {
  const id = useSearchParams().get('id') ?? ''
  return <ShittokuEpisode key={id} id={id} />
}

function copy(text: string, what: string) {
  void navigator.clipboard.writeText(text).then(
    () => toast(`${what}をコピーしました`, true),
    () => toast('コピーできませんでした', false),
  )
}

export function ShittokuEpisode({ id }: { id: string }) {
  const { s, user } = useScope()
  const ev = s.events.find((e) => e.id === id && e.shittoku && !e.deleted)
  const [editing, setEditing] = useState(false)
  const [importing, setImporting] = useState(false)
  if (!ev) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink />
        <EmptyState title="回が見つかりません">削除されたか、URL が違います。</EmptyState>
      </div>
    )
  }
  const info = ev.shittoku!
  const canEdit = canEditEvent(s, user?.id ?? null, ev.brandId)
  const linked = s.posts.filter((p) => p.eventId === ev.id && p.status !== 'cancelled')
  const approvable = linked.filter((p) => canApproveContent(s, user, p).ok || canApproveSchedule(s, user, p).ok)

  const approveAll = async () => {
    let done = 0
    for (const p of approvable) {
      if (canApproveContent(s, user, p).ok && (await runAction(approveContent, p.id)).ok) done++
    }
    // 内容の承認で状態が変わるので、日時の承認は最新の状態で判定する
    for (const p of approvable) {
      const r = await runAction(approveSchedule, p.id)
      if (r.ok) done++
    }
    toast(done ? `${done}件を承認しました` : '承認できるものはありませんでした', done > 0)
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <BackLink />
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{shittokuName(info.number)}</span>
            <h1 className="text-xl font-bold">{info.theme || '（テーマ未定）'}</h1>
            <p className="tabular text-sm text-muted-foreground">
              {formatDateTime(ev.at)}
              {ev.endAt && `〜${ev.endAt.slice(11)}`}・{ev.location || '会場未定'}
              {info.format && `・${info.format}`}
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" className="gap-1" onClick={() => setEditing(true)}>
                <PenLine className="size-4" aria-hidden />
                回を編集
              </Button>
              <Button size="sm" variant="outline" className="gap-1" onClick={() => copy(claudePrompt(s, ev), 'Claude への依頼文')}>
                <ClipboardCopy className="size-4" aria-hidden />
                Claude への依頼文をコピー
              </Button>
              <Button size="sm" className="gap-1" onClick={() => setImporting(true)}>
                <FileUp className="size-4" aria-hidden />
                告知文を読み込む
              </Button>
            </div>
          )}
        </div>
      </header>

      <Panel
        title="告知"
        actions={
          approvable.length > 0 ? (
            <Button size="sm" variant="outline" className="gap-1" onClick={approveAll}>
              <CheckCheck className="size-4" aria-hidden />
              この回の承認待ちをまとめて承認（{approvable.length}件）
            </Button>
          ) : undefined
        }
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {[...new Set(SLOTS.map((x) => x.group))].map((g) => (
            <section key={g} className="flex flex-col gap-2 rounded-md border p-3" aria-label={g}>
              <h2 className="text-sm font-bold">{g}</h2>
              <ul className="flex flex-col gap-2">
                {SLOTS.filter((x) => x.group === g).map((x) => (
                  <SlotRow key={x.key} s={s} ev={ev} slotKey={x.key} canEdit={canEdit} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Panel>

      <ResultPanel ev={ev} info={info} canEdit={canEdit} />

      {editing && <EpisodeEditor initial={episodeInputOf(ev)} onClose={() => setEditing(false)} />}
      {importing && <ImportWizard ev={ev} onClose={() => setImporting(false)} />}
    </div>
  )
}

function BackLink() {
  return (
    <Link href="/kouhou/events?tab=shittoku" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden />
      宇宙知っトク
    </Link>
  )
}

function SlotRow({ s, ev, slotKey, canEdit }: { s: AppState; ev: CalendarEvent; slotKey: string; canEdit: boolean }) {
  const def = SLOTS.find((x) => x.key === slotKey)!
  const st = slotState(s, ev, slotKey)
  const manual = ev.shittoku!.manual[slotKey]
  const posts = slotPosts(s, ev, slotKey)
  const texts = ev.shittoku!.texts[slotKey] ?? []
  const [url, setUrl] = useState(manual?.url ?? '')
  return (
    <li className="flex flex-col gap-1 border-b pb-2 last:border-b-0 last:pb-0" aria-label={`${def.group} ${def.label}`}>
      <span className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm">
          <span className={cn('inline-block size-3 rounded-sm border', STATE_CLASS[st])} aria-hidden />
          {def.label}
        </span>
        <Pill tone={st === 'published' || st === 'done' ? 'success' : st === 'failed' ? 'danger' : st === 'none' ? 'muted' : 'info'}>{SLOT_STATE_LABEL[st]}</Pill>
      </span>
      {def.kind === 'event' && ev.discord?.url && (
        <a href={ev.discord.url} target="_blank" rel="noreferrer" className="flex w-fit items-center gap-0.5 text-xs text-primary underline underline-offset-2">
          Discord のイベント
          <ExternalLink className="size-3" aria-hidden />
        </a>
      )}
      {posts.length > 0 && (
        <span className="flex flex-wrap gap-x-2 text-xs">
          {posts.map((p) => (
            <Link key={p.id} href={`/kouhou/posts/detail?id=${encodeURIComponent(p.id)}`} className="text-primary hover:underline">
              <PostId id={p.id} />
            </Link>
          ))}
        </span>
      )}
      {manual?.url && (
        <a href={manual.url} target="_blank" rel="noreferrer" className="w-fit truncate text-xs text-primary underline underline-offset-2">
          {manual.url}
        </a>
      )}
      {texts.map((t, i) => (
        <span key={i} className="flex items-center justify-between gap-2 rounded bg-muted px-2 py-1 text-xs">
          <span className="min-w-0 truncate">
            <span className="font-medium">{t.label}</span>：{t.text.replace(/\s+/g, ' ').slice(0, 40)}
          </span>
          <button type="button" className="flex shrink-0 items-center gap-0.5 text-primary" onClick={() => copy(t.text, t.label)} aria-label={`${t.label}をコピー`}>
            <Copy className="size-3" aria-hidden />
            コピー
          </button>
        </span>
      ))}
      {canEdit && (def.kind === 'manual' || (!posts.length && st !== 'published')) && (
        <span className="flex items-center gap-1.5">
          {def.kind === 'manual' && <Input aria-label={`${def.label}の URL`} placeholder="URL（任意）" value={url} onChange={(e) => setUrl(e.target.value)} className="h-7 text-xs" />}
          <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
            <input
              type="checkbox"
              className="size-3.5 accent-primary"
              checked={!!manual?.done}
              onChange={(e) => void toastResult(runAction(setShittokuManual, ev.id, slotKey, e.target.checked, url))}
            />
            {def.kind === 'manual' ? '済み' : '外で済ませた'}
          </label>
        </span>
      )}
    </li>
  )
}

function ResultPanel({ ev, info, canEdit }: { ev: CalendarEvent; info: ShittokuInfo; canEdit: boolean }) {
  const [att, setAtt] = useState(info.attendees === null ? '' : String(info.attendees))
  const [sat, setSat] = useState(info.satisfaction.map(String))
  const avg = satisfactionAverage(info.satisfaction)
  return (
    <Panel title="終了後">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="参加者数" htmlFor="rs-att">
          <Input id="rs-att" type="number" min={0} value={att} onChange={(e) => setAtt(e.target.value)} className="w-24" disabled={!canEdit} />
        </Field>
        {[5, 4, 3, 2, 1].map((n, i) => (
          <Field key={n} label={`満足度 ${n}`} htmlFor={`rs-sat-${n}`}>
            <Input id={`rs-sat-${n}`} type="number" min={0} value={sat[i]} onChange={(e) => setSat((x) => x.map((v, j) => (j === i ? e.target.value : v)))} className="w-20" disabled={!canEdit} />
          </Field>
        ))}
        <span className="pb-2 text-sm">平均 {avg === null ? '—' : <strong>{avg.toFixed(2)}</strong>}</span>
        {canEdit && (
          <Button
            size="sm"
            className="mb-0.5"
            onClick={() => void toastResult(runAction(saveShittokuResult, ev.id, att === '' ? null : Number(att), sat.map((x) => Number(x) || 0) as ShittokuInfo['satisfaction']))}
          >
            保存
          </Button>
        )}
      </div>
    </Panel>
  )
}
