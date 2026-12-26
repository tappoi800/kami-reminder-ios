# 神リマインダー

家族だけがCloudflare AccessのGoogle認証を通して使う、日本時間専用のリマインダーPWAです。予定・Push購読・診断情報を認証済みユーザーごとに分離し、同じユーザーはiPhone・iPad・PCで同じデータを共有します。一度予定を登録すると、予定日までの日数と時刻に応じて複数の通知を自動生成し、Cloudflare Cron TriggersとWeb Pushで送信します。

本番公開前にCloudflare Accessを必ず設定してください。Access未設定の公開URLを運用してはいけません。家族利用と既存データ移行の詳細は [`docs/family-user-isolation.md`](docs/family-user-isolation.md) を参照してください。

## 実装範囲

- ホーム：現在以降の本人の全予定を日時順に表示、診断への導線、下部固定の追加ボタン
- 予定：予定内容と日本語対応の予定日時テキストによる追加・編集、全件一覧、詳細、削除、完了
- ユーザー分離：Cloudflare Access JWTの検証済み`sub`とメールを、アプリ内部の固定ユーザーIDへ解決して、予定・Push購読・診断・idempotencyを分離
- 認証ID再ひも付け：Accessの`sub`が変わっても、同じ検証済みGoogleメールなら以前の固定ユーザーIDへ戻す
- 複数端末：同じGoogleアカウントのiPhone・iPad・PCで予定を共有し、本人の全有効端末へ通知
- 通知から開く画面：残り通知件数、詳細への導線、下部固定の完了ボタン
- 通知：暦日差・早朝ルール・重複統合・過去候補除外、失敗時終端、期限切れ、二重送信claim
- 診断：本人の権限、購読、PWA状態、失効購読、最終成功・エラー、テスト通知、更新案内
- PWA：manifest、Service Worker、PNGアイコン、通知クリック遷移、セーフエリア、ダークモード
- Cloudflare：Worker API、D1マイグレーション、Cron、Access JWT検証、Workers Builds対応

## アーキテクチャ

```text
React/Vite PWA ── same-origin /api ── Cloudflare Worker
                                           │
                         ┌─────────────────┼──────────────────┐
                         │                 │                  │
                    D1 repository    Cron scheduled()    Web Push API
                         │                 │                  │
                    users             delivery/expiry    user devices
                    user_identities
                    reminders
                    schedules
                    subscriptions
```

UI、日時・通知ドメイン、Workerアプリケーションサービス、D1リポジトリ、Push送信は分離されています。表示名は [`app.config.json`](app.config.json) の `name` 一か所から、UI、HTML、manifest、テスト通知へ反映されます。

## ローカル開発

### 必要環境

- Node.js 20以上
- npm

### 初期化

```bash
npm install
npm run db:migrate:local
npm run dev
```

- PWA UI: `http://127.0.0.1:5173`
- Worker API/D1: `http://127.0.0.1:8787`
- Viteは `/api` をWorkerへプロキシします。
- 実CloudflareアカウントやVAPID鍵がなくても、ローカル用の固定ユーザーとして予定操作と全テストを実行できます。

ローカルでWeb Pushも試す場合だけ、次を実行します。出力した秘密鍵はGitへ追加しないでください。

```bash
npm run vapid:generate
```

`.dev.vars.example` を `.dev.vars` にコピーし、出力された2値を設定してWorkerを再起動します。

### コマンド

| コマンド | 内容 |
|---|---|
| `npm run dev` | Vite UIとローカルWorkerを同時起動 |
| `npm run db:migrate:local` | ローカルD1へ未適用マイグレーションを適用 |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript型チェック |
| `npm run test:unit` | ドメイン・UI単体テスト |
| `npm run test:integration` | Worker API・配信統合テスト |
| `npm run test:e2e` | Mobile Safari相当の主要E2E |
| `npm run build` | Vite本番ビルドとWorker dry-runバンドル |
| `npm run smoke` | ローカルD1、API、app shell、PWA資材のスモークテスト |
| `npm run check` | lint、型、全自動テスト、本番ビルド、E2E |

初回E2Eだけブラウザの導入が必要です。

```bash
npx playwright install webkit
```

## 日時の保存・変換方針

