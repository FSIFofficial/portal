// 画像テンプレート（背景＋文字レイヤー）を PNG に書き出す（本番で送信する画像を作るため）。大きさは edit.size（正方形・縦長・ストーリーズ）。
// 画面の TemplateRender（components/kouhou/domain/asset-thumb.tsx）と同じ配置ルールで描く。

import type { AppState, TemplateEdit, TextLayer } from './domain/types'
import { mediaUrl } from './paths'
import { loadMedia } from './live'
import { sizeOf } from './template-size'

const FONT: Record<TextLayer['font'], string> = {
  sans: '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic UI", Meiryo, sans-serif',
  serif: '"Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const url = src.startsWith('drive:') ? await loadMedia(src.slice(6)) : mediaUrl(src)
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('背景画像を読み込めませんでした'))
    img.src = url
  })
}

/** object-fit: cover と同じ切り抜きで描く */
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, W: number, H: number) {
  const w = img.naturalWidth || W
  const h = img.naturalHeight || H
  const scale = Math.max(W / w, H / h)
  const dw = w * scale
  const dh = h * scale
  ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh)
}

/** 画像全体を入れ、余白は同じ画像を大きくぼかして埋める（ストーリーズで切れないように） */
function drawContain(ctx: CanvasRenderingContext2D, img: HTMLImageElement, W: number, H: number) {
  const w = img.naturalWidth || W
  const h = img.naturalHeight || H
  if (typeof (ctx as { filter?: unknown }).filter === 'string') {
    ctx.save()
    ctx.filter = 'blur(48px) brightness(0.85)'
    drawCover(ctx, img, W, H)
    ctx.restore()
  } else {
    // ぼかしが使えないブラウザは、画像の平均の色で埋める
    const c = document.createElement('canvas')
    c.width = c.height = 1
    const x = c.getContext('2d')!
    x.drawImage(img, 0, 0, 1, 1)
    const [r, g, b] = x.getImageData(0, 0, 1, 1).data
    ctx.fillStyle = `rgb(${r},${g},${b})`
    ctx.fillRect(0, 0, W, H)
  }
  const scale = Math.min(W / w, H / h)
  const dw = w * scale
  const dh = h * scale
  ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh)
}

/** 画像を 9:16（1080×1920）のストーリーズ用にする。画像全体を入れ、上下（左右）はぼかした同じ画像で埋める。
 * src は表示用に解決済みの URL（data: や basePath 付きのパス）をそのまま使う */
export async function padToStory(src: string): Promise<Blob> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => reject(new Error('画像を読み込めませんでした'))
    i.src = src
  })
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1920
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('画像を作成できませんでした')
  drawContain(ctx, img, 1080, 1920)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('画像を作成できませんでした'))), 'image/jpeg', 0.9))
}

export async function renderTemplatePng(s: AppState, edit: TemplateEdit): Promise<Blob> {
  const { w: W, h: H } = sizeOf(edit)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('画像を作成できませんでした')
  ctx.fillStyle = '#e5e7eb'
  ctx.fillRect(0, 0, W, H)
  const bg = s.assets.find((a) => a.id === edit.backgroundAssetId)
  if (bg?.src) {
    const img = await loadImage(bg.src)
    if (edit.bgFit === 'contain') drawContain(ctx, img, W, H)
    else drawCover(ctx, img, W, H)
  }
  await document.fonts?.ready
  for (const l of edit.layers) {
    const lines = l.text.split('\n')
    const lineHeight = l.fontSize * 1.25
    ctx.font = `${l.weight} ${l.fontSize}px ${FONT[l.font]}`
    ctx.fillStyle = l.color
    ctx.textAlign = l.align
    ctx.textBaseline = 'middle'
    const x = (l.x / 100) * W
    // 画面と同じく、文字のかたまりの縦の中心を y に合わせる
    const top = (l.y / 100) * H - (lines.length * lineHeight) / 2
    lines.forEach((line, i) => ctx.fillText(line, x, top + lineHeight * (i + 0.5)))
  }
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('画像を作成できませんでした'))), 'image/png'))
}
