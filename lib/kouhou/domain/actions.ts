/**
 * 業務操作。すべて (state, ...) => Result の純粋な形で、状態のドラフトを変更する。
 * デモではブラウザ内で、本番では同じ関数を GAS（scripts/build-kouhou-gas.mjs で書き出したもの）でも実行し、
 * サーバー側の結果を正とする。s.now・s.currentUserId はサーバーが現在時刻とログイン中の利用者に置き換える。
 */
import type { AppState, CalendarEvent, HistoryKind, JstDateTime, Post, User } from './types'
import {
  canApproveContent,
  canApprovePendingChange,
  canApproveSchedule,
  canCreate,
  canDecideSchedule,
  canEditDraft,
  canRequestAfterSchedule,
  canSchedule,
  canSelectCandidate,
  canToggleEditOpen,
  contentRequirement,
  deriveStatus,
  getAccount,
  getUser,
  isStopped,
  approversFor,
  isLiveArticle,
  canDeletePost,
} from './rules'
import { compactDate, formatDateTime, isBefore, isValidDateTime, toMinutes } from './time'
import { PLATFORM_CODE } from './labels'
import { METRICS, STANDARD_SETTING, planCheckpoints, checkpointTime } from './analytics'
import { checkBodyImages, clearOtherFeatured, validateArticle } from './web'
import { runEventSync, type EventSyncResult } from './events'

export type Result = { ok: true; message?: string; id?: string; ids?: string[]; /** 本番：開いてもらうURL（Xの認可ページなど） */ url?: string } | { ok: false; message: string; conflict?: boolean }

const ok = (message?: string, extra?: { id?: string; ids?: string[] }): Result => ({ ok: true, message, ...extra })
const fail = (message: string, conflict = false): Result => ({ ok: false, message, conflict })

export const DEMO_STOP_CODE = 'DEMO-STOP'
/** 本番の緊急停止で入力する確認値 */
export const LIVE_STOP_CODE = 'STOP'
export const stopCode = (s: Pick<AppState, 'live'>) => (s.live ? LIVE_STOP_CODE : DEMO_STOP_CODE)

/** デモのときだけ文言に注記を付ける */
const demoNote = (s: AppState, text: string, note: string) => (s.live ? text : `${text}${note}`)

function me(s: AppState): User | undefined {
  return getUser(s, s.currentUserId)
}

function uid(s: AppState, prefix: string) {
  s.seq += 1
  return `${prefix}-${s.seq}`
}

function findPost(s: AppState, id: string) {
  return s.posts.find((p) => p.id === id)
}

function log(s: AppState, post: Post, kind: HistoryKind, summary: string, extra?: { before?: string; after?: string; actor?: string }) {
  s.history.push({
    id: uid(s, 'h'),
    postId: post.id,
    at: s.now,
    actorId: extra?.actor ?? s.currentUserId ?? 'system',
    kind,
    summary,
    version: post.version,
    before: extra?.before,
    after: extra?.after,
  })
}

export function notify(s: AppState, text: string, postId: string | null) {
  s.notifications.unshift({
    id: uid(s, 'nt'),
    at: s.now,
    channelId: s.settings.notifyChannelId,
    mentions: s.settings.notifyMentions,
    text: demoNote(s, text, '（デモ・未送信）'),
    postId,
    // 本番では GAS が Discord の通知チャンネルへ送り、sent を true にする
    ...(s.live ? { sent: false } : {}),
  })
}

function touch(s: AppState, post: Post) {
  post.updatedAt = s.now
  post.status = deriveStatus(post)
}

/** 公開中のホームページの記事を、次の定期処理でサイトに反映する予定にする */
function queueSiteSync(s: AppState, post: Post, action: 'update' | 'unpublish') {
  post.siteSync = { action, state: 'queued', at: s.now }
  log(s, post, 'scheduled', action === 'update' ? 'サイトの記事を修正する予定（数分で反映）' : 'サイトから取り下げる予定（数分で反映）')
}

export function makePostId(s: AppState, accountId: string, initialDate: JstDateTime | null) {
  const acc = getAccount(s, accountId)!
  const brand = s.brands.find((b) => b.id === acc.brandId)!
  s.seq += 1
  return `${brand.code}-${PLATFORM_CODE[acc.platform]}-${compactDate(initialDate)}-${String(s.seq).padStart(4, '0')}`
}

export interface DraftFields {
  title: string
  typeId: string
  importantManual: boolean
  planId: string | null
  assigneeId: string
  designatedApproverId: string | null
  draftDue: JstDateTime | null
  approvalDue: JstDateTime | null
  scheduledAt: JstDateTime | null
}

export interface UnitFields {
  accountId: string
  channelId: string | null
  body: string
  assetIds: string[]
  /** 投稿先がホームページのときの記事の情報 */
  article?: import('./types').WebArticle | null
  /** Instagram：フィード／ストーリーズ／both＝作るときにフィードとストーリーズの2件にする */
  igFormat?: import('./types').IgFormat | 'both'
}

/** Instagram の「フィード＋ストーリーズ」を、フィードとストーリーズの2件に分ける */
function expandUnits(s: AppState, units: UnitFields[]): (UnitFields & { storyOfBoth?: boolean })[] {
  return units.flatMap((u) =>
    u.igFormat === 'both' && getAccount(s, u.accountId)?.platform === 'instagram'
      ? [{ ...u, igFormat: 'feed' as const }, { ...u, igFormat: 'story' as const, storyOfBoth: true }]
      : [u],
  )
}

function validateFields(s: AppState, f: DraftFields, units: UnitFields[]): string | null {
  if (!f.title.trim()) return '管理用タイトルを入力してください'
  if (!units.length) return '投稿先を1つ以上選択してください'
  for (const u of units) {
    const acc = getAccount(s, u.accountId)
    if (!acc) return '投稿先が見つかりません'
    if (acc.platform === 'web') {
      const err = validateArticle(s, acc.site!, u.article)
      if (err) return `${acc.name}：${err}`
      if (units.some((x) => x !== u && x.article?.slug === u.article?.slug && getAccount(s, x.accountId)?.site === acc.site)) return `${acc.name}：URL用のIDが重複しています`
      if (!u.body.trim() && !u.article?.lead.trim()) return `${acc.name}：本文を入力してください`
      const imgErr = checkBodyImages(s, u.body, u.assetIds)
      if (imgErr) return `${acc.name}：${imgErr}`
      continue
    }
    if (!u.body.trim() && !u.assetIds.length) return `${acc.name}：本文または素材を入力してください`
    if (acc.platform === 'discord' && !u.channelId) return `${acc.name}：チャンネルを選択してください`
  }
  if (f.scheduledAt && !isValidDateTime(f.scheduledAt)) return '予定日時の形式が正しくありません'
  return null
}

