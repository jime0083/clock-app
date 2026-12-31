# オキロヤ(WakeCheckSquat) 要件定義書

作成日: 2026-12-30(既存アプリの要件を /youken-rule でやり直し。problem.txt Problem 57)
この文書が仕様の唯一の正。仕様変更は確定した時点でこの文書を先に更新し、決定日を併記する。
「今のまま」と書いた箇所は、2026-12-30 時点のコードの動きをそのまま仕様とする。

## 1. サービス概要
- コンセプト(2026-12-30 ユーザー決定): **「スクワットで確実に起きる。寝坊していないかをフォロワーがチェック」**
  - 設定した時刻にアラームが鳴り、スクワット10回を終えるまで止まらない目覚ましアプリ
  - 5分以内にスクワットを終えられなかった(寝坊した)日は、本人が許可している場合に限り、連携した本人のXアカウントへ投稿する
- 表現の決まり(2026-12-30。Problem 55・57 の再発防止):
  - アプリ内の文字・App Store の掲載情報・スクリーンショット・審査メモ・サブスクの説明に、罰・恥・圧力・晒しを想起させる言葉を使わない
    - 使わない言葉の例: ペナルティ/罰/Shame/恥/バレる/監視/プレッシャー/晒す/penalty/punish/pressure/watching
    - 使う言い方: 「寝坊していないかをフォロワーがチェック」「起床の習慣づくりを後押し」(合格タイマー /Users/jime0083/gokaku の掲載・審査メモと同じ言い方)
  - コード内部の識別子(関数名・Firestore の項目名 penaltyPosts 等)は利用者に見えないため変更不要
- アプリ名: 日本語「オキロヤ」/ 英語「**WakeCheckSquat**」(2026-12-30 ユーザー決定。旧「Wake or Shame」「WakeCheck」は使わない)
- ハッシュタグ: 日本語 #オキロヤ / 英語 #WakeCheckSquat
- 利用者: 一般公開。朝起きられない人・朝の運動習慣をつけたい人
- 公開範囲(2026-12-30 ユーザー決定): **iPhone のみ・全世界に配信**。表示言語は日本語・英語(端末の言語/アプリ内の言語設定)。Android は対象外(app.config.ts の android 設定は残すが作らない)
- 対応OS(2026-12-30 ユーザー決定): **iOS 17.0 以上**
- 想定規模: 個人開発の初期公開規模(数十〜数千人)。サーバーの毎分処理は users 全件を読む今の作りのまま(規模が増えたら見直す)

## 2. ユーザー種別
| 種別 | できること | ログイン |
|------|-----------|---------|
| 課金中ユーザー | 全機能(アラーム・スクワット・統計・X自動投稿) | Google または Sign in with Apple |
| 管理者・開発者 | 課金なしで全機能。Firestore `adminUsers` に UID を登録 | 同上 |
| 課金切れユーザー | 起動時は課金画面のみ(購入・復元・規約リンク)。サーバーの再通知・X投稿は停止。記録は削除しない(2026-12-30) | 同上 |
| 未課金(初回設定中) | 初回設定を課金画面まで進められる | 同上 |

- 審査用のデモログイン(メール/パスワード・隠し操作)は**置かない**(2026-12-30 ユーザー決定。合格タイマーと同じ形)。審査官は自分の Apple ID で Sign in with Apple を使い、X連携は App Store Connect の Sign-In Information に入れた審査用Xアカウントで行う

## 3. 業務ルール

### 3-1. アラームの鳴らし方(2026-12-30 ユーザー決定)
| 端末 | 鳴らし方 | 備考 |
|------|---------|------|
| iOS 26 以上 | **AlarmKit**(マナーモード・集中モード中でも鳴る) | AlarmKit の許可が必須(3-2) |
| iOS 17〜25 | 今の Notifee のローカル通知(alarm.caf・timeSensitive・30秒おきに10件)+ サーバーの FCM 再通知 | マナーモード中は鳴らない(iOS の制限)。初回設定とホームで案内する |

