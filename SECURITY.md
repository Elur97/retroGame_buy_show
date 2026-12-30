# セキュリティ方針

## 脅威モデル
このアプリは静的サイト（GitHub Pages）で、サーバー・認証・ユーザー入力の保存を持ちません。
主なリスクは (1) スクレイピングした外部文字列による XSS / 悪性 URL、(2) 依存パッケージの脆弱性、
(3) 取得先サイトへの過剰アクセスです。

## 対策
- **入力検証**: Python 側は pydantic、JSON は JSON Schema、フロントエンドは zod で三重に検証。
  URL は https かつホスト許可リスト（買取サイトのみ）に限定し、認証情報付き URL を拒否。
- **XSS**: スクレイピング文字列は React のテキストとしてのみ描画（`dangerouslySetInnerHTML` 不使用）。
  CSP メタタグで `default-src 'self'`、画像はブックオフ／ネットオフのみ許可、`form-action 'none'`。
- **外部リンク**: すべて `rel="noopener noreferrer"`、`referrerPolicy="no-referrer"`。
  アフィリエイトタグは付けていません。
- **依存管理**: `package-lock.json` と `pipeline/requirements.txt` でバージョン固定。
  Dependabot（npm / pip、週次）を有効化。`npm audit` と `pip-audit` の結果は README に記載。
- **シークレット**: コード・データに秘密情報を含めません。API キー不要の構成です。
- **スクレイピングの礼儀**: User-Agent 明示、同一ホストへ 1.2 秒以上の間隔、12 時間 HTTP キャッシュ、
  robots.txt の確認。規約・アクセス制限のあるサイト（駿河屋・ゲオ・トレーダー・Amazon・楽天）は
  スクレイピングせずリンクのみ掲載します。
- **SQL**: 価格履歴の SQLite はパラメータ化クエリのみ使用。

## 脆弱性の報告
GitHub の Issue で報告してください。再現手順があると助かります。
