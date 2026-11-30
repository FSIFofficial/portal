/**
 * 宇宙知っトクの告知文のひな形（#015 の告知文一式をもとにした決まりごと）。
 * - 定型の部分はそのまま、{テーマ} などの差し込みは回の情報から自動で埋める
 * - ［…］の部分だけを、回ごとに Claude（または人）が書く
 * ひな形は管理者が「告知文のひな形」で直せる。回ごとに、追加の指示・その回だけの書き換え・投稿の追加・外すができる
 */
import type { AppState, CalendarEvent, ShittokuPrompt, ShittokuTemplate } from './types'
import { addDays, dateOf, weekdayLabel } from './time'

export const DEFAULT_STYLE = `- 語り口は、親しみやすく明るい「です・ます」。専門用語にはひと言説明を添える
- 「予備知識不要・聞くだけ参加OK」「以前参加してくれた方も、はじめての方も大歓迎」を必ず伝える
- 絵文字は1文に1つまで。使うのは 🚀🪐🎉🙌✨📅📍💡🔗🌠 など、宇宙・イベントらしいもの
- 日付は「12月2日（水）」、時間は「20:00〜21:00」の形でそろえる（X は「12/2(水)20時〜」と短く）
- 会場は「Cosmo Base のボイスチャンネル（VC）」と書く
- ニュースや事実を書くときは、日付・出どころをはっきりさせ、「報じられています」「とされています」など言い切りすぎない
- X は 280 文字（全角 140 文字）程度に収める。Instagram のハッシュタグは 30 個まで`

const T = (id: string, platform: string, kind: string, timing: ShittokuTemplate['timing'], image: string, body: string, settings = ''): ShittokuTemplate => ({ id, platform, kind, timing, image, body, ...(settings ? { settings } : {}) })