- 共通: サーバー(checkAlarms・毎分)からの FCM 通知と再通知(5分間)は今のまま両方で行う(課金中・管理者のみ。3-4)
- iOS 26 以上で AlarmKit を使うときは、Notifee のアラーム通知(本体・リングフィラー・再通知)を予約しない(二重に鳴らさない)
- 予備のアラーム(iOS 26 以上): 鳴る時刻から5分の間、**30秒おき**に鳴り直す予備のアラームを予約する(+30秒〜+4分30秒の9件)。スクワットが完了したら、残りの予備をまとめて取り消す
  - 停止ボタン(システムが必ず出す)を押すと stopIntent でアプリが開き、スクワット画面になる。アプリを閉じても30秒後に予備が鳴る
  - アラームを止める方法は「スクワットの完了」と「鳴り始めてから5分の経過」だけ。アプリ側でほかの止め方(スヌーズ・アプリ内の停止ボタンなど)を作らない(2027-01-01 ユーザー決定。システムの停止ボタンは消せないため、押してもアプリが開き予備が鳴り直す作りで止まらないようにする)
  - 5分を過ぎたら予備は鳴らない(寝坊として判定済みのため)
- 予約の方式(2026-12-31 ユーザー決定。33-1 の調査で、繰り返し予約は秒を指定できないと確認):
  - 本体: Schedule.relative(時・分 + 曜日の毎週の繰り返し)で1回予約する。アプリを開かなくても iOS が鳴らし続ける。起床時刻・曜日を変えたときだけ取り消して予約し直す
  - 予備(30秒おき9件): 「次に鳴る1回」の分だけ Schedule.fixed(日時指定・1回限り)で予約する。スクワット完了・寝坊の確定(5分経過)・アプリを開いたとき・設定の変更のたびに、残りを取り消して次の回の分を予約し直す
  - 2回続けてアプリを一度も開かないと、2回目は予備が無く本体だけが鳴る(本体は必ず鳴る)。この点は了承済み
- **未確認**:
  - 同時に予約できるアラームの件数の上限(上限があることは公式に記載があるが件数は非公開。上の方式なら常に約10件)
  - (確認済み 2027-01-01 Work 9) alarm.caf を AlertSound.named で鳴らせる。ロック中・マナーモード・集中モードで鳴る。停止ボタン・音量ボタン・上スワイプのどれでもスクワットせずに止まらない。何もしないと5分で鳴りやむ
- アラーム音はバンドルの alarm.caf / アラーム音.m4a のみ(CLAUDE.md ルール6)

### 3-2. AlarmKit の許可(iOS 26 以上。2026-12-30 ユーザー決定)
- 初回設定で許可を求め、**許可するまで先に進めない**
  - 注意(2026-12-30 ユーザーに説明済み): 許可を必須にする作りは審査(5.1.1)で指摘される可能性がある。それを承知のうえでの決定
- 初回設定のあとに設定アプリで許可をオフにされた場合: 起動時・復帰時に「アラームの許可が必要です」と設定アプリを開くボタンだけの案内画面を出し、許可されたらホームへ戻る。案内画面の間は Notifee の通知で鳴らす(鳴らないまま寝坊判定されることを防ぐ)
- iOS 17〜25 では AlarmKit の許可は求めない(代わりにマナーモードの案内)

### 3-3. スクワットと寝坊の判定(判定は今のまま・寝坊の数え方は2026-12-30変更)
- アラームが鳴ってから5分以内にスクワット10回(キャリブレーションの閾値より緩く判定。CLAUDE.md ルール1)
- 5分以内に終わらなかった、またはスクワット画面のタイマーが切れた場合は寝坊
- 寝坊の日数は users.stats(totalFailures / monthlyFailures)に数える(投稿の有無に関係なく数える)
- **寝坊の日数はサーバーで数える**(2026-12-30 ユーザー決定): checkSquatCompletion が寝坊と判定した時点で、1回のアラームにつき1回だけ加算する(月は利用者のタイムゾーンで判定し、月が変わったら monthlyFailures を数え直す)。アプリ側の寝坊の加算(historyService の stats.totalFailures / monthlyFailures の加算)はやめ、二重に数えない
  - 理由: 今のアプリ側の加算は、スクワット画面を開いたまま時間切れになったときだけ数えられ、アプリを開かずに寝過ごした日が数えられない
  - スクワット回数(totalSquats / monthlySquats)と起床の履歴(history)の記録は今のまま
  - 「今月」の判定(stats.currentMonth "YYYY-MM")は、アプリは端末のローカルの年月、サーバーは settings.timezone の年月にそろえる(2026-12-30。以前のアプリは UTC の月で判定しており、日本では毎月1日 0:00〜9:00 にずれていた)。月が変わったら、先に書いた側が currentMonth を新しい月にし monthlyFailures・monthlySquats を数え直す

