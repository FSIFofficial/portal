'use client'

// Instagram の投稿：縦横比が 4:5〜1.91:1 に入らない画像を見つけ、余白を足したコピーに差し替える

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Copy, Download, Loader2, Type, Wand2 } from 'lucide-react'
import type { Asset } from '@/lib/kouhou/domain/types'
import { useAppState } from '@/lib/kouhou/store/store'
import { useMediaSrc } from '@/components/kouhou/domain/media-img'
import { Button, buttonVariants } from '@/components/kouhou/ui/button'
import { Notice } from '@/components/kouhou/kit/primitives'
import { cn } from '@/lib/utils'
import { padToStory, renderTemplatePng } from '@/lib/kouhou/render-template'
import { loadMedia } from '@/lib/kouhou/live'
import { mediaUrl } from '@/lib/kouhou/paths'
import { sizeOf } from '@/lib/kouhou/template-size'
import { toast } from '@/components/kouhou/kit/toast'
import { uploadOne } from '@/lib/kouhou/upload'

const MIN = 4 / 5
const MAX = 1.91
/** Instagram の画像の幅の上限 */
const IG_WIDTH = 1440

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('画像を読み込めませんでした'))
    img.src = src
  })
}

/** 余白（白）を足して、縦横比を範囲に入れた JPEG を作る */
async function padToInstagram(src: string, name: string): Promise<File> {
  const img = await loadImage(src)
  const w = img.naturalWidth
  const h = img.naturalHeight
  const r = w / h
  const W = r < MIN ? Math.round(h * MIN) : w
  const H = r > MAX ? Math.round(w / MAX) : h
  const scale = Math.min(1, IG_WIDTH / W)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(W * scale)
  canvas.height = Math.round(H * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, Math.round(((W - w) / 2) * scale), Math.round(((H - h) / 2) * scale), Math.round(w * scale), Math.round(h * scale))
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('画像を作れませんでした'))), 'image/jpeg', 0.9))
  return new File([blob], `${name}.jpg`, { type: 'image/jpeg' })
}

function RatioRow({ asset, onFixed, disabled }: { asset: Asset; onFixed: (newId: string) => void; disabled?: boolean }) {
  const src = useMediaSrc(asset.src)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!src) return
    let alive = true
    loadImage(src)
      .then((img) => alive && setSize({ w: img.naturalWidth, h: img.naturalHeight }))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [src])
  if (!size || !src) return null
  const r = size.w / size.h
  if (r >= MIN - 0.005 && r <= MAX + 0.005) return null
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-md border border-warning/40 bg-warning-soft px-2.5 py-2 text-xs">
      <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
      <span className="min-w-0 flex-1">
        「{asset.name}」は{r < MIN ? '縦長すぎ' : '横長すぎ'}ます（{size.w}×{size.h}）。Instagram は縦横比 4:5〜1.91:1 の画像だけ送れます
      </span>
      <Button
        size="sm"
        variant="outline"
        className="gap-1"
        disabled={disabled || busy}
        onClick={async () => {
          setBusy(true)
          try {
            const file = await padToInstagram(src, `${asset.name}（インスタ用）`)
            const r = await uploadOne(file, { kind: 'image', brandId: asset.brandId, purpose: asset.purpose }, `${asset.name}（インスタ用）`)
            onFixed(r.id)
            toast(`「${asset.name}」に余白を足したコピーに差し替えました`, true)
          } catch (e) {
            toast(e instanceof Error ? e.message : '直せませんでした', false)
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Wand2 className="size-3.5" aria-hidden />}
        余白を足して直す
      </Button>
    </li>
  )
}

/** 添付した画像のうち、Instagram の縦横比に合わないものを出す。直すと、余白を足したコピーに差し替わる */
export function InstagramRatioCheck({ assetIds, onChange, disabled }: { assetIds: string[]; onChange: (ids: string[]) => void; disabled?: boolean }) {
  const s = useAppState()
  // テンプレートから作った画像は大きさが決まっている（正方形・4:5 はそのまま送れる。9:16 はフィードに使えない）
  const all = assetIds.map((id) => s.assets.find((a) => a.id === id)).filter((a): a is Asset => !!a && a.kind !== 'text' && a.kind !== 'video')
  const images = all.filter((a) => !a.edit)
  const tallTemplates = all.filter((a) => a.edit?.size === 'story')
  if (!images.length && !tallTemplates.length) return null
  return (
    <ul className="flex flex-col gap-1.5" aria-label="Instagramの画像の確認">
      {tallTemplates.map((a) => (
        <li key={a.id} className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning-soft px-2.5 py-2 text-xs">
          <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
          「{a.name}」はストーリーズ用（9:16）の画像です。フィードに使うなら、テンプレートの大きさを「縦長 4:5」か「正方形」にして作り直すか、投稿の形をストーリーズにしてください
        </li>
      ))}
      {images.map((a) => (
        <RatioRow key={a.id} asset={a} disabled={disabled} onFixed={(id) => onChange(assetIds.map((x) => (x === a.id ? id : x)))} />
      ))}
    </ul>
  )
}

/* ---------- ストーリーズ ---------- */

const STORY = 9 / 16

