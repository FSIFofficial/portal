/**
 * 日時はすべて日本時間の壁時計文字列 "YYYY-MM-DDTHH:mm" で保持する（例: 2026-11-10T19:00）。
 * API接続時はこの層でISO 8601（+09:00）へ変換する想定。
 */
export type JstDateTime = string
export type JstDate = string

export type Platform = 'x' | 'instagram' | 'discord' | 'web'
export type IgFormat = 'feed' | 'story'
/** ホームページ（platform が 'web' のアカウント） */
export type Site = 'fsif' | 'cb'
export type Level = 1 | 2 | 3

export interface Brand {
  id: string
  name: string
  code: string
  color: string
}

export interface Account {
  id: string
  brandId: string
  platform: Platform
  name: string
  code: string
  /** デモは *_mock。本番はGASが認証情報の確認結果で決める（画面からは変えられない） */
  connection: 'connected_mock' | 'disconnected_mock' | 'connected' | 'disconnected'
  /** 本番：Xのユーザー名（@なし）。投稿URLに使う */
  handle?: string | null
  /** 本番：接続確認で出たエラー */
  connectionError?: string | null
  defaultApproverId: string | null
  /** Discordの場合のみ */
  serverId?: string
  /** ホームページの場合のみ：どのサイトか */
  site?: Site
}

export interface DiscordServer {
  id: string
  brandId: string
  name: string
  /** 本番：DiscordのサーバーID（ギルドID） */
  guildId?: string
  /** 本番：削除したチャンネルの Discord ID（「Discordからチャンネルを取得」で再び追加しない） */
  ignoredChannelIds?: string[]
}

export interface DiscordChannel {
  id: string
  serverId: string
  name: string
  postable: boolean
  /** 本番：DiscordのチャンネルID */
  discordId?: string
  /** チャンネルの種類（未設定はテキスト）。ボイス・ステージは投稿先にはならず、Discord のイベントの場所に使う */
  kind?: 'text' | 'voice' | 'stage'
}

export interface User {
  id: string
  name: string
  email: string
  isAdmin: boolean
  level: Level
  status: 'active' | 'invited' | 'suspended'
  publishSuccessCount: number
}

export interface AccountPermission {
  userId: string
  accountId: string
  view: boolean
  create: boolean
  edit: boolean
  approve: boolean
  levelOverride: Level | null
}

export interface PostType {
  id: string
  name: string
  /** 承認上の分類。繰り返し予約とは無関係 */
  routine: boolean
  important: boolean
}

export type ContentApprovalState =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'auto_approved'
  | 'rejected'
  | 'manual_record'

export interface ContentApproval {
  state: ContentApprovalState
  requestedAt?: JstDateTime
  decidedBy?: string
  decidedAt?: JstDateTime
  decidedVersion?: number
  reason?: string
}

export type ScheduleApprovalState = 'unset' | 'candidates' | 'pending' | 'approved' | 'rejected' | 'manual_record'

export interface ScheduleCandidate {
  at: JstDateTime
  proposedBy: string
  proposedAt: JstDateTime
}

export interface ScheduleApproval {
  state: ScheduleApprovalState
  candidates: ScheduleCandidate[]
  approvedFor?: JstDateTime
  decidedBy?: string
  decidedAt?: JstDateTime
  /** 候補選択で成立したか、承認者の直接承認か */
  via?: 'candidate' | 'direct'
  reason?: string
}

export type PublishStatus =
  | 'draft'
  | 'review'
  | 'rejected'
  | 'scheduled'
  | 'held'
  | 'published'
  | 'failed'
  | 'cancelled'

export type DeliveryState = 'none' | 'queued' | 'sent_mock' | 'sent' | 'error' | 'stopped'

export interface Hold {
  kind: 'pending_change' | 'late_approval' | 'emergency' | 'reschedule'
  reason: string
  at: JstDateTime
}

export interface PendingChange {
  kind: 'edit' | 'cancel'
  requestedBy: string
  requestedAt: JstDateTime
  reason: string
  fromVersion: number
}

export type AnalyticsMode = 'standard' | 'custom' | 'interval'

