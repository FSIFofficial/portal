import { expect, test } from '@playwright/test'

// 広報管理（/kouhou/）をデモモードで確認する。デモは「管理者A」でログイン済みの状態から始まる。

test('広報管理：各画面を開け、投稿詳細を直接開いても表示される', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto('./kouhou/')
  await expect(page).toHaveURL(/\/kouhou\/calendar\/$/)
  await expect(page.getByRole('heading', { name: 'カレンダー' })).toBeVisible()

  const nav = page.getByRole('navigation', { name: 'メイン' })
  for (const name of ['ダッシュボード', '投稿一覧', '承認待ち', 'イベント', '企画スペース', '繰り返し予約', '素材・テンプレート', '投稿分析', '管理者設定']) {
    await nav.getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  }

  // 投稿詳細（/kouhou/posts/detail/?id=…）は再読み込みしても開ける
  await nav.getByRole('link', { name: '投稿一覧' }).click()
  const first = page.locator('a[href*="posts/detail"]:visible').first()
  await first.click()
  await expect(page).toHaveURL(/posts\/detail\/\?id=/)
  const title = (await page.getByRole('heading', { level: 1 }).innerText()).trim()
  expect(title.length).toBeGreaterThan(0)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)

  // 素材の画像がサブパス付きで読み込める
  await page.goto('./kouhou/assets/')
  await page.getByRole('tab', { name: /画像/ }).click()
  const img = page.locator('img[alt="観測会の様子"]')
  await expect(img).toBeVisible()
  expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)

  expect(errors).toEqual([])
})

test('広報管理：ログアウトするとデモのログイン画面になり、別のユーザーで入り直せる', async ({ page }) => {
  await page.goto('./kouhou/dashboard/')
  await page.getByRole('button', { name: /のメニュー$/ }).click()
  await page.getByRole('menuitem', { name: /ログアウト/ }).click()
  await expect(page.getByRole('heading', { name: 'FSIF 広報管理' })).toBeVisible()
  await page.getByRole('button', { name: /Googleでログイン/ }).click()
  await page.getByRole('button', { name: /Lv/ }).last().click()
  await expect(page.getByRole('heading', { name: 'カレンダー' })).toBeVisible()
})

test('広報管理：デモで基準日時を進めると、予約済みの投稿が公開される', async ({ page }) => {
  await page.goto('./kouhou/dashboard/')
  await page.getByRole('button', { name: 'デモ操作' }).click()
  await page.getByRole('button', { name: /次の予約/ }).click()
  await expect(page.getByText(/基準日時を .* に進めました（公開 [1-9]\d*件/)).toBeVisible()
})

test('広報管理：投稿の種類は名前を変えられ、使われていなければ削除できる', async ({ page }) => {
  await page.goto('./kouhou/admin/')
  const types = page.locator('#types')
  // 使われている種類は削除できない（確認ダイアログを出さずに理由を表示する）
  await types.getByRole('listitem').filter({ has: page.getByLabel('イベント告知の名前') }).getByRole('button', { name: '削除' }).click()
  await expect(page.getByText(/「イベント告知」は投稿 \d+件.*で使われているため削除できません/)).toBeVisible()
  // 追加 → 名前を変更 → 削除
  await types.getByLabel('新しい投稿種類名').fill('テスト種類')
  await types.getByRole('button', { name: '追加' }).click()
  const input = types.getByLabel('テスト種類の名前')
  await input.fill('テスト種類2')
  await input.press('Enter')
  await expect(page.getByText('種類名を変更しました')).toBeVisible()
  page.once('dialog', (d) => d.accept())
  await types.getByRole('listitem').filter({ has: page.getByLabel('テスト種類2の名前') }).getByRole('button', { name: '削除' }).click()
  await expect(page.getByText('「テスト種類2」を削除しました')).toBeVisible()
  await expect(types.getByLabel('テスト種類2の名前')).toHaveCount(0)
})