export function createPosts(s: AppState, f: DraftFields, inputUnits: UnitFields[]): Result {
  const user = me(s)
  const units = expandUnits(s, inputUnits)
  const err = validateFields(s, f, units)
  if (err) return fail(err)
  for (const u of units) {
    const v = canCreate(s, user, u.accountId)
    if (!v.ok) return fail(`${getAccount(s, u.accountId)?.name}：${v.reason}`)
  }
  if (f.scheduledAt && !isBefore(s.now, f.scheduledAt)) return fail('予定日時は基準日時より後にしてください')
  const group = uid(s, 'd')
  const ids: string[] = []
  for (const u of units) {
    const acc = getAccount(s, u.accountId)!
    const post: Post = {
      id: makePostId(s, u.accountId, f.scheduledAt),
      draftGroupId: group,
      title: u.storyOfBoth ? `${f.title.trim()}（ストーリーズ）` : f.title.trim(),
      brandId: acc.brandId,
      accountId: u.accountId,
      channelId: acc.platform === 'discord' ? u.channelId : null,
      typeId: f.typeId,
      importantManual: f.importantManual,
      body: u.body,
      assetIds: u.assetIds,
      ...(acc.platform === 'web' ? { article: structuredClone(u.article!) } : {}),
      ...(acc.platform === 'instagram' && u.igFormat === 'story' ? { igFormat: 'story' as const } : {}),
      planId: f.planId,
      authorId: user!.id,
      assigneeId: f.assigneeId || user!.id,
      lastEditorId: user!.id,
      contentEditorsSinceApproval: [user!.id],
      version: 1,
      editOpen: false,
      draftDue: f.draftDue,
      approvalDue: f.approvalDue,
      scheduledAt: f.scheduledAt,
      publishedAt: null,
      publicUrl: null,
      mode: 'scheduled',
      designatedApproverId: f.designatedApproverId,
      content: { state: 'draft' },
      schedule: { state: f.scheduledAt ? 'pending' : 'unset', candidates: [] },
      queued: false,
      hold: null,
      pendingChange: null,
      status: 'draft',
      delivery: 'none',
      deliveryError: null,
      analytics: structuredClone(STANDARD_SETTING),
      metrics: [],
      createdAt: s.now,
      updatedAt: s.now,
    }
    touch(s, post)
    s.posts.push(post)
    log(s, post, 'created', units.length > 1 ? `原稿を作成（${units.length}件の投稿先に展開）` : '原稿を作成しました')
    if (f.scheduledAt) log(s, post, 'schedule_requested', `日時 ${formatDateTime(f.scheduledAt)} の承認を依頼`)
    ids.push(post.id)
  }
  return ok(`${ids.length}件の公開単位を作成しました`, { id: ids[0], ids })
}

export interface EditPatch extends Partial<DraftFields> {
  body?: string
  assetIds?: string[]
  channelId?: string | null
  article?: import('./types').WebArticle | null
  igFormat?: import('./types').IgFormat
}

/** 他ユーザーの保存を再現（デモの競合再現用） */
function simulateExternalUpdate(s: AppState, post: Post) {
  const other = s.users.find((u) => u.id !== s.currentUserId && u.level === 3 && u.status === 'active')!
  post.body = `${post.body}（表記を修正）`
  post.version += 1
  post.lastEditorId = other.id
  post.editOpen = false
  if (!post.contentEditorsSinceApproval.includes(other.id)) post.contentEditorsSinceApproval.push(other.id)
  if (post.content.state === 'approved' || post.content.state === 'auto_approved') post.content = { state: 'draft' }
  log(s, post, 'body_changed', `${other.name}が本文を保存（デモで再現）`, { actor: other.id })
  touch(s, post)
}

export function savePost(s: AppState, id: string, patch: EditPatch, baseVersion: number): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post || !user) return fail('投稿が見つかりません')
  const v = canEditDraft(s, user, post)
  if (!v.ok) return fail(v.reason!)
  if (s.demo.conflictOnNextSave) {
    s.demo.conflictOnNextSave = false
    simulateExternalUpdate(s, post)
  }
  if (post.version !== baseVersion) return fail('他のユーザーが更新しました。最新版を確認してください', true)

  if (isLiveArticle(s, post)) {
    if (patch.scheduledAt !== undefined && patch.scheduledAt !== post.scheduledAt) return fail('公開済みの記事は日時を変えられません')
    if (patch.article && post.article && patch.article.slug !== post.article.slug) return fail('公開済みの記事のURL用IDは変えられません（URLが変わるため）')
  }
  const nextSchedule = patch.scheduledAt !== undefined ? patch.scheduledAt : post.scheduledAt
  if (nextSchedule && !isValidDateTime(nextSchedule)) return fail('予定日時の形式が正しくありません')
  if (nextSchedule && nextSchedule !== post.scheduledAt && !isBefore(s.now, nextSchedule)) return fail('過去の日時は設定できません')
  const nextBody = patch.body ?? post.body
  const nextAssets = patch.assetIds ?? post.assetIds
  const acc = getAccount(s, post.accountId)
  const nextArticle = patch.article !== undefined ? patch.article : post.article
  if (acc?.platform === 'web') {
    const err = validateArticle(s, acc.site!, nextArticle, post.id)
    if (err) return fail(err)
    if (!nextBody.trim() && !nextArticle?.lead.trim()) return fail('本文を入力してください')
    const imgErr = checkBodyImages(s, nextBody, nextAssets)
    if (imgErr) return fail(imgErr)
  } else if (!nextBody.trim() && !nextAssets.length) return fail('本文または素材を入力してください')
  if (patch.title !== undefined && !patch.title.trim()) return fail('管理用タイトルを入力してください')

  const contentChanged =
    nextBody !== post.body ||
    JSON.stringify(nextAssets) !== JSON.stringify(post.assetIds) ||
    (patch.typeId !== undefined && patch.typeId !== post.typeId) ||
    (patch.importantManual !== undefined && patch.importantManual !== post.importantManual) ||
    (patch.channelId !== undefined && patch.channelId !== post.channelId) ||
    (patch.article !== undefined && JSON.stringify(patch.article) !== JSON.stringify(post.article ?? null)) ||
    (patch.igFormat !== undefined && patch.igFormat !== (post.igFormat ?? 'feed'))
  const scheduleChanged = nextSchedule !== post.scheduledAt
  const wasQueued = post.queued

  const prevEditor = post.lastEditorId
  post.version += 1
  if (prevEditor !== user.id) {
    post.editOpen = false
    log(s, post, 'editor_handover', `最終編集者が ${getUser(s, prevEditor)?.name} から ${user.name} に交代。編集許可は自動でOFF`)
  }
  post.lastEditorId = user.id

  if (contentChanged) {
    if (nextBody !== post.body) log(s, post, 'body_changed', '本文を変更', { before: post.body, after: nextBody })
    if (JSON.stringify(nextAssets) !== JSON.stringify(post.assetIds)) log(s, post, 'asset_changed', `素材を変更（${post.assetIds.length}件 → ${nextAssets.length}件）`)
    post.body = nextBody
    post.assetIds = nextAssets
    if (patch.typeId !== undefined) post.typeId = patch.typeId
    if (patch.importantManual !== undefined) post.importantManual = patch.importantManual
    if (patch.channelId !== undefined) post.channelId = patch.channelId
    if (patch.article !== undefined && acc?.platform === 'web') {
      if (JSON.stringify(patch.article) !== JSON.stringify(post.article ?? null)) log(s, post, 'body_changed', '記事の情報を変更')
      post.article = structuredClone(patch.article)
    }
    if (patch.igFormat !== undefined && acc?.platform === 'instagram' && patch.igFormat !== (post.igFormat ?? 'feed')) {
      log(s, post, 'body_changed', patch.igFormat === 'story' ? '投稿の形をストーリーズに変更' : '投稿の形をフィードに変更')
      post.igFormat = patch.igFormat
    }
    if (!post.contentEditorsSinceApproval.includes(user.id)) post.contentEditorsSinceApproval.push(user.id)
    if (wasQueued || post.hold?.kind === 'pending_change') {
      post.content = { state: 'pending', requestedAt: s.now }
    } else if (post.content.state !== 'draft') {
      post.content = { state: 'draft', reason: '内容が変更されたため再判定が必要です' }
    }
  }

  if (scheduleChanged) {
    log(s, post, 'schedule_changed', '予定日時を変更（IDは変わりません）', { before: formatDateTime(post.scheduledAt), after: formatDateTime(nextSchedule) })
    post.scheduledAt = nextSchedule
    const cand = nextSchedule ? post.schedule.candidates.find((c) => c.at === nextSchedule) : undefined
    if (!nextSchedule) {
      post.schedule = { ...post.schedule, state: post.schedule.candidates.length ? 'candidates' : 'unset', approvedFor: undefined }
    } else if (cand && !wasQueued) {
      post.schedule = { ...post.schedule, state: 'approved', approvedFor: nextSchedule, decidedBy: cand.proposedBy, decidedAt: s.now, via: 'candidate' }
      log(s, post, 'schedule_selected', `候補日時 ${formatDateTime(nextSchedule)} を選択し日時承認が成立`)
    } else {
      post.schedule = { ...post.schedule, state: 'pending', approvedFor: post.schedule.approvedFor }
      log(s, post, 'schedule_requested', `日時 ${formatDateTime(nextSchedule)} の承認を依頼`)
    }
  }

  if (patch.title !== undefined) post.title = patch.title.trim()
  if (patch.planId !== undefined) post.planId = patch.planId
  if (patch.assigneeId !== undefined) post.assigneeId = patch.assigneeId
  if (patch.designatedApproverId !== undefined) post.designatedApproverId = patch.designatedApproverId
  if (patch.draftDue !== undefined) post.draftDue = patch.draftDue
  if (patch.approvalDue !== undefined) post.approvalDue = patch.approvalDue

  if ((contentChanged || scheduleChanged) && (wasQueued || post.hold?.kind === 'pending_change')) {
    post.queued = false
    post.delivery = 'none'
    post.pendingChange = { kind: 'edit', requestedBy: user.id, requestedAt: s.now, reason: '予約後の変更', fromVersion: baseVersion }
    post.hold = { kind: 'pending_change', reason: '予約後の変更が承認待ちのため公開を保留しています', at: s.now }
    log(s, post, 'held', '予約後の変更を保存したため公開を保留。再承認待ち')
    notify(s, `【再承認依頼】${post.title} の予約後変更が保存されました`, post.id)
  }

  log(s, post, 'saved', `v${post.version} を保存`)
  touch(s, post)
  return ok(`v${post.version} を保存しました`)
}

