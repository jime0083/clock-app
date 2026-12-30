# 審査用メモ・Resolution Center への返信(下書き)

作成日: 2026-12-30(progress 30-9 で requirements.md に合わせて仕上げる。提出前に okiroya-store-check で確認する)
参考: 合格タイマー(/Users/jime0083/gokaku/docs/review/app-review-notes.md。審査通過済み)と同じ構成・言い方
貼る場所: Notes 欄には「Notes に貼る英文」だけを貼る。審査用Xアカウントのパスワードは Sign-In Information 欄に直接入れ、このファイルには書かない

---

## Notes に貼る英文

```
OKIROYA (WakeCheckSquat) - App Review Notes

OVERVIEW
Okiroya is an alarm app that helps users wake up reliably: when the alarm
rings, the user stops it by doing 10 squats, detected with the device's
motion sensor and recorded to Apple Health as a workout. As an optional
accountability feature, if the user did not finish the squats within 5
minutes (overslept), the app can post a short note to the user's OWN linked
X (Twitter) account so that their followers can check whether they overslept.
This post is made only if the user explicitly allows it, and it can be
turned off at any time in Settings.

1) SIGN-IN
   The app offers "Sign in with Apple" and "Sign in with Google" only.
   Please sign in with your own Apple ID. No demo account is needed.

2) SUBSCRIPTION (TESTABLE IN SANDBOX)
   During onboarding the app shows the subscription screen (Monthly JPY 200 /
   Yearly JPY 2,000) with "Restore Purchases", the auto-renewal terms, and
   links to the Terms of Use (EULA) and Privacy Policy. Please complete a
   Sandbox purchase to continue.

3) X (TWITTER) ACCOUNT LINK
   After subscribing, the app asks the user to link an X account (OAuth 2.0
   PKCE in the system browser), then shows the account (icon and @username)
   to confirm. Please use the X account provided in the Sign-In Information
   fields. Two-factor authentication is disabled on that account.

4) PERMISSION FOR THE OVERSLEEP POST (OPT-IN / OPT-OUT)
   Right after linking X, the app shows the exact text that would be posted
   and asks "Allow" or "Don't allow". The default is OFF; nothing is posted
   unless the user taps "Allow". Both choices lead to the Home screen and do
   not limit any paid feature.
   To turn it off later: open the menu > "Auto-post to X when
   overslept" switch. It can also be changed in "SNS connection".

5) WHAT GETS POSTED, AND WHEN
   Only when ALL of these are true: the user overslept (did not finish 10
   squats within 5 minutes of the alarm), the user allowed posting, the X
   account is linked, and the subscription is active. The text posted to the
   user's own account is (Japanese users):

   本日{時刻}に起きる予定でしたが寝坊しました
   明日は寝坊しないようにします
   #寝坊してないかフォロワーがチェック
   #スクワットで確実に起きる目覚ましアプリ
   #オキロヤ
   #今月{N}回目の寝坊
   #累計{M}回目の寝坊

   Users with English settings get this English text instead:

   I planned to wake up at {time} today, but I overslept.
   I won't oversleep tomorrow.
   #FollowersCheckIfIOverslept
   #SquatAlarmThatWakesYouUp
   #WakeCheckSquat
   Overslept {N} times this month
   Overslept {M} times in total

   ({時刻} in the Japanese text and {time} in the English text are both the
   user's alarm time; {N} and {M} are the user's oversleep counts this
   month / in total. In the English text, the count line uses the singular
   "time" when the count is 1 and "times" when it is 2 or more, e.g.
   "Overslept 1 time this month" / "Overslept 3 times in total".)
   The post is written in the first person by and about the user only. It
   never mentions or tags anyone else.

6) HOW TO TRY THE ALARM
   Set the alarm 1-2 minutes ahead and lock the device. When it rings, open
   the app and do 10 squats while holding the phone (or wait 5 minutes to see
   the oversleep flow).
   On iOS 26 or later the alarm uses AlarmKit so it rings even in Silent mode
   or Focus. The app asks for the AlarmKit permission during onboarding,
   because without it the core alarm function cannot work. On iOS 17-25 the
   alarm uses local notifications, and the app tells the user that it cannot
   ring in Silent mode.

7) ACCOUNT DELETION (Guideline 5.1.1(v))
   Menu > "Delete account". It deletes the account and all associated data,
   including the stored X tokens.

If anything needs clarification, please let us know.
```

---

## Resolution Center への返信(英文・Guideline 1.1.1 の却下スレッドに送る)

```
Thank you for your feedback regarding Guideline 1.1.1.

We have revised the app and its metadata as follows:

1. Opt-in and opt-out: The oversleep post to X is OFF by default. It is
   made only after the user reads the exact post text and taps "Allow"
   right after linking their own X account. It can be turned off at any time
   from the menu ("Auto-post to X when overslept"). Declining does not limit
   any paid feature.
2. Content: The post is a neutral, first-person note on the user's own
   account ("I planned to wake up at 6:30 today, but I overslept. I won't
   oversleep tomorrow."). It never mentions anyone else.
3. Marketing: We rewrote the app name (now "WakeCheckSquat"), description,
   and screenshots in neutral, factual language. The app is presented as a
   squat alarm that helps users wake up, with an optional feature that lets
   followers check whether the user overslept.

Details and review steps are in the App Review Notes. Thank you.
```

---

## 日本語訳(社内確認用。貼らない)

- 概要: スクワット10回でアラームを止める目覚ましアプリ。任意の機能として、5分以内に終わらなかった(寝坊した)日に、本人のXに短い投稿をし、フォロワーが寝坊していないかをチェックできる。投稿は本人が許可した場合のみで、設定でいつでもオフにできる
- 1) ログイン: Apple / Google のみ。審査官自身の Apple ID で入る
- 2) 課金: 初回設定で課金画面(月額200円・年額2,000円・復元・自動更新の説明・規約リンク)。Sandbox で購入する
- 3) X連携: 課金の後にX連携 → アカウントの確認。Sign-In Information の審査用Xアカウントを使う
- 4) 投稿の許可: 連携の直後に投稿文を見せて「許可する/許可しない」。初期値はOFF。メニューのスイッチでいつでもオフにできる
- 5) 投稿の条件と文面: 寝坊・許可・連携・課金中のすべてを満たすときだけ。本人のアカウントに一人称の文面で投稿し、他人には触れない
- 6) アラームの試し方: 1〜2分後に設定して画面ロック。iOS 26以上は AlarmKit(マナーモードでも鳴る。許可は必須)、iOS 17〜25 は通知(マナーモードでは鳴らないと案内)
- 7) 退会: メニュー > 退会。Xのトークンを含めて削除
- 返信: ①オプトイン/オプトアウト ②投稿内容は本人の中立な一人称 ③アプリ名・説明文・スクリーンショットの文言を中立的な表現に書き直した、と説明する

## 提出前に直すこと(progress 30-9 で確認・反映済み)
- メニューのスイッチの英語の表示名("Auto-post to X when overslept")は、31-4(メニューの自動投稿 ON/OFF の実装)がまだ未着手(2026-12-30時点)のため、
  requirements.md 4-2 の日本語表示名「寝坊時のXへの自動投稿」をそのまま英訳した仮置き。31-4 で実際の表示名が決まったら、この文言と一致させてから提出すること
- 5) の投稿文が requirements.md 3-4 と一字一句一致していることを確認済み(2026-12-30。日本語の投稿文は {時刻} をそのまま使用。英語の回数の行は 1 のとき "time"、2以上のとき "times" になることも明記した)