- オフラインでスクワットを終えた場合(2027-01-01 ユーザー決定・Problem 67): サーバーの判定は今のまま(鳴らしてから5分の時点で完了の記録が届いていなければ寝坊)。アプリはスクワットの完了・寝坊の確定で、記録の書き込みの成否を待たずに必ずアラームを止める。ホームに機内モードの案内を出す(4-2)

### 3-4. X への自動投稿(2026-12-30 ユーザー決定)
- 投稿する条件(すべて満たすとき): 寝坊した かつ 投稿を許可(settings.autoPostConsent=true) かつ X連携済み かつ 課金中(期限+3日の猶予内)または管理者
- 投稿のタイミング: 今のまま(checkSquatCompletion・毎分。鳴ってから5分を過ぎた、またはアプリが失敗を記録した時点)
- 投稿文(日本語):
  ```
  本日{時刻}に起きる予定でしたが寝坊しました
  明日は寝坊しないようにします
  #寝坊してないかフォロワーがチェック
  #スクワットで確実に起きる目覚ましアプリ
  #オキロヤ
  #今月{N}回目の寝坊
  #累計{M}回目の寝坊
  ```
- 投稿文(英語。言語設定が en の利用者):
  ```
  I planned to wake up at {time} today, but I overslept.
  I won't oversleep tomorrow.
  #FollowersCheckIfIOverslept
  #SquatAlarmThatWakesYouUp
  #WakeCheckSquat
  Overslept {N} times this month
  Overslept {M} times in total
  ```