export interface AnalyticsSetting {
  mode: AnalyticsMode
  customOffsetsHours: number[]
  interval: { value: number; unit: 'minute' | 'hour' | 'day' }
  end: { durationHours: number | null; endAt: JstDateTime | null; maxCount: number | null }
}

export type MetricPointStatus = 'fetched' | 'pending' | 'missing' | 'failed'

export interface MetricPoint {
  offsetHours: number
  plannedAt: JstDateTime
  fetchedAt: JstDateTime | null
  status: MetricPointStatus
  values: Record<string, number | null>
}

export interface Post {
  id: string
  draftGroupId: string
  title: string
  brandId: string
  accountId: string
  channelId: string | null
  typeId: string
  importantManual: boolean
  body: string
  assetIds: string[]
  planId: string | null
  authorId: string
  assigneeId: string
  lastEditorId: string
  /** 最後の承認以降に公開内容を編集した人 */
  contentEditorsSinceApproval: string[]
  version: number
  editOpen: boolean
  draftDue: JstDateTime | null
  approvalDue: JstDateTime | null
  scheduledAt: JstDateTime | null
  publishedAt: JstDateTime | null
  publicUrl: string | null
  mode: 'scheduled' | 'manual'
  designatedApproverId: string | null
  content: ContentApproval
  schedule: ScheduleApproval
  queued: boolean
  hold: Hold | null
  pendingChange: PendingChange | null
  status: PublishStatus
  delivery: DeliveryState
  deliveryError: string | null
  analytics: AnalyticsSetting
  metrics: MetricPoint[]
  /** ホームページの記事の情報（投稿先がホームページのときだけ）。本文は body */
  article?: WebArticle | null
  /** Instagram の投稿の形（未設定はフィード）。ストーリーズは画像1枚ごとに1つのストーリーズになり、本文は載らない */
  igFormat?: IgFormat
  /** イベント（宇宙知っトクの回など）の告知のとき、そのイベントと告知の枠 */
  eventId?: string | null
  slotKey?: string | null
  /** 公開済みのホームページの記事を、サイトに反映する予定（修正の更新・取り下げ）。次の定期処理で行う */
  siteSync?: SiteSync | null
  /** 本番：送信先での投稿ID（XのポストID／DiscordのメッセージID）。分析の取得に使う */
  externalId?: string | null
  createdAt: JstDateTime
  updatedAt: JstDateTime
}

export interface SiteSync {
  action: 'update' | 'unpublish'
  state: 'queued' | 'error'
  error?: string | null
  at: JstDateTime
}

export interface WebLink {
  label: string
  href: string
}

/** ホームページのニュース記事の情報（列の意味は lib/kouhou/domain/web.ts） */
export interface WebArticle {
  /** URL 用の ID（FSIF は slug、Cosmo Base は id） */
  slug: string
  title: string
  category: string
  /** 一覧のカードに出る要約 */
  excerpt: string
  /** 記事の冒頭のリード文（FSIF） */
  lead: string
  /** サムネイル画像の代替テキスト（画像は添付素材の1枚目） */
  thumbnailAlt: string
  relatedArea: 'community' | 'working-group' | 'event' | 'thinktank' | null
  relatedTag: 'cosmobase' | 'orbit' | null
  featured: boolean
  /** ホーム上部の「重要なお知らせ」に出す（FSIF） */
  important: boolean
  externalUrl: WebLink | null
  relatedLink: WebLink | null
  pdf: WebLink | null
}

export type CommentTarget = 'post' | 'plan' | 'asset'

export interface Comment {
  id: string
  targetType: CommentTarget
  targetId: string
  parentId: string | null
  authorId: string
  body: string
  createdAt: JstDateTime
  resolved: boolean
  category: 'content' | 'schedule' | null
}

export type HistoryKind =
  | 'created'
  | 'saved'
  | 'body_changed'
  | 'asset_changed'
  | 'schedule_changed'
  | 'editor_handover'
  | 'edit_open_changed'
  | 'content_completed'
  | 'content_approved'
  | 'content_auto_approved'
  | 'content_rejected'
  | 'candidates_proposed'
  | 'schedule_selected'
  | 'schedule_requested'
  | 'schedule_approved'
  | 'schedule_rejected'
  | 'scheduled'
  | 'held'
  | 'cancel_requested'
  | 'cancelled'
  | 'change_rejected'
  | 'published'
  | 'failed'
  | 'manual_recorded'

