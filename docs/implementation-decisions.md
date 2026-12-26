# Implementation decisions

## React/Viteと単一Cloudflare Workerを採用

- Decision: React 19 + TypeScript + ViteでPWAを構築し、静的assets、同一オリジンAPI、Cron handlerを1つのCloudflare Workerで配信する。
- Reason: iPhone向けUIを保守しやすくし、Access Cookie、API、PWAのオリジンを分けずに済む。WranglerだけでD1、assets、Cronを一括配備できる。
- Alternatives considered: Cloudflare Pages +別Worker、Next.js、フレームワークなしのDOM実装。
- Consequences: フロントエンドとWorkerは独立した層だが同じリポジトリとデプロイ単位を持つ。ビルドはViteとWrangler dry-runの両方を実行する。

## 表示名をapp.config.jsonへ集約

- Decision: `app.config.json` を表示名の正本とし、UIとWorkerからimportし、HTMLとmanifestはVite pluginで生成する。
- Reason: 要求の「一か所の設定変更」を、manifestやPWA titleも含めて満たすため。
- Alternatives considered: 各ファイルの定数、環境変数、ビルド前のファイル書き換え。
- Consequences: 表示名変更後はクライアントを再ビルドする。Service Workerの破損payload用fallbackもiOS通知要件に合わせて空タイトルとする。

## 日時を分単位UTC ISO文字列で保存

- Decision: 入力・表示・暦日差計算は `Asia/Tokyo`、D1保存は秒を `00` にしたUTC ISO 8601文字列とする。
- Reason: 文字列ソートで時系列順を保ち、Worker、D1、ブラウザ間の曖昧なローカル時刻解釈を避けるため。日本には現在DSTがない。
- Alternatives considered: Unix epoch整数、D1のローカル日時文字列、日時ライブラリ。
- Consequences: 入力時に日本時間からUTCへ変換し、表示時に逆変換する。日付境界はUTC経過時間ではなく東京の年・月・日から計算する。

## 通知候補の重複は近い相対通知を優先

- Decision: 同一時刻候補を1件に統合し、予定時刻、分前、時間前、当日6時、日前の順に具体的な相対通知を優先する。
- Reason: 例の8:00予定では「当日6:00」と「2時間前」が重複するため、1件に統合しつつ受信者により具体的な情報を伝えるため。
- Alternatives considered: 当日6時を常に優先、複数kindをJSON保存、文面を連結。
- Consequences: 8:00予定の6:00通知は「あと2時間」、9:00予定の6:00通知は「あと3時間」となる。時刻と件数は仕様どおり。

## 予定内容を単一フィールドへ統合し、旧列を互換書き込みする

- Decision: UI・API・ドメインでは `content` を唯一の予定本文とし、D1 migrationで旧 `title` と `description` を改行結合して移行する。旧列は直ちに削除せず、新規・更新時も制約を満たす互換値を書き込む。
- Reason: SQLite/D1で安全なadditive migrationにし、既存データを失わず、migration中のtable rebuildやロールバック不能な列削除を避けるため。
- Alternatives considered: reminders tableの再作成、旧列をAPIに残す、起動時の動的変換だけ。
- Consequences: titleのみ、descriptionのみ、両方の3パターンをmigrationテストで保証する。`content` は既存上限の合計を保持できる1101文字（改行1文字を含む）を上限とする。旧列は将来の破壊的migrationまでD1内部だけに残る。

## 予定日時を限定形式のテキストパーサーで解釈

- Decision: 予定日時は単一テキスト欄とし、絶対日付、時刻のみ、明日系、今週・来週の曜日、曜日のみという明示した形式だけを日本時間で解釈する。今週は日曜始まり、日付のみは09:00、年省略は現在年のままとし、過去ならエラーにする。
- Reason: iPhoneのnative date/time欄をまたぐ入力をなくしつつ、曖昧な自然言語解釈や環境タイムゾーン依存を持ち込まないため。
- Alternatives considered: `Date.parse`、自然言語解析ライブラリ、従来のdate/time 2入力。
- Consequences: 正常時は解釈結果を即時表示し、未対応表現・存在しない日付・過去になる今週指定を明示的に拒否する。保存値は従来どおり分単位UTC ISOであり、通知スケジュール仕様は変わらない。

