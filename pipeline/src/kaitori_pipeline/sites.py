"""Site registry: which sites are scraped and which are link-only, and why."""

from __future__ import annotations

from urllib.parse import quote

from .models import SiteInfo

SITES: list[SiteInfo] = [
    SiteInfo(
        id="furuichi",
        name="ふるいち（古本市場）",
        kind="scraped",
        note="robots.txt が全面許可。高価買取情報（ゲーム）の一覧を全ページ取得。掲載は買取上限金額（税込）。",
        search_url_template="https://furu1.net/kaitori/sell_game.html?keyword={kw}&category_l=%E3%82%B2%E3%83%BC%E3%83%A0",
    ),
    SiteInfo(
        id="bookoff",
        name="ブックオフ",
        kind="scraped",
        note="ゲーム／レトロゲーム高価買取リスト（店舗価格）の全ページから取得。robots.txt は未設置（404）。",
        search_url_template="https://www.bookoff.co.jp/selllist/game/index.html",
    ),
    SiteInfo(
        id="bookoff-takuhai",
        name="ブックオフ宅配（参考）",
        kind="scraped",
        note="宅配買取の参考価格。店舗価格とは別枠で表示し、最高価格や合計の判定には使わない。robots.txt は /cart/ 以外許可。機種別ジャンルから等間隔に抽出して取得（全件ではなくサンプル。本体・周辺機器ジャンルは除外）。",
        search_url_template="https://sell.bookoff.co.jp/online/search/genre/51",
    ),
    SiteInfo(
        id="netoff",
        name="ネットオフ",
        kind="scraped",
        note="買取価格一覧（ゲームカテゴリ）を全ページ取得。robots.txt の禁止対象は特定botのみ。",
        search_url_template="https://www.netoff.co.jp/sellcont/nid/PurchaseList/cid/5001/P1/2/",
    ),
    SiteInfo(
        id="surugaya",
        name="駿河屋",
        kind="link-only",
        note="自動アクセスが接続拒否されるためスクレイピングせず、買取検索へのリンクのみ掲載。",
        search_url_template="https://www.suruga-ya.jp/search?category=&search_word={kw}",
    ),
    SiteInfo(
        id="amazon",
        name="Amazon",
        kind="link-only",
        note="買取価格の一覧公開がなく規約上も自動取得に適さないため、商品検索リンクのみ（アフィリエイトなし）。",
        search_url_template="https://www.amazon.co.jp/s?k={kw}",
    ),
    SiteInfo(
        id="geo",
        name="ゲオ",
        kind="link-only",
        note="宅配買取サイトが403/メンテナンス中のため、買取価格検索へのリンクのみ掲載。",
        search_url_template="https://buy.geo-online.co.jp/search/result/?word={kw}",
    ),
    SiteInfo(
        id="trader",
        name="トレーダー",
        kind="link-only",
        note="公式が情報の収集・抽出を禁止しているため、買取検索へのリンクのみ掲載。",
        search_url_template="https://e-trader.jp/",
    ),
    SiteInfo(
        id="rakuten",
        name="楽天市場",
        kind="link-only",
        note="楽天ブックスに買取サービスはないため、中古検索リンクのみ掲載。",
        search_url_template="https://search.rakuten.co.jp/search/mall/{kw}/",
    ),
]

SITE_BY_ID = {site.id: site for site in SITES}


def build_links(title: str, platform: str) -> dict[str, str]:
    keyword = quote(f"{title} {platform}")
    return {
        site.id: site.search_url_template.format(kw=keyword)
        for site in SITES
    }
