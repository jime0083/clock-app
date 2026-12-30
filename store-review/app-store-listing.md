# App Store 掲載情報(下書き・progress 30-9)

作成日: 2026-12-30(progress 30-9。okiroya-store-check の確認後に App Store Connect へ入力する)
参照した仕様: requirements.md 1(サービス概要・使わない言葉)・3-1(アラームの鳴らし方)・3-4(X自動投稿)・3-5(課金)・6(外部サービス・共通ページ)
参考: 合格タイマー(/Users/jime0083/gokaku)の `store-review/app-store-listing.md`(審査通過済み)と同じ構成・言い方。中身はオキロヤの仕様に合わせた
下書きのみで、公開前にユーザーが読んで OK を出す

文字数の数え方: Python の `len()`(1文字=1。日本語・英語とも同じ数え方)。App Store Connect の実際の入力欄で、文字数カウンターと最終的に一致するか確認すること(未確認)

---

## 日本語版

### アプリ名(30文字以内)

```
オキロヤ
```

### サブタイトル(30文字以内)

```
スクワットで確実に起きる目覚まし
```

### プロモーション用テキスト(170文字以内)

App Store Connect では配信中でも差し替えられる文言(審査なしで更新可能な欄)。

```
設定した時刻にアラームが鳴り、スクワット10回を終えるまで止まりません。5分以内に終わらなかった日は、本人が許可した場合のみ連携したXへ投稿し、フォロワーが寝坊していないかをチェックできます。起床と運動の習慣づくりを後押しします。
```

### 説明(4000文字以内)

```
【オキロヤとは】
オキロヤは、スクワットで確実に起きる目覚ましアプリです。設定した時刻にアラームが鳴り、スクワット10回を終えるまで止まりません。5分以内に終わらなかった(寝坊した)日は、本人が許可している場合に限り、連携した本人のXアカウントへ投稿し、フォロワーが寝坊していないかをチェックできます。起床と運動の習慣づくりを後押しするアプリです。

【主な機能】

■ 確実に起きるスクワットアラーム
設定した時刻にアラームが鳴り、スクワット10回を終えるまで止まりません。加速度センサーでスクワットの動きを検知します。

■ 寝坊チェック(任意・Xへの自動投稿)
Xアカウントを連携すると、寝坊した日(5分以内にスクワット10回を終えられなかった日)に、本人が許可した場合のみ、連携した本人のXアカウントへ自動で投稿し、フォロワーが寝坊していないかをチェックできます。許可するかどうかは設定でいつでも変更できます。許可してもしなくても、ほかの機能が使えなくなることはありません。投稿文は本人についての一人称の文章で、ほかの人には触れません。

■ 記録とヘルスケア連携
スクワット回数・寝坊日数を記録し、ふりかえりで確認できます。完了したスクワットは Apple ヘルスケアに運動として自動で保存されます。

【アラームの鳴り方】
・iOS 26以上: AlarmKitを使用し、マナーモードや集中モード中でも鳴ります(初回設定でアラームの許可が必要です)
・iOS 17〜25: 通知でアラームを鳴らします。マナーモード中は鳴りませんので、就寝前にマナーモードの解除をおすすめします

【こんな方におすすめ】
・二度寝がやめられない方
・朝の運動習慣を身につけたい方
・起床の習慣づくりを後押ししてほしい方

【サブスクリプションについて】
オキロヤ 月額プラン(¥200/月)／ 年額プラン(¥2,000/年)
・お支払いは購入確定時にApple IDアカウントに請求されます。
・購読は自動更新されます。現在の期間終了の24時間前までに自動更新をオフにしない限り、期間が自動的に更新され、更新料金が請求されます。
・購読の管理・自動更新の解除は、購入後にApp Storeアカウント設定から行えます。

ご利用にはGoogleアカウントまたはApple IDでのログインが必要です。

■対応環境
iPhone(iOS 17.0以上)

利用規約・プライバシーポリシーは、アプリのメニューからも確認できます。

■利用規約(Terms of Use)
https://jime0083.github.io/okiroya-support/terms-of-service.html

■プライバシーポリシー
https://jime0083.github.io/okiroya-support/privacy-policy.html
```

### キーワード(100文字以内、カンマ区切り)

```
目覚まし,アラーム,スクワット,二度寝防止,運動,健康,フィットネス,習慣,起床,ヘルスケア,ワークアウト,早起き,X連携
```

---

## 英語版(English)

### App Name(30 characters max)

```
WakeCheckSquat
```

### Subtitle(30 characters max)

```
Squat Alarm That Wakes You Up
```

### Promotional Text(170 characters max)

```
The alarm won't stop until you finish 10 squats. If you oversleep, an optional post lets your followers check - only if you allow it. Build a healthy wake-up habit.
```

### Description(4000 characters max)