test('広報管理：ブランド・アカウント・チャンネルを削除でき、使われていれば止まる。チャンネルは折りたためる', async ({ page }) => {
  await page.goto('./kouhou/admin/')
  // ブランド：使われているものは削除できない／追加したものは削除できる
  await page.getByRole('button', { name: 'ブランド「FSIF」を削除' }).click()
  await expect(page.getByText(/「FSIF」はSNSアカウント \d+件.*で使われているため削除できません/)).toBeVisible()
  const brands = page.locator('#brands')
  await brands.getByPlaceholder('ブランド名').fill('テストブランド')
  await brands.getByPlaceholder('CODE').fill('TB')
  await brands.getByRole('button', { name: '追加' }).click()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'ブランド「テストブランド」を削除' }).click()
  await expect(page.getByText('ブランド「テストブランド」を削除しました')).toBeVisible()

  // アカウント：投稿があるものは削除できない／投稿の無いものは削除できる
  await page.getByRole('button', { name: 'アカウント「FSIF公式X」を削除' }).click()
  await expect(page.getByText(/「FSIF公式X」は投稿 \d+件.*で使われているため削除できません/)).toBeVisible()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'アカウント「FSIF Discord」を削除' }).click()
  await expect(page.getByText('アカウント「FSIF Discord」を削除しました')).toBeVisible()

  // チャンネル：最初は折りたたまれていて、開くと操作できる
  const discord = page.locator('#discord')
  const fsif = discord.locator('section').filter({ hasText: 'FSIF コミュニティ' })
  await expect(fsif.getByLabel('#イベントを投稿先にする')).toBeHidden()
  await fsif.getByText(/全2件・投稿可能/).click()
  page.once('dialog', (d) => d.accept())
  await fsif.getByRole('button', { name: '#イベントを削除' }).click()
  await expect(page.getByText('#イベント を削除しました')).toBeVisible()
  const cb = discord.locator('section').filter({ hasText: 'Cosmo Base コミュニティ' })
  await cb.getByText(/全\d+件・投稿可能/).click()
  await cb.getByRole('button', { name: '#広報管理通知を削除' }).click()
  await expect(page.getByText(/通知先チャンネルのため削除できません/)).toBeVisible()
})

