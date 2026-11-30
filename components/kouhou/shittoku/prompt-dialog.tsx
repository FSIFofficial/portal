'use client'

// 回ごとの告知文の作り方：追加の指示、ひな形をこの回だけ書き換える・外す、この回だけの投稿を足す。Claude への依頼文をコピー

import { useState } from 'react'
import { ClipboardCopy, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Button } from '@/components/kouhou/ui/button'
import { Dialog, Field, Textarea } from '@/components/kouhou/kit/primitives'
import { toast, toastResult } from '@/components/kouhou/kit/toast'
import { runAction, useAppState } from '@/lib/kouhou/store/store'
import { setShittokuPrompt } from '@/lib/kouhou/domain/shittoku'
import { claudePromptFromTemplates, emptyPrompt, fillTemplate, templatesOf } from '@/lib/kouhou/domain/shittoku-templates'
import type { CalendarEvent, ShittokuPrompt, ShittokuTemplate } from '@/lib/kouhou/domain/types'
import { PlaceholderHelp, TemplateFields } from './templates-dialog'

export function PromptDialog({ ev, canEdit, onClose }: { ev: CalendarEvent; canEdit: boolean; onClose: () => void }) {
  const s = useAppState()
  const [p, setP] = useState<ShittokuPrompt>(() => structuredClone(ev.shittoku!.prompt ?? emptyPrompt()))
  const base = templatesOf(s)
  const draftEv: CalendarEvent = { ...ev, shittoku: { ...ev.shittoku!, prompt: p } }
  const copy = () =>
    navigator.clipboard.writeText(claudePromptFromTemplates(s, draftEv)).then(
      () => toast('Claude への依頼文をコピーしました。Claude に貼り付けてください', true),
      () => toast('コピーできませんでした', false),
    )
  const save = async (thenCopy: boolean) => {
    const r = await toastResult(runAction(setShittokuPrompt, ev.id, p))
    if (!r.ok) return
    if (thenCopy) await copy()
    onClose()
  }
  const setExtra = (i: number, patch: Partial<ShittokuTemplate>) => setP((x) => ({ ...x, extras: x.extras.map((t, j) => (j === i ? { ...t, ...patch } : t)) }))

  return (
    <Dialog
      open
      onClose={onClose}
      title="告知文の作り方（この回）"
      description="ひな形（毎回そろえる定型文）に、この回だけの指示や書き換えを足して、Claude への依頼文を作ります。"
      size="xl"
      footer={
        canEdit ? (
          <>
            <Button variant="outline" onClick={onClose}>
              キャンセル
            </Button>
            <Button variant="outline" onClick={() => save(false)}>
              保存
            </Button>
            <Button className="gap-1" onClick={() => save(true)}>
              <ClipboardCopy className="size-4" aria-hidden />
              保存して依頼文をコピー
            </Button>
          </>
        ) : (
          <Button className="gap-1" onClick={copy}>
            <ClipboardCopy className="size-4" aria-hidden />
            依頼文をコピー
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="この回の追加の指示" htmlFor="pr-notes" hint="例：7月の#014以来、約4か月ぶりの再開であることを入れる／自民党の提言案（11月24日）を元に書く">
          <Textarea id="pr-notes" rows={4} value={p.notes} disabled={!canEdit} onChange={(e) => setP((x) => ({ ...x, notes: e.target.value }))} />
        </Field>
        <PlaceholderHelp />

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">作る投稿（ひな形）</h3>
          <ol className="flex flex-col gap-2">
            {base.map((t) => {
              const excluded = p.excluded.includes(t.id)
              const over = p.overrides[t.id]
              return (
                <li key={t.id} className="flex flex-col gap-2 rounded-md border p-3" aria-label={`${t.platform}｜${t.kind}`}>
                  <span className="flex flex-wrap items-center gap-2 text-sm">
                    <label className="flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={!excluded}
                        disabled={!canEdit}
                        onChange={(e) => setP((x) => ({ ...x, excluded: e.target.checked ? x.excluded.filter((id) => id !== t.id) : [...x.excluded, t.id] }))}
                      />
                      {t.platform}｜{t.kind}
                    </label>
                    <span className="text-xs text-muted-foreground">{t.timing}</span>
                    {over !== undefined && <span className="rounded bg-info-soft px-1.5 text-xs">この回だけ書き換え中</span>}
                    {canEdit && !excluded && (
                      <span className="ml-auto">
                        {over === undefined ? (
                          <button type="button" className="text-xs text-primary underline underline-offset-2" onClick={() => setP((x) => ({ ...x, overrides: { ...x.overrides, [t.id]: t.body } }))}>
                            この回だけ書き換える
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2"
                            onClick={() =>
                              setP((x) => {
                                const o = { ...x.overrides }
                                delete o[t.id]
                                return { ...x, overrides: o }
                              })
                            }
                          >
                            <RotateCcw className="size-3" aria-hidden />
                            ひな形に戻す
                          </button>
                        )}
                      </span>
                    )}
                  </span>
                  {!excluded &&
                    (over !== undefined && canEdit ? (
                      <Textarea
                        aria-label={`${t.platform}｜${t.kind}（この回）`}
                        rows={Math.min(14, Math.max(3, over.split('\n').length + 1))}
                        value={over}
                        onChange={(e) => setP((x) => ({ ...x, overrides: { ...x.overrides, [t.id]: e.target.value } }))}
                        className="font-mono text-xs"
                      />
                    ) : (
                      <p className="line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground">{fillTemplate(over ?? t.body, s, draftEv)}</p>
                    ))}
                </li>
              )
            })}
          </ol>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">この回だけ足す投稿</h3>
          {p.extras.map((t, i) => (
            <div key={t.id} className="flex flex-col gap-2 rounded-md border border-primary/40 p-3" aria-label={`足す投稿 ${i + 1}`}>
              <TemplateFields t={t} idPrefix={`ex-${i}`} onChange={(patch) => setExtra(i, patch)} />
              {canEdit && (
                <Button size="sm" variant="ghost" className="w-fit gap-1 text-danger" onClick={() => setP((x) => ({ ...x, extras: x.extras.filter((_, j) => j !== i) }))}>
                  <Trash2 className="size-3.5" aria-hidden />
                  この投稿を消す
                </Button>
              )}
            </div>
          ))}
          {canEdit && (
            <Button
              variant="outline"
              size="sm"
              className="w-fit gap-1"
              onClick={() => setP((x) => ({ ...x, extras: [...x.extras, { id: `extra-${Date.now().toString(36)}`, platform: 'X', kind: '', timing: '作成時', image: 'なし', body: '' }] }))}
            >
              <Plus className="size-4" aria-hidden />
              投稿を足す
            </Button>
          )}
        </section>
      </div>
    </Dialog>
  )
}