## 日時入力の拡張も完全一致の明示文法で扱う

- Decision: 日本語年月日、日だけ、今日、N日・N週後、N分・N時間後、月指定、月末、再来週、次の曜日を、それぞれアンカー付きの独立した文法として追加する。日本語と数字の境界の空白と日時前の「の」だけを任意とする。
- Reason: 入力を便利にしながら、部分一致や一般的な自然言語推測による意図しない日時登録を避けるため。
- Alternatives considered: 入力全体から空白と「の」を無条件に削除する、自然言語日時ライブラリを導入する、正規表現を1本へ統合する。
- Consequences: 分・時間後は現在時刻を分へ切り捨ててから経過分を加算し、日・週後は東京の暦日を加算する。日だけの入力は今月が過去なら翌月を1度だけ検証し、存在しない日をさらに次月へ送らない。D1保存と通知計算は変更しない。

## iPhone向けheaderとmodalを要素単位で収める

- Decision: headerはsafe-area込みの不透明sticky要素とし、modal overlay・dialog・form controlそれぞれに幅と内部縦scrollの制約を持たせる。rootへの横overflow隠蔽は使わない。
- Reason: Mobile Safariでheader背景が透ける問題と、320〜430px幅で長いplaceholderやflex buttonが横幅を押し広げる問題を原因箇所で防ぐため。
- Alternatives considered: bodyの`overflow-x: hidden`、placeholder短縮、画面下固定sheetへの全面変更。
- Consequences: 320/375/390/430pxのMobile Safari E2Eでdocumentとdialogの幅、内部scroll、sticky位置を検証する。desktopでは最大幅520pxの中央modalを維持する。

## 編集時は時刻変更時だけ未送信通知を再生成

- Decision: 予定内容だけの編集では通知行を維持し、予定日時変更時はpending/retryingをcancelledにして新しい通知を同一D1 batchで生成する。
- Reason: 通知時刻を不要に変更せず、古いCron処理との重複を防ぐため。送信時に予定を再取得するので最新の予定内容が使われる。
- Alternatives considered: 全編集で通知再作成、古い通知行の物理削除。
- Consequences: cancelled行は配信監査用にD1へ残るがUIには表示しない。D1の一意制約はpending/retryingだけに適用し、日時を変更後に元へ戻してもcancelled行と衝突しない。完了・削除時は予定と全関連行をcascadeで物理削除する。

## 完了と削除は同じ整合削除、UI文言だけ区別

- Decision: repositoryでは未送信件数取得と予定削除をD1 batchで実行し、完了APIと削除APIが同じ整合操作を使う。
- Reason: MVPは完了履歴を保存しないため、永続化上の最終状態が同じである。二重操作は404の「完了済みまたは削除済み」として扱う。
- Alternatives considered: soft delete、completed table、イベント履歴。
- Consequences: 復元や完了済み一覧は提供しない。完了だけ停止件数を成功トーストで明示する。

## 追加の二重送信をUIロックとidempotency keyで防止

- Decision: 送信中ボタンを無効化し、POSTにはUUID idempotency keyを必須化してD1へ成功応答を保存する。
- Reason: iPhoneの連続タップとネットワーク再送の両方に対処するため。
- Alternatives considered: UIロックだけ、タイトルと時刻のunique制約。
- Consequences: 同じkeyの再送は同じ201応答を返す。同内容でも意図的に別keyなら別予定として登録できる。

## Cron配信はclaim tokenと失敗時の即時終端を使用

- Decision: due行をUUID claimで5分間占有し、成功でsent、Push失敗または未処理例外でexpiredにする。失敗通知は再送せず、既存retrying行もPushを呼ばずexpiredへ移行する。
- Reason: Cronの重複実行による二重Pushを防ぎ、失敗通知が後の通知と一緒に遅れて届く混乱を避けるため。
- Alternatives considered: 1・5・15分の段階再試行、恒久failed状態の追加、ランタイム清掃だけに依存する方式。
- Consequences: 初回送信試行はclaim取得と同じD1 UPDATEでattempt countへ記録する。失敗時はlast errorを残し、next attemptとclaimを消去する。終端UPDATEも失敗した場合、回復後のCronはattempt済みpendingをPushせずexpiredへ移す。次の通知時刻まで未処理だったpending通知もexpiredにし、最後の通知は予定時刻30分後を期限とする。migration 0005はデプロイ前から存在するretryingを既存errorを保持したままexpiredへ変更し、ランタイム防御も将来のlegacy行をPushせず清掃する。