test('広報管理：ホームページのニュース記事を作り、承認して公開できる', async ({ page }) => {
  await page.goto('./kouhou/posts/new/')
  await page.getByLabel(/FSIF ホームページ/).check()
  await page.getByLabel('管理用タイトル').fill('SBS 参加レポート')
  await page.getByLabel('URL用のID').fill('SBS 2026 Report!')
  await expect(page.getByLabel('URL用のID')).toHaveValue('sbs2026report')
  await page.getByLabel('URL用のID').fill('sbs2026-report')
  await page.getByLabel('記事のタイトル').fill('SBS2026に出展しました')
  await page.getByLabel('カテゴリ').selectOption('REPORT')
  await page.getByLabel('本文').fill('一段落目。\n\n## 展示の内容\nFSIFの活動を紹介しました。')
  // 本文の途中に画像を入れる（添付してから「本文に入れる」）
  await page.getByRole('button', { name: '素材を選ぶ' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /観測会の様子/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /1件を添付/ }).click()
  await page.getByRole('button', { name: '「観測会の様子」を本文に入れる' }).click()
  await expect(page.getByLabel('本文')).toHaveValue(/!\[観測会の様子\]\(as-photo-1\)/)
  await expect(page.locator('figure img[alt="観測会の様子"]').last()).toBeVisible()
  // プレビューに見出しとURLが出る
  await expect(page.getByRole('heading', { name: '展示の内容' })).toBeVisible()
  await expect(page.getByText('https://www.fsif.jp/news/sbs2026-report/').last()).toBeVisible()
  await page.getByLabel('予定日時（日本時間）').fill('2026-11-06T12:00')
  await page.getByRole('button', { name: '原稿を作成' }).first().click()
  await expect(page).toHaveURL(/posts\/detail\/\?id=FSIF-WEB-/)
  await page.getByRole('tab', { name: /承認/ }).click()
  await page.getByRole('button', { name: '内容を完了' }).click()
  await page.getByRole('button', { name: 'この日時を承認' }).click()
  await page.getByRole('button', { name: '予約を確定' }).click()
  await page.getByRole('button', { name: 'デモ操作' }).click()
  await page.getByRole('button', { name: /次の予約/ }).click()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.getByText('公開済み').first()).toBeVisible()

  // 公開後に直す：保存 → 内容を完了（自動承認）→ サイトの記事を修正する予定になる
  await page.getByRole('tab', { name: '原稿' }).click()
  await expect(page.getByText('公開中の記事です')).toBeVisible()
  await page.getByLabel('記事のタイトル').fill('SBS2026に出展しました（修正）')
  await page.getByRole('button', { name: /保存/ }).first().click()
  await page.getByRole('tab', { name: /承認/ }).click()
  await page.getByRole('button', { name: '内容を完了' }).click()
  await expect(page.getByText(/サイトの記事を修正します/)).toBeVisible()

  // 取り下げを申請できる
  await page.getByRole('button', { name: '記事の取り下げを申請' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('内容に誤りがあるため')
  await page.getByRole('dialog').getByRole('button', { name: '取り下げを申請' }).click()
  await expect(page.getByText('取り下げを申請しました。承認されるとサイトから取り下げます')).toBeVisible()
  await expect(page.getByText('記事の取り下げ申請')).toBeVisible()
})

test('広報管理：イベントを追加・編集・削除でき、Discord のイベントにも登録できる', async ({ page }) => {
  await page.goto('./kouhou/events/')
  await expect(page.getByRole('heading', { level: 1, name: 'イベント' })).toBeVisible()
  // デモの「公開ミーティング」は Discord に登録済み
  await expect(page.getByRole('listitem', { name: 'Cosmo Base 公開ミーティング' }).getByText(/Discord：.*登録済み/)).toBeVisible()

  await page.getByRole('button', { name: 'イベントを追加' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('イベント名').fill('星空観察オンライン')
  await dialog.getByLabel('ブランド').selectOption({ label: 'Cosmo Base' })
  await dialog.getByLabel('開始').fill('2026-11-20T20:00')
  await dialog.getByRole('switch', { name: 'Discordのイベントにも登録' }).click()
  // 場所を指定するときは場所と終了日時が必要
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.getByText('場所を入力してください')).toBeVisible()
  await dialog.getByRole('radio', { name: 'ボイス・ステージ' }).click()
  await dialog.getByLabel('チャンネル').selectOption({ label: '🔊ラウンジ（ボイス）' })
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog).toBeHidden()
  const row = page.getByRole('listitem', { name: '星空観察オンライン' })
  await expect(row.getByText('Discord：登録待ち')).toBeVisible()
  await expect(row.getByText(/ラウンジ/)).toBeVisible()

  // カレンダーにも出る
  await page.goto('./kouhou/calendar/')
  await expect(page.getByText('星空観察オンライン').first()).toBeVisible()
  await page.goto('./kouhou/events/')

  // 編集
  await row.getByRole('button', { name: '編集' }).click()
  await dialog.getByLabel('イベント名').fill('星空観察オンライン（拡大版）')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('listitem', { name: '星空観察オンライン（拡大版）' })).toBeVisible()

  // 削除
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: '星空観察オンライン（拡大版）を削除' }).click()
  await expect(page.getByRole('listitem', { name: '星空観察オンライン（拡大版）' })).toBeHidden()
})