- 製品上のタイムゾーンは常に `Asia/Tokyo` です。
- 予定日時は `2026/8/23 15:10`、`2026年8月23日`、`23日15:10`、`明日15:10`、`5日後`、`90分後`、`来週金曜15:10`、`今月末` など、実装済みの限定形式だけを文字列全体の完全一致で受け付けます。日付のみは原則09:00です。
- 日本語と数字の境界は空白なし・半角空白・全角空白を同じ意味として扱い、日時前の「の」も任意です。曖昧な表現は推測しません。
- 入力は日本時間として解釈し、D1には分単位のUTC ISO 8601文字列（例：`2026-07-20T06:00:00.000Z`）で保存します。
- 年を省略した日付は現在の日本時間の年を使い、過去なら翌年へ繰り越さず入力エラーにします。「今週」は日曜始まりです。
- D1の作成・更新・送信日時も同じUTC ISO形式です。
- 表示時に日本時間へ変換します。
- 数日前通知の分岐は経過時間ではなく、日本時間の暦日差で計算します。
- 日本には現在夏時間がないため、入力変換はUTC+09:00として検証し、存在しない日付を拒否します。

## Cloudflare初回セットアップ

以下は人間のCloudflare認証と実リソースが必要な手順です。公式の [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)、[Google Identity Provider](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/)、[Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)、[Workers Builds設定](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) も参照してください。

### 1. D1を作成

```bash
npx wrangler login
npx wrangler d1 create kami-reminder
```

表示された実際のDatabase IDを控えます。架空値や他環境のIDを使用しないでください。

### 2. Cloudflare AccessとGoogle認証を先に設定

1. Google Auth PlatformでCloudflare Access用のWeb OAuth Clientを作成します。
2. Cloudflare Zero Trustの `Integrations > Identity providers` へGoogleを登録し、Testを成功させます。
3. `Access controls > Applications > Create new application > Self-hosted and private` を選び、本番ホスト名全体を保護します。
4. Allowポリシーの`Emails`には、移行完了までは既存データ所有者本人のGoogleメールだけを指定します。`Everyone`や`@gmail.com`全体を許可してはいけません。
5. 使用するIdentity ProviderをGoogleだけにし、Instant authenticationを有効化します。
6. Application、Policy、Global session durationを1か月にします。
7. Access applicationのAUDタグと、`https://<team>.cloudflareaccess.com` のteam domainを控えます。

Accessは全HTTPリクエストを検査し、Worker側もAccess JWTの署名・issuer・audienceを検証します。Workerは検証済みJWTの`sub`とメールを受け取り、`user_identities`を通してアプリ内部の固定`users.id`へ解決します。クライアントが送った任意のユーザーIDは信用しません。

### 3. デプロイ設定を生成

次の値をローカル環境変数またはCloudflare Workers BuildsのBuild variablesに設定します。

| 変数 | 例ではなく設定すべき実値 |
|---|---|
| `CLOUDFLARE_D1_DATABASE_ID` | 手順1で作成したD1 ID |
| `VAPID_SUBJECT` | 管理者の実メールを `mailto:` 形式で指定 |
| `ACCESS_TEAM_DOMAIN` | Access team domainの完全なHTTPS URL |
| `ACCESS_AUD` | Self-hosted applicationのAUDタグ |

`npm run configure:cloudflare` はこれらから、Git無視対象の `wrangler.jsonc` を生成します。元テンプレートは `wrangler.production.jsonc.example` です。実IDを含む生成物はコミットしないでください。

### 4. 初回WorkerとVAPID Secret

```bash
npm run vapid:generate
npm run configure:cloudflare
npm run build:client
npx wrangler d1 migrations apply DB --remote --config wrangler.jsonc
npx wrangler deploy --config wrangler.jsonc
npx wrangler secret put VAPID_PUBLIC_KEY --config wrangler.jsonc
npx wrangler secret put VAPID_PRIVATE_KEY --config wrangler.jsonc
```

`secret put` の入力には鍵生成結果を貼り付けます。秘密鍵をファイル、Build variableの平文、Gitへ保存しないでください。公開鍵は端末購読に必要なため診断APIから返しますが、設定方法を揃えるためCloudflare Secretとして登録します。

`wrangler.jsonc` の `"crons": ["* * * * *"]` により1分ごとのTriggerが作成されます。反映には数分かかる場合があります。Cloudflare Dashboardの `Worker > Settings > Triggers > Cron Triggers` でも確認してください。

### 5. GitHubのmainをWorkers Buildsへ接続

