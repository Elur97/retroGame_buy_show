# ゲーム買取価格くらべ（retroGame_buy_show）

昔から今のゲームの買取価格を各サイトからスクレイピングして、比較・絞り込みできる Web アプリです。

- 公開URL: https://elur97.github.io/retroGame_buy_show/
- リポジトリ: https://github.com/Elur97/retroGame_buy_show

## 機能

- 収録タイトル: FC / SFC / GB / GBA / N64 / GC / Wii / Wii U / DS / 3DS / Switch / Switch 2 /
  PS1〜PS5 / PSP / PS Vita / MD / SS / DC / PCE / Xbox 360 の代表作 112 タイトル
- 絞り込み: 名前検索（かな・全角半角・英字エイリアスのゆらぎ対応）、機種、メーカー、ジャンル、
  買取サイト、発売年範囲、価格帯、価格ありのみ、お気に入りのみ
- 並び替え: 価格が高い/安い順、発売年順、名前順
- サイト間比較: 同一タイトルの各サイト価格をバー表示し、最高価格をハイライト、差額も表示
- パッケージ画像: ブックオフ／ネットオフの商品画像（出典明記）。取得できない場合は
  CSS で描くパッケージ風プレースホルダ
- お気に入り・最近見たもの（localStorage）、ダークモード、レスポンシブ、キーボード操作
- CSV / JSON エクスポート、絞り込み状態を反映した共有URL
- 機種別統計ダッシュボード（平均・最高買取価格）
- 価格推移: パイプライン実行のたびに SQLite へ履歴を蓄積し、`history.json` として出力
  （初回は1点のみのため推移グラフは2回目以降の更新で表示されます）
- Amazon・駿河屋・ゲオ・トレーダー・楽天市場への検索リンク（アフィリエイトなし）

## デザイン方針

レトロRPGのショップ画面／ステータス画面のUI言語で構成しています
（配色は中古ゲーム買取店ふるいちのティール＋オレンジ＋イエローを継承。
アセット・画像・文章の直接コピーはしていません）。

- 角丸カードの羅列を避け、四角い「メッセージウィンドウ」（太い枠＋内側ヘアライン＋
  硬いオフセット影）、▶コマンドカーソル、等幅数字で統一。Webフォントは使わない
- 統計はカード4枚ではなく、TITLE / PRICED（HP風セグメントゲージ付き）/ DATA / HARD
  を並べた1本のHUDステータスバー
- 機種選択はカートリッジ棚（機種カラーの本体＋グリップ溝＋クリーム色ラベル、
  選択中は浮き上がって▶表示、横スクロール）
- 「特選タイトル」は順位数字付きのハイスコアランキング行、価格比較バーは
  セグメント区切りのHPゲージ風。ダークモードは深い紺地＋走査線
- 色は意味を持つ: 機種カラーは各ハードの色（FCの赤、GBの黄緑画面、DCのオレンジ等）、
  比較バーの色は買取サイト。装飾だけのグラデーションは使わない
- データ出典の詳細はこのREADMEに置き、UI上はフッターの1行のみ
- `prefers-reduced-motion` 対応、フォーカス表示とコントラスト確保

## 技術スタック（複数言語・複数層）

```
┌─────────────────────────────┐      ┌──────────────────────────────┐
│ Python パイプライン          │      │ TypeScript フロントエンド     │
│ pipeline/                    │      │ src/ (React + Vite)          │
│  - httpx + BeautifulSoup     │ JSON │  - zod でデータ検証          │
│  - pydantic モデル           │─────▶│  - 絞り込み/比較/統計 UI      │
│  - SQLite 価格履歴           │      │  - CSP / XSS 対策            │
│  - JSON Schema 検証          │      └──────────────────────────────┘
└─────────────────────────────┘
        │ スクレイピング（礼儀正しく）
        ▼
  ふるいち / ブックオフ / ネットオフ
```

