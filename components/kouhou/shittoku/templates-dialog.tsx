'use client'

// 管理者：告知文のひな形（文章の決まりごと＋投稿ごとのひな形）。毎回の告知文のトーン・定型文をそろえる

import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronRight, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Button } from '@/components/kouhou/ui/button'
import { Dialog, Field, Input, Select, Textarea } from '@/components/kouhou/kit/primitives'
import { useAppState } from '@/lib/kouhou/store/store'
import { useAdminEdit } from '@/components/kouhou/admin/use-admin'
import { shittokuSettings, templateIssue } from '@/lib/kouhou/domain/shittoku'
import { DEFAULT_STYLE, DEFAULT_TEMPLATES, PLACEHOLDERS, styleOf, templatesOf } from '@/lib/kouhou/domain/shittoku-templates'
import type { ShittokuTemplate } from '@/lib/kouhou/domain/types'

export const PLATFORM_OPTIONS = ['Discord', 'X', 'Instagram', 'Peatix', 'CBED', 'note', 'UNION']

export function PlaceholderHelp() {
  return (
    <details className="rounded-md border px-3 py-2 text-xs">
      <summary className="cursor-pointer font-medium">差し込みと［…］の書き方</summary>
      <ul className="mt-2 grid gap-1 sm:grid-cols-2">
        {PLACEHOLDERS.map((p) => (
          <li key={p.key}>
            <code className="rounded bg-muted px-1">{p.key}</code> → {p.label}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-muted-foreground">［ ］で囲んだ部分は、回ごとに Claude（または人）が書く部分です。［ ］の中に何を書くかの指示を入れます。それ以外の文は毎回そのまま使われます。</p>
    </details>
  )
}

/** 1投稿ぶんのひな形の入力欄 */
export function TemplateFields({ t, onChange, idPrefix }: { t: ShittokuTemplate; onChange: (p: Partial<ShittokuTemplate>) => void; idPrefix: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2 sm:grid-cols-4">
        <Field label="投稿先" htmlFor={`${idPrefix}-pf`}>
          <Input id={`${idPrefix}-pf`} list="tpl-platforms" value={t.platform} onChange={(e) => onChange({ platform: e.target.value })} />
        </Field>
        <Field label="種類" htmlFor={`${idPrefix}-kind`} className="sm:col-span-2">
          <Input id={`${idPrefix}-kind`} value={t.kind} onChange={(e) => onChange({ kind: e.target.value })} placeholder="例：本告知／前日リマインド／イベント詳細" />
        </Field>
        <Field label="投稿タイミング" htmlFor={`${idPrefix}-tm`}>
          <Select id={`${idPrefix}-tm`} value={t.timing} onChange={(e) => onChange({ timing: e.target.value as ShittokuTemplate['timing'] })}>
            {['作成時', '前日', '当日'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="画像のファイル名" htmlFor={`${idPrefix}-img`} hint="なしは「なし」">
          <Input id={`${idPrefix}-img`} value={t.image} onChange={(e) => onChange({ image: e.target.value })} />
        </Field>
        {t.settings !== undefined && (
          <Field label="Discord のイベントの設定" htmlFor={`${idPrefix}-set`}>
            <Input id={`${idPrefix}-set`} value={t.settings} onChange={(e) => onChange({ settings: e.target.value })} />
          </Field>
        )}
      </div>
      <Field label="本文" htmlFor={`${idPrefix}-body`}>
        <Textarea id={`${idPrefix}-body`} rows={Math.min(16, Math.max(3, t.body.split('\n').length + 1))} value={t.body} onChange={(e) => onChange({ body: e.target.value })} className="font-mono text-xs leading-relaxed" />
      </Field>
      <datalist id="tpl-platforms">
        {PLATFORM_OPTIONS.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
    </div>
  )
}

export function TemplatesDialog({ onClose }: { onClose: () => void }) {
  const s = useAppState()
  const edit = useAdminEdit()
  const [style, setStyle] = useState(styleOf(s))
  const [list, setList] = useState<ShittokuTemplate[]>(() => structuredClone(templatesOf(s)))
  const patch = (i: number, p: Partial<ShittokuTemplate>) => setList((l) => l.map((t, j) => (j === i ? { ...t, ...p } : t)))
  const move = (i: number, d: -1 | 1) =>
    setList((l) => {
      const j = i + d
      if (j < 0 || j >= l.length) return l
      const n = [...l]
      ;[n[i], n[j]] = [n[j], n[i]]
      return n
    })
  const save = async () => {
    const ok = await edit('告知文のひな形を保存しました', (d) => {
      const err = templateIssue(list)
      if (err) return err
      d.settings.shittoku = { ...shittokuSettings(d), style, templates: list }
    })
    if (ok) onClose()
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="告知文のひな形"
      description="毎回の告知文のトーン・定型文をそろえるための決まりごとです（#015 の告知文一式をもとにしています）。Claude への依頼文と「ひな形から作る」に使われます。"
      size="xl"
      footer={
        <>
          <Button
            variant="ghost"
            className="mr-auto gap-1"
            onClick={() => {
              if (!window.confirm('文章の決まりごととひな形を、#015 をもとにした最初の形に戻しますか？（保存するまで反映されません）')) return
              setStyle(DEFAULT_STYLE)
              setList(structuredClone(DEFAULT_TEMPLATES))
            }}
          >
            <RotateCcw className="size-4" aria-hidden />
            #015 の形に戻す
          </Button>
          <Button variant="outline" onClick={onClose}>
            キャンセル
          </Button>
          <Button onClick={save}>保存</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="文章の決まりごと（トーン）" htmlFor="tpl-style" hint="Claude への依頼文にそのまま入ります">
          <Textarea id="tpl-style" rows={8} value={style} onChange={(e) => setStyle(e.target.value)} className="text-sm" />
        </Field>
        <PlaceholderHelp />
        <ol className="flex flex-col gap-2" aria-label="ひな形の一覧">
          {list.map((t, i) => (
            <li key={t.id}>
              <details className="group rounded-md border">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
                  <span className="font-mono text-xs text-muted-foreground">{String(i + 1).padStart(2, '0')}</span>
                  <span className="font-medium">
                    {t.platform}｜{t.kind}
                  </span>
                  <span className="text-xs text-muted-foreground">{t.timing}</span>
                  <span className="ml-auto flex gap-1" onClick={(e) => e.preventDefault()}>
                    <Button size="sm" variant="ghost" aria-label="上へ" disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp className="size-3.5" aria-hidden />
                    </Button>
                    <Button size="sm" variant="ghost" aria-label="下へ" disabled={i === list.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown className="size-3.5" aria-hidden />
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`${t.platform}｜${t.kind}を消す`} onClick={() => setList((l) => l.filter((_, j) => j !== i))}>
                      <Trash2 className="size-3.5" aria-hidden />
                    </Button>
                  </span>
                </summary>
                <div className="border-t p-3">
                  <TemplateFields t={t} idPrefix={`tpl-${i}`} onChange={(p) => patch(i, p)} />
                </div>
              </details>
            </li>
          ))}
        </ol>
        <Button
          variant="outline"
          className="w-fit gap-1"
          onClick={() => setList((l) => [...l, { id: `t-${Date.now().toString(36)}`, platform: 'X', kind: '', timing: '作成時', image: 'なし', body: '' }])}
        >
          <Plus className="size-4" aria-hidden />
          ひな形を足す
        </Button>
      </div>
    </Dialog>
  )
}