export const DEFAULT_TEMPLATES: ShittokuTemplate[] = [
  T('dc-event-name', 'Discord', '予定されているイベント（イベント名）', '作成時', 'discord_event_1600x640.png', 'Cosmo Baseで宇宙知っトク｜{テーマ}', '開始 {日付数字} {開始}　終了 {日付数字} {終了}　場所 ボイスチャンネル'),
  T(
    'dc-event-desc',
    'Discord',
    '予定されているイベント（説明）',
    '作成時',
    'discord_event_1600x640.png',
    `［導入：今回の回とテーマを紹介する1〜2文。行末に絵文字を1つずつ］

［テーマの背景・ニュースのポイントを2〜3文］

・［話す内容の問い1］
・［話す内容の問い2］
・［話す内容の問い3］

［進め方（例：前半でポイントをざっくり解説し、後半はみんなで自由にトークします。）］
予備知識は不要です。聞くだけ参加も大歓迎！

📅 {日付}{開始}〜{終了}
📍 Cosmo Base のボイスチャンネル（VC）
※30分以上参加者が来ない場合は中止となります`,
  ),
  T(
    'dc-main',
    'Discord',
    'チャンネル告知（本告知）',
    '作成時',
    'announce.jpg',
    `【イベント告知】Cosmo Baseで宇宙知っトク 🪐

［導入：今回の回の位置づけ（初回・再開・シリーズの何回目など）を1〜2文］
以前参加してくれた方も、はじめての方も、ぜひ気軽にのぞきに来てください。

今回のテーマは「{テーマ}」

［テーマの背景・何を話すかを2〜3文］

📅 {日付}{開始}〜{終了}
📍 このサーバーのボイスチャンネル（VC）
💡 予備知識不要・聞くだけ参加OK

参加できそうな方は、サーバー上部の「イベント」から「興味あり」を押してもらえると嬉しいです🙌
「［テーマについての素朴な疑問の例］」という疑問や、聞いてみたいことがあればこのスレッドにどうぞ！`,
  ),
  T('dc-eve', 'Discord', 'チャンネル告知（前日リマインド）', '前日', 'なし', `明日 {日付短}{開始}〜{終了} 宇宙知っトク「{テーマ}」を開催します🚀\n途中参加・途中退出も自由です。気軽にVCをのぞいてみてください！`),
  T('dc-day', 'Discord', 'チャンネル告知（当日リマインド）', '当日', 'なし', `今夜{開始}から、宇宙知っトク「{テーマ}」です！\n時間になったらボイスチャンネルに集合🪐聞き専も大歓迎です。`),
  T('peatix-name', 'Peatix', 'イベント名', '作成時', 'peatix_1840x900.png', '【{名称}】{テーマ} ［サブタイトル：内容を一言で（例：〜をゆるっと解説＆雑談タイム）］'),
  T(
    'peatix-detail',
    'Peatix',
    'イベント詳細',
    '作成時',
    'peatix_1840x900.png',
    `【{名称}】

{テーマ} ［サブタイトル（Peatix のイベント名と同じ）］

［導入の段落：前回からの流れ、テーマの背景（日付・出どころ付き）、今回わかること、後半の座談会、「はじめての方も大歓迎」で締める。5〜8文］

🌠 「Cosmo Baseで宇宙知っトク」とは？

最新の宇宙ニュース解説から専門テーマの講座まで、「わかりやすく・楽しく・ちょっと知的に」宇宙を学べる定期コンテンツ企画です。難しい専門知識は一切不要！宇宙に興味がある初心者層から、ある程度知識のある層までを対象に、ニュース解説・対談・勉強会・講座など多様な形式で展開しています。

💡 こんな方におすすめ！

［おすすめの人1（テーマに合わせて）］
［おすすめの人2］
［おすすめの人3］
専門的な知識はないけれど、宇宙の話を聞くのが好きな方

📅 開催概要

テーマ： {テーマ} ［サブタイトル］
日時： {日付}{開始}〜{終了}
開催場所： Cosmo Base のボイスチャンネル（Discord VC）
注意事項： ※30分以上参加者が来ない場合は中止となります

🔗 参加方法

当日は Cosmo Base（Discord）のボイスチャンネルで開催します。
まだ Cosmo Base に入っていない方は、下のリンクから事前に参加しておいてください。時間になったらVCに入るだけでOKです！

👉 {リンク:Peatix}

🚀 宇宙コミュニティー「Cosmo Base」について

未来宇宙産業フォーラム（FSIF）が立ち上げた、宇宙と社会をつなぐオープンなコミュニティーです。宇宙を「自分には関係のない世界」ではなく、社会と地続きの選択肢として捉え直し、誰もが自然に関われる場を構築しています。宇宙知っトク以外にも、日常的に宇宙に触れられるコンテンツを多数ご用意していますので、ぜひお気軽にご参加ください！

コミュニティーの参加はこちら

{リンク:Peatix}`,
  ),
  T('peatix-url', 'Peatix', '会場・配信設定（配信プラットフォームURL）', '作成時', 'なし', '{リンク:Peatix}'),
  T(
    'peatix-how',
    'Peatix',
    '会場・配信設定（参加方法）',
    '作成時',
    'なし',
    `本イベントは、宇宙コミュニティ「Cosmo Base」のDiscordサーバー内のボイスチャンネル（VC）で開催します。

【参加方法】
1. 上の「イベントに参加する」ボタン、または下記URLからCosmo BaseのDiscordサーバーに参加してください。
{リンク:Peatix}
2. Discordアカウントをお持ちでない方は、無料で作成できます（アプリ・ブラウザのどちらでも参加できます）。
3. 当日{開始}になりましたら、サーバー内の「宇宙知っトク」のイベント会場VCにお入りください。

【当日のスケジュール】
{日付}{開始}〜{終了}

【その他】
・聞くだけの参加も大歓迎です。マイク・カメラはオフのままで大丈夫です。
・開始から30分以上参加者がいない場合は、中止とさせていただくことがあります。`,
  ),
  T('x-main', 'X', '本告知', '作成時', 'announce.jpg', `【宇宙知っトク［一言（例：再開！）］{日付短}{開始時}〜】\n［テーマの背景・問いを1〜2文］\n［一言（例：ニュースのポイントをみんなで読み解きます🚀）］\n📍Cosmo BaseのDiscord VC\n▶ {リンク:X}\n#宇宙知っトク ［テーマのハッシュタグ1つ］`),
  T('x-eve', 'X', '前日リマインド', '前日', 'なし', `明日{日付短}{開始時}〜！\n宇宙知っトク「{テーマ}」\n［何がわかるかを一言。絵文字1つ］\n▶ {リンク:X}\n#宇宙知っトク ［テーマのハッシュタグ1つ］`),
  T('x-day', 'X', '当日リマインド', '当日', 'なし', `今夜{開始時}〜 宇宙知っトク「{テーマ}」\nCosmo BaseのDiscord VCでお待ちしています。途中参加・聞くだけ参加OK🚀\n▶ {リンク:X}\n#宇宙知っトク`),
  T(
    'ig-feed',
    'Instagram',
    'フィード投稿（キャプション）',
    '作成時',
    'instagram_1080x1350.png',
    `＼ ［一言の見出し（例：宇宙知っトク、約4か月ぶりに再開！）］ ／
「{テーマ}」🪐

［テーマの背景を2〜3文。段落を分けて読みやすく］

［今回わかること・問いかけを1〜2文］
以前参加してくれた方も、はじめての方も大歓迎です🙌

📅 {日付}{開始}〜{終了}
📍 宇宙コミュニティー Cosmo Base の Discord VC
💡 予備知識不要・聞くだけ参加OK

Cosmo Base（Discord）への参加はプロフィールのリンクから✨

#宇宙知っトク #CosmoBase ［テーマのハッシュタグを3〜6個］ #宇宙好き #宇宙好きな人と繋がりたい #オンラインイベント`,
  ),
  T('ig-story', 'Instagram', 'ストーリーズ', '作成時', 'story_1080x1920.png', '（本文なし。画像に「{テーマ}」「{日付短}{開始時}〜」を入れ、リンクスタンプ {リンク:Instagram} を付けて投稿）'),
  T(
    'cbed',
    'CBED',
    'イベント詳細',
    '作成時',
    'なし',
    `【{名称}】
{テーマ} ［サブタイトル（Peatix のイベント名と同じ）］

［導入の段落（Peatix のイベント詳細と同じ）］

🌠 「Cosmo Baseで宇宙知っトク」とは？
最新の宇宙ニュース解説から専門テーマの講座まで、「わかりやすく・楽しく・ちょっと知的に」宇宙を学べる定期コンテンツ企画です。難しい専門知識は一切不要！宇宙に興味がある初心者層から、ある程度知識のある層までを対象に、ニュース解説・対談・勉強会・講座など多様な形式で展開しています。

💡 こんな方におすすめ！
［おすすめの人1］
［おすすめの人2］
［おすすめの人3］
専門的な知識はないけれど、宇宙の話を聞くのが好きな方

📅 開催概要
テーマ： {テーマ} ［サブタイトル］
日時： {日付}{開始}〜{終了}
開催場所： Cosmo Base のボイスチャンネル（Discord VC）
注意事項： ※30分以上参加者が来ない場合は中止となります

🔗 参加方法
当日は Cosmo Base（Discord）のボイスチャンネルで開催します。
時間になったらVCに入るだけでOKです！`,
  ),
]