/** 試験用の小さな PNG（1×1） */
function pngFile(name: string) {
  const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  return { name, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') }
}

test('広報管理：投稿画面で画像をアップロードして添付でき、グループ分けした後も選べる', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('./kouhou/posts/new/')
  await page.getByLabel(/Cosmo Base公式X/).check()
  await page.getByLabel('管理用タイトル').fill('冬の観測会')
  // 投稿画面のアップロード場所に2枚まとめて入れると、そのまま添付される
  await page.locator('input[type=file]').first().setInputFiles([pngFile('星空1.png'), pngFile('星空2.png')])
  const attached = page.getByRole('list', { name: '添付素材' })
  await expect(attached.getByText('星空1')).toBeVisible()
  await expect(attached.getByText('星空2')).toBeVisible()

  // 素材の画面：投稿のタイトルのグループに入っている。別のグループ・ブランドに移す
  await page.goto('./kouhou/assets/')
  await page.getByLabel('グループで絞り込み').selectOption({ label: '冬の観測会（2）' })
  await page.getByRole('button', { name: '選んでグループ分け' }).click()
  await page.getByRole('button', { name: '表示中をすべて選ぶ' }).click()
  await page.getByLabel('移すグループ').fill('観測会の写真')
  await page.getByLabel('ブランド', { exact: true }).selectOption({ label: 'FSIF' })
  await page.getByRole('button', { name: '移す', exact: true }).click()
  await expect(page.getByText('2件をグループ「観測会の写真」・FSIFに移しました')).toBeVisible()

  // 名前を変える
  await page.getByRole('button', { name: 'グループ分けを終える' }).click()
  await page.getByRole('button', { name: /星空1/ }).click()
  await page.getByLabel('素材名').fill('冬の星空')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('素材を更新しました')).toBeVisible()
  await page.keyboard.press('Escape')

  // 別ブランド・別グループに移した後でも、Cosmo Base の投稿から選べる
  await page.goto('./kouhou/posts/new/')
  await page.getByLabel(/Cosmo Base公式X/).check()
  await page.getByRole('button', { name: '素材を選ぶ' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('グループで絞り込み').selectOption({ label: '観測会の写真（2）' })
  await dialog.getByRole('button', { name: '冬の星空' }).click()
  // 選ぶ画面からもアップロードでき、アップロードした画像は選ばれた状態になる
  await dialog.locator('input[type=file]').setInputFiles(pngFile('追加の写真.png'))
  await expect(dialog.getByRole('button', { name: '追加の写真' })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: '2件を添付' }).click()
  await expect(attached.getByText('冬の星空')).toBeVisible()
  await expect(attached.getByText('追加の写真')).toBeVisible()
  expect(errors).toEqual([])
})

test('広報管理：作りすぎた投稿を一覧からまとめて削除でき、公開済みは選べない', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('./kouhou/posts/')
  await page.getByRole('tab', { name: /下書き/ }).click()
  const before = await page.locator('tbody tr').count()
  expect(before).toBeGreaterThan(1)
  await page.getByRole('button', { name: '選んで削除' }).click()
  const boxes = page.locator('tbody input[type=checkbox]:enabled')
  const first = await boxes.nth(0).getAttribute('aria-label')
  await boxes.nth(0).check()
  await boxes.nth(1).check()
  await page.getByRole('button', { name: '削除', exact: true }).click()
  await expect(page.getByText('2件の投稿を削除しました')).toBeVisible()
  await expect(page.locator('tbody tr')).toHaveCount(before - 2)
  await expect(page.getByLabel(first!)).toHaveCount(0)
  // 公開済みは選べない
  await page.getByRole('tab', { name: /公開済み/ }).click()
  await expect(page.locator('tbody input[type=checkbox]').first()).toBeDisabled()

  // 詳細画面からも削除できる
  await page.getByRole('button', { name: '選択をやめる' }).click()
  await page.getByRole('tab', { name: /下書き/ }).click()
  const link = page.locator('tbody a[href*="posts/detail"]').first()
  const postId = (await link.innerText()).trim()
  await link.click()
  await page.getByRole('button', { name: 'この投稿を削除' }).click()
  await expect(page).toHaveURL(/\/kouhou\/posts\/$/)
  await expect(page.getByText(`${postId} を削除しました`)).toBeVisible()
})

