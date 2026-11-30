'use client'

// 告知文一式（.md）を読み込み、画像を合わせて、投稿の原稿と Discord のイベントをまとめて作る

import { useMemo, useState } from 'react'
import { FileText } from 'lucide-react'
import { Button } from '@/components/kouhou/ui/button'
import { Dialog, Field, Notice, Pill, Select, Textarea } from '@/components/kouhou/kit/primitives'
import { DateTimeInput } from '@/components/kouhou/kit/form-bits'
import { toastResult } from '@/components/kouhou/kit/toast'
import { UploadZone, useImageUploader } from '@/components/kouhou/assets/upload-zone'
import { runAction, useAppState } from '@/lib/kouhou/store/store'
import { baseName } from '@/lib/kouhou/upload'
import {
  accountFor,
  classify,
  importAnnouncements,
  parseAnnouncementMd,
  parseEventSettings,
  resolveTiming,
  shittokuSettings,
  slotOf,
  soonAfter,
  type ImportInput,
  type ParsedItem,
  type Target,
} from '@/lib/kouhou/domain/shittoku'
import { blanksIn, buildAnnouncementMd } from '@/lib/kouhou/domain/shittoku-templates'
import type { AppState, Asset, CalendarEvent } from '@/lib/kouhou/domain/types'

type Row = { item: ParsedItem; target: Target; include: boolean; at: string | null; body: string; image: string | null | undefined; channelId: string | null }