export interface HistoryEntry {
  id: string
  postId: string
  at: JstDateTime
  actorId: string | 'system'
  kind: HistoryKind
  summary: string
  version: number
  before?: string
  after?: string
}

export type PlanStatus = 'idea' | 'review' | 'production' | 'done'

export interface Plan {
  id: string
  title: string
  brandId: string
  description: string
  status: PlanStatus
  ownerId: string
  dueDate: JstDate | null
  links: { id: string; label: string; url: string }[]
}

export interface CalendarEvent {
  id: string
  title: string
  brandId: string
  /** 開始日時 */
  at: JstDateTime
  /** 終了日時（Discord の場所指定のイベントでは必須） */
  endAt?: JstDateTime | null
  description?: string
  /** 場所（会場・URL など） */
  location?: string
  /** Discord のサーバーのイベントにも登録するとき */
  discord?: EventDiscord | null
  /** 削除済み（Discord のイベントを消し終えたら一覧からも消える） */
  deleted?: boolean
  updatedBy?: string
  updatedAt?: JstDateTime
  /** 宇宙知っトクの回のとき */
  shittoku?: ShittokuInfo | null
}

/** 宇宙知っトクの回の情報（イベントに付く） */
export interface ShittokuInfo {
  /** 回の番号（#015 なら 15） */
  number: number
  theme: string
  /** 形式（講演・講座、ニュース解説&座談会 など） */
  format: string
  /** 手動で済ませた告知の枠（Peatix・note など、または広報管理の外で出したもの） */
  manual: Record<string, { done: boolean; url?: string; at: JstDateTime; by: string }>
  /** 手動の枠に貼る文章（Peatix のイベント名・詳細など。読み込んだ告知文から） */
  texts: Record<string, { label: string; text: string }[]>
  /** 終了後 */
  attendees: number | null
  /** 満足度の人数（5・4・3・2・1 の順） */
  satisfaction: [number, number, number, number, number]
  /** 本番：開催日・名称・テーマ・形式を進捗シートに書き込めた（メンバーサイトの「1か月予定」に載る） */
  sheetSynced?: boolean
  /** この回の告知文の作り方（追加の指示・ひな形の書き換え・外す・追加） */
  prompt?: ShittokuPrompt
}

/** 告知文のひな形（1投稿ぶん）。本文の {テーマ} などは回の情報で埋まり、［…］は回ごとに書く */
export interface ShittokuTemplate {
  id: string
  /** 投稿先（Discord・X・Instagram・Peatix・CBED・note・UNION など） */
  platform: string
  /** 種類（本告知・前日リマインド・イベント詳細 など） */
  kind: string
  timing: '作成時' | '前日' | '当日'
  /** 画像のファイル名（なしは「なし」） */
  image: string
  body: string
  /** Discord のイベントの設定（開始・終了・場所） */
  settings?: string
}

export interface ShittokuPrompt {
  /** この回だけの追加の指示（例：約4か月ぶりの再開であることを入れる） */
  notes: string
  /** この回だけ書き換えたひな形（ひな形の id → 本文） */
  overrides: Record<string, string>
  /** この回では作らないひな形の id */
  excluded: string[]
  /** この回だけ足す投稿 */
  extras: ShittokuTemplate[]
}

/** Discord のイベント（サーバーの「イベント」）として登録する設定と状態 */
export interface EventDiscord {
  serverId: string
  /** external：場所を文字で書く（会場・URL）／channel：ボイス・ステージチャンネルで開く */
  place: 'external' | 'channel'
  /** place が channel のときのチャンネル（DiscordChannel.id） */
  channelId: string | null
  /** 表紙の画像（素材ID） */
  imageAssetId: string | null
  /** 本番：Discord のイベントID */
  externalId?: string | null
  /** 本番：Discord のイベントのURL */
  url?: string | null
  /** 次の定期処理で Discord に反映する予定（作成・更新・削除） */
  sync?: { action: 'upsert' | 'delete'; state: 'queued' | 'error'; error?: string | null; at: JstDateTime } | null
}