test('広報管理：Instagram の投稿は縦横比の合わない画像を余白を足して直せる', async ({ page }) => {
  await page.goto('./kouhou/posts/new/')
  await page.getByLabel(/Cosmo Base Instagram/).check()
  await page.getByLabel('管理用タイトル').fill('縦長の写真')
  await page.getByLabel('本文').fill('観測会 #宇宙 #星空')
  await expect(page.getByText('ハッシュタグ 2 / 30個')).toBeVisible()
  // 1:3 の縦長の画像を作ってアップロード
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 300
    c.height = 900
    c.getContext('2d')!.fillRect(0, 0, 300, 900)
    const b: Blob = await new Promise((r) => c.toBlob((x) => r(x!), 'image/png'))
    return Array.from(new Uint8Array(await b.arrayBuffer()))
  })
  await page.locator('input[type=file]').first().setInputFiles({ name: '縦長.png', mimeType: 'image/png', buffer: Buffer.from(bytes) })
  const check = page.getByRole('list', { name: 'Instagramの画像の確認' })
  await expect(check.getByText(/縦長すぎます（300×900）/)).toBeVisible()
  await check.getByRole('button', { name: '余白を足して直す' }).click()
  await expect(page.getByRole('list', { name: '添付素材' }).getByText('縦長（インスタ用）')).toBeVisible()
  await expect(check.getByText(/縦長すぎます/)).toHaveCount(0)
})

test('広報管理：Instagram はストーリーズを選べ、保存後も形が残る', async ({ page }) => {
  await page.goto('./kouhou/posts/new/')
  await page.getByLabel(/Cosmo Base Instagram/).check()
  await page.getByLabel('管理用タイトル').fill('観測会のストーリーズ')
  await page.getByRole('radio', { name: 'ストーリーズ', exact: true }).click()
  await expect(page.getByText(/ストーリーズには本文は載りません/)).toBeVisible()
  await page.getByRole('button', { name: '素材を選ぶ' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /観測会の様子/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /1件を添付/ }).click()
  await expect(page.getByText(/ストーリーズ（1枚・24時間表示/)).toBeVisible()
  await page.getByRole('button', { name: '原稿を作成' }).first().click()
  await expect(page).toHaveURL(/posts\/detail\/\?id=CB-IG-/)
  await expect(page.getByRole('radio', { name: 'ストーリーズ', exact: true })).toHaveAttribute('aria-checked', 'true')
})

test('広報管理：画像テンプレートをストーリーズの大きさ（9:16）で作れる', async ({ page }) => {
  await page.goto('./kouhou/assets/')
  await page.getByRole('tab', { name: /背景テンプレート/ }).click()
  await page.getByRole('link', { name: '文字を入れて作成' }).first().click()
  await page.getByRole('radio', { name: 'ストーリーズ 9:16' }).click()
  await expect(page.getByText('1080×1920px・Instagram ストーリーズ')).toBeVisible()
  const box = await page.getByRole('application').boundingBox()
  expect(box!.height / box!.width).toBeCloseTo(16 / 9, 1)
  await page.getByRole('button', { name: '投稿用コピーを保存' }).click()
  await expect(page.getByText(/投稿用コピーを保存しました/)).toBeVisible()
  await expect(page.getByRole('radio', { name: 'ストーリーズ 9:16' })).toHaveAttribute('aria-checked', 'true')
})

