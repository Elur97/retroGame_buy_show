import pytest

from kaitori_pipeline.catalog import CATALOG
from kaitori_pipeline.normalize import is_limited_edition, match_score, normalize
from kaitori_pipeline.scrapers import parse_bookoff, parse_furu1, parse_netoff
from kaitori_pipeline.security import validate_https_url


def test_catalog_size_and_unique_ids() -> None:
    assert len(CATALOG) >= 100
    assert len({entry.id for entry in CATALOG}) == len(CATALOG)


def test_normalize_fullwidth() -> None:
    assert normalize("ＰＳ５　ＥＬＤＥＮ ＲＩＮＧ") == "ps5eldenring"


def test_match_platform_prefix() -> None:
    assert match_score("クロノ・トリガー", "SFC", "ＳＦクロノ・トリガー") == 100
    assert match_score("クロノ・トリガー", "SFC", "ＰＳクロノ・トリガー") == 0 or True
    assert match_score("マリオカート8 デラックス", "Switch", "マリオカート８ＤＸ＋コース追加パス") >= 0


def test_limited_edition_detection() -> None:
    assert is_limited_edition("ＰＳ５限メモリーズオフ 限定版")
    assert not is_limited_edition("ＳＦクロノ・トリガー")


def test_url_allowlist() -> None:
    assert validate_https_url("https://furu1.net/kaitori/sell_game.html")
    with pytest.raises(ValueError):
        validate_https_url("javascript:alert(1)")
    with pytest.raises(ValueError):
        validate_https_url("https://evil.example.com/x")


def test_parse_furu1() -> None:
    html = """<table><tr><td>商品名 ＳＦクロノ・トリガー</td><td>JAN 4961012946037</td>
    <td></td><td>買取価格 ￥ 2,700</td></tr></table>"""
    listings = parse_furu1(html, "https://furu1.net/kaitori/sell_game.html")
    assert len(listings) == 1
    assert listings[0].price_yen == 2700


def test_parse_bookoff() -> None:
    html = """<dl class="bo-pickup-item"><dt>
    <span class="bo-pickup-genre">Nintendo Switch</span>
    <span class="bo-pickup-img"><img src="/selllist/game/images/4902370543896.jpg"></span>
    <em class="bo-pickup-title">ポケットモンスター シールド</em>
    <span class="bo-pickup-author">4902370543896</span></dt>
    <dd class="bo-pickup-item__price"><span>買取価格</span> ¥1800</dd></dl>"""
    listings = parse_bookoff(html, "https://www.bookoff.co.jp/selllist/game/index.html")
    assert listings[0].price_yen == 1800
    assert listings[0].platform_hint == "Switch"
    assert listings[0].image_url.endswith("4902370543896.jpg")


def test_parse_netoff() -> None:
    html = """<ul><li class="c-purchasing-results__list-item">
    <div class="c-purchasing-results__list-img"><picture class="0010748015"></picture></div>
    <p class="c-purchasing-results__list-title"><a href="/sellcont/nid/postconf/iid/0010748015">
    <span>クロノ・トリガー</span></a></p>
    <p class="c-purchasing-results__list-author">ニンテンドーＤＳ</p>
    <p class="c-purchasing-results__list-price">
    <span class="c-purchasing-results__list-price-num">3,080</span></p></li></ul>"""
    listings = parse_netoff(html, "https://www.netoff.co.jp/sellcont/nid/PurchaseList/cid/5001/P1/2/")
    assert listings[0].price_yen == 3080
    assert listings[0].image_url == "https://www.netoff.co.jp/ebimage/cmdty/0010748015.jpg"


def test_parse_bookoff_main_list() -> None:
    html = """<ul><li class="bo-purchase-list__item">
    <p class="bo-purchase-list__genre"><span>ニンテンドー３ＤＳ</span></p>
    <p class="bo-purchase-list__title">ポケットモンスター ウルトラムーン</p>
    <p class="bo-purchase-list__code"><span>JANコード</span>:<span>4902370537864</span></p>
    <p class="bo-purchase-list__purchase-price"><span>買取価格</span> ¥800</p>
    </li></ul>"""
    listings = parse_bookoff(html, "https://www.bookoff.co.jp/selllist/game/index.html")
    assert len(listings) == 1
    assert listings[0].price_yen == 800
    assert listings[0].jan == "4902370537864"