## Pushは1購読以上の受理で通知成功

- Decision: 有効購読をすべて試し、少なくとも1件のPush API成功で通知をsentにする。404/410は購読を無効化し、それ以外はエラーを記録する。
- Reason: 同一ユーザーの古い端末購読が、現在有効な端末への成功を妨げないようにするため。
- Alternatives considered: 全購読成功を必須、最初の購読だけ送信。
- Consequences: sentは端末表示保証ではなくPush API受理を表す。失効購読と最終エラーは診断画面へ集約する。

## Accessを外周とWorker内の二層で検証

- Decision: Cloudflare Access Self-hosted applicationで全ホストを保護し、本番WorkerもAccess JWTの署名、issuer、audienceを検証する。
- Reason: 設定漏れを検知し、APIをアプリ内ログインなしで単一ユーザーへ限定するため。
- Alternatives considered: Accessだけ、アプリ独自認証、固定共有token。
- Consequences: 本番ではteam domainとAUDが必須。ローカル設定だけ `REQUIRE_ACCESS_JWT=false` とする。セッション切れ後は元URLでAccess再認証される。

## 実Cloudflare値から無視対象configを生成

- Decision: account固有値は環境変数から `wrangler.jsonc` を生成し、そのファイルをGit ignoreする。公開テンプレートには明示的placeholderだけを置く。
- Reason: Workers Buildsを自動化しつつ、D1 ID、Access AUD、実ドメインをリポジトリへ固定しないため。
- Alternatives considered: 実IDをコミット、dashboard bindingだけ、手動編集のみ。
- Consequences: ローカル初回deployとWorkers Buildsに4つの実環境変数が必要。VAPID鍵は別途Cloudflare Secretへ登録する。

## PWA更新はユーザー操作で適用

- Decision: Service Workerのwaiting状態を診断画面へ表示し、ユーザーが再読み込みを選ぶとskipWaiting後にreloadする。
- Reason: 予定入力中の強制再読み込みを避けつつ、古いapp shellから更新できるようにするため。
- Alternatives considered: 即時skipWaiting、更新通知なし。
- Consequences: 更新があっても操作中画面は維持される。オフライン編集は対象外で、APIはキャッシュしない。

## Service Workerへclient source hashを埋め込む

- Decision: Vite build時にclient source、静的asset、設定、Service Worker templateから決定的なhashを作り、`sw.js`のcache名へ埋め込む。
- Reason: clientだけを変更したreleaseでも`sw.js`自体を必ず変化させ、インストール済みiPhone PWAが更新を検出できるようにするため。固定cache versionの手動更新漏れにより、mainが更新済みでも起動中PWAが旧parserを使い続ける問題を防ぐ。
- Alternatives considered: cache versionを毎回手動更新、build時刻を埋め込む、即時`skipWaiting`。
- Consequences: 同一sourceの再buildは同じversionになり、client sourceが変わると新しいService Workerがwaitingになる。適用操作は従来どおり診断画面からユーザーが実行する。

## Workers組み込みfetchをreceiverなしで呼び出す

- Decision: Web Push送信に使う`fetch`はクラスフィールドからローカル変数へ取り出し、standalone functionとして呼び出す。
- Reason: `this.fetcher()`というメソッド形式では`WebPushGateway`が`this`として渡り、receiverを検証するCloudflare Workersの組み込み`fetch`が`Illegal invocation`を返すため。
- Alternatives considered: `fetch.bind(globalThis)`、薄いarrow functionでのラップ、`Reflect.apply`。
- Consequences: 本番Workersとテスト用fetchの両方を同じ注入点で使える。回帰テストは誤った`this`を明示的に拒否するWorkers互換fetchと、実際のWeb Push暗号化payload生成を組み合わせる。