1. Cloudflare Dashboardで対象Workerの `Settings > Build` からこのGitHubリポジトリを接続します。
2. Production branchを `main` にします。
3. Build variablesへ手順3の4変数を登録します。
4. Build commandを `npm run build:client`、Deploy commandを `npm run deploy:cloudflare` にします。
5. `main` のpushで、設定生成、D1未適用migration、本番deployが順に実行されることを確認します。

Workers Buildsはbuildとdeployの2段階で動作し、非productionブランチはpreview versionを作成します。D1の実データを変更するmigrationはproduction deploy commandだけで実行してください。

### 6. ユーザー分離migration後の既存データ引き継ぎ

1. 家族のメールアドレスをAccessへまだ追加しない状態で、migration 0006と新Workerを反映します。
2. 既存データ所有者本人が神リマインダーを一度開きます。
3. 最初の認証済みユーザーの固定`users.id`へ、従来の予定・Push購読・idempotencyデータが自動で割り当てられます。
4. 既存予定と診断画面の購読件数を確認します。
5. 引き継ぎ確認後に限り、家族のGoogleメールをAccess Allowポリシーへ追加します。
6. migration 0006は移行前の`idempotency_keys`を`idempotency_keys_legacy`として復旧用に保持します。

### 7. デプロイ後確認

1. 未認証のプライベートブラウザで本番URLを開き、Google認証へ移動することを確認します。
2. 許可していないGoogleアカウントが拒否されることを確認します。
3. 家族ユーザーAの予定が家族ユーザーBから見えず、IDを直接指定しても404になることを確認します。
4. 同じ本人のiPhone・iPad・PCで同じ予定一覧が表示されることを確認します。
5. Access側で同じメールの認証IDが変わっても、以前の予定へ戻れることを確認します。
6. ホームから1時間以上先のテスト予定を登録し、詳細の通知予定が仕様どおりか確認します。
7. iPhone Safariで本番URLを開き、共有メニューから「ホーム画面に追加」します。
8. ホーム画面のPWAを開き、診断画面で通知を許可します。通常のSafariタブではなくPWAから操作してください。
9. 「テスト通知を送信」で本人の登録端末だけが受信し、タップ時に診断または予定画面へ戻ることを確認します。
10. 予定を完了し、停止件数と一覧からの削除を確認します。
11. Cloudflare D1、Worker logs、Cron Trigger、失効購読表示に異常がないことを確認します。

Accessセッション切れでは現在のURLで再認証されるため、通知から開いた予定URLへ戻れます。Cookie削除や機種変更ではログイン状態だけが消え、同じGoogleアカウントで再認証すればD1上の同じ固定ユーザーへ戻ります。

## 通知配信の扱い

- 送信成功はPush APIが受理した時点です。端末での表示や閲覧までは保証できません。
- 通常通知のPush送信に失敗した場合は即時に期限切れへ移行し、後から再送しません。
- 次の同一予定通知時刻で古い通知を期限切れにします。最後の予定時刻通知は予定時刻30分後が期限です。
- HTTP 404/410のPush購読は無効化し、本人の診断画面へ表示します。
- 同一通知はD1のclaim tokenで多重Cron実行から保護します。
- Cronは予定所有者の有効なPush購読だけへ送信し、家族の別ユーザーへ通知しません。

## 既知の制約

- 日本時間・一回限りの予定だけを対象とします。
- 家族間の予定共有機能はありません。各ユーザーの予定は意図的に完全分離します。
- 完了と削除は履歴を残さず、復元できません。
- オフラインでの追加・編集はできません。既に取得済みのapp shellだけを表示できます。
- Web Pushの端末到達はiOS、通信、通知設定、購読状態に依存し、保証できません。
- 実Cloudflareへのデプロイと実iPhoneでのPush受信は、アカウント、ドメイン、D1、Access、VAPID Secretが必要です。

## セキュリティ

- `.env*`、`.dev.vars`、生成した `wrangler.jsonc`、Cloudflare ID、API token、VAPID秘密鍵をコミットしません。
- UIとAPIは同一オリジンで、Access Cookieを同一オリジン通信にだけ送ります。
- 本番はCloudflare AccessとWorkerのJWT検証を両方有効にします。
- Accessの`sub`は外部認証IDとして扱い、アプリ内部の固定ユーザーIDとは分離します。
- 一覧・詳細・編集・完了・削除の全クエリへ固定`user_id`条件を付けます。
- Push購読、診断、テスト通知、idempotency keyもユーザーごとに分離します。
- 予定APIはサーバー側でも入力検証し、追加にはidempotency keyを要求します。