export function toggleEditOpen(s: AppState, id: string, value: boolean): Result {
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  const v = canToggleEditOpen(me(s), post)
  if (!v.ok) return fail(v.reason!)
  post.editOpen = value
  log(s, post, 'edit_open_changed', value ? '他の人の編集を許可' : '他の人の編集許可を解除')
  touch(s, post)
  return ok(value ? '他の人の編集を許可しました' : '編集許可を解除しました')
}

export function completeContent(s: AppState, id: string): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post || !user) return fail('投稿が見つかりません')
  const v = canEditDraft(s, user, post)
  if (!v.ok) return fail(v.reason!)
  if (post.content.state !== 'draft' && post.content.state !== 'rejected') return fail('内容はすでに完了済みです')
  const req = contentRequirement(s, post)
  if (req === 'auto') {
    post.content = { state: 'auto_approved', decidedBy: user.id, decidedAt: s.now, decidedVersion: post.version }
    post.contentEditorsSinceApproval = []
    log(s, post, 'content_auto_approved', `内容 v${post.version} を自動承認（種類・レベルによる）`)
    if (isLiveArticle(s, post)) {
      queueSiteSync(s, post, 'update')
      touch(s, post)
      return ok(demoNote(s, '内容を完了し、自動承認されました。サイトの記事を修正します（数分で反映）', '（デモ）'))
    }
    touch(s, post)
    return ok('内容を完了し、自動承認されました')
  }
  post.content = { state: 'pending', requestedAt: s.now }
  log(s, post, 'content_completed', `内容 v${post.version} の承認を依頼`)
  notify(s, `【内容承認依頼】${post.title}`, post.id)
  touch(s, post)
  return ok(req === 'important' ? '重要投稿として承認を依頼しました（作成者・編集者以外の承認者が承認します）' : '内容承認を依頼しました')
}

function resolvePendingEditIfDone(s: AppState, post: Post) {
  if (post.pendingChange?.kind === 'edit' && post.content.state !== 'pending' && post.schedule.state !== 'pending') {
    post.pendingChange = null
    post.hold = { kind: 'reschedule', reason: '変更は承認済みです。内容と日時を確認して予約を確定してください', at: s.now }
  }
}

export function approveContent(s: AppState, id: string): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  const v = canApproveContent(s, user, post)
  if (!v.ok) return fail(v.reason!)
  post.content = { state: 'approved', decidedBy: user!.id, decidedAt: s.now, decidedVersion: post.version }
  post.contentEditorsSinceApproval = []
  log(s, post, 'content_approved', `内容 v${post.version} を承認`)
  if (isLiveArticle(s, post)) {
    queueSiteSync(s, post, 'update')
    touch(s, post)
    return ok(demoNote(s, '内容を承認しました。サイトの記事を修正します（数分で反映）', '（デモ）'))
  }
  resolvePendingEditIfDone(s, post)
  touch(s, post)
  return ok('内容を承認しました（日時承認は別途必要です）')
}

export function rejectContent(s: AppState, id: string, reason: string): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  const v = canApproveContent(s, user, post)
  if (!v.ok) return fail(v.reason!)
  if (!reason.trim()) return fail('差し戻し理由を入力してください')
  post.content = { state: 'rejected', decidedBy: user!.id, decidedAt: s.now, decidedVersion: post.version, reason: reason.trim() }
  if (post.pendingChange?.kind === 'edit') post.pendingChange = null
  log(s, post, 'content_rejected', `差し戻し：${reason.trim()}`)
  notify(s, `【差し戻し】${post.title}`, post.id)
  touch(s, post)
  return ok('差し戻しました')
}

