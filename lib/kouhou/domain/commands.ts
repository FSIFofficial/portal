/**
 * 本番（GAS）とブラウザで共通に使う「コマンド」の一覧と、本番用の補助。
 * - ブラウザは操作をまず手元で試し（入力ミスはその場で返す）、通ればコマンド名と引数を GAS に送る
 * - GAS は保存済みの状態に同じ関数を実行し、その結果を正とする（権限の判定もサーバー側で行われる）
 * scripts/build-kouhou-gas.mjs がこのファイル（と domain/ 以下）を GAS 用の1ファイルにまとめる。
 */
import type { AccountPermission, AppState, AssetKind, JstDateTime, Level, Settings, User } from './types'
import {
  type Result,
  addComment,
  approveCancel,
  approveContent,
  approveSchedule,
  attachAssetToPost,
  completeContent,
  confirmSchedule,
  createPosts,
  emergencyStop,
  generateFromRecurrence,
  movePlan,
  newId,
  proposeCandidates,
  recordManual,
  rejectCancel,
  rejectContent,
  rejectSchedule,
  releaseStop,
  requestCancel,
  runClock,
  savePlan,
  savePost,
  saveRecurrence,
  saveTemplateCopy,
  selectCandidate,
  toggleEditOpen,
  toggleResolved,
  updateAnalyticsSetting,
  retrySiteSync,
  deletePosts,
  replaceAssetInPost,
  duplicateAsStory,
} from './actions'
import { canView, getUser } from './rules'
import { saveEvent, deleteEvent, retryEventSync } from './events'
import { updateAsset, groupAssets, deleteAsset, groupName } from './assets'
import { saveEpisode, setShittokuManual, saveShittokuResult, importAnnouncements, setShittokuTexts, setShittokuPrompt } from './shittoku'
import { createLiveSeed } from '../mock/live-seed'

/* ---------- アップロードした画像 ---------- */

export interface UploadInput {
  name: string
  kind: Extract<AssetKind, 'image' | 'logo' | 'background'>
  brandId: string
  /** グループ（用途） */
  purpose: string
  /** 本番：GAS が Drive に保存したファイルのID */
  fileId?: string
  /** デモ：ブラウザ内に置く縮小した画像（data URL） */
  dataUrl?: string
}

