/**
 * 宇宙知っトク：回（イベント）ごとの告知の管理。
 * - 告知の「枠」（Discord のイベント・本告知・前日・当日、X、Instagram、Peatix など）ごとに、作った投稿の状態か手動のチェックで進み具合を出す
 * - Claude が書いた告知文一式（.md）を読み込み、Discord のイベントの登録と各投稿の原稿をまとめて作る
 * - 進捗確認のスプレッドシートへ書き戻す行を作る（GAS が書く）。最初にシートの行から回を取り込む
 */
import type { AppState, CalendarEvent, IgFormat, JstDateTime, Platform, Post, ShittokuInfo, ShittokuSettings } from './types'
import type { Result } from './actions'
import { createPosts, newId } from './actions'
import { canEditEvent, saveEvent, type EventInput } from './events'
import { addDays, dateOf, isBefore, isValidDateTime, toMinutes, fromMinutes } from './time'

/* ---------- 枠 ---------- */

export type SlotKind = 'event' | 'post' | 'manual'
export type SlotTiming = 'main' | 'eve' | 'day'

export interface SlotDef {
  key: string
  group: string
  label: string
  kind: SlotKind
  platform?: Platform
  timing?: SlotTiming
  igFormat?: IgFormat
}

export const SLOTS: SlotDef[] = [
  { key: 'dc-event', group: 'Discord', label: 'イベント登録', kind: 'event', platform: 'discord' },
  { key: 'dc-main', group: 'Discord', label: '本告知', kind: 'post', platform: 'discord', timing: 'main' },
  { key: 'dc-eve', group: 'Discord', label: '前日', kind: 'post', platform: 'discord', timing: 'eve' },
  { key: 'dc-day', group: 'Discord', label: '当日', kind: 'post', platform: 'discord', timing: 'day' },
  { key: 'x-main', group: 'X', label: '本告知', kind: 'post', platform: 'x', timing: 'main' },
  { key: 'x-eve', group: 'X', label: '前日', kind: 'post', platform: 'x', timing: 'eve' },
  { key: 'x-day', group: 'X', label: '当日', kind: 'post', platform: 'x', timing: 'day' },
  { key: 'ig-feed', group: 'Instagram', label: 'フィード', kind: 'post', platform: 'instagram', timing: 'main', igFormat: 'feed' },
  { key: 'ig-story', group: 'Instagram', label: 'ストーリーズ', kind: 'post', platform: 'instagram', timing: 'main', igFormat: 'story' },
  { key: 'ig-eve', group: 'Instagram', label: '前日', kind: 'post', platform: 'instagram', timing: 'eve', igFormat: 'story' },
  { key: 'ig-day', group: 'Instagram', label: '当日', kind: 'post', platform: 'instagram', timing: 'day', igFormat: 'story' },
  { key: 'peatix', group: '手動', label: 'Peatix', kind: 'manual' },
  { key: 'note', group: '手動', label: 'note', kind: 'manual' },
  { key: 'union', group: '手動', label: 'UNION', kind: 'manual' },
  { key: 'cbed', group: '手動', label: 'CBED', kind: 'manual' },
  { key: 'cb-slider', group: '手動', label: 'CB TOPスライダ', kind: 'manual' },
  { key: 'cb-monthly', group: '手動', label: 'CB 1か月予定', kind: 'manual' },
]

export const slotOf = (key: string) => SLOTS.find((x) => x.key === key)

export const DEFAULT_SHITTOKU: ShittokuSettings = {
  brandId: 'b-cb',
  discordChannelId: null,
  typeId: null,
  eveTime: '20:00',
  dayTime: '12:00',
  startTime: '20:00',
  endTime: '21:00',
  links: {},
}

export const shittokuSettings = (s: AppState): ShittokuSettings => ({ ...DEFAULT_SHITTOKU, ...(s.settings.shittoku ?? {}), links: { ...(s.settings.shittoku?.links ?? {}) } })

export const shittokuName = (n: number) => `Cosmo Baseで宇宙知っトク#${String(n).padStart(3, '0')}`