test('広報管理：宇宙知っトクの回に告知文（.md）を読み込み、投稿と Discord のイベントをまとめて準備できる', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('./kouhou/events/')
  await page.getByRole('tab', { name: '宇宙知っトク' }).click()
  await page.getByRole('link', { name: '宇宙庁ってなに？' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '宇宙庁ってなに？' })).toBeVisible()

  await page.getByRole('button', { name: '告知文を読み込む' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('#imp-file').setInputFiles('tests/e2e/fixtures/shittoku015.md')
  await dialog.getByRole('button', { name: '読み込む' }).click()
  await expect(dialog.getByRole('listitem', { name: 'Discord 前日' })).toBeVisible()
  await expect(dialog.getByLabel('予定日時').nth(1)).toHaveValue('2026-12-01T20:00')
  await expect(dialog.getByText(/まだ無い画像/)).toBeVisible()
  // 告知文のファイル名どおりの画像を入れると、自動で各投稿に付く
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
  await dialog.locator('input[type=file][multiple]').setInputFiles(
    ['discord_event_1600x640.png', '1202_.jpg', 'peatix_1840x900.png', 'instagram_1080x1350.png', 'square_1080x1080.png'].map((name) => ({ name, mimeType: 'image/png', buffer: png })),
  )
  await expect(dialog.getByText('画像はすべてそろっています')).toBeVisible()
  await dialog.getByRole('button', { name: /まとめて作成（投稿 8件）/ }).click()
  await expect(page.getByText(/告知をまとめて準備しました（投稿 8件・Discord のイベント）/)).toBeVisible()

  // 枠の状態：投稿は原稿、Discord のイベントは登録待ち、Peatix はコピー用の文章
  const board = page.getByRole('region', { name: 'Discord' })
  await expect(board.getByRole('listitem', { name: 'Discord 本告知' }).getByText('原稿')).toBeVisible()
  await expect(board.getByRole('listitem', { name: 'Discord イベント登録' }).getByText('予約済み')).toBeVisible()
  await expect(page.getByRole('button', { name: 'イベント名をコピー' })).toBeVisible()
  // CBED はコピー用の文章、CB 1か月予定は開催日・名称・テーマ・形式がそろっていれば済み
  await expect(page.getByRole('listitem', { name: '手動 CBED' }).getByRole('button', { name: 'イベント詳細をコピー' })).toBeVisible()
  await expect(page.getByRole('listitem', { name: '手動 CB 1か月予定' }).locator('span', { hasText: /^済み$/ }).first()).toBeVisible()
  // CB TOP スライダ：サムネイルを上げると済み
  const slider = page.getByRole('listitem', { name: '手動 CB TOPスライダ' })
  await slider.getByLabel('サムネイルの画像').selectOption({ label: 'square_1080x1080' })
  await slider.getByRole('button', { name: 'サムネイルを上げる' }).click()
  await expect(slider.getByText('public/shittoku/15.png', { exact: false }).last()).toBeVisible()
  // 手動の枠を済みにできる
  await page.getByRole('listitem', { name: '手動 Peatix' }).getByLabel('済み').check()
  await expect(page.getByRole('listitem', { name: '手動 Peatix' }).getByText('済み', { exact: true }).first()).toBeVisible()

  // 一覧に戻ると進み具合が出る
  await page.getByRole('link', { name: '宇宙知っトク' }).click()
  await expect(page.getByLabel('Discord 本告知：原稿')).toBeVisible()
  expect(errors).toEqual([])
})