/** Drive に保存した画像を素材として登録する（ファイルの保存自体は GAS の upload が行う） */
export function registerUpload(s: AppState, input: UploadInput): Result {
  const user = getUser(s, s.currentUserId)
  if (!user || user.status !== 'active') return { ok: false, message: '登録できません' }
  if (!input.name.trim()) return { ok: false, message: '素材名を入力してください' }
  if (!s.brands.some((b) => b.id === input.brandId)) return { ok: false, message: 'ブランドを選択してください' }
  const fileId = input.fileId ?? ''
  if (s.live ? !/^[\w-]{10,}$/.test(fileId) : !/^data:image\//.test(input.dataUrl ?? '')) return { ok: false, message: 'ファイルが正しくありません' }
  const id = newId(s, 'as')
  s.assets.push({
    id,
    kind: input.kind,
    name: input.name.trim(),
    brandId: input.brandId,
    purpose: groupName(input.purpose),
    src: s.live ? `drive:${fileId}` : input.dataUrl!,
    text: null,
    edit: null,
    sourceAssetId: null,
    updatedBy: user.id,
    updatedAt: s.now,
    fileId: s.live ? fileId : null,
  })
  return { ok: true, message: `「${input.name.trim()}」を追加しました`, id }
}

/** テンプレートから書き出した画像（PNG）を素材に結び付ける。送信にはこの画像が使われる */
export function setAssetRender(s: AppState, assetId: string, fileId: string): Result {
  const user = getUser(s, s.currentUserId)
  if (!user || user.status !== 'active') return { ok: false, message: '保存できません' }
  const asset = s.assets.find((a) => a.id === assetId)
  if (!asset?.edit) return { ok: false, message: '素材が見つかりません' }
  if (!/^[\w-]{10,}$/.test(fileId)) return { ok: false, message: 'ファイルが正しくありません' }
  asset.fileId = fileId
  return { ok: true }
}

/* ---------- 管理者設定 ---------- */

/** 管理者設定で変えられる一覧。画面は変更前後を比べて、変わった項目だけを送る */
export const ADMIN_COLLECTIONS = ['brands', 'accounts', 'servers', 'channels', 'users', 'permissions', 'postTypes'] as const
export type AdminCollection = (typeof ADMIN_COLLECTIONS)[number]

export interface AdminPatch {
  upsert: Partial<Record<AdminCollection, unknown[]>>
  remove: Partial<Record<AdminCollection, string[]>>
  settings?: Settings
}

const keyOf = (c: AdminCollection, item: unknown) =>
  c === 'permissions' ? `${(item as AccountPermission).userId}|${(item as AccountPermission).accountId}` : (item as { id: string }).id

export function diffAdmin(before: AppState, after: AppState): AdminPatch {
  const patch: AdminPatch = { upsert: {}, remove: {} }
  for (const c of ADMIN_COLLECTIONS) {
    const prev = new Map((before[c] as unknown[]).map((x) => [keyOf(c, x), JSON.stringify(x)]))
    const next = after[c] as unknown[]
    const changed = next.filter((x) => prev.get(keyOf(c, x)) !== JSON.stringify(x))
    const nextKeys = new Set(next.map((x) => keyOf(c, x)))
    const removed = [...prev.keys()].filter((k) => !nextKeys.has(k))
    if (changed.length) patch.upsert[c] = changed
    if (removed.length) patch.remove[c] = removed
  }
  if (JSON.stringify(before.settings) !== JSON.stringify(after.settings)) patch.settings = after.settings
  return patch
}

export const isEmptyPatch = (p: AdminPatch) => !Object.keys(p.upsert).length && !Object.keys(p.remove).length && !p.settings

/** サーバーが管理する項目（画面から送られても上書きしない） */
const SERVER_OWNED: Partial<Record<AdminCollection, string[]>> = {
  accounts: ['connection', 'handle', 'connectionError'],
  users: ['publishSuccessCount'],
}

export function applyAdminPatch(s: AppState, patch: AdminPatch): Result {
  const user = getUser(s, s.currentUserId)
  if (!user?.isAdmin || user.status !== 'active') return { ok: false, message: '管理者設定を変更できるのは管理者のみです' }
  // 使われているものは削除できない（投稿・繰り返し予約などが参照先を失うため）
  const guards: [AdminCollection, (s: AppState, id: string) => string | null][] = [
    ['postTypes', postTypeInUse],
    ['brands', brandInUse],
    ['accounts', accountInUse],
    ['channels', channelInUse],
  ]
  for (const [c, inUse] of guards) {
    for (const id of patch.remove[c] ?? []) {
      const msg = inUse(s, id)
      if (msg) return { ok: false, message: msg }
    }
  }
  for (const c of ADMIN_COLLECTIONS) {
    const list = s[c] as unknown[]
    for (const k of patch.remove[c] ?? []) {
      const i = list.findIndex((x) => keyOf(c, x) === k)
      if (i >= 0) list.splice(i, 1)
    }
    for (const raw of patch.upsert[c] ?? []) {
      if (!raw || typeof raw !== 'object') return { ok: false, message: '送られたデータが正しくありません' }
      const item = { ...(raw as Record<string, unknown>) }
      const k = keyOf(c, item)
      if (!k || typeof k !== 'string' || k.includes('undefined')) return { ok: false, message: '送られたデータが正しくありません' }
      const i = list.findIndex((x) => keyOf(c, x) === k)
      const existing = i >= 0 ? (list[i] as Record<string, unknown>) : null
      for (const f of SERVER_OWNED[c] ?? []) {
        if (existing) item[f] = existing[f]
        else if (c === 'accounts' && f === 'connection') item[f] = s.live ? 'disconnected' : item[f]
        else if (c === 'users' && f === 'publishSuccessCount') item[f] = 0
      }
      if (i >= 0) list[i] = item
      else list.push(item)
    }
  }
  if (s.settings.usersManagedBy === 'access' && (patch.upsert.users?.length || patch.remove.users?.length)) {
    return { ok: false, message: '利用者はアクセス権限管理（/access/）で管理しています。追加・レベル・管理者の変更はそちらで行ってください' }
  }
  if (patch.settings) s.settings = { ...patch.settings, usersManagedBy: s.settings.usersManagedBy ?? null, sitesAdded: s.settings.sitesAdded }
  // 自分の管理者権限は外せない（誰も管理できなくなるのを防ぐ）
  const self = s.users.find((u) => u.id === user.id)
  if (!self?.isAdmin || self.status !== 'active') return { ok: false, message: '自分自身の管理者権限・利用状態は変更できません' }
  return { ok: true }
}

/** 投稿の種類が使われていれば、削除できない理由を返す */
export function postTypeInUse(s: AppState, typeId: string): string | null {
  const t = s.postTypes.find((x) => x.id === typeId)
  const posts = s.posts.filter((p) => p.typeId === typeId).length
  const recs = s.recurrences.filter((r) => r.typeId === typeId).length
  if (!posts && !recs) return null
  const what = [posts ? `投稿 ${posts}件` : '', recs ? `繰り返し予約 ${recs}件` : ''].filter(Boolean).join('・')
  return `「${t?.name ?? typeId}」は${what}で使われているため削除できません。名前を変えるか、使っている投稿の種類を変えてから削除してください`
}

const usage = (parts: [string, number][]) =>
  parts
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `${label} ${n}件`)
    .join('・')