export const episodes = (s: AppState) => s.events.filter((e) => e.shittoku && !e.deleted).sort((a, b) => a.shittoku!.number - b.shittoku!.number)

export const emptyInfo = (number: number): ShittokuInfo => ({ number, theme: '', format: '', manual: {}, texts: {}, attendees: null, satisfaction: [0, 0, 0, 0, 0] })

/* ---------- 枠の状態 ---------- */

export type SlotState = 'none' | 'draft' | 'review' | 'scheduled' | 'published' | 'failed' | 'done'

export const SLOT_STATE_LABEL: Record<SlotState, string> = {
  none: '未着手',
  draft: '原稿',
  review: '承認待ち',
  scheduled: '予約済み',
  published: '公開済み',
  failed: '失敗',
  done: '済み',
}

const RANK: SlotState[] = ['none', 'draft', 'review', 'failed', 'scheduled', 'published', 'done']

export const slotPosts = (s: AppState, ev: CalendarEvent, key: string): Post[] => s.posts.filter((p) => p.eventId === ev.id && p.slotKey === key && p.status !== 'cancelled')

/** 開催日・名称・テーマ・形式がそろっているか（進捗シートに載せる内容） */
export const episodeComplete = (ev: CalendarEvent) => !!(ev.shittoku && ev.at && ev.shittoku.theme.trim() && ev.shittoku.format.trim())

export function slotState(s: AppState, ev: CalendarEvent, key: string): SlotState {
  const info = ev.shittoku
  if (info?.manual[key]?.done) return 'done'
  // CB 1か月予定：メンバーサイトは進捗シートの開催日・名称・テーマ・形式から作られるので、シートに書き込めたら済み（デモはそろっていれば済み）
  if (key === 'cb-monthly') return episodeComplete(ev) && (!s.live || info?.sheetSynced) ? 'done' : 'none'
  const def = slotOf(key)
  if (def?.kind === 'event') {
    const d = ev.discord
    if (!d) return 'none'
    if (d.sync?.state === 'error') return 'failed'
    if (d.sync?.action === 'upsert' && !d.externalId) return 'scheduled'
    return d.externalId ? 'published' : 'none'
  }
  let best: SlotState = 'none'
  for (const p of slotPosts(s, ev, key)) {
    const st: SlotState =
      p.status === 'published' ? 'published' : p.status === 'failed' ? 'failed' : p.queued || p.status === 'scheduled' ? 'scheduled' : p.content.state === 'pending' ? 'review' : 'draft'
    if (RANK.indexOf(st) > RANK.indexOf(best)) best = st
  }
  return best
}

/** 進捗シートで「済み」（TRUE）にするか */
export const slotDone = (s: AppState, ev: CalendarEvent, key: string) => ['published', 'done'].includes(slotState(s, ev, key))

/* ---------- 回の作成・編集 ---------- */

export interface EpisodeInput {
  id?: string
  number: number
  /** YYYY-MM-DD */
  date: string
  startTime: string
  endTime: string
  theme: string
  format: string
  location: string
}

export function saveEpisode(s: AppState, input: EpisodeInput): Result {
  const cfg = shittokuSettings(s)
  if (!Number.isInteger(input.number) || input.number < 1) return { ok: false, message: '回の番号を入力してください' }
  if (episodes(s).some((e) => e.shittoku!.number === input.number && e.id !== input.id)) return { ok: false, message: `#${String(input.number).padStart(3, '0')} はすでにあります` }
  if (!input.theme.trim()) return { ok: false, message: 'テーマを入力してください' }
  const at = `${input.date}T${input.startTime}`
  const endAt = input.endTime ? `${input.date}T${input.endTime}` : null
  if (!isValidDateTime(at)) return { ok: false, message: '開催日と開始時刻を入力してください' }
  const existing = input.id ? s.events.find((e) => e.id === input.id && e.shittoku) : undefined
  if (input.id && !existing) return { ok: false, message: '回が見つかりません' }
  const ev: EventInput = {
    id: existing?.id,
    title: existing && existing.title !== defaultTitle(existing.shittoku!.number, existing.shittoku!.theme) ? existing.title : defaultTitle(input.number, input.theme),
    brandId: existing?.brandId ?? cfg.brandId,
    at,
    endAt,
    description: existing?.description ?? '',
    location: input.location.trim(),
    discord: existing?.discord ? { serverId: existing.discord.serverId, place: existing.discord.place, channelId: existing.discord.channelId, imageAssetId: existing.discord.imageAssetId } : null,
  }
  // 過去の回（シートから取り込んだもの）は Discord の条件を見ないよう、Discord の登録が無いときだけ保存する
  const r = saveEvent(s, ev)
  if (!r.ok) return r
  const saved = s.events.find((e) => e.id === r.id)!
  saved.shittoku = { ...(existing?.shittoku ?? emptyInfo(input.number)), number: input.number, theme: input.theme.trim(), format: input.format.trim() }
  return { ok: true, message: existing ? '回を保存しました' : `${shittokuName(input.number)} を追加しました`, id: saved.id }
}