export function proposeCandidates(s: AppState, id: string, times: string[]): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  const v = canDecideSchedule(s, user, post)
  if (!v.ok) return fail(v.reason!)
  const clean = [...new Set(times.filter(Boolean))]
  if (!clean.length) return fail('候補日時を1つ以上入力してください')
  if (clean.some((t) => !isValidDateTime(t))) return fail('日時の形式が正しくありません')
  if (clean.some((t) => !isBefore(s.now, t))) return fail('過去���日時は候補にできません')
  for (const t of clean) {
    if (!post.schedule.candidates.some((c) => c.at === t)) post.schedule.candidates.push({ at: t, proposedBy: user!.id, proposedAt: s.now })
  }
  post.schedule.candidates.sort((a, b) => toMinutes(a.at) - toMinutes(b.at))
  if (post.schedule.state !== 'approved') post.schedule.state = 'candidates'
  log(s, post, 'candidates_proposed', `候補日時を提示：${clean.map(formatDateTime).join('、')}`)
  notify(s, `【候補日時の提示】${post.title}`, post.id)
  touch(s, post)
  return ok(`候補日時を${clean.length}件提示しました`)
}

export function selectCandidate(s: AppState, id: string, at: string): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post || !user) return fail('投稿が見つかりません')
  if (post.queued) return fail('予約後の日時変更は、原稿の保存で変更申請してください')
  const v = canSelectCandidate(s, user, post, at)
  if (!v.ok) return fail(v.reason!)
  const cand = post.schedule.candidates.find((c) => c.at === at)!
  const before = post.scheduledAt
  post.scheduledAt = at
  post.schedule = { ...post.schedule, state: 'approved', approvedFor: at, decidedBy: cand.proposedBy, decidedAt: s.now, via: 'candidate' }
  log(s, post, 'schedule_selected', `候補日時 ${formatDateTime(at)} を選択し日時承認が成立`, { before: formatDateTime(before), after: formatDateTime(at) })
  notify(s, `【日時確定】${post.title} は ${formatDateTime(at)} に決まりました。宛先：${getUser(s, cand.proposedBy)?.name}`, post.id)
  resolvePendingEditIfDone(s, post)
  touch(s, post)
  return ok('日時承認が成立しました。確定通知を承認者へ送信予定として記録しました')
}

export function approveSchedule(s: AppState, id: string): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  const v = canApproveSchedule(s, user, post)
  if (!v.ok) return fail(v.reason!)
  post.schedule = { ...post.schedule, state: 'approved', approvedFor: post.scheduledAt!, decidedBy: user!.id, decidedAt: s.now, via: 'direct' }
  log(s, post, 'schedule_approved', `日時 ${formatDateTime(post.scheduledAt)} を承認`)
  resolvePendingEditIfDone(s, post)
  touch(s, post)
  return ok('日時を承認しました')
}

export function rejectSchedule(s: AppState, id: string, reason: string): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  const v = canDecideSchedule(s, user, post)
  if (!v.ok) return fail(v.reason!)
  if (post.schedule.state !== 'pending') return fail('日時承認の依頼がありません')
  if (!reason.trim()) return fail('差し戻し理由を入力してください')
  post.schedule = { ...post.schedule, state: 'rejected', decidedBy: user!.id, decidedAt: s.now, reason: reason.trim() }
  log(s, post, 'schedule_rejected', `日時を差し戻し：${reason.trim()}`)
  touch(s, post)
  return ok('日時を差し戻しました')
}

export function confirmSchedule(s: AppState, id: string): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  const v = canSchedule(s, user, post)
  if (!v.ok) return fail(v.reason!)
  post.queued = true
  post.hold = null
  post.delivery = 'queued'
  post.deliveryError = null
  if (post.status === 'failed') post.status = 'draft'
  log(s, post, 'scheduled', demoNote(s, `${formatDateTime(post.scheduledAt)} に予約を確定`, '（デモ・実送信なし）'))
  touch(s, post)
  return ok(s.live ? '予約を確定しました。予定日時になると自動で送信します' : '予約を確定しました（デモのため実際には送信されません）')
}

export function requestCancel(s: AppState, id: string, reason: string): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  const v = canRequestAfterSchedule(s, user, post)
  if (!v.ok) return fail(v.reason!)
  if (!reason.trim()) return fail('取り消し理由を入力してください')
  if (isLiveArticle(s, post)) {
    post.pendingChange = { kind: 'cancel', requestedBy: user!.id, requestedAt: s.now, reason: reason.trim(), fromVersion: post.version }
    log(s, post, 'cancel_requested', `記事の取り下げを申請：${reason.trim()}`)
    notify(s, `【取り下げ申請】${post.title}`, post.id)
    touch(s, post)
    return ok('取り下げを申請しました。承認されるとサイトから取り下げます')
  }
  post.queued = false
  post.delivery = 'none'
  post.pendingChange = { kind: 'cancel', requestedBy: user!.id, requestedAt: s.now, reason: reason.trim(), fromVersion: post.version }
  post.hold = { kind: 'pending_change', reason: '取り消し申請が承認待ちのため保留しています', at: s.now }
  log(s, post, 'cancel_requested', `取り消しを申請：${reason.trim()}`)
  notify(s, `【取り消し申請】${post.title}`, post.id)
  touch(s, post)
  return ok('取り消しを申請しました。承認まで公開は保留されます')
}

export function approveCancel(s: AppState, id: string): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  const v = canApprovePendingChange(s, user, post)
  if (!v.ok) return fail(v.reason!)
  if (post.pendingChange?.kind !== 'cancel') return fail('取り消し申請ではありません')
  if (isLiveArticle(s, post)) {
    post.pendingChange = null
    queueSiteSync(s, post, 'unpublish')
    touch(s, post)
    return ok(demoNote(s, '取り下げを承認しました。サイトから取り下げます（数分で反映）', '（デモ）'))
  }
  post.pendingChange = null
  post.hold = null
  post.queued = false
  post.status = 'cancelled'
  log(s, post, 'cancelled', '取り消しを承認しました')
  touch(s, post)
  return ok('取り消しを承認しました')
}

export function rejectCancel(s: AppState, id: string, reason: string): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  const v = canApprovePendingChange(s, user, post)
  if (!v.ok) return fail(v.reason!)
  if (!reason.trim()) return fail('理由を入力してください')
  if (isLiveArticle(s, post)) {
    post.pendingChange = null
    log(s, post, 'change_rejected', `取り下げ申請を却下：${reason.trim()}`)
    touch(s, post)
    return ok('取り下げ申請を却下しました。記事は公開されたままです')
  }
  post.pendingChange = null
  post.hold = { kind: 'reschedule', reason: '取り消し申請は却下されました。予約を確定し直してください', at: s.now }
  log(s, post, 'change_rejected', `取り消し申請を却下：${reason.trim()}`)
  touch(s, post)
  return ok('取り消し申請を却下しました。再度「予約を確定」で予約に戻せます')
}

export interface ManualInput {
  title: string
  accountId: string
  channelId: string | null
  typeId: string
  body: string
  assetIds: string[]
  publishedAt: string
  publicUrl: string
}