/** SNSアカウントが使われていれば、削除できない理由を返す */
export function accountInUse(s: AppState, accountId: string): string | null {
  const a = s.accounts.find((x) => x.id === accountId)
  const what = usage([
    ['投稿', s.posts.filter((p) => p.accountId === accountId).length],
    ['繰り返し予約', s.recurrences.filter((r) => r.accountIds.includes(accountId)).length],
  ])
  return what ? `「${a?.name ?? accountId}」は${what}で使われているため削除できません` : null
}

/** Discord のチャンネルが使われていれば、削除できない理由を返す */
export function channelInUse(s: AppState, channelId: string): string | null {
  const c = s.channels.find((x) => x.id === channelId)
  if (s.settings.notifyChannelId === channelId) return `#${c?.name ?? channelId} は通知先チャンネルのため削除できません（先に「Discord通知」で通知先を変えてください）`
  const what = usage([
    ['投稿', s.posts.filter((p) => p.channelId === channelId).length],
    ['繰り返し予約', s.recurrences.filter((r) => r.channelId === channelId).length],
    ['イベント', s.events.filter((e) => !e.deleted && e.discord?.channelId === channelId).length],
  ])
  return what ? `#${c?.name ?? channelId} は${what}で使われているため削除できません。使わないなら「投稿可能」をオフにしてください` : null
}

/** ブランドが使われていれば、削除できない理由を返す（Discord サーバーとそのチャンネルはブランドと一緒に消す） */
export function brandInUse(s: AppState, brandId: string): string | null {
  const b = s.brands.find((x) => x.id === brandId)
  const servers = s.servers.filter((x) => x.brandId === brandId).map((x) => x.id)
  if (s.channels.some((c) => servers.includes(c.serverId) && c.id === s.settings.notifyChannelId)) {
    return `「${b?.name ?? brandId}」の Discord に通知先チャンネルがあるため削除できません`
  }
  const what = usage([
    ['SNSアカウント', s.accounts.filter((a) => a.brandId === brandId).length],
    ['投稿', s.posts.filter((p) => p.brandId === brandId).length],
    ['企画', s.plans.filter((p) => p.brandId === brandId).length],
    ['素材', s.assets.filter((a) => a.brandId === brandId).length],
    ['イベント', s.events.filter((e) => e.brandId === brandId && !e.deleted).length],
  ])
  return what ? `「${b?.name ?? brandId}」は${what}で使われているため削除できません` : null
}