/** 画像を保存する（スマホのアプリからリンクスタンプ付きで投稿するため）。テンプレートは書き出した PNG */
async function downloadAsset(s: ReturnType<typeof useAppState>, asset: Asset) {
  let blob: Blob
  if (asset.edit) blob = await renderTemplatePng(s, asset.edit)
  else {
    const url = asset.src?.startsWith('drive:') ? await loadMedia(asset.src.slice(6)) : mediaUrl(asset.src ?? '')
    blob = await (await fetch(url)).blob()
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${asset.name}.${blob.type === 'image/jpeg' ? 'jpg' : 'png'}`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

function StoryRow({ asset, postId, onFixed, disabled }: { asset: Asset; postId?: string; onFixed: (newId: string) => void; disabled?: boolean }) {
  const s = useAppState()
  const src = useMediaSrc(asset.edit ? null : asset.src)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!src) return
    let alive = true
    loadImage(src)
      .then((img) => alive && setSize({ w: img.naturalWidth, h: img.naturalHeight }))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [src])
  const ratio = asset.edit ? sizeOf(asset.edit).w / sizeOf(asset.edit).h : size ? size.w / size.h : null
  const ok = ratio !== null && Math.abs(ratio - STORY) < 0.02
  const editHref = `/kouhou/assets/editor?asset=${asset.id}${asset.edit ? '' : '&size=story&fit=contain'}${postId ? `&post=${encodeURIComponent(postId)}&replace=${asset.id}` : ''}`
  return (
    <li className={cn('flex flex-col gap-1.5 rounded-md border px-2.5 py-2 text-xs', ok ? 'border-border' : 'border-warning/40 bg-warning-soft')} aria-label={`ストーリーズの画像「${asset.name}」`}>
      <span className="flex items-start gap-2">
        {!ok && <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />}
        <span className="min-w-0 flex-1">
          「{asset.name}」
          {ratio === null
            ? ''
            : ok
              ? 'は 9:16 です'
              : `は 9:16 ではありません${size ? `（${size.w}×${size.h}）` : ''}。ストーリーズは縦長いっぱいに表示されるので、${ratio > STORY ? '左右' : '上下'}が切れます`}
        </span>
      </span>
      {!disabled && (
        <span className="flex flex-wrap gap-1.5">
          {!ok && !asset.edit && src && (
            <Button
              size="sm"
              variant="outline"
              className="gap-1"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  const blob = await padToStory(src)
                  const name = `${asset.name}（ストーリーズ用）`
                  const r = await uploadOne(new File([blob], `${name}.jpg`, { type: 'image/jpeg' }), { kind: 'image', brandId: asset.brandId, purpose: asset.purpose }, name)
                  onFixed(r.id)
                  toast(`「${asset.name}」を 9:16（切れずに全体が見える形）に差し替えました`, true)
                } catch (e) {
                  toast(e instanceof Error ? e.message : '作れませんでした', false)
                } finally {
                  setBusy(false)
                }
              }}
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Wand2 className="size-3.5" aria-hidden />}
              9:16に合わせる（余白はぼかし）
            </Button>
          )}
          <Link href={editHref} className={cn(buttonVariants({ size: 'sm', variant: 'outline' }), 'gap-1')} title={postId ? undefined : '原稿を作成したあとなら、作った画像がこの投稿の画像と自動で差し替わります'}>
            <Type className="size-3.5" aria-hidden />
            文字を入れる
          </Link>
          <Button size="sm" variant="ghost" className="gap-1" onClick={() => void downloadAsset(s, asset).catch(() => toast('画像を保存できませんでした', false))}>
            <Download className="size-3.5" aria-hidden />
            画像を保存
          </Button>
        </span>
      )}
    </li>
  )
}

/** ストーリーズ：9:16 でない画像を知らせて直す・文字を入れる。リンクスタンプは API で付けられないことも伝える */
export function InstagramStoryCheck({ assetIds, onChange, disabled, postId }: { assetIds: string[]; onChange: (ids: string[]) => void; disabled?: boolean; postId?: string }) {
  const s = useAppState()
  const link = s.settings.shittoku?.links?.Instagram
  const images = assetIds.map((id) => s.assets.find((a) => a.id === id)).filter((a): a is Asset => !!a && a.kind !== 'text' && a.kind !== 'video')
  return (
    <div className="flex flex-col gap-1.5">
      {images.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="ストーリーズの画像の確認">
          {images.map((a) => (
            <StoryRow key={a.id} asset={a} postId={postId} disabled={disabled} onFixed={(id) => onChange(assetIds.map((x) => (x === a.id ? id : x)))} />
          ))}
        </ul>
      )}
      <Notice tone="info" title="文字・リンクスタンプについて">
        Instagram の仕組み上、自動投稿ではストーリーズに文字やスタンプを後から重ねられません。文字は「文字を入れる」で画像に入れてください。
        <strong className="font-semibold">リンクスタンプは自動投稿では付けられません。</strong>
        リンクを付けたいストーリーズは、「画像を保存」した画像をスマホの Instagram アプリからリンクスタンプ付きで投稿し、「手動投稿の記録」で記録してください。
        {link && (
          <button type="button" className="ml-1 inline-flex items-center gap-0.5 text-primary underline underline-offset-2" onClick={() => navigator.clipboard.writeText(link).then(() => toast('リンクをコピーしました', true))}>
            <Copy className="size-3" aria-hidden />
            リンクをコピー（{link}）
          </button>
        )}
      </Notice>
    </div>
  )
}