export function recordManual(s: AppState, input: ManualInput): Result {
  const user = me(s)
  const v = canCreate(s, user, input.accountId)
  if (!v.ok) return fail(v.reason!)
  if (!input.title.trim()) return fail('管理用タイトルを入力してください')
  if (!input.body.trim() && !input.assetIds.length) return fail('本文または素材を入力してください')
  if (!isValidDateTime(input.publishedAt)) return fail('実公開日時を入力してください')
  if (isBefore(s.now, input.publishedAt)) return fail('実公開日時は基準日時以前にしてください')
  if (!/^https?:\/\/\S+$/.test(input.publicUrl)) return fail('公開URLを http(s):// から入力してください')
  const acc = getAccount(s, input.accountId)!
  if (acc.platform === 'web') return fail('ホームページの記事は手動記録できません。新規投稿から作成してください')
  if (acc.platform === 'discord' && !input.channelId) return fail('チャンネルを選択してください')
  const post: Post = {
    id: makePostId(s, input.accountId, input.publishedAt),
    draftGroupId: uid(s, 'd'),
    title: input.title.trim(),
    brandId: acc.brandId,
    accountId: acc.id,
    channelId: acc.platform === 'discord' ? input.channelId : null,
    typeId: input.typeId,
    importantManual: false,
    body: input.body,
    assetIds: input.assetIds,
    planId: null,
    authorId: user!.id,
    assigneeId: user!.id,
    lastEditorId: user!.id,
    contentEditorsSinceApproval: [],
    version: 1,
    editOpen: false,
    draftDue: null,
    approvalDue: null,
    scheduledAt: null,
    publishedAt: input.publishedAt,
    publicUrl: input.publicUrl,
    mode: 'manual',
    designatedApproverId: null,
    content: { state: 'manual_record' },
    schedule: { state: 'manual_record', candidates: [] },
    queued: false,
    hold: null,
    pendingChange: null,
    status: 'published',
    delivery: 'none',
    deliveryError: null,
    analytics: structuredClone(STANDARD_SETTING),
    metrics: [],
    createdAt: s.now,
    updatedAt: s.now,
  }
  s.posts.push(post)
  log(s, post, 'manual_recorded', '手動投稿を記録（事前承認なし）')
  return ok('手動投稿を記録しました', { id: post.id })
}

export function addComment(
  s: AppState,
  target: { type: 'post' | 'plan' | 'asset'; id: string },
  body: string,
  parentId: string | null,
  category: 'content' | 'schedule' | null,
): Result {
  const user = me(s)
  if (!user || user.status !== 'active') return fail('コメントできません')
  if (!body.trim()) return fail('コメントを入力してください')
  s.comments.push({
    id: uid(s, 'cm'),
    targetType: target.type,
    targetId: target.id,
    parentId,
    authorId: user.id,
    body: body.trim(),
    createdAt: s.now,
    resolved: false,
    category,
  })
  return ok('コメントを追加しました')
}

export function toggleResolved(s: AppState, commentId: string): Result {
  const c = s.comments.find((x) => x.id === commentId)
  if (!c) return fail('コメントが見つかりません')
  c.resolved = !c.resolved
  return ok(c.resolved ? '解決済みにしました' : '未解決に戻しました')
}

function stopMatches(s: AppState, scope: 'all' | 'brand' | 'account', targetId: string | null, post: Post) {
  return scope === 'all' || (scope === 'brand' && post.brandId === targetId) || (scope === 'account' && post.accountId === targetId)
}

export function countStopTargets(s: AppState, scope: 'all' | 'brand' | 'account', targetId: string | null) {
  return s.posts.filter((p) => p.queued && stopMatches(s, scope, targetId, p)).length
}

export function emergencyStop(s: AppState, scope: 'all' | 'brand' | 'account', targetId: string | null, reason: string, code: string): Result {
  const user = me(s)
  if (!user?.isAdmin) return fail('緊急停止は管理者のみ実行できます')
  if (scope !== 'all' && !targetId) return fail('対象を選択してください')
  if (!reason.trim()) return fail('停止理由を入力してください')
  if (code !== stopCode(s)) return fail('確認値が一致しません')
  let n = 0
  for (const p of s.posts) {
    if (p.queued && stopMatches(s, scope, targetId, p)) {
      p.queued = false
      p.delivery = 'stopped'
      p.hold = { kind: 'emergency', reason: `緊急停止：${reason.trim()}`, at: s.now }
      log(s, p, 'held', '緊急停止により予約を保留')
      touch(s, p)
      n++
    }
  }
  s.stops.push({ id: uid(s, 'st'), scope, targetId, reason: reason.trim(), at: s.now, by: user.id })
  notify(s, `【緊急停止】${n}件の予約を保留しました`, null)
  return ok(`緊急停止しました。${n}件の予約を保留にしました`)
}

export function releaseStop(s: AppState, stopId: string): Result {
  const user = me(s)
  if (!user?.isAdmin) return fail('解除は管理者のみ実行できます')
  s.stops = s.stops.filter((st) => st.id !== stopId)
  let n = 0
  for (const p of s.posts) {
    if (p.hold?.kind === 'emergency' && !isStopped(s, p)) {
      p.hold = { kind: 'reschedule', reason: '緊急停止は解除されました。日時を確認して再予約してください（自動送信はしません）', at: s.now }
      n++
      touch(s, p)
    }
  }
  return ok(`停止を解除しました。${n}件は再予約待ちのまま残ります`)
}

function makeMetrics(s: AppState, post: Post, now: JstDateTime) {
  if (!post.publishedAt) return []
  const acc = getAccount(s, post.accountId)!
  const plan = planCheckpoints(post.analytics, post.publishedAt)
  // ストーリーズの分析は公開から24時間までしか取れないので、23時間までの計測点だけにする（無ければ23時間後の1点）
  const story = acc.platform === 'instagram' && post.igFormat === 'story'
  const offsets = story ? (plan.offsets.filter((h) => h <= 23).length ? plan.offsets.filter((h) => h <= 23) : [23]) : plan.offsets
  return offsets.map((h) => {
    const plannedAt = checkpointTime(post.publishedAt!, h)
    // 本番は取得予定を作るだけ（実際の値は GAS が取得時刻に API から取る）
    const fetched = !s.live && !isBefore(now, plannedAt)
    const values: Record<string, number | null> = {}
    for (const m of METRICS[acc.platform]) values[m.key] = fetched ? Math.round((12 + h) * (m.key === 'impressions' ? 25 : 1.5)) : null
    return { offsetHours: h, plannedAt, fetchedAt: fetched ? plannedAt : null, status: fetched ? ('fetched' as const) : ('pending' as const), values }
  })
}

/** 送信の結果。ok のとき url は公開URL、externalId は送信先での投稿ID */
export type DeliverResult = { ok: true; url: string; externalId: string | null } | { ok: false; error: string }

/** 分析値の取得結果（投稿ID → 指標の値、または取得できなかった理由） */
export type MetricsResult = Record<string, { values: Record<string, number | null> } | { error: string }>

