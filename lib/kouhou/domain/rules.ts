import type { Account, AccountPermission, AppState, Level, Post, PostType, PublishStatus, User } from './types'
import { isBefore } from './time'

export interface Verdict {
  ok: boolean
  reason?: string
}

const OK: Verdict = { ok: true }
const no = (reason: string): Verdict => ({ ok: false, reason })

export function getUser(s: AppState, id: string | null | undefined) {
  return s.users.find((u) => u.id === id)
}

export function getAccount(s: AppState, id: string) {
  return s.accounts.find((a) => a.id === id)
}

export function getType(s: AppState, id: string): PostType | undefined {
  return s.postTypes.find((t) => t.id === id)
}

export function permissionOf(s: AppState, userId: string | null | undefined, accountId: string): AccountPermission | undefined {
  if (!userId) return undefined
  return s.permissions.find((p) => p.userId === userId && p.accountId === accountId)
}

export function effectiveLevel(s: AppState, user: User, accountId: string): Level {
  return permissionOf(s, user.id, accountId)?.levelOverride ?? user.level
}

function activeUser(user: User | undefined): user is User {
  return !!user && user.status === 'active'
}

export function canView(s: AppState, user: User | undefined, accountId: string) {
  return activeUser(user) && !!permissionOf(s, user.id, accountId)?.view
}

export function canCreate(s: AppState, user: User | undefined, accountId: string): Verdict {
  if (!activeUser(user)) return no('利用できないユーザーです')
  if (!permissionOf(s, user.id, accountId)?.create) return no('このアカウントの作成権限がありません')
  return OK
}

export function isImportant(s: AppState, post: Pick<Post, 'typeId' | 'importantManual'>) {
  return !!getType(s, post.typeId)?.important || post.importantManual
}

export function isRoutine(s: AppState, post: Pick<Post, 'typeId'>) {
  return !!getType(s, post.typeId)?.routine
}

const TERMINAL: PublishStatus[] = ['published', 'cancelled']

/** 公開中のホームページの記事（公開後も修正・取り下げができる） */
export function isLiveArticle(s: AppState, post: Post) {
  return post.status === 'published' && post.mode !== 'manual' && getAccount(s, post.accountId)?.platform === 'web'
}

/** アカウント別の編集権限 + 最終編集者ロックの両方を満たして初めて編集可能 */
export function canEditDraft(s: AppState, user: User | undefined, post: Post): Verdict {
  if (!activeUser(user)) return no('利用できないユーザーです')
  if (post.mode === 'manual') return no('手動記録の投稿は編集できません')
  if (isLiveArticle(s, post)) {
    if (post.pendingChange) return no('取り下げの申請が承認待ちです')
    if (post.siteSync?.action === 'unpublish') return no('サイトから取り下げているところです')
  } else if (TERMINAL.includes(post.status)) return no('公開済み・取り消し済みの投稿は編集できません')
  if (!permissionOf(s, user.id, post.accountId)?.edit) return no('このアカウントの編集権限がありません')
  if (post.lastEditorId !== user.id && !post.editOpen) return no('最終編集者が編集を許可すると変更できます')
  return OK
}

export function canToggleEditOpen(user: User | undefined, post: Post): Verdict {
  if (!user) return no('ログインが必要です')
  if (post.lastEditorId !== user.id) return no('編集許可を変更できるのは最終編集者のみです')
  return OK
}

/** 承認を判定する時点の「最も低いレベル」。最後の承認以降に編集した人を対象にする */
export function lowestEditorLevel(s: AppState, post: Post): Level {
  const ids = post.contentEditorsSinceApproval.length ? post.contentEditorsSinceApproval : [post.lastEditorId]
  let lvl: Level = 3
  for (const id of ids) {
    const u = getUser(s, id)
    if (!u) continue
    const l = effectiveLevel(s, u, post.accountId)
    if (l < lvl) lvl = l
  }
  return lvl
}

export type ContentRequirement = 'approval' | 'auto' | 'important'

export function contentRequirement(s: AppState, post: Post): ContentRequirement {
  if (isImportant(s, post)) return 'important'
  if (post.queued || post.hold?.kind === 'pending_change') return 'approval'
  const lvl = lowestEditorLevel(s, post)
  if (lvl >= 3) return 'auto'
  if (lvl === 2 && isRoutine(s, post)) return 'auto'
  return 'approval'
}