```
[What is WakeCheckSquat?]
WakeCheckSquat is an alarm app that helps you wake up reliably: the alarm rings at the time you set, and it won't stop until you finish 10 squats. On a day you don't finish in time (oversleeping), the app can post a short note to your own linked X account - but only if you've allowed it - so your followers can check whether you overslept. It's designed to help you build a healthy wake-up and exercise habit.

[Key Features]

- Squat Alarm That Really Wakes You Up
The alarm rings at the time you set and won't stop until you finish 10 squats, detected with your device's motion sensor.

- Oversleep Check (optional, posts to X)
Link your X (Twitter) account, and if you allow it, the app posts to your own X account whenever you oversleep (don't finish 10 squats within 5 minutes), so your followers can check whether you overslept. You can turn this on or off at any time in Settings. No other feature is limited whether you allow it or not. The post is written about yourself only, in the first person, and never mentions anyone else.

- History and Apple Health
Your squat counts and oversleep days are recorded so you can look back on your progress. Completed squats are automatically saved to Apple Health as a workout.

[How the Alarm Rings]
- iOS 26 or later: Uses AlarmKit, so it rings even in Silent mode or Focus. You'll be asked to allow the AlarmKit permission during setup.
- iOS 17-25: Rings using a local notification. It will NOT ring in Silent mode, so please turn off Silent mode before going to sleep.

[Who Is This For?]
- People who can't stop hitting snooze
- Those who want to build a morning exercise habit
- Anyone who wants support building a wake-up habit

[Subscription]
WakeCheckSquat Monthly Plan (¥200/month) / Yearly Plan (¥2,000/year)
- Payment will be charged to your Apple ID account at confirmation of purchase.
- The subscription automatically renews unless auto-renew is turned off at least 24 hours before the end of the current period; your account will be charged for renewal within 24 hours prior to the end of the current period.
- You can manage subscriptions and turn off auto-renewal in your App Store account settings after purchase.

Signing in with a Google account or Apple ID is required to use the app.

[Compatibility]
iPhone (iOS 17.0 or later)

Terms of Use and Privacy Policy are also available from the in-app menu.

Terms of Use (EULA):
https://jime0083.github.io/okiroya-support/terms-of-service.html

Privacy Policy:
https://jime0083.github.io/okiroya-support/privacy-policy.html
```

### Keywords(100 characters max, comma-separated)

```
alarm,wake up,squat,morning,no snooze,exercise,fitness,health,workout,habit,oversleep,x
```

---

## 文字数(Python `len()` で確認。2026-12-30)

| 欄 | 上限 | 日本語版 | 英語版 |
|---|---|---|---|
| アプリ名 | 30 | 4文字 | 14文字 |
| サブタイトル | 30 | 16文字 | 29文字 |
| プロモーション用テキスト | 170 | 115文字 | 164文字 |
| 説明 | 4000 | 1,221文字 | 2,568文字 |
| キーワード | 100 | 61文字 | 87文字 |

## requirements.md との対応

| 掲載内容の箇所 | requirements.md の根拠 |
|---|---|
| アプリ名・サブタイトル・コンセプトの言い方(「スクワットで確実に起きる」「寝坊していないかをフォロワーがチェック」) | 1(サービス概要・アプリ名・使わない言葉の決まり) |
| 寝坊チェックは本人の許可がある場合のみ・設定でいつでもオフにできる・許可の有無で他の機能が減らない | 3-4(Xへの自動投稿の条件)・4-2(初回⑧投稿の許可・メニューのON/OFF) |
| iOS 26以上はAlarmKitでマナーモード・集中モード中でも鳴る/iOS 17〜25は通知でマナーモード中は鳴らない | 3-1(アラームの鳴らし方) |
| サブスクリプションの価格・自動更新・管理方法のブロック | 3-5(課金)・archive.txt Work 8.3(Guideline 3.1.2 対応で既に提出・受理済みの文面) |
| 利用規約(EULA)・プライバシーポリシーのURL | 6(外部サービス・共通ページ) |
| 対応端末(iPhone・iOS 17.0以上) | 1(対応OS)・8(非機能要件) |
| カスタムアラーム音など未実装の機能は書いていない | CLAUDE.md ルール6(アラーム音設定機能は実装しない) |

## 未確認・ユーザー確認事項

- 各欄の文字数上限(30/30/170/4000/100)は App Store Connect の一般的な上限として知られている値を使った。実際に入力する画面の文字数カウンターで最終確認すること(本タスクでは未確認)
- キーワード欄は Apple の公式ドキュメント上は文字数制限(100文字)だが、念のため UTF-8 バイト数も確認しておくこと(日本語版: 61文字/157バイト、英語版: 87文字/87バイト。いずれも100を超えていない)
- 絵文字の有無など見た目の調整はユーザーの好みで変えてよい(仕様上の制約ではない)