test('広報管理：知っトクの告知文のひな形をそろえ、回ごとに書き換え・追加して、ひな形から原稿を作れる', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  page.on('dialog', (d) => d.accept())
  await page.goto('./kouhou/events/?tab=shittoku')
  // 管理者：ひな形（#015 をもとにした定型文）を直す
  await page.getByRole('button', { name: '告知文のひな形' }).click()
  let dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('list', { name: 'ひな形の一覧' }).getByRole('listitem')).toHaveCount(15)
  await dialog.getByLabel('文章の決まりごと（トーン）').fill('- 親しみやすい「です・ます」\n- 絵文字は1文に1つまで')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('告知文のひな形を保存しました')).toBeVisible()

  // 回ごと：追加の指示・この回だけ書き換え・外す・足す
  await page.getByRole('link', { name: '宇宙庁ってなに？' }).click()
  await page.getByRole('button', { name: /告知文の作り方/ }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('この回の追加の指示').fill('7月の#014以来、約4か月ぶりの再開であることを入れる')
  const dayX = dialog.getByRole('listitem', { name: 'X｜当日リマインド' })
  await dayX.getByRole('button', { name: 'この回だけ書き換える' }).click()
  await dayX.getByLabel('X｜当日リマインド（この回）').fill('今夜{開始時}〜！宇宙知っトク「{テーマ}」🚀\n▶ {リンク:X}\n#宇宙知っトク #宇宙庁')
  await dialog.getByRole('listitem', { name: 'Peatix｜会場・配信設定（配信プラットフォームURL）' }).getByRole('checkbox').uncheck()
  await dialog.getByRole('button', { name: '投稿を足す' }).click()
  await dialog.getByLabel('種類').last().fill('開始1時間前リマインド')
  await dialog.getByLabel('本文').last().fill('あと1時間で宇宙知っトク「{テーマ}」！')
  await dialog.getByRole('button', { name: '保存して依頼文をコピー' }).click()
  await expect(page.getByText('この回の告知文の作り方を保存しました')).toBeVisible()
  const prompt = await page.evaluate(() => navigator.clipboard.readText())
  expect(prompt).toContain('約4か月ぶりの再開')
  expect(prompt).toContain('親しみやすい「です・ます」')
  expect(prompt).toContain('今夜20時〜！宇宙知っトク「宇宙庁ってなに？」🚀')
  expect(prompt).toContain('開始1時間前リマインド')
  expect(prompt).not.toContain('配信プラットフォームURL')
  expect(prompt).toContain('📅 12月2日（水）20:00〜21:00')

  // ひな形から原稿を作る（Claude を使わない）：［…］の残りが分かる
  await page.getByRole('button', { name: '告知文を読み込む' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'ひな形から作る（Claude を使わない）' }).click()
  await expect(dialog.getByRole('listitem', { name: 'X 当日' }).getByRole('textbox', { name: /の本文$/ })).toHaveValue(/今夜20時〜！宇宙知っトク「宇宙庁ってなに？」/)
  await expect(dialog.getByRole('listitem', { name: 'Discord 本告知' }).getByText(/［…］がまだ/)).toBeVisible()
  await expect(dialog.getByRole('listitem', { name: 'Discord 前日' }).getByText(/［…］がまだ/)).toHaveCount(0)
})

test('広報管理：スマホ幅（390px）でどの画面も横にはみ出さない', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  for (const r of ['dashboard/', 'calendar/', 'posts/', 'posts/new/', 'approvals/', 'events/', 'events/?tab=shittoku', 'events/shittoku/?id=ev-st15', 'plans/', 'recurring/', 'assets/', 'analytics/', 'admin/']) {
    await page.goto('./kouhou/' + r)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(over, `${r} が横にはみ出しています`).toBeLessThanOrEqual(1)
  }
  // 広報管理の版
  await expect(page.getByText('内部向けツール・v2')).toBeAttached()
  expect(errors).toEqual([])
  await ctx.close()
})

