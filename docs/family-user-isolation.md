# 家族利用向けユーザー分離

## 目的

Cloudflare Accessで許可した家族が同じ神リマインダーへログインしても、予定、Push購読、診断情報、重複送信防止データをユーザーごとに完全に分離する。

## 本人識別

WorkerはCloudflare Accessが署名したJWTを検証し、検証済みの`sub`を外部認証ID、`email`をGoogleアカウントの検証済みメールとして受け取る。ブラウザやAPIリクエストから送られた任意の`user_id`は信用しない。

アプリ内部では、Accessの`sub`をそのまま所有者IDにしない。`users.id`にアプリが発行した固定UUIDを保存し、`user_identities.access_subject`でAccessの`sub`を固定UUIDへ関連付ける。

各APIリクエストは次の順で処理する。

1. Access JWTの署名、issuer、audience、有効期限を検証する。
2. JWTから`sub`、検証済みメール、表示名を取得する。
3. `sub`が既知なら、対応する固定`users.id`を使う。
4. `sub`が新しくても同じ検証済みメールのユーザーが存在すれば、その固定`users.id`へ新しい`sub`を追加する。
5. `sub`もメールも新しい場合だけ、新しい固定`users.id`を作る。
6. サーバー側で確定した固定`users.id`をすべてのD1クエリへ渡す。

これにより、Cloudflare Access側でユーザーを削除・再追加して`sub`が変わっても、同じGoogleメールなら従来の予定へ戻れる。異なる検証済みメールは別ユーザーとして扱い、自動統合しない。

## 既存データの引き継ぎ

migration 0006適用直後は、既存の予定、Push購読、idempotencyデータの`user_id`がNULLになっている。

migration適用後、最初に認証済みAPIへアクセスしたユーザーの固定`users.id`を既存データの所有者として`app_state.legacy_owner_user_id`へ一度だけ記録し、NULLの既存データをそのユーザーへ一括で割り当てる。`INSERT OR IGNORE`とD1 batchにより、初回アクセスが並行しても所有者は一人に固定される。

そのため、本番反映時は次の順序を守る。

1. 家族のメールアドレスをAccess Allowポリシーへまだ追加しない。
2. migration 0006と新Workerを反映する。
3. 現在の所有者本人が神リマインダーを一度開く。
4. 既存予定と通知購読が維持されていることを確認する。
5. その後に家族のGoogleメールアドレスをAccess Allowポリシーへ追加する。

migration 0006は旧`idempotency_keys`を`idempotency_keys_legacy`へ改名してコピー後も残す。新コードは新`idempotency_keys`だけを使用し、旧テーブルは移行障害時の復旧確認用とする。

## データ境界

- `users.id`：アプリ内部の固定ユーザーID
- `user_identities.access_subject`：Cloudflare Accessの外部認証ID
- `reminders.user_id`：予定の所有者
- `push_subscriptions.user_id`：通知先端末の所有者
- `idempotency_keys.user_id`：重複送信防止レスポンスの所有者
- `notification_schedules`：`reminder_id`を通して予定所有者へ属する

一覧、詳細、編集、完了、削除はすべて固定`user_id`条件付きで実行する。他人の予定IDを知っていても404を返す。

Cron通知は予定の所有者を取得し、その所有者の有効なPush購読だけへ送信する。テスト通知と診断画面もログイン中ユーザーのPush購読だけを対象にする。

## 複数端末

同じGoogleアカウントでiPhone、iPad、PCからログインすると、同じ検証済みメールから同じ固定`users.id`へ解決されるため、同じ予定データを共有する。Push購読は端末ごとに複数登録され、同じユーザーの全有効端末へ通知する。

Cookie削除や機種変更ではログイン状態だけが失われる。再度同じGoogleアカウントで認証すれば、同じ固定`users.id`へ接続し、既存データが復元される。

## 本番反映と切戻し

WorkerコードはGitのrevertで戻せるが、D1 migrationはGitのrevertだけでは元に戻らない。migration 0006は既存行を削除せず、旧idempotencyテーブルも保持するため、前方互換のまま修正することを基本とする。

家族追加前に問題が見つかった場合は、家族をAccessへ追加せず、新Workerを修正して再deployする。家族追加後に旧単一ユーザーコードへ単純revertすると、家族のデータ境界が失われるため禁止する。
