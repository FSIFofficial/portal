'use client'

import { mentionedChannels } from '@/lib/kouhou/domain/discord'
import type { Account } from '@/lib/kouhou/domain/types'
import type { UnitFields } from '@/lib/kouhou/domain/actions'
import { useAppState } from '@/lib/kouhou/store/store'
import { Field, Segmented, Select, Textarea } from '@/components/kouhou/kit/primitives'
import { AssetPicker, AssetStrip } from './asset-picker'
import { PostPreview } from './post-preview'
import { ArticleFields } from './article-fields'
import { emptyArticle, imageLine } from '@/lib/kouhou/domain/web'
import { useRef } from 'react'
import { ImagePlus } from 'lucide-react'
import { Button } from '@/components/kouhou/ui/button'
import { cn } from '@/lib/utils'
import { UploadZone, imageFilesOf, useImageUploader } from '@/components/kouhou/assets/upload-zone'
import { InstagramRatioCheck, InstagramStoryCheck } from './instagram-check'
import { IG_LIMITS, hashtagCount, instagramIssue } from '@/lib/kouhou/domain/rules'

export function UnitEditor({
  account,
  unit,
  onChange,
  disabled,
  idPrefix,
  uploadGroup,
  postId,
  allowBoth,
}: {
  account: Account
  unit: UnitFields
  onChange: (patch: Partial<UnitFields>) => void
  disabled?: boolean
  idPrefix: string
  /** この画面でアップロードした画像のグループ（投稿のタイトルなど） */
  uploadGroup?: string
  /** 既存の投稿のとき（「文字を入れる」で作った画像をこの投稿の画像と差し替える） */
  postId?: string
  /** 新規作成のときだけ「フィード＋ストーリーズ」を選べる */
  allowBoth?: boolean
}) {
  const isStory = unit.igFormat === 'story' || unit.igFormat === 'both'
  const isFeed = unit.igFormat !== 'story'
  const asFeed = { ...unit, igFormat: undefined }
  const asStory = { ...unit, igFormat: 'story' as const }
  const s = useAppState()
  const channels = account.platform === 'discord' ? s.channels.filter((c) => c.serverId === account.serverId && (c.kind ?? 'text') === 'text') : []
  const server = s.servers.find((sv) => sv.id === account.serverId)
  const bodyId = `${idPrefix}-body`
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  // アップロードが終わるまでに添付が変わっても消さないよう、最新の添付を見て足す
  const latest = useRef(unit.assetIds)
  latest.current = unit.assetIds
  const group = uploadGroup?.trim() || '投稿用'
  const uploader = useImageUploader(
    () => ({ kind: 'image', brandId: account.brandId, purpose: group }),
    (id) => {
      if (latest.current.includes(id)) return
      latest.current = [...latest.current, id]
      onChange({ assetIds: latest.current })
    },
  )
  const images = unit.assetIds.map((id) => s.assets.find((a) => a.id === id)).filter((a): a is NonNullable<typeof a> => !!a && a.kind !== 'text' && a.kind !== 'video')
  /** 本文のカーソルの位置（無ければ末尾）に、画像の行を前後に空行を付けて入れる */
  const insertImage = (assetId: string, alt: string) => {
    const el = bodyRef.current
    const at = el && document.activeElement === el ? el.selectionStart : el?.selectionStart ?? unit.body.length
    const before = unit.body.slice(0, at).replace(/\s*$/, '')
    const after = unit.body.slice(at).replace(/^\s*/, '')
    onChange({ body: [before, imageLine(assetId, alt), after].filter(Boolean).join('\n\n') })
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="flex flex-col gap-4">
        {account.platform === 'discord' && (
          <Field label="チャンネル" htmlFor={`${idPrefix}-ch`} required hint={server ? `サーバー：${server.name}（投稿可能なチャンネルのみ選択できます）` : undefined}>
            <Select id={`${idPrefix}-ch`} value={unit.channelId ?? ''} onChange={(e) => onChange({ channelId: e.target.value || null })} disabled={disabled}>
              <option value="">選択してください</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id} disabled={!c.postable}>
                  #{c.name}
                  {c.postable ? '' : '（投稿不可）'}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {account.platform === 'instagram' && (
          <Field
            label="投稿の形"
            hint={unit.igFormat === 'story' ? '24時間で消える投稿です' : unit.igFormat === 'both' ? '同じ画像で、フィードとストーリーズの2件の原稿を作ります（あとで別々に直せます）' : 'プロフィールに残る投稿です（2枚以上はカルーセル）'}
          >
            {disabled ? (
              <span className="text-sm">{unit.igFormat === 'story' ? 'ストーリーズ' : 'フィード'}</span>
            ) : (
            <Segmented
              label="Instagramの投稿の形"
              value={unit.igFormat ?? 'feed'}
              onChange={(v) => onChange({ igFormat: v })}
              items={[
                { value: 'feed' as const, label: 'フィード' },
                { value: 'story' as const, label: 'ストーリーズ' },
                ...(allowBoth ? [{ value: 'both' as const, label: 'フィード＋ストーリーズ' }] : []),
              ]}
            />
            )}
          </Field>
        )}
        {account.platform === 'web' && account.site && (
          <ArticleFields site={account.site} article={unit.article ?? emptyArticle(account.site)} onChange={(a) => onChange({ article: a })} disabled={disabled} idPrefix={`${idPrefix}-art`} />
        )}
        <Field
          label="本文"
          htmlFor={bodyId}
          hint={
            account.platform === 'web' ? (
              <span>空行で段落を分けます。「## 見出し」と書いた行から見出し付きのまとまりになります{account.site === 'cb' ? '（HTMLのタグも使えます）' : ''}。</span>
            ) : account.platform === 'instagram' && unit.igFormat === 'story' ? (
              <span>ストーリーズには本文は載りません（管理用のメモとして使えます）。文字は画像に入れてください。</span>
            ) : account.platform === 'instagram' ? (
              <span className={cn('tabular', ([...unit.body].length > IG_LIMITS.caption || hashtagCount(unit.body) > IG_LIMITS.hashtags) && 'font-bold text-danger')}>
                {[...unit.body].length} / {IG_LIMITS.caption}文字・ハッシュタグ {hashtagCount(unit.body)} / {IG_LIMITS.hashtags}個
              </span>
            ) : (
              <span className="tabular">{[...unit.body].length}文字</span>
            )
          }
        >
          <Textarea
            ref={bodyRef}
            id={bodyId}
            value={unit.body}
            onChange={(e) => onChange({ body: e.target.value })}
            onPaste={(e) => {
              // 画像を本文に貼り付けたら、アップロードして添付する
              const files = imageFilesOf(e.clipboardData)
              if (disabled || !files.length) return
              e.preventDefault()
              uploader.add(files)
            }}
            disabled={disabled} className={account.platform === 'web' ? 'min-h-72' : 'min-h-44'} placeholder={account.platform === 'web' ? '記事の本文を入力' : '投稿する本文を入力'} />
        </Field>
        {account.platform === 'discord' && (
          <p className="-mt-2 text-xs text-muted-foreground">
            「#チャンネル名」と書くと、Discord ではそのチャンネルへのリンクになります。
            {(() => {
              const list = mentionedChannels(s, account.serverId, unit.body)
              return list.length ? <span className="ml-1 font-medium text-foreground">リンクになるチャンネル：{list.map((c) => `#${c.name}`).join('・')}</span> : null
            })()}
          </p>
        )}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">素材</span>
            <AssetPicker
              brandId={account.brandId}
              selected={unit.assetIds}
              onChange={(ids) => onChange({ assetIds: ids })}
              onInsertText={(t) => onChange({ body: unit.body ? `${unit.body}\n${t}` : t })}
              disabled={disabled}
              uploadGroup={group}
            />
          </div>
          {!disabled && (
            <UploadZone
              uploader={uploader}
              compact
              label="画像をドロップ、またはクリックしてアップロード"
              hint={`そのまま添付されます（複数可）。本文に画像を貼り付けても添付できます。素材のグループ「${group}」に入ります`}
            />
          )}
          {unit.assetIds.length ? (
            <AssetStrip assetIds={unit.assetIds} onRemove={(id) => onChange({ assetIds: unit.assetIds.filter((x) => x !== id) })} disabled={disabled} />
          ) : (
            <p className="text-xs text-muted-foreground">素材は添付されていません</p>
          )}
          {account.platform === 'instagram' && isStory && <InstagramStoryCheck assetIds={unit.assetIds} disabled={disabled} postId={postId} onChange={(ids) => onChange({ assetIds: ids })} />}
          {account.platform === 'instagram' && isStory && (
            <p className="text-xs text-muted-foreground">
              ストーリーズ：画像1枚ごとに1つのストーリーズになります（10枚まで）。縦長（9:16、1080×1920 など）がおすすめです。送るときに JPEG に変えます。
              {(() => {
                const issue = instagramIssue(s, asStory)
                return issue && unit.assetIds.length ? <span className="ml-1 font-medium text-danger">{issue}</span> : null
              })()}
            </p>
          )}
          {account.platform === 'instagram' && isFeed && (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs text-muted-foreground">
                Instagram：画像1〜10枚（2枚以上はカルーセル）。縦横比 4:5〜1.91:1、送るときに JPEG に変えます。
                {(() => {
                  const issue = instagramIssue(s, asFeed)
                  return issue && unit.assetIds.length ? <span className="ml-1 font-medium text-danger">{issue}</span> : null
                })()}
              </p>
              <InstagramRatioCheck assetIds={unit.assetIds} disabled={disabled} onChange={(ids) => onChange({ assetIds: ids })} />
            </div>
          )}
          {account.platform === 'web' && (
            <div className="flex flex-col gap-1.5 rounded-md border border-dashed border-border p-2.5">
              <p className="text-xs text-muted-foreground">
                1枚目の画像はサムネイルになります。本文の途中に画像を入れるときは、本文の入れたい位置をクリックしてから「本文に入れる」を押してください（画像は段落のあとに入り、次の文から新しいまとまりになります）。
              </p>
              {images.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {images.map((a) => (
                    <li key={a.id}>
                      <Button type="button" size="sm" variant="outline" className="gap-1" disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => insertImage(a.id, a.name)}>
                        <ImagePlus className="size-3.5" aria-hidden />
                        「{a.name}」を本文に入れる
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">画像を添付すると、ここから本文に入れられます。</p>
              )}
            </div>
          )}
        </div>
      </div>
      {unit.igFormat === 'both' ? (
        <div className="flex flex-col gap-3">
          <PostPreview s={s} account={account} channelId={unit.channelId} body={unit.body} assetIds={unit.assetIds} igFormat="feed" />
          <PostPreview s={s} account={account} channelId={unit.channelId} body={unit.body} assetIds={unit.assetIds} igFormat="story" />
        </div>
      ) : (
        <PostPreview s={s} account={account} channelId={unit.channelId} body={unit.body} assetIds={unit.assetIds} article={unit.article} igFormat={unit.igFormat} />
      )}
    </div>
  )
}