export const PLACEHOLDERS: { key: string; label: string }[] = [
  { key: '{名称}', label: 'Cosmo Baseで宇宙知っトク #015' },
  { key: '{番号}', label: '015' },
  { key: '{テーマ}', label: 'テーマ' },
  { key: '{形式}', label: '形式' },
  { key: '{日付}', label: '12月2日（水）' },
  { key: '{日付短}', label: '12/2(水)' },
  { key: '{日付数字}', label: '2026/12/02' },
  { key: '{前日}', label: '12月1日（火）' },
  { key: '{開始}', label: '20:00' },
  { key: '{終了}', label: '21:00' },
  { key: '{開始時}', label: '20時' },
  { key: '{会場}', label: '会場' },
  { key: '{リンク:Discord}', label: '知っトクの設定の参加リンク（X・Instagram・Peatix も同じ書き方）' },
]

/** 差し込み（{テーマ} など）を回の情報で埋める */
export function fillTemplate(text: string, s: AppState, ev: CalendarEvent): string {
  const info = ev.shittoku!
  const date = dateOf(ev.at)
  const [y, m, d] = date.split('-').map(Number)
  const wd = weekdayLabel(date)
  const eve = addDays(date, -1)
  const [, em, ed] = eve.split('-').map(Number)
  const start = ev.at.slice(11, 16)
  const end = ev.endAt?.slice(11, 16) ?? ''
  const links = s.settings.shittoku?.links ?? {}
  const num = String(info.number).padStart(3, '0')
  const map: Record<string, string> = {
    名称: `Cosmo Baseで宇宙知っトク #${num}`,
    番号: num,
    テーマ: info.theme,
    形式: info.format,
    日付: `${m}月${d}日（${wd}）`,
    日付短: `${m}/${d}(${wd})`,
    日付数字: `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`,
    前日: `${em}月${ed}日（${weekdayLabel(eve)}）`,
    開始: start,
    終了: end,
    開始時: `${Number(start.slice(0, 2))}時${start.slice(3) === '00' ? '' : start.slice(3) + '分'}`,
    会場: ev.location ?? '',
  }
  return text.replace(/\{([^{}:]+)(?::([^{}]+))?\}/g, (all, key: string, sub?: string) => {
    if (key === 'リンク') return links[sub ?? ''] || `［${sub}の参加リンク］`
    return key in map ? map[key] : all
  })
}