export function requiresContentApproval(s: AppState, post: Post) {
  return contentRequirement(s, post) !== 'auto'
}

export function contentRequirementLabel(req: ContentRequirement) {
  switch (req) {
    case 'auto':
      return '「内容を完了」で内容を自動承認'
    case 'approval':
      return '内容承認が必要'
    case 'important':
      return '重要投稿：作成者・編集者以外の承認者が承認'
  }
}

/** 承認できる人：そのアカウントの「承認」権限がある人と、この投稿の指定承認者（指定しても、ほかの承認者も承認できる） */
function isApproverFor(s: AppState, user: User, post: Post) {
  if (post.designatedApproverId === user.id) return true
  return !!permissionOf(s, user.id, post.accountId)?.approve
}

/** 投稿を削除できるか（作りすぎた・いらなくなった投稿の整理）。公開済み・予約確定済みは削除できない */
export function canDeletePost(s: AppState, user: User | undefined, post: Post): Verdict {
  if (!activeUser(user)) return no('利用できないユーザーです')
  // 手動投稿の記録は、記録の間違いを直せるよう削除できる
  if (post.mode !== 'manual' && (post.status === 'published' || isLiveArticle(s, post))) return no('公開済みの投稿は削除できません（記録として残ります）')
  if (post.queued || post.status === 'scheduled') return no('予約が確定しています。先に「取り消し」を申請してください')
  if (post.pendingChange) return no('変更・取り消しの申請が承認待ちです')
  if (!user.isAdmin && post.authorId !== user.id && !permissionOf(s, user.id, post.accountId)?.edit) return no('このアカウントの編集権限がありません')
  return OK
}

export function canApproveContent(s: AppState, user: User | undefined, post: Post): Verdict {
  if (!activeUser(user)) return no('利用できないユーザーです')
  if (post.content.state !== 'pending') return no('内容承認の依頼がありません')
  if (!isApproverFor(s, user, post)) return no('この投稿の承認権限がありません')
  const selfIds = [post.authorId, ...post.contentEditorsSinceApproval]
  if (isImportant(s, post) && selfIds.includes(user.id)) return no('重要投稿は原作成者・編集者本人が承認できません')
  if (!isImportant(s, post) && post.lastEditorId === user.id) return no('自分が最後に編集した内容は承認できません')
  return OK
}

export function canDecideSchedule(s: AppState, user: User | undefined, post: Post): Verdict {
  if (!activeUser(user)) return no('利用できないユーザーです')
  if (!isApproverFor(s, user, post)) return no('この投稿の承認権限がありません')
  if (post.status === 'published' || post.status === 'cancelled') return no('公開済み・取り消し済みです')
  return OK
}

export function canApproveSchedule(s: AppState, user: User | undefined, post: Post): Verdict {
  const base = canDecideSchedule(s, user, post)
  if (!base.ok) return base
  if (post.schedule.state !== 'pending') return no('日時承認の依頼がありません')
  if (!post.scheduledAt) return no('日時が未定です')
  if (!isBefore(s.now, post.scheduledAt)) return no('過去の日時は承認できません。新しい日時を設定してください')
  return OK
}

/** 作成者側：候補日時を選ぶ・日時を変更する */
export function canSelectCandidate(s: AppState, user: User | undefined, post: Post, at: string): Verdict {
  if (!activeUser(user)) return no('利用できないユーザーです')
  if (!permissionOf(s, user.id, post.accountId)?.edit) return no('このアカウントの編集権限がありません')
  if (!post.schedule.candidates.some((c) => c.at === at)) return no('提示された候補ではありません')
  if (!isBefore(s.now, at)) return no('過去の候補は選択できません')
  return OK
}

export function isStopped(s: AppState, post: Pick<Post, 'brandId' | 'accountId'>) {
  return s.stops.some(
    (st) =>
      st.scope === 'all' ||
      (st.scope === 'brand' && st.targetId === post.brandId) ||
      (st.scope === 'account' && st.targetId === post.accountId),
  )
}