const NO_BODY = /^[（(]本文なし/

/** 画像のファイル名から素材を探す（ファイル名の拡張子を除いた名前＝素材名。新しいもの優先） */
function matchAsset(s: AppState, brandId: string, file: string): Asset | undefined {
  if (!file || /^なし$/.test(file)) return undefined
  const name = baseName(file.split(/[\s（(]/)[0])
  return s.assets
    .filter((a) => a.brandId === brandId && a.kind !== 'text' && a.kind !== 'video' && a.name === name)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
}

export function ImportWizard({ ev, onClose }: { ev: CalendarEvent; onClose: () => void }) {
  const s = useAppState()
  const cfg = shittokuSettings(s)
  const brandId = ev.brandId
  const group = `知っトク#${String(ev.shittoku!.number).padStart(3, '0')}`
  const [text, setText] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [typeId, setTypeId] = useState(cfg.typeId ?? s.postTypes.find((t) => /イベント|告知/.test(t.name))?.id ?? s.postTypes[0]?.id ?? '')
  const [register, setRegister] = useState(true)
  const [busy, setBusy] = useState(false)
  const uploader = useImageUploader(
    () => ({ kind: 'image', brandId, purpose: group }),
    () => {},
  )
  const server = s.servers.find((x) => x.brandId === brandId && x.id === accountFor(s, brandId, 'discord')?.serverId) ?? s.servers.find((x) => x.brandId === brandId)
  const textChannels = s.channels.filter((c) => c.serverId === server?.id && (c.kind ?? 'text') === 'text' && c.postable)
  const voiceChannels = s.channels.filter((c) => c.serverId === server?.id && (c.kind === 'voice' || c.kind === 'stage'))
  const [voiceId, setVoiceId] = useState<string>(ev.discord?.channelId ?? voiceChannels[0]?.id ?? '')

  const read = (src: string) => {
    const doc = parseAnnouncementMd(src)
    setRows(
      doc.items.map((item) => {
        const target = classify(item)
        const timing = target.to === 'slot' ? slotOf(target.slotKey)?.timing : undefined
        return {
          item,
          target,
          include: target.to !== 'unknown',
          at: target.to === 'slot' ? resolveTiming(s, ev, item.timing, timing) : null,
          body: NO_BODY.test(item.body) ? '' : item.body,
          image: undefined,
          channelId: cfg.discordChannelId ?? textChannels[0]?.id ?? null,
        }
      }),
    )
  }

  const patch = (i: number, p: Partial<Row>) => setRows((r) => r!.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const imageOf = (r: Row) => (r.image !== undefined ? (r.image ? s.assets.find((a) => a.id === r.image) : undefined) : matchAsset(s, brandId, r.item.image))
  const images = s.assets.filter((a) => a.brandId === brandId && a.kind !== 'text' && a.kind !== 'video')
  const wanted = useMemo(() => [...new Set((rows ?? []).filter((r) => r.include && r.item.image && !/^なし$/.test(r.item.image)).map((r) => r.item.image.split(/[\s（(]/)[0]))], [rows])
  const missing = wanted.filter((f) => !matchAsset(s, brandId, f))

  const eventName = rows?.find((r) => r.target.to === 'eventName' && r.include)
  const eventDesc = rows?.find((r) => r.target.to === 'eventDesc' && r.include)
  const eventRow = eventName ?? eventDesc

  const submit = async () => {
    if (!rows) return
    const blanks = rows.filter((r) => r.include && blanksIn(r.body) > 0).length
    if (blanks && !window.confirm(`［…］（まだ書いていない部分）が残っている投稿が ${blanks}件あります。このまま原稿を作りますか？（あとで投稿の画面で直せます）`)) return
    const items: ImportInput['items'] = []
    const texts: NonNullable<ImportInput['texts']> = {}
    for (const r of rows) {
      if (!r.include) continue
      if (r.target.to === 'slot') {
        const def = slotOf(r.target.slotKey)!
        const acc = accountFor(s, brandId, def.platform!)
        if (!acc) return void toastResult(Promise.resolve({ ok: false as const, message: `${def.group} のアカウントがありません（管理者設定）` }))
        const img = imageOf(r)
        items.push({ slotKey: def.key, accountId: acc.id, channelId: def.platform === 'discord' ? r.channelId : null, body: r.body, assetIds: img ? [img.id] : [], scheduledAt: r.at })
      } else if (r.target.to === 'text') {
        ;(texts[r.target.slotKey] ??= []).push({ label: r.target.label, text: r.body })
      }
    }
    const settings = eventRow ? parseEventSettings(eventRow.item.settings) : null
    const input: ImportInput = {
      eventId: ev.id,
      typeId,
      items,
      texts,
      event: eventRow
        ? {
            title: eventName?.body.split('\n')[0],
            description: eventDesc?.body,
            register: register && !!server,
            serverId: server?.id,
            place: settings?.place && !/ボイス|ステージ|VC/i.test(settings.place) ? 'external' : 'channel',
            channelId: voiceId || null,
            imageAssetId: imageOf(eventRow)?.id ?? null,
          }
        : null,
    }
    setBusy(true)
    const r = await toastResult(runAction(importAnnouncements, input))
    setBusy(false)
    if (r.ok) onClose()
  }

  const label = (t: Target) =>
    t.to === 'slot' ? `${slotOf(t.slotKey)!.group} ${slotOf(t.slotKey)!.label}` : t.to === 'eventName' ? 'Discord イベント名' : t.to === 'eventDesc' ? 'Discord イベントの説明' : t.to === 'text' ? `${slotOf(t.slotKey)!.label}（コピー用）：${t.label}` : '対応していない投稿'

  return (
    <Dialog
      open
      onClose={onClose}
      title="告知文を読み込む"
      description="Claude が書いた告知文一式（.md）を読み込み、投稿の原稿と Discord のイベントをまとめて作ります。作った投稿はいつもの承認の流れに乗ります。"
      size="xl"
      footer={
        rows ? (
          <>
            <Button variant="outline" onClick={() => setRows(null)}>
              読み込み直す
            </Button>
            <Button onClick={submit} disabled={busy || uploader.busy || !typeId}>
              {busy ? '作成中…' : `まとめて作成（投稿 ${rows.filter((r) => r.include && r.target.to === 'slot').length}件）`}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={onClose}>
              キャンセル
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const md = buildAnnouncementMd(s, ev)
                setText(md)
                read(md)
              }}
            >
              ひな形から作る（Claude を使わない）
            </Button>
            <Button onClick={() => read(text)} disabled={!text.trim()}>
              読み込む
            </Button>
          </>
        )
      }
    >
      {!rows ? (
        <div className="flex flex-col gap-3">
          <Field label="告知文（.md）" htmlFor="imp-file" hint="ファイルを選ぶか、下に貼り付けてください">
            <input
              id="imp-file"
              type="file"
              accept=".md,.markdown,.txt,text/markdown,text/plain"
              className="text-sm"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (f) setText(await f.text())
              }}
            />
          </Field>
          <Textarea aria-label="告知文を貼り付け" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={'# …告知文一式\n\n## [POST 01] Discord｜予定されているイベント（イベント名）\n- 投稿先: Discord\n…'} className="font-mono text-xs" />
        </div>
      ) : rows.length === 0 ? (
        <Notice tone="warning">投稿が見つかりませんでした。「## [POST 01] …」の見出しと「-----本文ここから-----」があるか確かめてください。</Notice>
      ) : (
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-2 rounded-md border p-3">
            <h3 className="text-sm font-semibold">画像</h3>
            <p className="text-xs text-muted-foreground">
              告知文に書かれたファイル名の画像をまとめて入れると、自動で各投稿に付きます（素材のグループ「{group}」に入ります）。
              {missing.length ? <span className="ml-1 font-medium text-warning">まだ無い画像：{missing.join('、')}</span> : wanted.length ? <span className="ml-1 font-medium text-success">画像はすべてそろっています</span> : null}
            </p>
            <UploadZone uploader={uploader} compact label="画像をドロップ、またはクリックして選ぶ（複数可）" hint="ファイル名は告知文と同じにしてください" />
          </section>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="投稿の種類" htmlFor="imp-type">
              <Select id="imp-type" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
                {s.postTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
            {eventRow && (
              <div className="flex flex-col gap-1.5">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" className="size-4 accent-primary" checked={register} disabled={!server} onChange={(e) => setRegister(e.target.checked)} />
                  Discord のイベントにも登録する
                </label>
                {register && server && (
                  <Select aria-label="イベントを開くボイスチャンネル" value={voiceId} onChange={(e) => setVoiceId(e.target.value)}>
                    {!voiceChannels.length && <option value="">ボイス・ステージのチャンネルがありません</option>}
                    {voiceChannels.map((c) => (
                      <option key={c.id} value={c.id}>
                        🔊{c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            )}
          </div>

          <ul className="flex flex-col gap-3" aria-label="読み込んだ投稿">
            {rows.map((r, i) => {
              const img = imageOf(r)
              const def = r.target.to === 'slot' ? slotOf(r.target.slotKey) : undefined
              return (
                <li key={i} className="flex flex-col gap-2 rounded-md border p-3" aria-label={label(r.target)}>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-sm font-semibold">
                      <input type="checkbox" className="size-4 accent-primary" checked={r.include} disabled={r.target.to === 'unknown'} onChange={(e) => patch(i, { include: e.target.checked })} />
                      <FileText className="size-4 text-muted-foreground" aria-hidden />
                      POST {r.item.postId}｜{label(r.target)}
                    </label>
                    {r.target.to === 'unknown' && <Pill tone="warning">{r.item.platform}・{r.item.kind}</Pill>}
                    {r.include && blanksIn(r.body) > 0 && <Pill tone="warning">［…］がまだ {blanksIn(r.body)} か所</Pill>}
                  </div>
                  {r.include && def && (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Field label="予定日時" htmlFor={`imp-at-${i}`} hint={r.at ? undefined : `作成時（${soonAfter(s.now).replace('T', ' ')} ごろ）`}>
                        <DateTimeInput id={`imp-at-${i}`} value={r.at} onChange={(v) => patch(i, { at: v })} />
                      </Field>
                      {def.platform === 'discord' && (
                        <Field label="チャンネル" htmlFor={`imp-ch-${i}`}>
                          <Select id={`imp-ch-${i}`} value={r.channelId ?? ''} onChange={(e) => patch(i, { channelId: e.target.value || null })}>
                            <option value="">選んでください</option>
                            {textChannels.map((c) => (
                              <option key={c.id} value={c.id}>
                                #{c.name}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      )}
                      <Field label="画像" htmlFor={`imp-img-${i}`} hint={r.item.image && !/^なし$/.test(r.item.image) ? `告知文：${r.item.image}` : undefined}>
                        <Select id={`imp-img-${i}`} value={img?.id ?? ''} onChange={(e) => patch(i, { image: e.target.value || null })}>
                          <option value="">なし</option>
                          {images.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                  )}
                  {r.include && r.target.to !== 'unknown' && (
                    <Textarea aria-label={`POST ${r.item.postId} の本文`} rows={Math.min(8, Math.max(2, r.body.split('\n').length))} value={r.body} onChange={(e) => patch(i, { body: e.target.value })} className="text-sm" />
                  )}
                  {r.include && r.target.to === 'eventName' && r.item.settings && <p className="text-xs text-muted-foreground">設定：{r.item.settings}</p>}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Dialog>
  )
}