| 層 | 技術 | 役割 |
| --- | --- | --- |
| データ収集 | Python 3.12, httpx, BeautifulSoup4 | 買取サイトのスクレイピング、レート制限・キャッシュ・robots.txt 確認 |
| データモデル | pydantic v2, JSON Schema | 型付けと出力検証（URL ホスト許可リスト含む） |
| 履歴保存 | SQLite（stdlib） | 価格推移の蓄積、パラメータ化クエリのみ |
| フロントエンド | TypeScript, React 19, Vite | 静的サイト、zod による実行時検証 |
| テスト | pytest / Vitest | パーサー・マッチング・絞り込みロジック |
| 配信 | GitHub Pages（gh-pages ブランチ） | ビルド済み静的ファイル |

## データ出典と取得方針

価格は**捏造せず**、実際に取得できたものだけに取得日時・出典サイト・状態（通常版/限定版等）を付けます。
取得できなかったタイトルは「価格未取得」と表示し、リンクのみ置きます。

| サイト | 扱い | 理由 |
| --- | --- | --- |
| ふるいち（古本市場） | スクレイピング | robots.txt が全面許可。高価買取情報（ゲーム）の検索結果から取得。掲載は買取上限金額（税込） |
| ブックオフ | スクレイピング | ゲーム高価買取リスト（店舗価格）。robots.txt 未設置。一覧ページのみ低頻度取得 |
| ネットオフ | スクレイピング | 買取価格一覧の検索結果から取得。robots.txt の禁止対象は特定 bot のみ |
| 駿河屋 | リンクのみ | 自動アクセスが接続拒否されるため |
| ゲオ | リンクのみ | 宅配買取サイトが 403 / メンテナンス中のため |
| トレーダー | リンクのみ | 公式が情報の収集・抽出を禁止しているため |
| Amazon | リンクのみ | 買取価格の一覧公開がなく、規約上も自動取得に適さないため |
| 楽天市場 | リンクのみ | 楽天ブックスに買取サービスがないため（中古検索リンク） |

スクレイピングの礼儀: User-Agent 明示、同一ホストへ 1.2 秒以上の間隔、12 時間 HTTP キャッシュ、
robots.txt 確認。価格は取得時点の参考値で、状態・在庫・店舗により変動します。
最新価格は必ず各サイトで確認してください。

パッケージ画像の出典は各タイトル詳細に明記します（ブックオフ／ネットオフ）。
権利者から削除要請があれば速やかに対応します。

## 開発

前提: Node.js 20+ / Python 3.12+

```sh
# フロントエンド
npm ci
npm run dev
npm test
npm run build

# データパイプライン（価格の再取得）
python3 -m venv .venv
.venv/bin/pip install -r pipeline/requirements.txt
cd pipeline
PYTHONPATH=src ../.venv/bin/python -m pytest tests -q
PYTHONPATH=src ../.venv/bin/python -m kaitori_pipeline.build
```

`build` は `public/data/games.json` と `public/data/history.json` を生成し、
JSON Schema 検証を通ったものだけを書き出します。

## デプロイ（GitHub Pages）

GitHub Actions ワークフローは Muse の GitHub App に作成権限がないため未設置です。
現状は手動方式です:

```sh
npm run build
# dist/ の中身を gh-pages ブランチへ push する
```

自動化したい場合は `.github/workflows/pages.yml` を GitHub 上で追加してください
（`npm ci && npm run build` の成果物を Pages へデプロイする内容）。

## 脆弱性対応

詳細は [SECURITY.md](SECURITY.md) を参照。

- 依存は最新安定版を lock ファイル（`package-lock.json` / `pipeline/requirements.txt`）で固定
- Dependabot（npm / pip、週次）設定済み: `.github/dependabot.yml`
- チェック結果（2026-12-30）:
  - `pip-audit -r pipeline/requirements.txt`: **No known vulnerabilities found**
  - `npm audit`: 実行環境のレジストリポリシーで audit エンドポイントが 403 となり実行不可。
    依存は導入時点の最新安定版（React 19.3 / Vite 8.4 / zod 4.6 等）で、Dependabot で継続監視します
- XSS 対策: スクレイピング文字列は React テキスト描画のみ、CSP メタタグ、URL ホスト許可リスト
  （Python: pydantic バリデータ / フロント: zod）、外部リンクは `rel="noopener noreferrer"`

## ライセンス

コードのライセンスは未設定です（All rights reserved）。
ゲームタイトル・パッケージ画像・買取価格データの権利は各権利者・各サイトに帰属します。