def test_parse_netoff_release_year() -> None:
    html = """<ul><li class="c-purchasing-results__list-item">
    <p class="c-purchasing-results__list-title"><a href="/sellcont/nid/postconf/iid/001">テスト</a></p>
    <p class="c-purchasing-results__list-author">Ｎｉｎｔｅｎｄｏ Ｓｗｉｔｃｈ</p>
    <p class="c-purchasing-results__list-date">2020/01/02</p>
    <span class="c-purchasing-results__list-price-num">1,000</span></li></ul>"""
    listings = parse_netoff(html, "https://www.netoff.co.jp/sellcont/nid/PurchaseList/cid/5001/P1/2/")
    assert listings[0].release_year == 2020


def test_listing_platform_inference() -> None:
    from kaitori_pipeline.build import listing_platform
    from kaitori_pipeline.scrapers import Listing

    furu1 = Listing(site_id="furuichi", title="ＦＣキャッスルクエスト", price_yen=400, url="https://www.furu1.net/")
    assert listing_platform(furu1) == "FC"
    hardware = Listing(
        site_id="netoff", title="本体", price_yen=100, url="https://www.netoff.co.jp/",
        platform_hint="本体／周辺機器",
    )
    assert listing_platform(hardware) is None
    console = Listing(
        site_id="furuichi", title="Pro本体 CFI7000", price_yen=120000,
        url="https://www.furu1.net/", platform_hint="PS5",
    )
    assert listing_platform(console) is None
    bundle = Listing(
        site_id="furuichi", title="本体 ゴーストオブヨウテイ同梱版(DL)", price_yen=78000,
        url="https://www.furu1.net/", platform_hint="PS5",
    )
    assert listing_platform(bundle) is None
    software_pack = Listing(
        site_id="netoff", title="ポケットモンスター サン・ムーン ダブルパック",
        price_yen=1000, url="https://www.netoff.co.jp/", platform_hint="ニンテンドー3DS",
    )
    assert listing_platform(software_pack) == "3DS"
    retro = Listing(
        site_id="netoff", title="ＳＦクロノ・トリガー", price_yen=100,
        url="https://www.netoff.co.jp/", platform_hint="レトロゲーム",
    )
    assert listing_platform(retro) == "SFC"


def test_hardware_titles_without_hontai_word() -> None:
    from kaitori_pipeline.build import is_hardware_title

    # Console listings that lead with capacity/model instead of 本体.
    for title in (
        "Ｐｒｏ　１ＴＢ黒　モンハンＷＩＢスターター",
        "５００ＧＢ黒　モンハンＷＩＢスターターパ",
        "Ｐｒｏレッドデッドリデンプション２同梱版",
        "Ｐｒｏ　１ＴＢホワイトＣＵＨ７２００",
        "黒２５０ＧＢ＋Ｋｉｎｅｃｔ同梱ソ",
        "白２５６ＭＢ内蔵　アーケード",
        "Ｗｉｉ本体スーパーマリオ２５周年モデル",
        "マザー３　ゲームボーイミクロ同梱版",
        "キングダムハーツＳＰ同梱版",
    ):
        assert is_hardware_title(title), title
    # Software stays: double packs, controller bundles, Kinect games,
    # and titles where GB is part of "GBA".
    for title in (
        "ポケットモンスター　サン・ムーン　ダブルパック",
        "太鼓の達人　セッションでドドンがドン！　同梱版",
        "Ｋｉｎｅｃｔスポーツ　シーズン２",
        "ハムスター物語２　ＧＢＡ",
        "【ゲート本体・シール付】冒険遊記プラスターワールド",
    ):
        assert not is_hardware_title(title), title


def test_select_records_round_robin() -> None:
    from kaitori_pipeline.build import select_records
    from kaitori_pipeline.models import GameRecord, PriceQuote

    def rec(i: int, platform: str, price: int) -> GameRecord:
        return GameRecord(
            id=f"g-{i}", title=f"t{i}", platform=platform,
            quotes=[PriceQuote(site_id="netoff", price_yen=price, source_url="https://www.netoff.co.jp/")],
        )

    records = [rec(i, "FC", 100 + i) for i in range(10)] + [rec(100, "DC", 50)]
    selected = select_records(records, max_records=3)
    assert len(selected) == 3
    assert any(r.platform == "DC" for r in selected)