/** 時刻を進めたときの外部とのやりとり。デモはモック、本番は GAS が X・Discord の API を呼ぶ */
export interface ClockIO {
  deliver(s: AppState, post: Post): DeliverResult
  /** 取得時刻を過ぎた計測点がある投稿の指標をまとめて取る */
  fetchMetrics(s: AppState, posts: Post[]): MetricsResult
  /** 公開中のホームページの記事の修正・取り下げをサイトに反映する */
  syncSite?(s: AppState, post: Post): { ok: true } | { ok: false; error: string }
  /** イベントを Discord のサーバーのイベントに作成・更新・削除する */
  syncEvent?(s: AppState, ev: CalendarEvent): EventSyncResult
  /** 1回の処理で送信する上限（GAS の実行時間の制限に収めるため） */
  maxDeliveries?: number
}

const mockIO: ClockIO = {
  syncSite: () => ({ ok: true }),
  syncEvent: (_s, ev) => (ev.discord?.sync?.action === 'delete' ? { ok: true } : { ok: true, externalId: ev.discord?.externalId ?? `mock-${ev.id}` }),
  deliver(s, p) {
    if (s.demo.failNextDelivery) {
      s.demo.failNextDelivery = false
      return { ok: false, error: '配信処理でエラーが発生しました（デモで再現）' }
    }
    return { ok: true, url: `https://example.com/demo/${p.id}`, externalId: null }
  },
  fetchMetrics(_s, posts) {
    const out: MetricsResult = {}
    for (const p of posts) {
      const m = p.metrics.find((x) => x.status === 'pending')
      const values: Record<string, number | null> = {}
      for (const k of Object.keys(m?.values ?? {})) values[k] = Math.round(10 + (m?.offsetHours ?? 0) * 3)
      out[p.id] = { values }
    }
    return out
  },
}

/**
 * 時刻を next に進める：予定時刻を過ぎた予約を送信し、承認が間に合わなかった投稿を保留し、取得時刻を過ぎた分析値を取る。
 * デモは「基準日時を進める」から、本番は GAS の時間トリガー（数分おき）から呼ぶ。
 */
export function runClock(s: AppState, next: JstDateTime, io: ClockIO): Result & { published: number; failed: number; held: number } {
  s.now = next
  let published = 0
  let failed = 0
  let held = 0
  let attempts = 0
  const limit = io.maxDeliveries ?? Infinity
  // 公開中のホームページの記事の修正・取り下げ
  for (const p of s.posts) {
    if (p.siteSync?.state !== 'queued' || !io.syncSite || attempts >= limit) continue
    attempts++
    const action = p.siteSync.action
    let r: { ok: true } | { ok: false; error: string }
    try {
      r = io.syncSite(s, p)
    } catch (e) {
      r = { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
    if (!r.ok) {
      p.siteSync = { ...p.siteSync, state: 'error', error: r.error }
      log(s, p, 'failed', `${action === 'update' ? 'サイトの記事の修正' : 'サイトからの取り下げ'}に失敗：${r.error}`, { actor: 'system' })
      notify(s, `【反映の失敗】${p.title}：${r.error}`, p.id)
      continue
    }
    p.siteSync = null
    if (action === 'unpublish') {
      p.status = 'cancelled'
      log(s, p, 'cancelled', 'サイトから記事を取り下げました', { actor: 'system' })
      notify(s, `【取り下げ】${p.title}`, p.id)
    } else {
      for (const id of clearOtherFeatured(s, p)) {
        const other = s.posts.find((x) => x.id === id)
        if (other) log(s, other, 'saved', `注目を外しました（${p.id} が注目になったため）`, { actor: 'system' })
      }
      log(s, p, 'published', `サイトの記事を修正しました（v${p.version}）`, { actor: 'system' })
      notify(s, `【記事を修正】${p.title}`, p.id)
    }
    p.updatedAt = next
  }
  // Discord のイベントへの反映
  if (io.syncEvent) {
    const sync = io.syncEvent
    const r = runEventSync(
      s,
      (st, ev) => {
        const res = sync(st, ev)
        if (!res.ok) notify(s, `【Discordのイベントの反映に失敗】${ev.title}：${res.error}`, null)
        return res
      },
      Math.max(0, Math.min(10, limit - attempts)),
    )
    attempts += r.done + r.failed
  }
  for (const p of [...s.posts].sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''))) {
    if (!p.scheduledAt || isBefore(next, p.scheduledAt)) continue
    if (p.queued) {
      if (isStopped(s, p)) continue
      if (attempts >= limit) continue
      attempts++
      const r = io.deliver(s, p)
      if (!r.ok) {
        p.queued = false
        p.status = 'failed'
        p.delivery = 'error'
        p.deliveryError = r.error
        log(s, p, 'failed', `投稿失敗：${r.error}`, { actor: 'system' })
        notify(s, `【投稿失敗】${p.title}：${r.error}`, p.id)
        touch(s, p)
        failed++
        continue
      }
      p.queued = false
      p.status = 'published'
      p.publishedAt = s.live ? next : p.scheduledAt
      p.delivery = s.live ? 'sent' : 'sent_mock'
      p.publicUrl = r.url
      p.externalId = r.externalId
      p.metrics = getAccount(s, p.accountId)?.platform === 'web' ? [] : makeMetrics(s, p, next)
      p.updatedAt = next
      const author = getUser(s, p.authorId)
      if (author) {
        author.publishSuccessCount += 1
        if (author.publishSuccessCount === s.settings.promotionThreshold) notify(s, `【昇格検討】${author.name} の公開成功回数が${s.settings.promotionThreshold}回に達しました`, null)
      }
      log(s, p, 'published', s.live ? '公開しました' : '公開しました（デモ配信）', { actor: 'system' })
      for (const id of clearOtherFeatured(s, p)) {
        const other = s.posts.find((x) => x.id === id)
        if (other) log(s, other, 'saved', `注目を外しました（${p.id} が注目になったため）`, { actor: 'system' })
      }
      if (s.live) notify(s, `【公開】${p.title}`, p.id)
      published++
    } else if (!p.hold && (p.status === 'review' || p.status === 'draft' || p.status === 'rejected')) {
      p.hold = { kind: 'late_approval', reason: '予定時刻までに承認が完了しませんでした。新しい日時を設定してください', at: next }
      log(s, p, 'held', '承認が間に合わず保留', { actor: 'system' })
      notify(s, `【保留】${p.title} は承認が間に合わなかったため保留しました`, p.id)
      held++
      touch(s, p)
    }
  }
  const due = s.posts.filter((p) => p.status === 'published' && p.mode !== 'manual' && p.metrics.some((m) => m.status === 'pending' && !isBefore(next, m.plannedAt)))
  if (due.length) {
    let fetched: MetricsResult = {}
    try {
      fetched = io.fetchMetrics(s, due)
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      for (const p of due) fetched[p.id] = { error }
    }
    for (const p of due) {
      const r = fetched[p.id]
      if (!r) continue
      for (const m of p.metrics) {
        if (m.status !== 'pending' || isBefore(next, m.plannedAt)) continue
        m.fetchedAt = next
        if ('error' in r) {
          m.status = 'failed'
        } else {
          m.status = 'fetched'
          for (const k of Object.keys(m.values)) m.values[k] = r.values[k] ?? null
        }
      }
    }
  }
  return { ...ok(), published, failed, held }
}

