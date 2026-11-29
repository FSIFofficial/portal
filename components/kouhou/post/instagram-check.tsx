'use client'

// Instagram の投稿：縦横比が 4:5〜1.91:1 に入らない画像を見つけ、余白を足したコピーに差し替える

import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2, Wand2 } from 'lucide-react'
import type { Asset } from '@/lib/kouhou/domain/types'
import { useAppState } from '@/lib/kouhou/store/store'
import { useMediaSrc } from '@/components/kouhou/domain/media-img'
import { Button } from '@/components/kouhou/ui/button'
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
