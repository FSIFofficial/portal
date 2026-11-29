// 画像テンプレートの大きさ。文字の大きさは幅1080px基準、位置は幅・高さに対する％なので、どの大きさでも同じ決まりで描ける。
import type { TemplateEdit, TemplateSize } from './domain/types'

export const TEMPLATE_SIZES: Record<TemplateSize, { w: number; h: number; label: string; hint: string; aspect: string }> = {
  square: { w: 1080, h: 1080, label: '正方形 1:1', hint: 'X・Instagram フィード・Discord', aspect: 'aspect-square' },
  portrait: { w: 1080, h: 1350, label: '縦長 4:5', hint: 'Instagram フィード（大きく表示）', aspect: 'aspect-[4/5]' },
  story: { w: 1080, h: 1920, label: 'ストーリーズ 9:16', hint: 'Instagram ストーリーズ', aspect: 'aspect-[9/16]' },
}

export const sizeOf = (edit: Pick<TemplateEdit, 'size'> | null | undefined) => TEMPLATE_SIZES[edit?.size ?? 'square']