export function setNow(s: AppState, next: JstDateTime): Result {
  if (!isValidDateTime(next)) return fail('日時の形式が正しくありません')
  if (isBefore(next, s.now)) return fail('基準日時を過去に戻すことはできません。リセットを使用してください')
  const r = runClock(s, next, mockIO)
  return ok(`基準日時を ${formatDateTime(next)} に進めました（公開 ${r.published}件・保留 ${r.held}件）`)
}

/** サイトへの反映（修正・取り下げ）に失敗したものを、もう一度行う */
export function retrySiteSync(s: AppState, id: string): Result {
  const user = me(s)
  const post = findPost(s, id)
  if (!post || !user) return fail('投稿が見つかりません')
  if (post.siteSync?.state !== 'error') return fail('やり直す反映はありません')
  if (!user.isAdmin && !s.permissions.find((p) => p.userId === user.id && p.accountId === post.accountId)?.edit) return fail('このアカウントの編集権限がありません')
  post.siteSync = { ...post.siteSync, state: 'queued', error: null, at: s.now }
  log(s, post, 'scheduled', 'サイトへの反映をやり直す予定')
  touch(s, post)
  return ok('もう一度反映します（数分で反映）')
}

export function failEarliestQueued(s: AppState): Result {
  const target = s.posts.filter((p) => p.queued).sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''))[0]
  if (!target) return fail('予約済みの投稿がありません')
  target.queued = false
  target.status = 'failed'
  target.delivery = 'error'
  target.deliveryError = '配信処理でエラーが発生しました（デモで再現）'
  log(s, target, 'failed', `投稿失敗：${target.deliveryError}`, { actor: 'system' })
  notify(s, `【投稿失敗】${target.title}`, target.id)
  touch(s, target)
  return ok(`${target.id} を投稿失敗にしました`, { id: target.id })
}

export function updateAnalyticsSetting(s: AppState, id: string, setting: Post['analytics']): Result {
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  const user = me(s)
  if (!user || !s.permissions.find((p) => p.userId === user.id && p.accountId === post.accountId)?.edit) return fail('このアカウントの編集権限がありません')
  const plan = planCheckpoints(setting, post.publishedAt ?? post.scheduledAt)
  if (plan.errors.length) return fail(plan.errors[0])
  post.analytics = setting
  if (post.publishedAt && post.mode !== 'manual') {
    const existing = new Map(post.metrics.map((m) => [m.offsetHours, m]))
    const fresh = makeMetrics(s, post, s.now)
    post.metrics = fresh.map((m) => existing.get(m.offsetHours) ?? m)
  }
  return ok(demoNote(s, '取得設定を保存しました', '（デモ：実取得は行いません）'))
}

export function generateFromRecurrence(s: AppState, recId: string, dates: JstDateTime[]): Result {
  const user = me(s)
  const rec = s.recurrences.find((r) => r.id === recId)
  if (!rec) return fail('設定が見つかりません')
  if (rec.accountIds.some((a) => getAccount(s, a)?.platform === 'web')) return fail('ホームページは繰り返し予約に使えません。投稿先から外してください')
  for (const a of rec.accountIds) {
    const v = canCreate(s, user, a)
    if (!v.ok) return fail(v.reason!)
  }
  const future = dates.filter((d) => isBefore(s.now, d))
  if (!future.length) return fail('生成できる未来の予定がありません')
  const ids: string[] = []
  for (const at of future) {
    const r = createPosts(
      s,
      { title: `${rec.name}（${formatDateTime(at)}）`, typeId: rec.typeId, importantManual: false, planId: null, assigneeId: user!.id, designatedApproverId: null, draftDue: null, approvalDue: null, scheduledAt: at },
      rec.accountIds.map((a) => ({ accountId: a, channelId: getAccount(s, a)?.platform === 'discord' ? rec.channelId : null, body: rec.mode === 'template' ? rec.templateText : '（毎回個別に作成してください）', assetIds: [] })),
    )
    if (r.ok && r.ids) ids.push(...r.ids)
  }
  rec.generatedPostIds.push(...ids)
  return ok(`${ids.length}件の下書きを生成しました。各投稿は個別に内容承認・日時承認が必要です`, { ids })
}

export function canEditPlan(s: AppState, user: User | undefined, brandId: string) {
  if (!user || user.status !== 'active') return false
  return s.accounts.some((a) => a.brandId === brandId && canCreate(s, user, a.id).ok)
}

export type PlanInput = Omit<import('./types').Plan, 'id'> & { id?: string }