## Push通知を空タイトルとiOS向け本文に統一

- Decision: 通常通知とテスト通知のtitleは空文字とし、本文を「予定内容 / 空行 / 理由。（日本時間の予定日時）」にする。予定内容内の改行は維持し、iOSが付ける「from 神リマインダー」はpayloadへ含めない。
- Reason: PWA識別行とアプリ側タイトルの重複を避け、iPhone通知で予定内容と理由を自然な順序にするため。
- Alternatives considered: アプリ名の固定タイトル、予定内容をタイトルにする、理由と日時を別行にする。
- Consequences: 空タイトルの最終描画はiOSに委ねる。通知クリック先の`data.url`は従来どおり維持し、テスト通知も同じ構造にする。

## 論理通知単位で並行配信を隔離する

- Decision: due通知は各notification schedule IDで個別claimし、通知単位を`Promise.allSettled`相当で並行処理する。Push送信、失敗、状態更新を通知ごとに閉じ、1件の例外を他の通知へ波及させない。
- Reason: 従来の直列ループではclaim後のD1取得・状態更新などが例外になると、そのCron実行の後続通知がすべて未処理のまま止まるため、同時刻通知が断続的に欠落・遅延し得た。
- Alternatives considered: 直列ループ内のtry/catchだけ、Cloudflare Queuesへの移行、scheduled_at単位の一括claim。
- Consequences: 重複CronはID単位の原子的claimで競合し、異なる通知は同時に進行できる。構造化ログにはschedule ID、reminder ID、通知時刻、claim結果、試行回数、Push HTTP status、状態、tag、エラーだけを記録し、購読endpointや鍵は記録しない。

## Service Workerのtagへnotification schedule IDを使用

- Decision: 通常通知はnotification schedule IDをpayloadとNotification tagに使う。テスト通知は送信ごとに一意なtest IDを使う。
- Reason: 予定IDだけのtagでは、同じ予定の異なる時刻の通知までOS上で置き換わり、Push API受理と端末表示を区別できないため。
- Alternatives considered: reminder ID、予定時刻、本文hash、tagなし。
- Consequences: 異なる予定・異なる論理通知は同時刻・同内容でも置き換わらない。Service Workerは表示試行時に秘密を含まないIDとtagをconsoleへ記録する。

## ホームへ全予定一覧を統合

- Decision: ホームの48時間フィルターと独立一覧画面を廃止し、ホームで現在以降の全予定を日時昇順表示する。旧`/reminders`はhistoryのreplaceで`/`へ移す。
- Reason: 予定確認の入口を一つにし、48時間より先の予定をホームから直接扱えるようにするため。
- Alternatives considered: ホームに全予定セクションを追加して旧一覧も残す、旧URLからpush遷移する。
- Consequences: 追加、詳細、編集、削除、完了、年表示は既存カードと詳細画面を再利用する。APIの`withinHours`取得分岐は不要になる。

## API初期ロードは読み取り優先・有限待機にする

- Decision: 既存Access identityの解決ではメールや表示名が変わっていない限りD1を書き込まず、legacy data adoptionも初回だけ実行する。ブラウザAPIは8秒で未完了fetchを中断し、GETとidempotency key付き予定追加だけ1回再試行する。起動時の既存Push購読同期は1.5秒遅延させ、予定一覧取得を先行させる。
- Reason: 従来は予定一覧GETを含む全APIで`users`/`user_identities`更新とlegacy adoption batchが毎回走り、さらに起動直後のPush購読POSTと競合していた。ネットワークやD1が一時停止するとブラウザfetchにも期限がなく、UIが永久loadingになった。
- Alternatives considered: UIのloading timeoutだけを追加する、D1 user解決をWorker memoryへキャッシュする、Push購読同期を削除する。
- Consequences: 通常の予定一覧GETのuser解決はD1 readだけになり、不要なwrite contentionを避ける。GETの一時障害は自動回復し、復旧不能でも永久loadingにはならない。予定追加の自動再試行は同じidempotency keyを再利用する。
