# 神リマインダー（iOSアプリ）

予定を一度登録すると、予定日までの日数と時刻に応じて複数の通知を自動で鳴らす、日本時間専用のリマインダーです。Web版（PWA）の画面と日時・通知のルールをそのまま使い、データの保存と通知をiPhoneの中だけで行います。

- ログインもサーバーもありません。Web版や他の端末とは同期しません。
- 通知はiOSのローカル通知です。圏外でも鳴ります。
- iOSが予約できる通知は1アプリ64件までです。各予定の「予定時刻」の通知を最大32件まで先に取り、残りは近い順に予約します。入りきらない分は、アプリを開いたとき、予定を変更したとき、iOSがバックグラウンドで起こしたとき、ショートカットの「通知を補充」を実行したときに補充します。
- 通知の見出しは「あと30分（1月20日 15:00）」の形、本文は予定の内容です。
- 予定日の最初の通知、3時間前、30分前は「即時通知」で、集中モード中でも届きます（iPhoneの設定で止められます）。ほかは普通の通知です。
- 「通知を補充」は、iPhoneの「ショートカット」のオートメーションから毎日決まった時刻に、アプリを開かずに実行できます。
- 入りきらない通知があるときだけ、途切れる前に「補充のお知らせ」を1件鳴らします（64件の枠内）。
- 過去の予定と完了した予定は、30日間・最大100件を履歴に残します。

## 構成

| 場所 | 内容 |
|---|---|
| `src/` | 画面（React）。日時の読み取りと通知時刻の計算は `src/domain/` |
| `src/local/reminderStore.ts` | 予定の追加・編集・完了・削除・履歴。1つのJSONにまとめて保存 |
| `src/local/bridge.ts` | iOSの呼び出し口。ブラウザで動かすときは localStorage を使い、通知は出ない |
| `ios/KamiReminder/` | 画面を映すWKWebView、データファイル、通知の予約（Swift） |
| `project.yml` | Xcodeプロジェクトの元（XcodeGen） |

データの形は `reminderStore.ts` と `ReminderData.swift` の両方で読むので、変えるときは一緒に直します。

## 開発

```bash
npm ci
npm run dev      # ブラウザで画面を確認
npm run check    # lint、型、テスト、画面テスト、ビルド
```

画面テストには初回だけ `npx playwright install webkit` が必要です。iOSのビルドとテストは GitHub Actions の `CI` がMacで行い、スクリーンショットを `screenshots` に残します。

## TestFlight

`gh workflow run testflight.yml --ref main` で配信します（mainからだけ）。GitHubの環境 `testflight` に `ASC_KEY_P8`、`ASC_KEY_ID`、`ASC_ISSUER_ID`、`APPLE_TEAM_ID` が必要です。App Store Connect には、バンドルID `com.tappoi800.kamireminder` のアプリを先に作っておきます。
