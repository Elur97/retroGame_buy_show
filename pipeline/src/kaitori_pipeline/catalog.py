"""Curated game catalog (metadata only; prices are never hard-coded here).

Each entry: id, title, platform, release year (Japan), maker, genre,
search keyword used against buyback sites, aliases for fuzzy search.
Prices come exclusively from the scrapers; titles without a fetched price
are shown as 価格未取得 in the UI.
"""

from __future__ import annotations

from .models import CatalogEntry

# fmt: off
_RAW: list[tuple[str, str, str, int, str, str, str, tuple[str, ...]]] = [
    # --- ファミリーコンピュータ ---
    ("fc-mario", "スーパーマリオブラザーズ", "FC", 1985, "任天堂", "アクション", "スーパーマリオブラザーズ", ("mario", "まりお")),
    ("fc-dq3", "ドラゴンクエストIII そして伝説へ…", "FC", 1988, "エニックス", "RPG", "ドラゴンクエストIII", ("dq3", "ドラクエ3")),
    ("fc-ff3", "ファイナルファンタジーIII", "FC", 1990, "スクウェア", "RPG", "ファイナルファンタジーIII", ("ff3",)),
    ("fc-zelda", "ゼルダの伝説", "FC", 1986, "任天堂", "アクションADV", "ゼルダの伝説", ("zelda",)),
    ("fc-rockman2", "ロックマン2 Dr.ワイリーの謎", "FC", 1988, "カプコン", "アクション", "ロックマン2", ("rockman", "megaman")),
    ("fc-mother", "MOTHER", "FC", 1989, "任天堂", "RPG", "MOTHER", ("mother", "マザー")),
    ("fc-kirby", "星のカービィ 夢の泉の物語", "FC", 1993, "任天堂", "アクション", "星のカービィ 夢の泉", ("kirby", "カービィ")),
    ("fc-fireemblem", "ファイアーエムブレム 暗黒竜と光の剣", "FC", 1990, "任天堂", "シミュレーションRPG", "ファイアーエムブレム 暗黒竜", ("fe",)),
    # --- スーパーファミコン ---
    ("sfc-chrono", "クロノ・トリガー", "SFC", 1995, "スクウェア", "RPG", "クロノ・トリガー", ("chrono trigger",)),
    ("sfc-dq5", "ドラゴンクエストV 天空の花嫁", "SFC", 1992, "エニックス", "RPG", "ドラゴンクエストV", ("dq5", "ドラクエ5")),
    ("sfc-ff6", "ファイナルファンタジーVI", "SFC", 1994, "スクウェア", "RPG", "ファイナルファンタジーVI", ("ff6",)),
    ("sfc-mario-world", "スーパーマリオワールド", "SFC", 1990, "任天堂", "アクション", "スーパーマリオワールド", ("mario world",)),
    ("sfc-zelda", "ゼルダの伝説 神々のトライフォース", "SFC", 1991, "任天堂", "アクションADV", "ゼルダの伝説 神々", ("zelda",)),
    ("sfc-mother2", "MOTHER2 ギーグの逆襲", "SFC", 1994, "任天堂", "RPG", "MOTHER2", ("earthbound", "マザー2")),
    ("sfc-dkc", "スーパードンキーコング", "SFC", 1994, "任天堂", "アクション", "スーパードンキーコング", ("donkey kong",)),
    ("sfc-streetfighter2", "ストリートファイターII", "SFC", 1992, "カプコン", "格闘", "ストリートファイターII", ("sf2", "スト2")),
    ("sfc-seiken2", "聖剣伝説2", "SFC", 1993, "スクウェア", "アクションRPG", "聖剣伝説2", ("seiken",)),
    ("sfc-fireemblem", "ファイアーエムブレム 紋章の謎", "SFC", 1994, "任天堂", "シミュレーションRPG", "ファイアーエムブレム 紋章", ("fe",)),
    # --- ゲームボーイ / GBA ---
    ("gb-pokemon-red", "ポケットモンスター 赤", "GB", 1996, "任天堂", "RPG", "ポケットモンスター 赤", ("pokemon", "ポケモン")),
    ("gb-pokemon-green", "ポケットモンスター 緑", "GB", 1996, "任天堂", "RPG", "ポケットモンスター 緑", ("pokemon", "ポケモン")),
    ("gb-zelda", "ゼルダの伝説 夢をみる島", "GB", 1993, "任天堂", "アクションADV", "ゼルダの伝説 夢をみる島", ("zelda",)),
    ("gb-kirby", "星のカービィ", "GB", 1992, "任天堂", "アクション", "星のカービィ", ("kirby",)),
    ("gb-tetris", "テトリス", "GB", 1989, "任天堂", "パズル", "テトリス", ("tetris",)),
    ("gba-pokemon-ruby", "ポケットモンスター ルビー", "GBA", 2002, "任天堂", "RPG", "ポケットモンスター ルビー", ("pokemon",)),
    ("gba-mother3", "MOTHER3", "GBA", 2006, "任天堂", "RPG", "MOTHER3", ("mother3",)),
    ("gba-fireemblem", "ファイアーエムブレム 烈火の剣", "GBA", 2003, "任天堂", "シミュレーションRPG", "ファイアーエムブレム 烈火", ("fe",)),
    ("gba-rockman-exe", "ロックマンエグゼ", "GBA", 2001, "カプコン", "アクションRPG", "ロックマンエグゼ", ("rockman",)),
    # --- Nintendo 64 / ゲームキューブ ---
    ("n64-zelda-oot", "ゼルダの伝説 時のオカリナ", "N64", 1998, "任天堂", "アクションADV", "ゼルダの伝説 時のオカリナ", ("zelda", "oot")),
    ("n64-zelda-mm", "ゼルダの伝説 ムジュラの仮面", "N64", 2000, "任天堂", "アクションADV", "ゼルダの伝説 ムジュラ", ("zelda",)),
    ("n64-mario64", "スーパーマリオ64", "N64", 1996, "任天堂", "アクション", "スーパーマリオ64", ("mario64",)),
    ("n64-smash", "ニンテンドウオールスター!大乱闘スマッシュブラザーズ", "N64", 1999, "任天堂", "格闘", "大乱闘スマッシュブラザーズ", ("smash", "スマブラ")),
    ("n64-mariokart", "マリオカート64", "N64", 1996, "任天堂", "レース", "マリオカート64", ("mariokart",)),
    ("gc-smash", "大乱闘スマッシュブラザーズDX", "GC", 2001, "任天堂", "格闘", "大乱闘スマッシュブラザーズDX", ("smash", "スマブラ")),
    ("gc-pikmin", "ピクミン", "GC", 2001, "任天堂", "シミュレーション", "ピクミン", ("pikmin",)),
    ("gc-zelda-ww", "ゼルダの伝説 風のタクト", "GC", 2002, "任天堂", "アクションADV", "ゼルダの伝説 風のタクト", ("zelda",)),
    ("gc-biohazard", "バイオハザード", "GC", 2002, "カプコン", "ホラーADV", "バイオハザード", ("resident evil",)),
    # --- Wii / Wii U ---
    ("wii-mariokart", "マリオカートWii", "Wii", 2008, "任天堂", "レース", "マリオカートWii", ("mariokart",)),
    ("wii-smash", "大乱闘スマッシュブラザーズX", "Wii", 2008, "任天堂", "格闘", "大乱闘スマッシュブラザーズX", ("smash",)),
    ("wii-xenoblade", "ゼノブレイド", "Wii", 2010, "任天堂", "RPG", "ゼノブレイド", ("xenoblade",)),
    ("wii-dq10", "ドラゴンクエストX 目覚めし五つの種族 オンライン", "Wii", 2012, "スクウェア・エニックス", "MMORPG", "ドラゴンクエストX", ("dq10",)),
    ("wiiu-splatoon", "Splatoon", "Wii U", 2015, "任天堂", "シューター", "Splatoon", ("スプラトゥーン",)),
    ("wiiu-mariokart8", "マリオカート8", "Wii U", 2014, "任天堂", "レース", "マリオカート8", ("mariokart",)),
    # --- DS / 3DS ---
    ("ds-pokemon-diamond", "ポケットモンスター ダイヤモンド", "DS", 2006, "任天堂", "RPG", "ポケットモンスター ダイヤモンド", ("pokemon",)),
    ("ds-pokemon-soulsilver", "ポケットモンスター ソウルシルバー", "DS", 2009, "任天堂", "RPG", "ポケットモンスター ソウルシルバー", ("pokemon",)),
    ("ds-dq9", "ドラゴンクエストIX 星空の守り人", "DS", 2009, "スクウェア・エニックス", "RPG", "ドラゴンクエストIX", ("dq9",)),
    ("ds-layton", "レイトン教授と不思議な町", "DS", 2007, "レベルファイブ", "パズルADV", "レイトン教授と不思議な町", ("layton",)),
    ("3ds-pokemon-xy", "ポケットモンスター X", "3DS", 2013, "任天堂", "RPG", "ポケットモンスター X", ("pokemon",)),
    ("3ds-monsterhunter4", "モンスターハンター4", "3DS", 2013, "カプコン", "アクションRPG", "モンスターハンター4", ("mh4", "モンハン")),
    ("3ds-yokaiwatch2", "妖怪ウォッチ2 元祖", "3DS", 2014, "レベルファイブ", "RPG", "妖怪ウォッチ2", ("yokai",)),
    ("3ds-fireemblem-awakening", "ファイアーエムブレム 覚醒", "3DS", 2012, "任天堂", "シミュレーションRPG", "ファイアーエムブレム 覚醒", ("fe",)),
    # --- Nintendo Switch ---
    ("switch-zelda-botw", "ゼルダの伝説 ブレス オブ ザ ワイルド", "Switch", 2017, "任天堂", "アクションADV", "ブレス オブ ザ ワイルド", ("zelda", "botw")),
    ("switch-zelda-totk", "ゼルダの伝説 ティアーズ オブ ザ キングダム", "Switch", 2023, "任天堂", "アクションADV", "ティアーズ オブ ザ キングダム", ("zelda", "totk")),
    ("switch-mariokart8dx", "マリオカート8 デラックス", "Switch", 2017, "任天堂", "レース", "マリオカート8", ("mariokart",)),
    ("switch-smash", "大乱闘スマッシュブラザーズ SPECIAL", "Switch", 2018, "任天堂", "格闘", "大乱闘スマッシュブラザーズ SPECIAL", ("smash", "スマブラ")),
    ("switch-animalcrossing", "あつまれ どうぶつの森", "Switch", 2020, "任天堂", "シミュレーション", "あつまれ どうぶつの森", ("animal crossing", "あつ森")),
    ("switch-pokemon-scarlet", "ポケットモンスター スカーレット", "Switch", 2022, "任天堂", "RPG", "ポケットモンスター スカーレット", ("pokemon",)),
    ("switch-pokemon-sword", "ポケットモンスター ソード", "Switch", 2019, "任天堂", "RPG", "ポケットモンスター ソード", ("pokemon",)),
    ("switch-splatoon3", "スプラトゥーン3", "Switch", 2022, "任天堂", "シューター", "スプラトゥーン3", ("splatoon",)),
    ("switch-mario-wonder", "スーパーマリオブラザーズ ワンダー", "Switch", 2023, "任天堂", "アクション", "スーパーマリオブラザーズ ワンダー", ("mario wonder",)),
    ("switch-pikmin4", "Pikmin 4", "Switch", 2023, "任天堂", "シミュレーション", "Pikmin 4", ("ピクミン4",)),
    ("switch-xenoblade3", "ゼノブレイド3", "Switch", 2022, "任天堂", "RPG", "ゼノブレイド3", ("xenoblade",)),
    ("switch-fireemblem-engage", "ファイアーエムブレム エンゲージ", "Switch", 2023, "任天堂", "シミュレーションRPG", "ファイアーエムブレム エンゲージ", ("fe",)),
    ("switch-momotaro", "桃太郎電鉄～昭和 平成 令和も定番!～", "Switch", 2020, "コナミ", "ボードゲーム", "桃太郎電鉄", ("桃鉄",)),
    ("switch-ringfit", "リングフィット アドベンチャー", "Switch", 2019, "任天堂", "フィットネス", "リングフィット", ("ring fit",)),
    ("switch-minecraft", "Minecraft", "Switch", 2018, "Mojang", "サンドボックス", "Minecraft", ("マイクラ",)),
    # --- Nintendo Switch 2 ---
    ("switch2-mariokart-world", "マリオカート ワールド", "Switch 2", 2025, "任天堂", "レース", "マリオカート ワールド", ("mariokart world",)),
    ("switch2-donkeykong", "ドンキーコング バナンザ", "Switch 2", 2025, "任天堂", "アクション", "ドンキーコング バナンザ", ("donkey kong",)),
    ("switch2-kirby-airriders", "カービィのエアライダー", "Switch 2", 2025, "任天堂", "レース", "カービィのエアライダー", ("kirby",)),
    # --- PlayStation ---
    ("ps1-ff7", "ファイナルファンタジーVII", "PS1", 1997, "スクウェア", "RPG", "ファイナルファンタジーVII", ("ff7",)),
    ("ps1-dq7", "ドラゴンクエストVII エデンの戦士たち", "PS1", 2000, "エニックス", "RPG", "ドラゴンクエストVII", ("dq7",)),
    ("ps1-biohazard", "バイオハザード", "PS1", 1996, "カプコン", "ホラーADV", "バイオハザード", ("resident evil",)),
    ("ps1-metalgear", "メタルギアソリッド", "PS1", 1998, "コナミ", "ステルスアクション", "メタルギアソリッド", ("mgs",)),
    ("ps1-xenogears", "ゼノギアス", "PS1", 1998, "スクウェア", "RPG", "ゼノギアス", ("xenogears",)),
    ("ps1-parasite-eve", "パラサイト・イヴ", "PS1", 1998, "スクウェア", "アクションRPG", "パラサイト・イヴ", ("parasite eve",)),
    ("ps2-dq8", "ドラゴンクエストVIII 空と海と大地と呪われし姫君", "PS2", 2004, "スクウェア・エニックス", "RPG", "ドラゴンクエストVIII", ("dq8",)),
    ("ps2-ff10", "ファイナルファンタジーX", "PS2", 2001, "スクウェア", "RPG", "ファイナルファンタジーX", ("ff10",)),
    ("ps2-persona4", "ペルソナ4", "PS2", 2008, "アトラス", "RPG", "ペルソナ4", ("persona",)),
    ("ps2-mgs3", "メタルギアソリッド3 スネークイーター", "PS2", 2004, "コナミ", "ステルスアクション", "メタルギアソリッド3", ("mgs3",)),
    ("ps2-yakuza", "龍が如く", "PS2", 2005, "セガ", "アクションADV", "龍が如く", ("yakuza",)),
    ("ps2-shadow", "ワンダと巨像", "PS2", 2005, "ソニー・コンピュータエンタテインメント", "アクションADV", "ワンダと巨像", ("shadow of the colossus",)),
    ("ps3-demonssouls", "Demon's Souls", "PS3", 2009, "ソニー・コンピュータエンタテインメント", "アクションRPG", "Demon's Souls", ("デモンズソウル",)),
    ("ps3-yakuza5", "龍が如く5 夢、叶えし者", "PS3", 2012, "セガ", "アクションADV", "龍が如く5", ("yakuza",)),
    ("ps3-ni-no-kuni", "二ノ国 白き聖灰の女王", "PS3", 2011, "レベルファイブ", "RPG", "二ノ国", ("ni no kuni",)),
    ("ps4-persona5", "ペルソナ5", "PS4", 2016, "アトラス", "RPG", "ペルソナ5", ("persona",)),
    ("ps4-dq11", "ドラゴンクエストXI 過ぎ去りし時を求めて", "PS4", 2017, "スクウェア・エニックス", "RPG", "ドラゴンクエストXI", ("dq11",)),
    ("ps4-monsterhunter-world", "モンスターハンター:ワールド", "PS4", 2018, "カプコン", "アクションRPG", "モンスターハンター ワールド", ("mhw", "モンハン")),
    ("ps4-bloodborne", "Bloodborne", "PS4", 2015, "ソニー・コンピュータエンタテインメント", "アクションRPG", "Bloodborne", ("ブラッドボーン",)),
    ("ps4-ghost-tsushima", "Ghost of Tsushima", "PS4", 2020, "ソニー・インタラクティブエンタテインメント", "アクションADV", "Ghost of Tsushima", ("ゴーストオブツシマ",)),
    ("ps4-ff7remake", "ファイナルファンタジーVII リメイク", "PS4", 2020, "スクウェア・エニックス", "アクションRPG", "ファイナルファンタジーVII リメイク", ("ff7r",)),
    ("ps4-sekiro", "SEKIRO: SHADOWS DIE TWICE", "PS4", 2019, "フロム・ソフトウェア", "アクションADV", "SEKIRO", ("隻狼",)),
    ("ps5-eldenring", "ELDEN RING", "PS5", 2022, "フロム・ソフトウェア", "アクションRPG", "ELDEN RING", ("エルデンリング",)),
    ("ps5-ff16", "ファイナルファンタジーXVI", "PS5", 2023, "スクウェア・エニックス", "アクションRPG", "ファイナルファンタジーXVI", ("ff16",)),
    ("ps5-ff7rebirth", "ファイナルファンタジーVII リバース", "PS5", 2024, "スクウェア・エニックス", "アクションRPG", "ファイナルファンタジーVII リバース", ("ff7rb",)),
    ("ps5-godofwar-ragnarok", "ゴッド・オブ・ウォー ラグナロク", "PS5", 2022, "ソニー・インタラクティブエンタテインメント", "アクションADV", "ゴッド・オブ・ウォー ラグナロク", ("god of war",)),
    ("ps5-spiderman2", "Marvel's Spider-Man 2", "PS5", 2023, "ソニー・インタラクティブエンタテインメント", "アクションADV", "Spider-Man 2", ("スパイダーマン",)),
    ("ps5-gran-turismo7", "グランツーリスモ7", "PS5", 2022, "ソニー・インタラクティブエンタテインメント", "レース", "グランツーリスモ7", ("gt7",)),
    ("ps5-demonssouls", "Demon's Souls", "PS5", 2020, "ソニー・インタラクティブエンタテインメント", "アクションRPG", "Demon's Souls", ("デモンズソウル",)),
    ("ps5-monsterhunter-wilds", "モンスターハンターワイルズ", "PS5", 2025, "カプコン", "アクションRPG", "モンスターハンターワイルズ", ("mhwilds", "モンハン")),
    ("psp-monsterhunter-2g", "モンスターハンターポータブル 2nd G", "PSP", 2008, "カプコン", "アクションRPG", "モンスターハンターポータブル 2nd", ("mh2g", "モンハン")),
    ("psp-crisis-core", "クライシス コア -ファイナルファンタジーVII-", "PSP", 2007, "スクウェア・エニックス", "アクションRPG", "クライシス コア", ("ccff7",)),
    ("vita-persona4g", "ペルソナ4 ザ・ゴールデン", "PS Vita", 2012, "アトラス", "RPG", "ペルソナ4 ザ・ゴールデン", ("p4g", "persona")),
    ("vita-danganronpa", "ダンガンロンパ1・2 Reload", "PS Vita", 2013, "スパイク・チュンソフト", "ADV", "ダンガンロンパ", ("danganronpa",)),
    # --- セガ / NEC / その他レトロ ---
    ("md-sonic", "ソニック・ザ・ヘッジホッグ", "MD", 1991, "セガ", "アクション", "ソニック・ザ・ヘッジホッグ", ("sonic",)),
    ("md-phantasy-star4", "ファンタシースター 千年紀の終りに", "MD", 1993, "セガ", "RPG", "ファンタシースター", ("phantasy star",)),
    ("ss-nights", "NiGHTS into dreams…", "SS", 1996, "セガ", "アクション", "NiGHTS", ("ナイツ",)),
    ("ss-sakura", "サクラ大戦", "SS", 1996, "セガ", "シミュレーションADV", "サクラ大戦", ("sakura wars",)),
    ("dc-shenmue", "シェンムー 一章 横須賀", "DC", 1999, "セガ", "アクションADV", "シェンムー", ("shenmue",)),
    ("dc-sonic-adventure", "ソニックアドベンチャー", "DC", 1998, "セガ", "アクション", "ソニックアドベンチャー", ("sonic",)),
    ("pce-rtype", "R-TYPE I", "PCE", 1988, "ハドソン", "シューティング", "R-TYPE", ("rtype",)),
    ("pce-tengai", "天外魔境II 卍MARU", "PCE", 1992, "ハドソン", "RPG", "天外魔境II", ("tengai",)),
    ("xbox360-tales-vesperia", "テイルズ オブ ヴェスペリア", "Xbox 360", 2008, "バンダイナムコゲームス", "RPG", "テイルズ オブ ヴェスペリア", ("tov",)),
    ("xbox360-lost-odyssey", "ロストオデッセイ", "Xbox 360", 2007, "マイクロソフト", "RPG", "ロストオデッセイ", ("lost odyssey",)),
]
# fmt: on

CATALOG: list[CatalogEntry] = [
    CatalogEntry(
        id=row[0],
        title=row[1],
        platform=row[2],
        year=row[3],
        maker=row[4],
        genre=row[5],
        search_keyword=row[6],
        aliases=list(row[7]),
    )
    for row in _RAW
]