/* ---------- コマンドの一覧 ---------- */

/** GAS に送れる操作。名前は通信で使うので変えないこと（関数名は本番ビルドで短くなるため、名前はここで決める） */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const COMMANDS: Record<string, (s: AppState, ...args: any[]) => Result> = {
  createPosts,
  savePost,
  toggleEditOpen,
  completeContent,
  approveContent,
  rejectContent,
  proposeCandidates,
  selectCandidate,
  approveSchedule,
  rejectSchedule,
  confirmSchedule,
  requestCancel,
  approveCancel,
  rejectCancel,
  recordManual,
  addComment,
  toggleResolved,
  emergencyStop,
  releaseStop,
  updateAnalyticsSetting,
  generateFromRecurrence,
  savePlan,
  movePlan,
  saveRecurrence,
  saveTemplateCopy,
  attachAssetToPost,
  registerUpload,
  setAssetRender,
  applyAdminPatch,
  retrySiteSync,
  saveEvent,
  deleteEvent,
  retryEventSync,
  updateAsset,
  groupAssets,
  deleteAsset,
  deletePosts,
  saveEpisode,
  setShittokuManual,
  saveShittokuResult,
  importAnnouncements,
  setShittokuTexts,
  setShittokuPrompt,
  replaceAssetInPost,
  duplicateAsStory,
}

/** 関数からコマンド名を引く（デモ専用の操作は null） */
export function commandName(fn: unknown): string | null {
  for (const [name, f] of Object.entries(COMMANDS)) if (f === fn) return name
  return null
}

/* ---------- 利用者：FSIF Access Manager（/access/）との連携 ---------- */

/** Access Manager の「実効権限」1件（checkAccess・listAccess の結果のうち、利用できる人） */
export interface AccessEntry {
  email: string
  name: string
  roleKey: string
  rank: number
}

/**
 * Access Manager で定義する広報管理の役割と、広報管理のレベル・管理者の対応。
 * 役割キーが一致しないときは rank（1〜3）をレベルとして使い、4以上は管理者として扱う。
 */
export const ACCESS_ROLES: { roleKey: string; label: string; rank: number; level: Level; isAdmin: boolean; description: string }[] = [
  { roleKey: 'level1', label: 'レベル①', rank: 1, level: 1, isAdmin: false, description: '原稿の作成。内容は承認が必要' },
  { roleKey: 'level2', label: 'レベル②', rank: 2, level: 2, isAdmin: false, description: '定期投稿の内容は自動承認' },
  { roleKey: 'level3', label: 'レベル③', rank: 3, level: 3, isAdmin: false, description: '内容は自動承認。承認者になれる' },
  { roleKey: 'admin', label: '管理者', rank: 4, level: 3, isAdmin: true, description: 'レベル③＋管理者設定（アカウント接続・権限・緊急停止）' },
]

export function levelFromRole(roleKey: string, rank: number): { level: Level; isAdmin: boolean } {
  const def = ACCESS_ROLES.find((r) => r.roleKey === roleKey)
  if (def) return { level: def.level, isAdmin: def.isAdmin }
  const n = Math.round(Number(rank) || 1)
  return { level: (Math.min(3, Math.max(1, n)) as Level), isAdmin: n >= 4 }
}