export type AssetKind = 'image' | 'video' | 'logo' | 'background' | 'text'

export interface TextLayer {
  id: string
  text: string
  x: number
  y: number
  fontSize: number
  color: string
  font: 'sans' | 'serif' | 'mono'
  align: 'left' | 'center' | 'right'
  weight: 400 | 700
}

/** 画像テンプレートの大きさ（未設定は正方形 1080×1080） */
export type TemplateSize = 'square' | 'portrait' | 'story'

export interface TemplateEdit {
  backgroundAssetId: string
  layers: TextLayer[]
  /** 正方形 1080×1080／縦長 1080×1350／ストーリーズ 1080×1920 */
  size?: TemplateSize
  /** 背景の置き方：cover＝画面いっぱい（はみ出しは切る・既定）／contain＝画像全体を入れ、余白は同じ画像をぼかして埋める */
  bgFit?: 'cover' | 'contain'
}

export interface Asset {
  id: string
  kind: AssetKind
  name: string
  brandId: string
  purpose: string
  src: string | null
  text: string | null
  edit: TemplateEdit | null
  sourceAssetId: string | null
  updatedBy: string
  updatedAt: JstDateTime
  /** 本番：Google Drive に保存した画像のファイルID（アップロードした画像・テンプレートから書き出した画像）。送信にはこれを使う */
  fileId?: string | null
}

export interface Recurrence {
  id: string
  name: string
  accountIds: string[]
  channelId: string | null
  typeId: string
  weekdays: number[]
  time: string
  startDate: JstDate
  endDate: JstDate | null
  count: number | null
  mode: 'individual' | 'template'
  templateText: string
  generatedPostIds: string[]
}

export interface EmergencyStop {
  id: string
  scope: 'all' | 'brand' | 'account'
  targetId: string | null
  reason: string
  at: JstDateTime
  by: string
}

export interface NotificationLog {
  id: string
  at: JstDateTime
  channelId: string
  mentions: string[]
  text: string
  postId: string | null
  /** 本番：Discordへの送信結果（未送信は undefined） */
  sent?: boolean
  error?: string | null
}

export interface Settings {
  notifyChannelId: string
  notifyMentions: string[]
  promotionThreshold: number
  /** 本番：'access' のとき、利用者（誰が使えるか・レベル・管理者）は FSIF Access Manager（/access/）で管理する */
  usersManagedBy?: 'access' | null
  /** ホームページのアカウントを一度足したら true（管理者が消したアカウントを足し直さない） */
  sitesAdded?: boolean
  /** 宇宙知っトクの告知の決まり */
  shittoku?: ShittokuSettings
}

export interface ShittokuSettings {
  brandId: string
  /** Discord のチャンネル告知に使うチャンネル */
  discordChannelId: string | null
  /** 作る投稿の種類 */
  typeId: string | null
  /** 前日・当日のリマインドの時刻 */
  eveTime: string
  dayTime: string
  /** 開始・終了の時刻（新しい回の初期値） */
  startTime: string
  endTime: string
  /** 告知文に入れる参加リンク（媒体ごと） */
  links: Record<string, string>
  /** 文章の決まりごと（トーン）。未設定は #015 をもとにした既定 */
  style?: string
  /** 告知文のひな形。未設定は #015 をもとにした既定 */
  templates?: ShittokuTemplate[]
}

export interface DemoFlags {
  conflictOnNextSave: boolean
  failNextDelivery: boolean
}

export interface AppState {
  now: JstDateTime
  currentUserId: string | null
  brands: Brand[]
  accounts: Account[]
  servers: DiscordServer[]
  channels: DiscordChannel[]
  users: User[]
  permissions: AccountPermission[]
  postTypes: PostType[]
  posts: Post[]
  comments: Comment[]
  history: HistoryEntry[]
  plans: Plan[]
  events: CalendarEvent[]
  assets: Asset[]
  recurrences: Recurrence[]
  stops: EmergencyStop[]
  notifications: NotificationLog[]
  settings: Settings
  demo: DemoFlags
  seq: number
  /** 本番データ（GAS）で動いているとき true。文言の「デモ」表記や送信の扱いが変わる */
  live?: boolean
}