test('広報管理：ストーリーズの正方形の画像は 9:16 に合わせられ、文字を入れた画像と差し替えられる', async ({ page }) => {
  await page.goto('./kouhou/posts/new/')
  await page.getByLabel(/Cosmo Base Instagram/).check()
  await page.getByLabel('管理用タイトル').fill('当日のストーリーズ')
  await page.getByRole('radio', { name: 'ストーリーズ', exact: true }).click()
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 600
    c.height = 600
    const x = c.getContext('2d')!
    x.fillStyle = '#3355aa'
    x.fillRect(0, 0, 600, 600)
    const b: Blob = await new Promise((r) => c.toBlob((v) => r(v!), 'image/png'))
    return Array.from(new Uint8Array(await b.arrayBuffer()))
  })
  await page.locator('input[type=file]').first().setInputFiles({ name: '正方形.png', mimeType: 'image/png', buffer: Buffer.from(bytes) })
  const check = page.getByRole('list', { name: 'ストーリーズの画像の確認' })
  await expect(check.getByText(/9:16 ではありません（600×600）.*左右が切れます/)).toBeVisible()
  await expect(page.getByText('リンクスタンプは自動投稿では付けられません。')).toBeVisible()
  await check.getByRole('button', { name: /9:16に合わせる/ }).click()
  await expect(check.getByText('「正方形（ストーリーズ用）」は 9:16 です')).toBeVisible()
  // 作った画像は 9:16（本番は 1080×1920。デモはブラウザ内に置くため長辺 1080 に縮める）
  const dims = await page.evaluate(async () => {
    const s = JSON.parse(localStorage.getItem('fsif-pr-demo-v2')!)
    const a = s.assets.find((x: { name: string }) => x.name === '正方形（ストーリーズ用）')
    const img = new Image()
    img.src = a.src
    await img.decode()
    return [img.naturalWidth, img.naturalHeight]
  })
  expect(dims[0] / dims[1]).toBeCloseTo(9 / 16, 2)

  // 原稿にしてから「文字を入れる」→ 9:16 のテンプレートで保存 → 投稿の画像と差し替え
  await page.getByRole('button', { name: '原稿を作成' }).first().click()
  await expect(page).toHaveURL(/posts\/detail\/\?id=CB-IG-/)
  await page.getByRole('list', { name: 'ストーリーズの画像の確認' }).getByRole('link', { name: '文字を入れる' }).click()
  await expect(page.getByRole('radio', { name: 'ストーリーズ 9:16' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('radio', { name: '全体を入れる' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: '投稿用コピーを保存' }).click()
  await page.getByRole('button', { name: '投稿の画像をこれに差し替える' }).click()
  await expect(page).toHaveURL(/posts\/detail\/\?id=CB-IG-/)
  await expect(page.getByRole('list', { name: 'ストーリーズの画像の確認' }).getByText(/投稿用コピー」は 9:16 です/)).toBeVisible()
})

test('広報管理：Instagram はフィードとストーリーズを一緒に作れ、フィードからストーリーズ版も作れる', async ({ page }) => {
  await page.goto('./kouhou/posts/new/')
  await page.getByLabel(/Cosmo Base Instagram/).check()
  await page.getByLabel('管理用タイトル').fill('観測会の告知')
  await page.getByRole('radio', { name: 'フィード＋ストーリーズ' }).click()
  await page.getByRole('button', { name: '素材を選ぶ' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /観測会の様子/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /1件を添付/ }).click()
  // フィードとストーリーズの両方の確認・プレビューが出る
  await expect(page.getByRole('list', { name: 'ストーリーズの画像の確認' })).toBeVisible()
  await expect(page.getByText(/ストーリーズ（1枚・24時間表示/)).toBeVisible()
  await page.getByLabel('本文').fill('観測会のお知らせ #宇宙')
  await page.getByRole('button', { name: '原稿を作成' }).first().click()
  await expect(page.getByText('2件の公開単位を作成しました')).toBeVisible()

  // 一覧に2件（フィードとストーリーズ）
  await page.goto('./kouhou/posts/?q=観測会の告知')
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await expect(page.locator('tbody').getByText('観測会の告知（ストーリーズ）')).toBeVisible()

  // フィードの投稿から「ストーリーズ版を作る」
  await page.locator('tbody a', { hasText: /^観測会の告知$/ }).click()
  await page.getByRole('button', { name: 'ストーリーズ版を作る' }).click()
  await expect(page.getByText(/ストーリーズの原稿を作りました/)).toBeVisible()
  await expect(page.getByRole('radio', { name: 'ストーリーズ', exact: true })).toHaveAttribute('aria-checked', 'true')
})

test('広報管理：Discord の本文の「#チャンネル名」はチャンネルへのリンクとして表示される', async ({ page }) => {
  await page.goto('./kouhou/posts/new/')
  await page.getByLabel(/Cosmo Base Discord/).check()
  await page.getByLabel('管理用タイトル').fill('チャンネル案内')
  await page.locator('#u-acc-cb-dc-ch').selectOption({ label: '#お知らせ' })
  await page.getByLabel('本文').fill('詳しくは #宇宙知っトク と #イベント を見てください。#存在しない はそのまま')
  await expect(page.getByText('リンクになるチャンネル：#宇宙知っトク・#イベント')).toBeVisible()
  await expect(page.getByTitle('#宇宙知っトク へのリンク')).toBeVisible()
  await expect(page.getByTitle('#イベント へのリンク')).toBeVisible()
  await expect(page.getByTitle('#存在しない へのリンク')).toHaveCount(0)
})
