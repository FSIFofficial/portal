'use client'

import { useState } from 'react'
import { Button } from '@/components/kouhou/ui/button'
import { Dialog, Field, Input, Select } from '@/components/kouhou/kit/primitives'
import { useAppState } from '@/lib/kouhou/store/store'
import { useAdminEdit } from '@/components/kouhou/admin/use-admin'
import { shittokuSettings } from '@/lib/kouhou/domain/shittoku'
import type { ShittokuSettings } from '@/lib/kouhou/domain/types'

const LINKS = ['Discord', 'X', 'Instagram', 'Peatix']

export function ShittokuSettingsDialog({ onClose }: { onClose: () => void }) {
  const s = useAppState()
  const edit = useAdminEdit()
  const [v, setV] = useState<ShittokuSettings>(() => shittokuSettings(s))
  const set = (p: Partial<ShittokuSettings>) => setV((x) => ({ ...x, ...p }))
  const servers = s.servers.filter((x) => x.brandId === v.brandId).map((x) => x.id)
  const channels = s.channels.filter((c) => servers.includes(c.serverId) && (c.kind ?? 'text') === 'text' && c.postable)
  const save = async () => {
    const ok = await edit('知っトクの設定を保存しました', (d) => {
      if (!/^\d{2}:\d{2}$/.test(v.eveTime) || !/^\d{2}:\d{2}$/.test(v.dayTime)) return '時刻を入力してください'
      d.settings.shittoku = v
    })
    if (ok) onClose()
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="知っトクの設定"
      description="告知文の読み込みで作る投稿の決まりです。"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            キャンセル
          </Button>
          <Button onClick={save}>保存</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="ブランド" htmlFor="st-brand">
            <Select id="st-brand" value={v.brandId} onChange={(e) => set({ brandId: e.target.value, discordChannelId: null })}>
              {s.brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Discord の告知チャンネル" htmlFor="st-ch">
            <Select id="st-ch" value={v.discordChannelId ?? ''} onChange={(e) => set({ discordChannelId: e.target.value || null })}>
              <option value="">選んでください</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="投稿の種類" htmlFor="st-type">
            <Select id="st-type" value={v.typeId ?? ''} onChange={(e) => set({ typeId: e.target.value || null })}>
              <option value="">（読み込むときに選ぶ）</option>
              {s.postTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="前日リマインド" htmlFor="st-eve">
              <Input id="st-eve" type="time" value={v.eveTime} onChange={(e) => set({ eveTime: e.target.value })} />
            </Field>
            <Field label="当日リマインド" htmlFor="st-day">
              <Input id="st-day" type="time" value={v.dayTime} onChange={(e) => set({ dayTime: e.target.value })} />
            </Field>
            <Field label="開始（初期値）" htmlFor="st-start">
              <Input id="st-start" type="time" value={v.startTime} onChange={(e) => set({ startTime: e.target.value })} />
            </Field>
            <Field label="終了（初期値）" htmlFor="st-end">
              <Input id="st-end" type="time" value={v.endTime} onChange={(e) => set({ endTime: e.target.value })} />
            </Field>
          </div>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold">参加リンク（Claude への依頼文に入れます）</legend>
          {LINKS.map((k) => (
            <Field key={k} label={k} htmlFor={`st-link-${k}`}>
              <Input id={`st-link-${k}`} value={v.links[k] ?? ''} placeholder="https://" onChange={(e) => set({ links: { ...v.links, [k]: e.target.value.trim() } })} />
            </Field>
          ))}
        </fieldset>
      </div>
    </Dialog>
  )
}