- 英語の回数の行は、回数が1のときは "time"、2以上は "times"(例: "Overslept 1 time this month" / "Overslept 3 times in total")(2026-12-30 ユーザー決定)
- {時刻}/{time} = 設定したアラーム時刻(HH:mm)。{N} = その月(利用者のタイムゾーン)の寝坊日数(今回を含む。投稿OFFの日も数える。ホームの「今月の寝坊日数」と同じ数)。{M} = 登録してからの寝坊日数(今回を含む。ホームの「累計寝坊日数」と同じ数)。半角数字
- 回数が毎回変わるため、同じ文の連続投稿として X に拒否されない。今の「末尾にローカル日時を付ける」処理(Problem 52)は回数の行で置き換える
- 文字数: X の重み付き文字数で最大 日本語194・英語211(上限280。2026-12-30 計算で確認)
- URL は入れない(URL付きは X API の費用が高い。合格タイマーの確認 2026-12-12: https://docs.x.com/x-api/getting-started/pricing)
- 投稿の失敗・トークン切れの扱いは今のまま(リフレッシュ・needsReauth)
- X の連携を解除したら投稿の許可(settings.autoPostConsent)も OFF にする。設定から連携し直したときは、アカウントの確認のあとに初回⑧と同じ投稿の許可を出す(2026-12-30 ユーザー決定。Problem 62)

### 3-5. 課金(2026-12-30 ユーザー決定)
- 月額200円・年額2,000円(RevenueCat。今のまま)。管理者は無料
- 課金切れの判定
  - アプリ: 起動時・復帰時に RevenueCat で確認し、有効でなければ課金画面のみを表示する(管理者を除く)
  - サーバー: アプリが保存した有効期限(users.subscription.expiresAt)で判定する。**期限の3日後まで**は課金中として扱う(自動更新後にアプリを開くまで期限が古いままのため)。期限切れ・未保存の人は、アラームの FCM 通知・再通知と X 投稿の対象から外す(管理者を除く)
  - アプリは起動時・復帰時・購入時・復元時に、RevenueCat から取った期限と状態を users.subscription に保存する
  - RevenueCat の Webhook は Pro プランのみ(2026-12-30 確認: https://www.revenuecat.com/docs/integrations/webhooks)のため使わない
- 端末側で期限を書き換えられても、その人のアラームと投稿が動くだけで他の人には影響しない(2026-12-30 了承)

## 4. 画面仕様
UIは極力変更しない(2026-12-30 ユーザー指示)。新しく足す画面・項目は、今ある画面の部品・スタイル(src/screens/setup/styles.ts 等)をそのまま使う。下表で「今のまま」の画面は見た目・動きを変えない。

### 4-1. 画面の流れ
起動 → (初回のみ)言語選択 → ログイン → 初回設定(①〜⑧)→ ホーム
- 課金切れ(管理者を除く): ログイン後は課金画面のみ
- アラームの5分間: スクワット画面(今のまま)
- iOS 26 以上で AlarmKit の許可がオフ: 許可の案内画面のみ(3-2)

### 4-2. 画面仕様表
| 画面 | 表示・操作 | 初期状態・エラー | 戻る |
|---|---|---|---|
| 言語選択 | 今のまま | 今のまま | なし |
| ログイン | 今のまま。**デモログインの隠し操作を削除** | 今のまま | なし |
| 初回① 起床時刻 | 今のまま | 今のまま | なし |
| 初回② 曜日 | 今のまま | 今のまま | ① |
| 初回③ アラームの許可(新規) | iOS 26 以上: 説明「設定した起床時刻に目覚ましアラームを鳴らすために使用します。画面ロック中やマナーモード中でも、設定した時刻にアラーム音を鳴らし、ロック画面にアラームを表示します。」/ "Used to ring your wake-up alarm at the time you set. Even while the screen is locked or Silent Mode is on, it plays the alarm sound and shows the alarm on the Lock Screen at the time you set."(許可ダイアログ NSAlarmKitUsageDescription と同じ内容。2026-12-31 決定)と「許可する」。iOS 17〜25: 「マナーモード中はアラームが鳴りません。寝る前にマナーモードを解除してください」と「次へ」 | iOS 26 以上で拒否された場合: 「アラームを鳴らすには許可が必要です」/ "Permission is required to ring the alarm"(英語は 2026-12-31 決定)と設定アプリを開くボタン。許可されるまで次へ進めない | ② |
| 初回④ キャリブレーション | 今のまま | 今のまま | ③ |
| 初回⑤ 課金 | 今の画面構成のまま。「できること」3項目の文言のみ変更: ①スクワット10回を終えるまで鳴り続けるアラームで確実に起床 ②寝坊した日は連携したXに自動投稿(許可した場合のみ)、寝坊していないかをフォロワーがチェック ③スクワット回数・寝坊日数の記録とヘルスケアへの保存 | 今のまま | なし(閉じても次回は課金画面から) |
| 初回⑥ X連携(変更) | 「Xと連携」ボタン。**スキップ(後で設定する)と戻るは置かない** | 取り消し・失敗: エラーと再試行(今の表示) | なし |
| 初回⑦ アカウントの確認(新規) | 連携するXアカウントのアイコン・@ユーザー名、「このアカウントで連携」/「別のアカウントにする」 | アイコンが無い場合は人型アイコン | 「別のアカウントにする」で⑥の認可をやり直す |
| 初回⑧ 投稿の許可 | 今の画面(AutoPostConsentStep)。例文を3-4の新しい文面に、説明文を新しいコンセプトの言い方に変更。「許可する」/「許可しない」、「設定でいつでも変えられます」 | どちらを選んでもホームへ | なし |
| ホーム | 今のまま。**デモ投稿ボタンを削除**。iOS 17〜25 の端末のみ、マナーモードの案内を1行出す(今のカードのスタイル)。すべての端末に、機内モードの案内「寝るときは機内モードにしないでください。インターネットにつながっていないと、スクワットの完了が記録されず寝坊と数えられます」/ "Please don't turn on Airplane Mode while you sleep. Without an internet connection, your squats can't be recorded and it will count as oversleeping." を同じ部品で出す(2027-01-01 決定・Problem 67) | 今のまま | なし |
| メニュー(設定) | 今の項目に加え、「寝坊時にXへ自動投稿する」(英語 "Auto-post to X when I oversleep"。今の autoPost.settingLabel)の ON/OFF を直接置く(X未連携なら押せず「先にXと連携してください」)。X の再連携は⑦と同じ確認を通す | 保存失敗: 元に戻してエラー表示(今の SNS連携設定のトグルと同じ) | 閉じる |
| SNS連携設定 | 今のまま(文言のみ変更)。連携の解除で投稿の許可も OFF。再連携は ⑦ アカウントの確認 → ⑧ 投稿の許可 を通してから保存(Problem 62) | 取り消し・失敗では今の連携のまま | 閉じる |
| 課金画面(課金切れ) | ⑤と同じ画面 | 購入・復元に成功したらホームへ | なし |
| AlarmKit 許可の案内画面(新規) | 「アラームの許可が必要です」と設定アプリを開くボタン | 許可されたらホームへ | なし |
| スクワット画面・週のふりかえり・アラーム設定・キャリブレーション・言語設定・退会 | 今のまま | 今のまま | 今のまま |

- ログイン画面・課金画面のタグライン3行目(auth.tagline3 / pay.tagline3): 日本語「スクワット10回とフォロワーからのチェックで寝坊を防ぐ」/ 英語「10 squats and your followers' check help you avoid oversleeping」(2026-12-30 ユーザー決定。旧「絶対に起きれる目覚ましアプリ」は掲載情報の正確さ(Guideline 2.3)の観点で使わない)
- 最小端末(iPhone SE 幅375pt)で、新しい画面・項目のボタンが隠れないこと(必要ならスクロール)

## 5. データモデル(Firestore)
| パス | 主な項目 | 説明 |
|------|---------|------|
| users/{uid} | profile, settings{alarmTime, alarmDays, customAlarmSound(未使用), calibration, language, setupCompleted, timezone, autoPostConsent}, snsConnections.x{connected, accessToken, refreshToken, connectedAt, username, needsReauth}, stats{totalFailures, monthlyFailures, currentMonth, totalSquats, monthlySquats}, subscription{isActive, plan, expiresAt, purchasedAt}, fcmToken, lastAlarmSentAt, lastAlarmOccurrence, alarmAcknowledgedAt, squatCompletedAt, alarmFailedAt, penaltyPostedAt | 今のまま。subscription.expiresAt をアプリが RevenueCat の値で更新する(3-5。2026-12-30 追加)。stats の寝坊日数はサーバーが加算する(3-3。2026-12-30 変更) |
| users/{uid}/history/{id} | date, alarmTime, success, squatCount, completedAt, penaltyPosted, penaltyPostId | 今のまま |
| alarmHistory / penaltyPosts | サーバーのみ | 今のまま |
| adminUsers/{docId} | uid, email, role, createdAt | 今のまま(クライアント書き込み不可) |

**アクセス権限方針:** 今の firestore.rules のまま(本人のみ users/{uid} と history を読み書き、adminUsers は本人分の読み取りのみ、サーバー専用コレクションはクライアント不可)。subscription の書き込みは本人に許す(3-5 の了承どおり)

## 6. 外部サービス・API
| サービス | 用途 | 料金(確認日・出典) | 規約上の制約 | 秘密情報の置き場所 |
|---------|------|------------------|------------|----------------|
| X API v2 | 本人のXアカウントへの寝坊投稿(OAuth 2.0 PKCE) | 従量課金。ポスト作成 $0.015/件、URL付き $0.20/件(2026-12-12 合格タイマーで確認: https://docs.x.com/x-api/getting-started/pricing) | 自動投稿は本人の明示的な許可がある場合のみ | Client ID は .env / Functions の環境変数。トークンは users の snsConnections.x(サーバーで使用) |
| RevenueCat | サブスク | 無料枠あり(MTR $2.5k まで。2026-12-30 https://www.revenuecat.com/pricing/)。Webhook は Pro のみ | — | 公開 SDK キーのみアプリに置く |
| Firebase(Auth・Firestore・Functions・FCM) | 認証・データ・毎分処理・通知 | 今のまま | — | GoogleService-Info.plist(公開前提の設定)、Functions の .env |
| Apple AlarmKit | iOS 26 以上のアラーム | 無料。特別な entitlement 不要(Apple 公式ドキュメント。problem.txt Problem 56 に出典) | NSAlarmKitUsageDescription 必須 | — |
| Apple HealthKit | スクワットをワークアウトとして保存 | 今のまま | 今のまま | — |

- 利用規約・プライバシーポリシー・お問い合わせ: 全アプリ共通のページ(https://jime0083.github.io/okiroya-support/terms-of-service.html ・ privacy-policy.html ・ contact.html)。オキロヤが扱う情報(X の認証情報・ヘルスケアのワークアウト・モーションセンサー)は共通ページの「SNSその他の外部サービスとの連携」「ヘルスケアデータ」の項目に含まれる(2026-12-30 確認)

## 7. 技術スタック(確定。変更にはユーザー承認必須)
- React Native(Expo SDK 55)・TypeScript・新アーキテクチャ
- Firebase Authentication(Google / Apple)・Firestore・Cloud Functions(asia-northeast1・毎分のスケジュール)・FCM
- Notifee(iOS 17〜25 のアラーム通知)・expo-audio(アラーム音のループ)
- AlarmKit(iOS 26 以上。ローカル Expo モジュール modules/alarm-kit の Swift。弱リンクし #available(iOS 26.0, *) で分岐)
- Core Motion(expo-sensors)・HealthKit(@kingstinct/react-native-healthkit)
- RevenueCat(react-native-purchases)
- react-i18next / expo-localization(日本語・英語)
- iOS のデプロイターゲット 17.0(2026-12-30)
- ios/ は Git 管理外の生成物。作り直しで戻る設定は config plugin で自動化する(Phase 29)

## 8. 非機能要件
- 費用: X API の従量課金(寝坊1回 $0.015)。課金切れの人には投稿しないことで抑える
- セキュリティ: 秘密情報はコミットしない。Functions のテスト用窓口(testAlarm)は API キー必須(今のまま)。投稿系のテスト窓口・審査用デモ関数は削除する(2026-12-30)
- 輸出コンプライアンス: 独自の暗号化は使わない。Info.plist に ITSAppUsesNonExemptEncryption = false(2026-12-30)
- 対応端末: iPhone・iOS 17.0 以上。最小 iPhone SE(幅375pt)
- スクワット検知の見逃しゼロ(CLAUDE.md ルール1)
- 許可ダイアログの説明文(Info.plist の Purpose String)は日本語と英語(端末の言語で出し分け。Expo の locales)。2027-01-01 決定:
  | キー | 日本語 | 英語 |
  |------|--------|------|
  | NSAlarmKitUsageDescription | 設定した起床時刻に目覚ましアラームを鳴らすために使用します。画面ロック中やマナーモード中でも、設定した時刻にアラーム音を鳴らし、ロック画面にアラームを表示します。(初回③の説明と同じ) | Used to ring your wake-up alarm at the time you set. Even while the screen is locked or Silent Mode is on, it plays the alarm sound and shows the alarm on the Lock Screen at the time you set. |
  | NSHealthShareUsageDescription | スクワット運動の履歴を表示するために、ヘルスケアデータへのアクセスを許可してください。 | Allow access to Health data to show your squat exercise history. |
  | NSHealthUpdateUsageDescription | スクワット運動をワークアウトとして記録するために、ヘルスケアデータへの書き込みを許可してください。 | Allow writing to Health data to record your squats as workouts. |
  | NSMotionUsageDescription | アラーム停止のためのスクワット運動を検知するために、モーションセンサー（加速度センサー）を使用します。例: アラーム鳴動中に体の上下動を計測し、規定回数のスクワット完了を判定してアラームを止めます。 | Uses the motion sensor (accelerometer) to detect the squats that stop the alarm. For example, while the alarm is ringing, it measures your up-and-down movement and stops the alarm when you finish the required number of squats. |

## 9. 開発プロセス(ハーネス)
- 各タスクは **okiroya-impl**(実装担当)が実装し、**okiroya-review**(レビュー担当)が型チェック・lint・Jest(アプリ・functions)と、ネイティブを変えたタスクではシミュレータでのビルドで検証する
- 利用者に見える文言・審査に関わるタスクは **okiroya-store-check**(審査・文言の確認担当)も確認する
- **okiroya-review の合格をもってタスク完了とする**(【軽】は CLAUDE.md の例外どおり)
- テストは本番データを汚さない環境(Jest のモック・Firestore エミュレータ)で行う。本番確認は読み取りのみ
- 実機での確認(ロック画面・マナーモード・課金・X投稿)は manual-work でユーザーが Xcode から iPhone に入れて行う
- タスク一覧は progress.txt、手動作業は manual-work.txt、問題は problem.txt で管理する

## 10. フェーズ計画
| Phase | 内容 |
|-------|------|
| 29 | 環境(デプロイターゲット17.0・暗号化キー・作り直しで戻る設定の自動化・画面の状態を作るスクリプト) |
| 30 | 審査対応(文言の置き換え・デモの削除・新しい投稿文と回数) |
| 31 | 初回設定の流れ(順番変更・X連携のスキップ削除・アカウント確認・メニューの自動投稿 ON/OFF) |
| 32 | 課金切れ(期限の保存・課金画面のみ・サーバーの判定) |
| 33 | アラーム(AlarmKit の調査・本実装・振り分け・予備の取り消し・許可と案内画面) |
| 27 | テスト(今回の追加分) |
| 28 | ビルド・提出(審査メモ・Resolution Center への返信) |