export function contentOk(post: Post) {
  return post.content.state === 'approved' || post.content.state === 'auto_approved'
}

export function scheduleOk(post: Post) {
  return post.schedule.state === 'approved' && !!post.scheduledAt && post.schedule.approvedFor === post.scheduledAt
}

export interface ScheduleCheck {
  label: string
  ok: boolean
  detail: string
}

export function scheduleChecks(s: AppState, post: Post): ScheduleCheck[] {
  const future = !!post.scheduledAt && isBefore(s.now, post.scheduledAt)
  return [
    {
      label: '内容承認',
      ok: contentOk(post),
      detail: contentOk(post) ? `v${post.content.decidedVersion} を承認済み` : '内容承認が成立していません',
    },
    {
      label: '日時承認',
      ok: scheduleOk(post),
      detail: scheduleOk(post) ? '現在の予定日時が承認済み' : post.scheduledAt ? '現在の予定日時は未承認です' : '日時が未定です',
    },
    {
      label: '未来の日時',
      ok: future,
      detail: future ? '基準日時より後です' : post.scheduledAt ? '予定日時が過去です。新しい日時を設定してください' : '日時が未定です',
    },
    {
      label: '停止されていない',
      ok: !isStopped(s, post),
      detail: isStopped(s, post) ? '緊急停止の対象です' : '停止対象外',
    },
    ...(getAccount(s, post.accountId)?.platform === 'instagram' ? [instagramCheck(s, post)] : []),
    ...(s.live ? [connectionCheck(s, post)] : []),
    {
      label: '承認待ちの変更なし',
      ok: !post.pendingChange,
      detail: post.pendingChange ? '予約後の変更・取り消しが承認待ちです' : 'なし',
    },
  ]
}

/** Instagram の制限：画像1〜10枚（JPEG に変えて送る）、キャプション2200文字・ハッシュタグ30個まで */
export const IG_LIMITS = { images: 10, caption: 2200, hashtags: 30 }