export function savePlan(s: AppState, input: PlanInput): Result {
  const user = me(s)
  if (!canEditPlan(s, user, input.brandId)) return fail('このブランドの企画を編集する権限がありません')
  if (!input.title.trim()) return fail('企画名を入力してください')
  const badLink = input.links.find((l) => l.url && !/^https?:\/\//.test(l.url))
  if (badLink) return fail('関連資料URLは http:// または https:// で始めてください')
  const links = input.links.filter((l) => l.url.trim())
  if (input.id) {
    const plan = s.plans.find((p) => p.id === input.id)
    if (!plan) return fail('企画が見つかりません')
    Object.assign(plan, { ...input, links })
    return ok('企画を保存しました', { id: plan.id })
  }
  const id = uid(s, 'plan')
  s.plans.push({ ...input, id, links })
  return ok('企画を追加しました', { id })
}

export function movePlan(s: AppState, id: string, status: import('./types').PlanStatus): Result {
  const plan = s.plans.find((p) => p.id === id)
  if (!plan) return fail('企画が見つかりません')
  if (!canEditPlan(s, me(s), plan.brandId)) return fail('このブランドの企画を編集する権限がありません')
  plan.status = status
  return ok()
}

export type RecurrenceInput = Omit<import('./types').Recurrence, 'id' | 'generatedPostIds'> & { id?: string }

export function saveRecurrence(s: AppState, input: RecurrenceInput): Result {
  const user = me(s)
  if (!input.name.trim()) return fail('設定名を入力してください')
  if (!input.accountIds.length) return fail('投稿先を1つ以上選んでください')
  for (const a of input.accountIds) {
    const v = canCreate(s, user, a)
    if (!v.ok) return fail(v.reason!)
  }
  if (!input.weekdays.length) return fail('曜日を1つ以上選んでください')
  if (!/^\d{2}:\d{2}$/.test(input.time)) return fail('時刻を入力してください')
  if (!input.endDate && !input.count) return fail('終了日または回数を指定してください')
  if (input.endDate && input.endDate < input.startDate) return fail('終了日は開始日以降にしてください')
  if (input.mode === 'template' && !input.templateText.trim()) return fail('原稿テンプレートを入力してください')
  if (input.id) {
    const rec = s.recurrences.find((r) => r.id === input.id)
    if (!rec) return fail('設定が見つかりません')
    Object.assign(rec, input)
    return ok('繰り返し設定を保存しました', { id: rec.id })
  }
  const id = uid(s, 'rec')
  s.recurrences.push({ ...input, id, generatedPostIds: [] })
  return ok('繰り返し設定を追加しました', { id })
}

export interface TemplateCopyInput {
  /** 編集の起点となった素材（背景テンプレート、または既存の投稿用コピー） */
  originId: string
  name: string
  edit: import('./types').TemplateEdit
}

/** 元テンプレートは上書きしない。起点が投稿用コピーならそのコピーを更新、背景なら新しいコピーを作る */
export function saveTemplateCopy(s: AppState, input: TemplateCopyInput): Result {
  const user = me(s)
  if (!user || user.status !== 'active') return fail('保存できません')
  const origin = s.assets.find((a) => a.id === input.originId)
  if (!origin) return fail('元の素材が見つかりません')
  if (!input.name.trim()) return fail('素材名を入力してください')
  if (!input.edit.layers.length) return fail('文字レイヤーを1つ以上追加してください')
  if (input.edit.layers.some((l) => !l.text.trim())) return fail('空の文字レイヤーがあります')
  if (input.edit.size !== undefined && !['square', 'portrait', 'story'].includes(input.edit.size)) return fail('画像の大きさが正しくありません')
  if (input.edit.bgFit !== undefined && !['cover', 'contain'].includes(input.edit.bgFit)) return fail('背景の置き方が正しくありません')
  const edit = structuredClone(input.edit)

  if (origin.edit && origin.sourceAssetId) {
    origin.edit = edit
    origin.name = input.name.trim()
    origin.updatedBy = user.id
    origin.updatedAt = s.now
    return ok('投稿用コピーを更新しました', { id: origin.id })
  }
  const bg = s.assets.find((a) => a.id === edit.backgroundAssetId)
  const id = uid(s, 'as')
  s.assets.push({
    id,
    kind: 'image',
    name: input.name.trim(),
    brandId: bg?.brandId ?? origin.brandId,
    purpose: bg?.purpose ?? origin.purpose,
    src: null,
    text: null,
    edit,
    sourceAssetId: edit.backgroundAssetId,
    updatedBy: user.id,
    updatedAt: s.now,
  })
  return ok('投稿用コピーを保存しました（元テンプレートは変更していません）', { id })
}

/** 素材の添付は通常の保存と同じ判定を通すため、承認済みなら内容再承認になる */
/** Instagram のフィードの投稿から、同じ画像・同じ予定日時のストーリーズの原稿を作る */
export function duplicateAsStory(s: AppState, id: string): Result {
  const post = findPost(s, id)
  if (!post) return fail('投稿が見つかりません')
  if (getAccount(s, post.accountId)?.platform !== 'instagram' || post.igFormat === 'story') return fail('Instagram のフィードの投稿ではありません')
  const at = post.scheduledAt && isBefore(s.now, post.scheduledAt) ? post.scheduledAt : null
  const r = createPosts(
    s,
    {
      title: `${post.title.replace(/（ストーリーズ）$/, '')}（ストーリーズ）`,
      typeId: post.typeId,
      importantManual: post.importantManual,
      planId: post.planId,
      assigneeId: post.assigneeId,
      designatedApproverId: post.designatedApproverId,
      draftDue: post.draftDue,
      approvalDue: post.approvalDue,
      scheduledAt: at,
    },
    [{ accountId: post.accountId, channelId: null, body: '', assetIds: post.assetIds.filter((x) => s.assets.find((a) => a.id === x)?.kind !== 'text'), igFormat: 'story' }],
  )
  if (!r.ok) return r
  const created = findPost(s, r.ids![0])!
  if (post.eventId) {
    created.eventId = post.eventId
    created.slotKey = 'ig-story'
  }
  return ok(at ? 'ストーリーズの原稿を作りました（同じ予定日時）' : 'ストーリーズの原稿を作りました（予定日時は未定）', { id: created.id })
}

/** 投稿の添付素材を1つ差し替える（例：正方形の写真を、文字入りの 9:16 の画像に） */
export function replaceAssetInPost(s: AppState, postId: string, fromId: string, toId: string): Result {
  const post = findPost(s, postId)
  if (!post) return fail('投稿が見つかりません')
  if (!s.assets.some((a) => a.id === toId)) return fail('素材が見つかりません')
  if (!post.assetIds.includes(fromId)) return attachAssetToPost(s, postId, toId)
  const wasApproved = post.content.state === 'approved' || post.content.state === 'auto_approved'
  const r = savePost(s, postId, { assetIds: post.assetIds.map((x) => (x === fromId ? toId : x)).filter((x, i, a) => a.indexOf(x) === i) }, post.version)
  if (!r.ok) return r
  return ok(wasApproved ? '投稿の画像を差し替えました。素材が変わったため内容の再承認が必要です' : '投稿の画像を差し替えました', { id: postId })
}

export function attachAssetToPost(s: AppState, postId: string, assetId: string): Result {
  const post = findPost(s, postId)
  if (!post) return fail('投稿が見つかりません')
  if (!s.assets.some((a) => a.id === assetId)) return fail('素材が見つかりません')
  if (post.assetIds.includes(assetId)) return ok('この素材はすでに添付されています')
  const wasApproved = post.content.state === 'approved' || post.content.state === 'auto_approved'
  const r = savePost(s, postId, { assetIds: [...post.assetIds, assetId] }, post.version)
  if (!r.ok) return r
  return ok(wasApproved ? '投稿に添付しました。素材が変わったため内容の再承認が必要です' : '投稿に添付しました', { id: postId })
}

export { approversFor }

/** 管理者設定の更新。fn がエラー文言を返したら変更を破棄する */
export function adminEdit(s: AppState, message: string, fn: (s: AppState) => string | void): Result {
  if (!me(s)?.isAdmin) return fail('管理者設定を変更できるのは管理者のみです')
  const err = fn(s)
  if (typeof err === 'string') return fail(err)
  return ok(message)
}

/** 管理者設定などで画面側が作るID。本番では他の人と重ならないよう乱数を付ける */
export function newId(s: AppState, prefix: string) {
  const id = uid(s, prefix)
  return s.live ? `${id}-${Math.random().toString(36).slice(2, 6)}` : id
}

/** 投稿をまとめて削除する（下書き・承認待ち・差し戻し・保留・失敗・取り消し済み）。コメントも消える */
export function deletePosts(s: AppState, ids: string[]): Result {
  const user = me(s)
  if (!ids.length) return fail('削除する投稿を選んでください')
  const posts = ids.map((id) => findPost(s, id))
  for (const [i, p] of posts.entries()) {
    if (!p) return fail(`投稿が見つかりません（${ids[i]}）`)
    const v = canDeletePost(s, user, p)
    if (!v.ok) return fail(`${p.id}：${v.reason}`)
  }
  const gone = new Set(ids)
  s.posts = s.posts.filter((p) => !gone.has(p.id))
  s.comments = s.comments.filter((c) => !(c.targetType === 'post' && gone.has(c.targetId)))
  for (const r of s.recurrences) r.generatedPostIds = r.generatedPostIds.filter((id) => !gone.has(id))
  return ok(ids.length === 1 ? `${ids[0]} を削除しました` : `${ids.length}件の投稿を削除しました`)
}