/** Access Manager で使えると判定された人を利用者に反映する（いなければ追加）。変わったら true */
export function syncAccessUser(s: AppState, entry: AccessEntry): { user: User; changed: boolean } {
  const email = entry.email.trim().toLowerCase()
  const { level, isAdmin } = levelFromRole(entry.roleKey, entry.rank)
  let user = s.users.find((u) => u.email.trim().toLowerCase() === email)
  if (!user) {
    s.seq += 1
    user = { id: `u-${s.seq}`, name: entry.name || email.split('@')[0], email, isAdmin, level, status: 'active', publishSuccessCount: 0 }
    s.users.push(user)
    // 新しい人：全アカウントを閲覧・作成・編集でき、レベル③以上は承認もできる（細かい調整は「権限」で）
    for (const a of s.accounts) {
      s.permissions.push({ userId: user.id, accountId: a.id, view: true, create: true, edit: true, approve: level === 3, levelOverride: null })
    }
    return { user, changed: true }
  }
  const next = { name: entry.name || user.name, level, isAdmin, status: 'active' as const }
  const changed = user.name !== next.name || user.level !== next.level || user.isAdmin !== next.isAdmin || user.status !== next.status
  Object.assign(user, next)
  return { user, changed }
}

/** Access Manager の一覧（使える人全員）に合わせる。一覧にいない人は利用停止にする（履歴のため削除はしない） */
export function syncAccessUsers(s: AppState, entries: AccessEntry[]): { changed: boolean; added: number; updated: number; suspended: number } {
  let added = 0
  let updated = 0
  let suspended = 0
  const before = s.users.length
  const allowed = new Set<string>()
  for (const e of entries) {
    if (!e.email) continue
    allowed.add(e.email.trim().toLowerCase())
    const r = syncAccessUser(s, e)
    if (r.changed) updated++
  }
  added = s.users.length - before
  updated -= added
  for (const u of s.users) {
    if (allowed.has(u.email.trim().toLowerCase()) || u.status === 'suspended') continue
    u.status = 'suspended'
    u.isAdmin = false
    suspended++
  }
  s.settings.usersManagedBy = 'access'
  return { changed: added + updated + suspended > 0, added, updated, suspended }
}

/* ---------- GAS から呼ぶ入口 ---------- */

/** ログイン中の利用者（メールアドレス）を状態の利用者に結び付ける。招待中ならここで利用中にする */
export function resolveUser(s: AppState, email: string): User | null {
  const e = email.trim().toLowerCase()
  const u = s.users.find((x) => x.email.trim().toLowerCase() === e)
  if (!u) return null
  if (u.status === 'invited') u.status = 'active'
  return u
}

/** コマンドを実行する。成功したときだけ呼び出し側が保存する */
export function execute(s: AppState, userId: string, now: JstDateTime, name: string, args: unknown[]): Result {
  const fn = COMMANDS[name]
  if (!fn) return { ok: false, message: `不明な操作です（${name}）` }
  s.now = now
  s.currentUserId = userId
  s.live = true
  try {
    return fn(s, ...(Array.isArray(args) ? args : []))
  } catch (e) {
    return { ok: false, message: `処理中にエラーが発生しました：${e instanceof Error ? e.message : String(e)}` }
  }
}

/** その利用者に見せてよい範囲だけを返す（見られないアカウントの投稿・履歴・コメントは送らない） */
export function viewFor(s: AppState, userId: string): AppState {
  const user = getUser(s, userId)
  const posts = s.posts.filter((p) => canView(s, user, p.accountId))
  const ids = new Set(posts.map((p) => p.id))
  return {
    ...s,
    currentUserId: userId,
    posts,
    history: s.history.filter((h) => ids.has(h.postId)),
    comments: s.comments.filter((c) => c.targetType !== 'post' || ids.has(c.targetId)),
    notifications: s.notifications.filter((n) => !n.postId || ids.has(n.postId)).slice(0, 200),
  }
}

/** 素材の画像を見てよいか（Drive のファイルIDがこの状態の素材に使われているものか） */
export function isKnownFile(s: AppState, fileId: string) {
  return s.assets.some((a) => a.fileId === fileId || a.src === `drive:${fileId}`)
}

export { runClock, createLiveSeed }
export { ensureSiteAccounts, siteRow, SITES, bodyImageIds } from './web'
export { instagramIssue } from './rules'
export { notify } from './actions'
export { importShittokuRows, shittokuSheetRow, episodes as shittokuEpisodes, episodeComplete, setShittokuManual } from './shittoku'
export { canEditEvent } from './events'
export { discordMentions } from './discord'