export const hashtagCount = (text: string) => (text.match(/(^|\s)[#＃][^\s#＃]+/g) ?? []).length

/** Instagram に送れない内容なら理由を返す */
export function instagramIssue(s: AppState, post: Pick<Post, 'body' | 'assetIds' | 'igFormat'>): string | null {
  const assets = post.assetIds.map((id) => s.assets.find((a) => a.id === id)).filter((a) => !!a && a.kind !== 'text')
  if (assets.some((a) => a!.kind === 'video')) return '動画の自動投稿はまだできません（画像だけにしてください）'
  if (!assets.length) return '画像を1枚以上添付してください（Instagram は画像が必要です）'
  if (assets.length > IG_LIMITS.images) return `画像は${IG_LIMITS.images}枚までです（${assets.length}枚）`
  // ストーリーズは本文が載らないので、文字数は見ない
  if (post.igFormat === 'story') return null
  const len = [...post.body].length
  if (len > IG_LIMITS.caption) return `キャプションは${IG_LIMITS.caption}文字までです（${len}文字）`
  const tags = hashtagCount(post.body)
  if (tags > IG_LIMITS.hashtags) return `ハッシュタグは${IG_LIMITS.hashtags}個までです（${tags}個）`
  return null
}

function instagramCheck(s: AppState, post: Post): ScheduleCheck {
  const issue = instagramIssue(s, post)
  return { label: 'Instagramの投稿内容', ok: !issue, detail: issue ?? '送信できる内容です' }
}

/** 本番：送信先アカウントが自動送信できる状態か */
function connectionCheck(s: AppState, post: Post): ScheduleCheck {
  const acc = getAccount(s, post.accountId)
  if (!acc) return { label: 'アカウント接続', ok: false, detail: 'アカウントが見つかりません' }
  if (acc.platform === 'discord') {
    const ch = s.channels.find((c) => c.id === post.channelId)
    if (!ch?.discordId) return { label: 'アカウント接続', ok: false, detail: 'チャンネルのDiscord IDが未設定です（管理者設定）' }
  }
  const ok = acc.connection === 'connected'
  if (ok) return { label: 'アカウント接続', ok, detail: '接続済み' }
  const how =
    acc.platform === 'web'
      ? '管理者が「管理者設定 > SNSアカウント」の「接続を確認」を押すと接続済みになります（GAS に GITHUB_TOKEN' + (acc.site === 'fsif' ? '・FSIF_NEWS_SHEET_ID' : '') + ' が必要）'
      : acc.platform === 'instagram'
        ? '管理者設定の「Instagramと接続」で接続してください'
        : acc.platform === 'x'
          ? '管理者設定の「Xと接続」で接続してください'
          : '管理者設定で接続してください'
  return { label: 'アカウント接続', ok, detail: acc.connectionError ? `${acc.connectionError}（${how}）` : `未接続です。${how}` }
}

export function canSchedule(s: AppState, user: User | undefined, post: Post): Verdict {
  if (!activeUser(user)) return no('利用できないユーザーです')
  if (post.queued) return no('すでに予約済みです')
  if (post.status === 'published' || post.status === 'cancelled') return no('この状態では予約できません')
  if (post.mode === 'manual') return no('手動記録の投稿は予約できません')
  if (!permissionOf(s, user.id, post.accountId)?.edit) return no('このアカウントの編集権限がありません')
  const failed = scheduleChecks(s, post).find((c) => !c.ok)
  if (failed) return no(`${failed.label}：${failed.detail}`)
  return OK
}

export function canRequestAfterSchedule(s: AppState, user: User | undefined, post: Post): Verdict {
  if (!activeUser(user)) return no('利用できないユーザーです')
  if (!post.queued && post.status !== 'held' && !isLiveArticle(s, post)) return no('予約後の投稿ではありません')
  if (post.siteSync?.action === 'unpublish') return no('サイトから取り下げているところです')
  if (post.pendingChange) return no('変更・取り消しの申請が承認待ちです')
  const perm = permissionOf(s, user.id, post.accountId)
  if (!(post.authorId === user.id || perm?.edit || user.isAdmin)) return no('申請できる立場ではありません')
  return OK
}

export function canApprovePendingChange(s: AppState, user: User | undefined, post: Post): Verdict {
  if (!activeUser(user)) return no('利用できないユーザーです')
  if (!post.pendingChange) return no('申請がありません')
  if (!isApproverFor(s, user, post)) return no('この投稿の承認権限がありません')
  if (post.pendingChange.requestedBy === user.id) return no('自分の申請は承認できません')
  return OK
}

export function canComment(s: AppState, user: User | undefined, accountId?: string) {
  if (!activeUser(user)) return false
  return accountId ? canView(s, user, accountId) : true
}

export function deriveStatus(post: Post): PublishStatus {
  if (post.status === 'published' || post.status === 'cancelled') return post.status
  if (post.status === 'failed' && !post.queued && !post.hold) return 'failed'
  if (post.hold) return 'held'
  if (post.queued) return 'scheduled'
  if (post.content.state === 'rejected' || post.schedule.state === 'rejected') return 'rejected'
  if (post.content.state === 'pending' || post.schedule.state === 'pending') return 'review'
  return 'draft'
}

export function approversFor(s: AppState, post: Post): User[] {
  return s.users.filter((u) => u.status === 'active' && isApproverFor(s, u, post))
}

export function visibleAccounts(s: AppState, user: User | undefined): Account[] {
  return s.accounts.filter((a) => canView(s, user, a.id))
}

/** 内容承認の依頼を受けられるか（承認待ち画面の対象判定） */
export function isMyContentTask(s: AppState, user: User | undefined, post: Post) {
  return canApproveContent(s, user, post).ok
}

export function isMyScheduleTask(s: AppState, user: User | undefined, post: Post) {
  if (!user) return false
  if (post.schedule.state === 'pending') return canDecideSchedule(s, user, post).ok && post.lastEditorId !== user.id
  return false
}

export function isOverdue(s: AppState, post: Post) {
  if (post.status === 'published' || post.status === 'cancelled') return false
  if (post.approvalDue && post.content.state === 'pending' && isBefore(post.approvalDue, s.now)) return true
  if (post.draftDue && post.content.state === 'draft' && isBefore(post.draftDue, s.now)) return true
  if (post.hold?.kind === 'late_approval') return true
  return false
}
