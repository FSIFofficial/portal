'use client'

// 宇宙知っトクの回の画面：基本情報・告知の枠・告知文の読み込み・終了後の結果

import { useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, CheckCheck, ClipboardCopy, Copy, ExternalLink, FileUp, ImageUp, PenLine, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/kouhou/ui/button'
import { Dialog, EmptyState, Field, Input, Panel, Pill, Select, Textarea } from '@/components/kouhou/kit/primitives'
import { UploadZone, useImageUploader } from '@/components/kouhou/assets/upload-zone'
import { toast, toastResult } from '@/components/kouhou/kit/toast'
import { PostId } from '@/components/kouhou/domain/tags'
import { liveAdmin, runAction, useLiveMeta } from '@/lib/kouhou/store/store'
import { useScope } from '@/lib/kouhou/store/hooks'
import { canEditEvent } from '@/lib/kouhou/domain/events'
import { approveContent, approveSchedule } from '@/lib/kouhou/domain/actions'
import { canApproveContent, canApproveSchedule } from '@/lib/kouhou/domain/rules'
import {
  SLOTS,
  SLOT_STATE_LABEL,
  satisfactionAverage,
  saveShittokuResult,
  setShittokuManual,
  setShittokuTexts,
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
import { PromptDialog } from './prompt-dialog'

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
  const [prompting, setPrompting] = useState(false)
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
              <Button size="sm" variant="outline" className="gap-1" onClick={() => setPrompting(true)}>
                <ClipboardCopy className="size-4" aria-hidden />
                告知文の作り方・Claude への依頼文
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
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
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
      {prompting && <PromptDialog ev={ev} canEdit={canEdit} onClose={() => setPrompting(false)} />}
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
      {slotKey === 'cb-monthly' && st !== 'done' && <span className="text-xs text-muted-foreground">開催日・名称・テーマ・形式がそろい、進捗シートに書き込まれると自動で済みになります</span>}
      {slotKey === 'cb-slider' && canEdit && <ThumbUploader s={s} ev={ev} />}
      {canEdit && def.kind === 'manual' && <TextsEditor ev={ev} slotKey={slotKey} />}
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

/** CB TOP スライダ：サムネイルをメンバーサイトのリポジトリ（public/shittoku/<回の番号>）に上げる */
function ThumbUploader({ s, ev }: { s: AppState; ev: CalendarEvent }) {
  const [assetId, setAssetId] = useState('')
  const { pending } = useLiveMeta()
  const n = ev.shittoku!.number
  const images = s.assets.filter((a) => a.brandId === ev.brandId && (a.kind === 'image' || a.kind === 'background') && (!s.live || a.fileId)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const uploader = useImageUploader(
    () => ({ kind: 'image', brandId: ev.brandId, purpose: `知っトク#${String(n).padStart(3, '0')}` }),
    (id) => setAssetId(id),
  )
  const send = () =>
    void toastResult(
      s.live
        ? liveAdmin('shittokuThumb', { eventId: ev.id, assetId })
        : runAction(setShittokuManual, ev.id, 'cb-slider', true, `https://github.com/cosmo-base/member_only/blob/main/public/shittoku/${n}.png`).then((r) => (r.ok ? { ...r, message: 'サムネイルを上げました（デモ：実際には上げていません）' } : r)),
    )
  return (
    <span className="flex flex-col gap-1.5 rounded border border-dashed p-2">
      <span className="text-xs text-muted-foreground">メンバーサイトの public/shittoku/{n}.（拡張子）に上げます</span>
      <Select aria-label="サムネイルの画像" value={assetId} onChange={(e) => setAssetId(e.target.value)} className="h-8 text-xs">
        <option value="">画像を選ぶ</option>
        {images.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </Select>
      <UploadZone uploader={uploader} compact label="新しい画像を入れる" hint="" />
      <Button size="sm" variant="outline" className="gap-1" disabled={!assetId || pending > 0 || uploader.busy} onClick={send}>
        <ImageUp className="size-3.5" aria-hidden />
        サムネイルを上げる
      </Button>
    </span>
  )
}

/** 手動の枠のコピー用の文章（Peatix のイベント詳細・CBED の本文など）を直す */
function TextsEditor({ ev, slotKey }: { ev: CalendarEvent; slotKey: string }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<{ label: string; text: string }[]>([])
  const def = SLOTS.find((x) => x.key === slotKey)!
  const start = () => {
    const cur = ev.shittoku!.texts[slotKey] ?? []
    setList(cur.length ? cur.map((t) => ({ ...t })) : [{ label: slotKey === 'cbed' ? 'イベント詳細' : '文章', text: '' }])
    setOpen(true)
  }
  const save = async () => {
    const r = await toastResult(runAction(setShittokuTexts, ev.id, slotKey, list))
    if (r.ok) setOpen(false)
  }
  return (
    <>
      <button type="button" className="w-fit text-xs text-primary underline underline-offset-2" onClick={start}>
        {ev.shittoku!.texts[slotKey]?.length ? 'コピー用の文章を編集' : 'コピー用の文章を入れる'}
      </button>
      {open && (
        <Dialog
          open
          onClose={() => setOpen(false)}
          title={`${def.label} のコピー用の文章`}
          size="lg"
          footer={
            <>
              <Button variant="outline" onClick={() => setOpen(false)}>
                キャンセル
              </Button>
              <Button onClick={save}>保存</Button>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            {list.map((t, i) => (
              <div key={i} className="flex flex-col gap-1.5 rounded-md border p-2">
                <span className="flex items-center gap-2">
                  <Input aria-label="見出し" value={t.label} onChange={(e) => setList((l) => l.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} className="h-8" />
                  <Button size="sm" variant="ghost" aria-label="この文章を消す" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </span>
                <Textarea aria-label={`${t.label}の文章`} rows={8} value={t.text} onChange={(e) => setList((l) => l.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
              </div>
            ))}
            <Button size="sm" variant="outline" className="w-fit gap-1" onClick={() => setList((l) => [...l, { label: '文章', text: '' }])}>
              <Plus className="size-4" aria-hidden />
              文章を足す
            </Button>
          </div>
        </Dialog>
      )}
    </>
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
