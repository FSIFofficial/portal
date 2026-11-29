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
  if (bg?.src) drawCover(ctx, await loadImage(bg.src), W, H)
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