export const templatesOf = (s: AppState): ShittokuTemplate[] => s.settings.shittoku?.templates ?? DEFAULT_TEMPLATES
export const styleOf = (s: AppState): string => s.settings.shittoku?.style ?? DEFAULT_STYLE

export const emptyPrompt = (): ShittokuPrompt => ({ notes: '', overrides: {}, excluded: [], extras: [] })

/** この回で使うひな形（その回だけの書き換え・外す・追加を反映） */
export function episodeTemplates(s: AppState, ev: CalendarEvent): { t: ShittokuTemplate; overridden: boolean; extra: boolean }[] {
  const p = ev.shittoku?.prompt ?? emptyPrompt()
  return [
    ...templatesOf(s)
      .filter((t) => !p.excluded.includes(t.id))
      .map((t) => (p.overrides[t.id] !== undefined ? { t: { ...t, body: p.overrides[t.id] }, overridden: true, extra: false } : { t, overridden: false, extra: false })),
    ...p.extras.map((t) => ({ t, overridden: false, extra: true })),
  ]
}

/** ひな形から告知文一式（.md）を作る。［…］の部分は書かれていないまま */
export function buildAnnouncementMd(s: AppState, ev: CalendarEvent): string {
  const info = ev.shittoku!
  const list = episodeTemplates(s, ev)
  const head = `# ${fillTemplate('{名称}', s, ev)}「${info.theme}」 告知文一式`
  const posts = list.map(({ t }, i) => {
    const timing = t.timing === '前日' ? `${fillTemplate('{日付数字}', s, { ...ev, at: `${addDays(dateOf(ev.at), -1)}T00:00` })}（前日）` : t.timing === '当日' ? `${fillTemplate('{日付数字}', s, ev)}（当日）` : '作成時'
    return [
      `## [POST ${String(i + 1).padStart(2, '0')}] ${t.platform}｜${t.kind}`,
      `- 投稿先: ${t.platform}`,
      `- 種類: ${t.kind}`,
      `- 投稿タイミング: ${timing}`,
      `- 画像: ${t.image || 'なし'}`,
      ...(t.settings ? [`- 設定: ${fillTemplate(t.settings, s, ev)}`] : []),
      '',
      '-----本文ここから-----',
      fillTemplate(t.body, s, ev),
      '-----本文ここまで-----',
    ].join('\n')
  })
  return [head, '', ...posts].join('\n\n').replace(/\n{3,}/g, '\n\n')
}

/** 残っている［…］（まだ書いていない部分）の数 */
export const blanksIn = (text: string) => (text.match(/［[^］]*］/g) ?? []).length

/** Claude への依頼文 */
export function claudePromptFromTemplates(s: AppState, ev: CalendarEvent): string {
  const info = ev.shittoku!
  const notes = info.prompt?.notes?.trim()
  return `Cosmo Base の「宇宙知っトク」${fillTemplate('#{番号}', s, ev)} の告知文一式を仕上げてください。

# 回の情報
- 名称：${fillTemplate('{名称}', s, ev)}
- テーマ：${info.theme}
- 形式：${info.format || '（未定）'}
- 日時：${fillTemplate('{日付}{開始}〜{終了}', s, ev)}
- 会場：${ev.location || 'Cosmo Base の Discord ボイスチャンネル（VC）'}
${notes ? `\n# この回の追加の指示\n${notes}\n` : ''}
# 文章の決まりごと（毎回そろえる）
${styleOf(s)}

# 書き方
- 下の「告知文一式」は、ひな形に回の情報を入れたものです。**［…］の部分だけ**を、指示に沿って書き換えてください（［］の記号は消す）
- ［…］以外の文（定型文・日時・会場・リンク・ハッシュタグ）は**一字も変えずに**そのまま残してください
- 見出し（## [POST …]）・項目（- 投稿先: など）・「-----本文ここから-----」「-----本文ここまで-----」の行は変えないでください
- 出力は、この形のまま全体を Markdown のファイル（.md）として返してください

# 告知文一式（ひな形）
\`\`\`markdown
${buildAnnouncementMd(s, ev)}
\`\`\`
`
}