const defaultTitle = (n: number, theme: string) => `宇宙知っトク #${String(n).padStart(3, '0')}「${theme}」`

function editable(s: AppState, id: string): { ev: CalendarEvent; info: ShittokuInfo } | string {
  const ev = s.events.find((e) => e.id === id && e.shittoku && !e.deleted)
  if (!ev) return '回が見つかりません'
  if (!canEditEvent(s, s.currentUserId, ev.brandId)) return 'この回を編集する権限がありません'
  return { ev, info: ev.shittoku! }
}

/** 手動の枠（Peatix など）を済みにする／外す。広報管理の外で出した投稿も、ここで済みにできる */
export function setShittokuManual(s: AppState, id: string, key: string, done: boolean, url = ''): Result {
  const e = editable(s, id)
  if (typeof e === 'string') return { ok: false, message: e }
  if (!slotOf(key)) return { ok: false, message: '告知の枠が見つかりません' }
  if (url && !/^https?:\/\//.test(url.trim())) return { ok: false, message: 'URL は http から始めてください' }
  if (done) e.info.manual[key] = { done: true, ...(url.trim() ? { url: url.trim() } : {}), at: s.now, by: s.currentUserId ?? '' }
  else delete e.info.manual[key]
  return { ok: true, message: done ? `${slotOf(key)!.group === '手動' ? '' : slotOf(key)!.group + ' '}${slotOf(key)!.label}を済みにしました` : '済みを外しました' }
}

/** 手動の枠に貼る文章（コピー用）を直す。空の文章は消す */
export function setShittokuTexts(s: AppState, id: string, key: string, texts: { label: string; text: string }[]): Result {
  const e = editable(s, id)
  if (typeof e === 'string') return { ok: false, message: e }
  if (!slotOf(key)) return { ok: false, message: '告知の枠が見つかりません' }
  const list = texts.map((t) => ({ label: t.label.trim() || '文章', text: t.text.replace(/\s+$/, '') })).filter((t) => t.text.trim())
  if (list.length) e.info.texts[key] = list
  else delete e.info.texts[key]
  return { ok: true, message: '文章を保存しました' }
}

export function saveShittokuResult(s: AppState, id: string, attendees: number | null, satisfaction: [number, number, number, number, number]): Result {
  const e = editable(s, id)
  if (typeof e === 'string') return { ok: false, message: e }
  if (attendees !== null && (!Number.isInteger(attendees) || attendees < 0)) return { ok: false, message: '参加者数は0以上の整数です' }
  if (satisfaction.length !== 5 || satisfaction.some((n) => !Number.isInteger(n) || n < 0)) return { ok: false, message: '満足度の人数は0以上の整数です' }
  e.info.attendees = attendees
  e.info.satisfaction = [...satisfaction] as ShittokuInfo['satisfaction']
  return { ok: true, message: '結果を保存しました' }
}

export function satisfactionAverage(sat: ShittokuInfo['satisfaction']): number | null {
  const n = sat.reduce((a, b) => a + b, 0)
  if (!n) return null
  return sat.reduce((sum, c, i) => sum + c * (5 - i), 0) / n
}

/* ---------- 告知文（.md）の読み込み ---------- */

export interface ParsedItem {
  postId: string
  platform: string
  kind: string
  timing: string
  image: string
  link: string
  settings: string
  body: string
}

export interface ParsedDoc {
  title: string
  items: ParsedItem[]
}

const FIELD: Record<string, keyof ParsedItem> = { 投稿先: 'platform', 種類: 'kind', 投稿タイミング: 'timing', 画像: 'image', リンク: 'link', 設定: 'settings' }

/**
 * 告知文一式を読む。1投稿は「## [POST 01] …」の見出しから次の見出しまで。
 * 項目は「- 投稿先: Discord」の形（全角コロンも可）、本文は「-----本文ここから-----」〜「-----本文ここまで-----」の間
 */
export function parseAnnouncementMd(text: string): ParsedDoc {
  const src = text.replace(/\r\n?/g, '\n')
  const title = (src.match(/^#\s+(.+)$/m)?.[1] ?? '').trim()
  const parts = src.split(/^##\s*\[?POST\s*([0-9A-Za-z_-]+)\]?.*$/m)
  const items: ParsedItem[] = []
  for (let i = 1; i < parts.length; i += 2) {
    const id = parts[i]
    const chunk = parts[i + 1] ?? ''
    const item: ParsedItem = { postId: id, platform: '', kind: '', timing: '', image: '', link: '', settings: '', body: '' }
    const bodyMatch = chunk.match(/-{3,}\s*本文ここから\s*-{3,}\n?([\s\S]*?)\n?-{3,}\s*本文ここまで\s*-{3,}/)
    item.body = bodyMatch ? bodyMatch[1].replace(/^\n+|\s+$/g, '') : ''
    const head = bodyMatch ? chunk.slice(0, bodyMatch.index) : chunk
    for (const line of head.split('\n')) {
      const m = line.match(/^\s*[-*・]?\s*([^:：|]+?)\s*[:：|]\s*(.*?)\s*\|?\s*$/)
      if (!m) continue
      const key = FIELD[m[1].replace(/\*/g, '').trim()]
      if (key) item[key] = m[2].trim()
    }
    items.push(item)
  }
  return { title, items }
}

export type Target =
  | { to: 'slot'; slotKey: string }
  | { to: 'eventName' }
  | { to: 'eventDesc' }
  | { to: 'text'; slotKey: string; label: string }
  | { to: 'unknown' }

/** 投稿先・種類から、どの枠に入るかを決める */
export function classify(item: ParsedItem): Target {
  const p = item.platform.toLowerCase()
  const k = item.kind
  const when: SlotTiming = /前日/.test(k + item.timing) && !/本告知/.test(k) ? 'eve' : /当日/.test(k + item.timing) && !/本告知/.test(k) ? 'day' : 'main'
  if (/discord/.test(p)) {
    if (/イベント/.test(k) && /予定/.test(k)) return /名/.test(k) && !/説明/.test(k) ? { to: 'eventName' } : { to: 'eventDesc' }
    return { to: 'slot', slotKey: `dc-${when}` }
  }
  if (p === 'x' || /twitter/.test(p)) return { to: 'slot', slotKey: `x-${when}` }
  if (/instagram|インスタ/.test(p)) {
    if (when !== 'main') return { to: 'slot', slotKey: `ig-${when}` }
    return { to: 'slot', slotKey: /ストーリー/.test(k) ? 'ig-story' : 'ig-feed' }
  }
  const manual = /peatix/.test(p) ? 'peatix' : /note/.test(p) ? 'note' : /union/.test(p) ? 'union' : /cbed/.test(p) ? 'cbed' : null
  if (manual) return { to: 'text', slotKey: manual, label: k || item.platform }
  return { to: 'unknown' }
}

/** 投稿タイミングを日時にする。作成時（今すぐ）は null（作成した時刻の少し後にする） */
export function resolveTiming(s: AppState, ev: CalendarEvent, timing: string, slotTiming: SlotTiming | undefined): JstDateTime | null {
  const cfg = shittokuSettings(s)
  const t = timing.replace(/\s+/g, ' ')
  const explicit = t.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[^\d]+(\d{1,2}):(\d{2}))?/)
  const evDate = dateOf(ev.at)
  if (explicit) {
    const date = `${explicit[1]}-${explicit[2].padStart(2, '0')}-${explicit[3].padStart(2, '0')}`
    const time = explicit[4] ? `${explicit[4].padStart(2, '0')}:${explicit[5]}` : date === evDate ? cfg.dayTime : cfg.eveTime
    return `${date}T${time}`
  }
  if (/前日/.test(t) || (!/今すぐ|作成時/.test(t) && slotTiming === 'eve')) return `${addDays(evDate, -1)}T${cfg.eveTime}`
  if (/当日/.test(t) || (!/今すぐ|作成時/.test(t) && slotTiming === 'day')) return `${evDate}T${cfg.dayTime}`
  return null
}

/** 作成時（今すぐ）の予定日時：15分後を5分単位に切り上げ */
export const soonAfter = (now: JstDateTime) => fromMinutes(Math.ceil((toMinutes(now) + 15) / 5) * 5)

/** 設定（開始・終了・場所）を読む。例：開始：2026/12/02 20:00　終了：2026/12/02 21:00　場所：ボイスチャンネル */
export function parseEventSettings(settings: string): { at: JstDateTime | null; endAt: JstDateTime | null; place: string } {
  const dt = (label: string) => {
    const m = settings.match(new RegExp(`${label}\\s*[:：]?\\s*(\\d{4})[/-](\\d{1,2})[/-](\\d{1,2})\\s+(\\d{1,2}):(\\d{2})`))
    return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}T${m[4].padStart(2, '0')}:${m[5]}` : null
  }
  const place = settings.match(/場所\s*[:：]?\s*([^\s　/／]+)/)?.[1] ?? ''
  return { at: dt('開始'), endAt: dt('終了'), place }
}

export interface ImportItem {
  slotKey: string
  accountId: string
  channelId: string | null
  body: string
  assetIds: string[]
  /** null は作成時（今すぐ） */
  scheduledAt: JstDateTime | null
}

export interface ImportInput {
  eventId: string
  typeId: string
  items: ImportItem[]
  /** Discord のイベント（POST の「予定されているイベント」） */
  event?: { title?: string; description?: string; register: boolean; serverId?: string; place?: 'channel' | 'external'; channelId?: string | null; imageAssetId?: string | null } | null
  /** 手動の枠に貼る文章 */
  texts?: Record<string, { label: string; text: string }[]>
}

/** 読み込んだ告知文から、イベントの登録と投稿の原稿をまとめて作る。1つでも作れなければ何も作らない */
export function importAnnouncements(s: AppState, input: ImportInput): Result {
  const e = editable(s, input.eventId)
  if (typeof e === 'string') return { ok: false, message: e }
  if (!input.items.length && !input.event && !input.texts) return { ok: false, message: '作るものがありません' }
  if (!s.postTypes.some((t) => t.id === input.typeId)) return { ok: false, message: '投稿の種類を選んでください' }
  const trial: AppState = structuredClone(s)
  const ev = trial.events.find((x) => x.id === input.eventId)!
  const info = ev.shittoku!
  const ids: string[] = []
  for (const it of input.items) {
    const def = slotOf(it.slotKey)
    if (!def || def.kind !== 'post') return { ok: false, message: `告知の枠が正しくありません（${it.slotKey}）` }
    const at = it.scheduledAt ?? soonAfter(trial.now)
    if (!isBefore(trial.now, at)) return { ok: false, message: `${def.group} ${def.label}：予定日時が過ぎています（${at.replace('T', ' ')}）` }
    const r = createPosts(
      trial,
      { title: `${ev.title}｜${def.group} ${def.label}`, typeId: input.typeId, importantManual: false, planId: null, assigneeId: trial.currentUserId ?? '', designatedApproverId: null, draftDue: null, approvalDue: null, scheduledAt: at },
      [{ accountId: it.accountId, channelId: it.channelId, body: it.body, assetIds: it.assetIds, ...(def.igFormat === 'story' ? { igFormat: 'story' as const } : {}) }],
    )
    if (!r.ok) return { ok: false, message: `${def.group} ${def.label}：${r.message}` }
    for (const id of r.ids ?? []) {
      const p = trial.posts.find((x) => x.id === id)!
      p.eventId = ev.id
      p.slotKey = def.key
      ids.push(id)
    }
  }
  if (input.event) {
    const x = input.event
    const prev = ev.discord
    const r = saveEvent(trial, {
      id: ev.id,
      title: x.title?.trim() || ev.title,
      brandId: ev.brandId,
      at: ev.at,
      endAt: ev.endAt ?? null,
      description: x.description ?? ev.description ?? '',
      location: ev.location ?? '',
      discord: x.register
        ? { serverId: x.serverId ?? prev?.serverId ?? '', place: x.place ?? prev?.place ?? 'channel', channelId: x.channelId ?? prev?.channelId ?? null, imageAssetId: x.imageAssetId ?? prev?.imageAssetId ?? null }
        : prev
          ? { serverId: prev.serverId, place: prev.place, channelId: prev.channelId, imageAssetId: prev.imageAssetId }
          : null,
    })
    if (!r.ok) return { ok: false, message: `Discord のイベント：${r.message}` }
    trial.events.find((y) => y.id === ev.id)!.shittoku = info
  }
  if (input.texts) for (const [k, v] of Object.entries(input.texts)) if (v.length) info.texts[k] = v
  for (const k of Object.keys(trial) as (keyof AppState)[]) (s as unknown as Record<string, unknown>)[k] = trial[k]
  return { ok: true, message: `告知をまとめて準備しました（投稿 ${ids.length}件${input.event?.register ? '・Discord のイベント' : ''}）`, ids }
}

/* ---------- Claude への依頼文 ---------- */

export function claudePrompt(s: AppState, ev: CalendarEvent): string {
  const cfg = shittokuSettings(s)
  const info = ev.shittoku!
  const date = dateOf(ev.at)
  const links = Object.entries(cfg.links)
    .filter(([, v]) => v)
    .map(([k, v]) => `- ${k}：${v}`)
    .join('\n')
  return `Cosmo Base の「宇宙知っトク」の告知文一式を作ってください。

# 回の情報
- 名称：${shittokuName(info.number)}
- テーマ：${info.theme}
- 形式：${info.format || '（未定）'}
- 日時：${date.replace(/-/g, '/')} ${ev.at.slice(11)}〜${ev.endAt ? ev.endAt.slice(11) : ''}
- 会場：${ev.location || 'Cosmo Base の Discord ボイスチャンネル（VC）'}
${links ? `\n# 参加リンク（媒体ごと）\n${links}\n` : ''}
# 作る投稿
1. Discord｜予定されているイベント（イベント名）…100文字まで
2. Discord｜予定されているイベント（説明）…1000文字まで
3. Discord｜チャンネル告知（本告知）
4. Discord｜チャンネル告知（前日リマインド）
5. Discord｜チャンネル告知（当日リマインド）
6〜9. Peatix｜イベント名／イベント詳細／会場・配信設定（配信プラットフォームURL）／会場・配信設定（参加方法）
10. X｜本告知（280文字以内の目安）
11. X｜前日リマインド
12. X｜当日リマインド
13. Instagram｜フィード投稿（キャプション。2200文字・ハッシュタグ30個まで）
14. Instagram｜ストーリーズ（本文なし。画像に入れる文字の案を本文に）
15. CBED｜イベント詳細（Peatix のイベント詳細と同じ構成で、参加リンク・コミュニティーの紹介は入れない）
    - 1行目【Cosmo Baseで宇宙知っトク #番号】、2行目にサブタイトル、空行のあと導入の段落
    - 🌠 「Cosmo Baseで宇宙知っトク」とは？／💡 こんな方におすすめ！／📅 開催概要（テーマ・日時・開催場所・注意事項）／🔗 参加方法（「時間になったらVCに入るだけでOKです！」まで）

# 出力の形式（この形をそのまま守ってください。Markdown のファイルとして出力）
\`\`\`
# ${shittokuName(info.number)}「${info.theme}」 告知文一式

## [POST 01] Discord｜予定されているイベント（イベント名）
- 投稿先: Discord
- 種類: 予定されているイベント（イベント名）
- 投稿タイミング: 作成時
- 画像: discord_event_1600x640.png
- リンク: なし
- 設定: 開始 ${date.replace(/-/g, '/')} ${ev.at.slice(11)}　終了 ${date.replace(/-/g, '/')} ${ev.endAt ? ev.endAt.slice(11) : ''}　場所 ボイスチャンネル

-----本文ここから-----
（本文）
-----本文ここまで-----

## [POST 02] …（以下同じ形で15件）
\`\`\`

- 投稿タイミングは「作成時」「前日」「当日」のどれか（前日・当日は ${addDays(date, -1).replace(/-/g, '/')}（前日）のように日付を付けてもよい）
- 画像はファイル名だけを書く（なしのときは「なし」）。同じ画像を使う投稿は同じファイル名にする
- 本文は「-----本文ここから-----」と「-----本文ここまで-----」の間に、そのまま投稿できる形で書く
`
}

/* ---------- 進捗シート ---------- */

/** シートの G〜V 列（告知）に対応する枠。複数あるときはどれかが済みなら TRUE */
export const SHEET_SLOT_COLUMNS: string[][] = [
  ['dc-event'],
  ['dc-main'],
  ['dc-eve'],
  ['dc-day'],
  ['cb-slider'],
  ['cb-monthly'],
  ['x-main'],
  ['x-eve'],
  ['x-day'],
  ['ig-feed', 'ig-story'],
  ['ig-eve'],
  ['ig-day'],
  ['note'],
  ['union'],
  ['peatix'],
  ['cbed'],
]

/** シートの1行（A〜AB 列）。AC 列（満足度の平均）はシートの式のまま触らない */
export function shittokuSheetRow(s: AppState, ev: CalendarEvent): (string | number | boolean)[] {
  const info = ev.shittoku!
  return [
    info.number,
    dateOf(ev.at),
    shittokuName(info.number),
    info.theme,
    info.format,
    ev.location ?? '',
    ...SHEET_SLOT_COLUMNS.map((keys) => keys.some((k) => slotDone(s, ev, k))),
    info.attendees ?? '',
    ...info.satisfaction,
  ]
}

const truthy = (v: unknown) => v === true || String(v).toUpperCase() === 'TRUE'

/** シートの行（4行目から）を取り込んで、まだ無い回を作る。済みの列は手動の「済み」にする */
export function importShittokuRows(s: AppState, rows: unknown[][]): Result {
  const cfg = shittokuSettings(s)
  let added = 0
  for (const row of rows) {
    const number = Number(row[0])
    const date = String(row[1] ?? '').slice(0, 10)
    if (!Number.isInteger(number) || number < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    if (episodes(s).some((e) => e.shittoku!.number === number)) continue
    const info = emptyInfo(number)
    info.theme = String(row[3] ?? '')
    info.format = String(row[4] ?? '')
    SHEET_SLOT_COLUMNS.forEach((keys, i) => {
      if (truthy(row[6 + i])) info.manual[keys[0]] = { done: true, at: s.now, by: 'sheet' }
    })
    const att = row[22]
    info.attendees = att === '' || att == null || Number.isNaN(Number(att)) ? null : Number(att)
    info.satisfaction = [0, 1, 2, 3, 4].map((i) => Number(row[23 + i]) || 0) as ShittokuInfo['satisfaction']
    s.events.push({
      id: newId(s, 'ev'),
      title: defaultTitle(number, info.theme),
      brandId: cfg.brandId,
      at: `${date}T${cfg.startTime}`,
      endAt: `${date}T${cfg.endTime}`,
      description: '',
      location: String(row[5] ?? ''),
      discord: null,
      shittoku: info,
    })
    added++
  }
  return { ok: true, message: added ? `進捗シートから ${added}回分を取り込みました` : '取り込む回はありませんでした（すでにあります）' }
}

/** 作る投稿のアカウント（ブランドと媒体から最初の1つ） */
export const accountFor = (s: AppState, brandId: string, platform: Platform) => s.accounts.find((a) => a.brandId === brandId && a.platform === platform)