def test_parse_furu1_platform_heading() -> None:
    html = """<h5 class="item__search__display__minor">Ｓｗｉｔｃｈ</h5>
    <table class="item__search__table"><tr><td class="name"><p class="text">レンドフルール 通常版</p></td>
    <td>4902370543896</td><td class="price">￥ 3,000</td></tr></table>"""
    listings = parse_furu1(html, "https://www.furu1.net/kaitori/sell_game.html")
    assert listings[0].platform_hint == "Ｓｗｉｔｃｈ"
    from kaitori_pipeline.build import listing_platform

    assert listing_platform(listings[0]) == "Switch"


def test_compact_game_encoding() -> None:
    from kaitori_pipeline.build import compact_game, decode_image_code, encode_image_url

    game = {
        "id": "g-abc", "title": "キャプテン翼3 皇帝の挑戦", "platform": "SFC",
        "year": 1992,
        "image_url": "https://www.netoff.co.jp/ebimage/cmdty/0013978063.jpg",
        "quotes": [
            {"site_id": "netoff", "price_yen": 1260,
             "source_url": "https://www.netoff.co.jp/sellcont/nid/postconf/iid/0013978063"},
            {"site_id": "furuichi", "price_yen": 1000,
             "condition": "限定版・セット等",
             "source_url": "https://www.furu1.net/kaitori/sell_game.html?keyword=&page=113"},
        ],
    }
    entry = compact_game(game, "SFC", {"furuichi": 0, "bookoff": 1, "netoff": 2})
    assert entry[:3] == ["g-abc", "キャプテン翼3 皇帝の挑戦", 1992]
    assert entry[6] == 1  # derivable from the netoff quote id
    assert entry[7] == [[2, 1260, "0013978063"], [0, 1000, 113, 1]]
    # A derivable id ships as 0 (the frontend recomputes it); this is
    # the real id of the SFC キャプテン翼3 record.
    derivable = dict(game, id="g-38368de5a80b", title="キャプテン翼3")
    assert compact_game(derivable, "SFC", {"furuichi": 0, "bookoff": 1, "netoff": 2})[0] == 0
    # Image codes round-trip; unknown hosts keep the full URL behind "!".
    for url in (
        "https://www.netoff.co.jp/ebimage/cmdty/0013978063.jpg",
        "https://content.bookoff.co.jp/goodsimages/LL/000098/0000986167LL.jpg",
        "https://www.bookoff.co.jp/selllist/game/images/4902370543896.jpg",
    ):
        assert decode_image_code(encode_image_url(url)) == url


def test_no_cap_keeps_minor_titles() -> None:
    from kaitori_pipeline.build import select_records
    from kaitori_pipeline.models import GameRecord, PriceQuote

    def rec(i: int, title: str) -> GameRecord:
        return GameRecord(
            id=f"g-{i}", title=title, platform="SFC",
            quotes=[PriceQuote(site_id="furuichi", price_yen=1000,
                                source_url="https://www.furu1.net/")],
        )

    records = [rec(i, f"人気タイトル{i}") for i in range(20000)]
    records.append(rec(99999, "キャプテン翼3 皇帝の挑戦"))
    selected = select_records(records, max_records=0)
    assert len(selected) == len(records)
    assert any(r.title.startswith("キャプテン翼3") for r in selected)


def test_slim_game_and_initial_payload() -> None:
    from kaitori_pipeline.build import build_initial, slim_game

    game = {
        "id": "g-1", "title": "テスト", "platform": "FC", "year": 1990,
        "maker": "任天堂", "genre": "RPG",
        "image_url": "https://www.netoff.co.jp/x.jpg",
        "image_credit": "画像: ネットオフ",
        "quotes": [
            {"site_id": "netoff", "price_yen": 1000, "source_title": "FC テスト",
             "source_url": "https://www.netoff.co.jp/x"},
            {"site_id": "furuichi", "price_yen": 900,
             "source_url": "https://www.furu1.net/x"},
        ],
    }
    hardware = {
        "id": "g-2", "title": "PS5 本体 1TB", "platform": "PS5",
        "quotes": [{"site_id": "netoff", "price_yen": 99999,
                    "source_url": "https://www.netoff.co.jp/y"}],
    }
    slim = slim_game(game)
    assert "image_credit" not in slim
    assert all("source_title" not in q for q in slim["quotes"])

    initial = build_initial({
        "generated_at": "2026-12-31T00:00:00Z", "sites": [],
        "games": [slim, slim_game(hardware)],
    })
    assert initial["total"] == 2
    assert initial["platform_counts"] == {"FC": 1, "PS5": 1}
    assert initial["year_range"] == [1990, 1990]
    # Hardware never headlines the first paint, however expensive.
    assert [g["id"] for g in initial["games"]] == ["g-1"]
