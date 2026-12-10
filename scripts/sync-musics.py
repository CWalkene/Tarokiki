"""
将 music/ 下的全部真实音频同步到 public/audio/，为缺失封面的曲目生成暖奶油梦境风 .webp 占位封面，
并在保留已有官方封面与署名元数据的前提下按实际时长更新 public/playlist.json。
"""

import json
import math
import random
import shutil
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / "music"
AUDIO_DIR = ROOT / "public" / "audio"
COVERS_DIR = ROOT / "public" / "images" / "covers"
PLAYLIST_JSON = ROOT / "public" / "playlist.json"


def search_links(keyword: str, overrides: dict[str, str] | None = None) -> dict[str, str]:
    q = quote(keyword)
    links = {
        "bilibili": f"https://search.bilibili.com/all?keyword=Tarokiki+{q}",
        "qqmusic": f"https://y.qq.com/n/ryqq/search?w={q}",
        "netease": f"https://music.163.com/#/search/m/?s={q}",
    }
    if overrides:
        links.update(overrides)
    return links


TRACK_CATALOG = [
    {
        "src": "远航星的告别.mp3",
        "id": "voyaging-stars-farewell",
        "title": "远航星的告别",
        "subtitle": "Voyaging Star's Farewell",
        "artist": "Tarokiki / Emi Evans",
        "collaborators": "Emi Evans",
        "album": "《鸣潮》3.1 版本原声",
        "contextLine": "「也许还有其他办法」",
        "roleTag": "飞行雪绒",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026-02",
        "description": "与 Emi Evans 联袂演绎的爱弥斯主题曲，清澈温柔的声线在夜色与星轨间缓缓延展。",
        "featured": True,
        "links": {
            "bilibili": "https://www.bilibili.com/video/BV1VWP4z4Eem/",
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/0038W0WD0TlByu",
            "netease": "https://music.163.com/#/song?id=3346496288",
            "youtube": "https://www.youtube.com/results?search_query=Tarokiki+Voyaging+Star%27s+Farewell",
        },
        "motif": "moonlight",
    },
    {
        "src": "Brand New Sky (新世界的天空).mp3",
        "id": "brand-new-sky",
        "title": "Brand New Sky (新世界的天空)",
        "subtitle": "To the New World Concert Theme",
        "artist": "Tarokiki",
        "album": "《鸣潮》“致予新世界”巡回音乐会",
        "contextLine": "《鸣潮》“致予新世界”全球巡回音乐会主题曲",
        "roleTag": "巡回音乐会主题曲",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2025",
        "description": "昂扬开阔的巡演主题乐章，清透声线与辽阔晴空意象共同开启通往新世界的篇章。",
        "links": search_links(
            "Brand New Sky 鸣潮",
            {"youtube": "https://www.youtube.com/results?search_query=Brand+New+Sky+Wuthering+Waves+Tarokiki"},
        ),
        "motif": "stage",
    },
    {
        "src": "小小奇迹.mp3",
        "id": "a-small-miracle",
        "title": "小小奇迹",
        "subtitle": "A Small Miracle",
        "artist": "Tarokiki / 飞行雪绒",
        "collaborators": "飞行雪绒 / jixwang",
        "album": "《鸣潮》飞行雪绒 专题专辑",
        "contextLine": "《鸣潮》爱弥斯 / 飞行雪绒 代表曲目",
        "roleTag": "爱弥斯 / 飞行雪绒",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026",
        "description": "把旅途中细碎闪光的瞬间织成温暖旋律，温柔唱出平凡日常里的微小奇迹。",
        "links": search_links("小小奇迹 鸣潮"),
        "motif": "ripple",
    },
    {
        "src": "停泊的舟.mp3",
        "id": "the-moored-boat",
        "title": "停泊的舟",
        "subtitle": "The Moored Boat",
        "artist": "Tarokiki / 飞行雪绒",
        "collaborators": "飞行雪绒",
        "album": "《鸣潮》3.2 版本原声",
        "contextLine": "《鸣潮》3.2 版本 爱弥斯隐藏曲",
        "roleTag": "爱弥斯 / 飞行雪绒",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026",
        "description": "如深夜轻靠岸边的一叶小舟，克制细腻的呼吸感将未说出口的告别轻轻安放。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/002ZeKSj1hwHCp",
            "netease": "https://music.163.com/#/song?id=3360104038",
            "bilibili": "https://search.bilibili.com/all?keyword=Tarokiki+%E5%81%9C%E6%B3%8A%E7%9A%84%E8%88%9F",
        },
        "motif": "ripple",
    },
    {
        "src": "纸飞机.mp3",
        "id": "paper-plane",
        "title": "纸飞机",
        "subtitle": "Paper Plane",
        "artist": "Tarokiki / 飞行雪绒",
        "collaborators": "飞行雪绒",
        "album": "《鸣潮》先约电台 爱弥斯专题",
        "contextLine": "《鸣潮》爱弥斯 / 飞行雪绒 专题曲目",
        "roleTag": "爱弥斯 / 飞行雪绒",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026",
        "description": "折进微风里的温柔心事，随着轻盈明亮的旋律掠过晴空与黄昏。",
        "links": search_links("纸飞机 鸣潮"),
        "motif": "moonlight",
    },
    {
        "src": "小小奇迹 (尚未发布(๑•̀ᴗ- )✧✩°｡⋆！).mp3",
        "id": "a-small-miracle-unreleased",
        "title": "小小奇迹 (尚未发布(๑•̀ᴗ- )✧✩°｡⋆！)",
        "subtitle": "A Small Miracle · Unreleased Demo",
        "artist": "Tarokiki / 飞行雪绒",
        "collaborators": "飞行雪绒",
        "album": "《鸣潮》飞行雪绒 特别收录",
        "contextLine": "爱弥斯 / 飞行雪绒 特别未发布版本",
        "roleTag": "特别版 · 飞行雪绒",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026",
        "description": "带着灵动俏皮星光感的特别未发布版本，如彩蛋般珍藏于电台歌单之中。",
        "links": search_links("小小奇迹 飞行雪绒"),
        "motif": "moonlight",
    },
    {
        "src": "碎花.mp3",
        "id": "scattered-petals",
        "title": "碎花",
        "subtitle": "Scattered Petals",
        "artist": "Tarokiki / 飞行雪绒",
        "collaborators": "DEN邓傑 / 飞行雪绒",
        "album": "《鸣潮》先约电台 碎花 EP",
        "contextLine": "《鸣潮》先约电台出品 / 飞行雪绒同名 EP",
        "roleTag": "飞行雪绒 EP",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026",
        "description": "如细雨微风中轻轻飘落的花瓣，柔美通透的声线勾勒出初春般的松弛与浪漫。",
        "links": search_links("碎花 鸣潮 飞行雪绒"),
        "motif": "ripple",
    },
    {
        "src": "靛青宇宙.mp3",
        "id": "indigo-universe",
        "title": "靛青宇宙",
        "subtitle": "Indigo Universe",
        "artist": "Tarokiki / 飞行雪绒",
        "collaborators": "飞行雪绒",
        "album": "《鸣潮》飞行雪绒 角色专辑",
        "contextLine": "《鸣潮》飞行雪绒 角色印象曲",
        "roleTag": "爱弥斯 / 飞行雪绒",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026",
        "description": "在靛蓝与星雾交汇的深空意象里，空灵人声缓缓流淌出宁静辽阔的梦境感。",
        "links": search_links("靛青宇宙 鸣潮"),
        "motif": "moonlight",
    },
    {
        "src": "飞行雪绒的练习时间.mp3",
        "id": "fleet-snowfluff-practice",
        "title": "飞行雪绒的练习时间",
        "subtitle": "Fleet-Snowfluff's Practice Time",
        "artist": "Tarokiki / 飞行雪绒",
        "collaborators": "飞行雪绒",
        "album": "《鸣潮》飞行雪绒 特别收录",
        "contextLine": "飞行雪绒 角色日常与练唱特别音轨",
        "roleTag": "飞行雪绒",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026",
        "description": "仿佛推开练歌房的门，听见轻松自在、充满温度的声乐练习片段。",
        "links": search_links("飞行雪绒的练习时间"),
        "motif": "stage",
    },
    {
        "src": "祝福.mp3",
        "id": "blessing",
        "title": "祝福",
        "subtitle": "Blessing",
        "artist": "Tarokiki",
        "album": "《鸣潮》拉海洛篇 原声集",
        "contextLine": "《鸣潮》拉海洛篇 情感印象曲",
        "roleTag": "拉海洛篇 · 爱弥斯",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026",
        "description": "寄托着守望与告别后的温柔祝愿，轻柔却极具穿透力地抚慰人心。",
        "links": search_links("祝福 鸣潮 Tarokiki"),
        "motif": "moonlight",
    },
    {
        "src": "未完成的奇迹.mp3",
        "id": "unfinished-miracle",
        "title": "未完成的奇迹",
        "subtitle": "Unfinished Miracle",
        "artist": "Tarokiki",
        "album": "拉海洛篇 OST《飞向春天》Disc 2",
        "contextLine": "《鸣潮》拉海洛篇 OST《飞向春天》Disc 2",
        "roleTag": "拉海洛篇 · 飞向春天",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026",
        "description": "短小而隽永的剧情插曲段落，如未落笔的尾句，在心底留下悠长余韵。",
        "links": search_links("未完成的奇迹 鸣潮"),
        "motif": "ripple",
    },
    {
        "src": "于电子星海轻歌.mp3",
        "id": "sing-among-digital-stars",
        "title": "于电子星海轻歌",
        "subtitle": "Sing Among Digital Stars",
        "artist": "Tarokiki",
        "album": "拉海洛篇 OST Vol.3《飞向春天》",
        "contextLine": "《鸣潮》拉海洛篇 OST Vol.3《飞向春天》",
        "roleTag": "拉海洛篇 · 飞向春天",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026",
        "description": "晶莹空灵的短篇吟唱，仿佛在璀璨电子星海间飘过的一缕轻柔回声。",
        "links": search_links("于电子星海轻歌 鸣潮"),
        "motif": "moonlight",
    },
    {
        "src": "星炬不熄.mp3",
        "id": "unwavering-startorch-cn",
        "title": "星炬不熄",
        "subtitle": "Unwavering Startorch",
        "artist": "Tarokiki",
        "album": "《鸣潮》版本印象曲",
        "contextLine": "《鸣潮》多语言版本印象曲（中文版）",
        "roleTag": "版本印象曲 · 中文版",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2025",
        "description": "兼具温柔气声与高音穿透力的希望之歌，在黎明之前点燃永不熄灭的星火。",
        "links": search_links("星炬不熄 Tarokiki"),
        "motif": "stage",
    },
    {
        "src": "Deadline Disco (极限迪斯科).mp3",
        "id": "deadline-disco",
        "title": "Deadline Disco (极限迪斯科)",
        "subtitle": "Deadline Disco",
        "artist": "Tarokiki",
        "album": "《鸣潮》特别企划原声",
        "contextLine": "《鸣潮》电子复古律动特别曲目",
        "roleTag": "特别企划 · Disco",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2025",
        "description": "跳脱抒情框架的复古迪斯科与电子节拍，展现 Tarokiki 灵动俏皮的爵士流行律动感。",
        "links": search_links("Deadline Disco 鸣潮"),
        "motif": "ripple",
    },
    {
        "src": "万千星语.mp3",
        "id": "whispers-of-stars",
        "title": "万千星语",
        "subtitle": "Whispers of Stars",
        "artist": "Tarokiki / Gokou",
        "collaborators": "Gokou",
        "album": "《鸣潮》先约电台",
        "contextLine": "《鸣潮》先约电台，Tarokiki 演唱并参与作词",
        "roleTag": "先约电台",
        "category": "《鸣潮》",
        "categoryKey": "wuthering-waves",
        "releaseDate": "2025",
        "description": "轻盈如风铃般的旋律裹挟温柔耳语，像深夜里轻轻拂过耳畔的潮汐与星光。",
        "links": search_links("万千星语 Tarokiki"),
        "motif": "moonlight",
    },
    {
        "src": "当蓝色坠落成夜.mp3",
        "id": "when-blue-falls-into-night",
        "title": "当蓝色坠落成夜",
        "subtitle": "When Blue Falls into Night",
        "artist": "Tarokiki",
        "album": "OST《不可度量的独一》黎那汐塔篇 Vol.10",
        "contextLine": "OST《不可度量的独一》黎那汐塔篇 Vol.10",
        "roleTag": "黎那汐塔 · 主线 OST",
        "category": "《鸣潮》",
        "categoryKey": "wuthering-waves",
        "releaseDate": "2025-09",
        "description": "当深海般的暮色浸染城邦屋檐，略带爵士忧郁与温柔叙事感的嗓音让夜晚安静下来。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/002HmvKu2Lj5OQ",
            "netease": "https://music.163.com/#/song?id=2747639949",
            "bilibili": "https://search.bilibili.com/all?keyword=Tarokiki+%E5%BD%93%E8%93%9D%E8%89%B2%E5%9D%A0%E8%90%BD%E6%88%90%E5%A4%9C",
        },
        "motif": "moonlight",
    },
    {
        "src": "致以无名的抗争者.mp3",
        "id": "ode-to-nameless-martyr",
        "title": "致以无名的抗争者",
        "subtitle": "Ode to the Nameless Martyr",
        "artist": "Tarokiki",
        "collaborators": "Thena A, jixwang, VISION SOUND",
        "album": "《鸣潮》2.4 版本原声",
        "contextLine": "《鸣潮》2.4 版本 露帕剧情终章",
        "roleTag": "露帕 / Lupa",
        "category": "《鸣潮》",
        "categoryKey": "wuthering-waves",
        "releaseDate": "2025-07",
        "description": "献给 2.4 版本露帕剧情终章的史诗叙事曲，人声在温柔与坚毅之间层层推涌，直击人心。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/002lmk6D3XxnnD",
            "netease": "https://music.163.com/#/song?id=2722447989",
            "bilibili": "https://search.bilibili.com/all?keyword=Tarokiki+%E8%87%B4%E4%BB%A5%E6%97%A0%E5%90%8D%E7%9A%84%E6%8A%97%E4%BA%89%E8%80%85",
            "youtube": "https://www.youtube.com/results?search_query=Ode+to+the+Nameless+Martyr+Tarokiki",
        },
        "motif": "stage",
    },
    {
        "src": "我做出我的解答.mp3",
        "id": "i-answer-to-myself",
        "title": "我做出我的解答",
        "subtitle": "I Answer to Myself",
        "artist": "Tarokiki",
        "collaborators": "jixwang / Thena A / VISION SOUND",
        "album": "黎那汐塔篇 OST Vol.7《无名长诗》",
        "contextLine": "《鸣潮》黎那汐塔篇 OST Vol.7《无名长诗》",
        "roleTag": "黎那汐塔 · 无名长诗",
        "category": "《鸣潮》",
        "categoryKey": "wuthering-waves",
        "releaseDate": "2025-07",
        "description": "收录于《无名长诗》的坚定回响，以克制而笃定的声线回应命运之问。",
        "links": search_links("我做出我的解答 鸣潮"),
        "motif": "stage",
    },
    {
        "src": "烁星的独白.mp3",
        "id": "monologue-of-a-glimmering-star",
        "title": "烁星的独白",
        "subtitle": "Monologue of a Glimmering Star",
        "artist": "Tarokiki / jixwang",
        "collaborators": "jixwang",
        "album": "黎那汐塔篇 OST Vol.6《酣欢荣耀》",
        "contextLine": "《鸣潮》黎那汐塔篇 OST Vol.6《酣欢荣耀》",
        "roleTag": "黎那汐塔 · 酣欢荣耀",
        "category": "《鸣潮》",
        "categoryKey": "wuthering-waves",
        "releaseDate": "2025",
        "description": "微光闪烁般的独白乐章，也是游戏内可珍藏于留声奏者的动人旋律。",
        "links": search_links("烁星的独白 鸣潮"),
        "motif": "moonlight",
    },
    {
        "src": "永不结束的歌.mp3",
        "id": "eversinging-song",
        "title": "永不结束的歌",
        "subtitle": "Eversinging Song",
        "artist": "Tarokiki",
        "collaborators": "xTR33x",
        "album": "《鸣潮》一周年纪念原声",
        "contextLine": "《鸣潮》一周年主题曲",
        "roleTag": "一周年纪念",
        "category": "《鸣潮》",
        "categoryKey": "wuthering-waves",
        "releaseDate": "2025-05",
        "description": "伴随一周年节点响起的明亮治愈之歌，把旅途里的每一次相遇都谱成永不散场的回音。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/000vbct71iRxKN",
            "netease": "https://music.163.com/#/song?id=2699982115",
            "bilibili": "https://search.bilibili.com/all?keyword=Tarokiki+%E6%B0%B8%E4%B8%8D%E7%BB%93%E6%9D%9F%E7%9A%84%E6%AD%8C",
        },
        "motif": "ripple",
    },
    {
        "src": "风语的即兴舞宴.mp3",
        "id": "whispered-whims-of-the-wind",
        "title": "风语的即兴舞宴",
        "subtitle": "Whispered Whims of the Wind",
        "artist": "Tarokiki",
        "album": "黎那汐塔 风主题 OST《旋律渐叙》",
        "contextLine": "黎那汐塔 风主题 OST《旋律渐叙》",
        "roleTag": "风主题 / 首支官方曲目",
        "category": "《鸣潮》",
        "categoryKey": "wuthering-waves",
        "releaseDate": "2025-05",
        "description": "Tarokiki 参与《鸣潮》声乐演绎的起点之作，轻盈自在的节奏如同拂过广场的微风。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/0016PZkP4Q1y6y",
            "netease": "https://music.163.com/#/song?id=2707023728",
            "bilibili": "https://search.bilibili.com/all?keyword=Tarokiki+%E9%A3%8E%E8%AF%AD%E7%9A%84%E5%8D%B3%E5%85%B4%E8%88%9E%E5%AE%B4",
        },
        "motif": "ripple",
    },
]

PALETTES = [
    ((255, 244, 240), (236, 176, 200), (194, 166, 208), (242, 212, 176)),
    ((252, 243, 246), (186, 214, 226), (228, 186, 208), (244, 224, 214)),
    ((244, 242, 250), (176, 204, 224), (190, 166, 208), (236, 198, 216)),
    ((254, 244, 238), (234, 196, 164), (218, 174, 202), (244, 218, 210)),
    ((255, 246, 244), (240, 186, 208), (238, 212, 174), (196, 222, 232)),
    ((248, 248, 250), (186, 218, 228), (244, 206, 220), (242, 226, 198)),
    ((246, 240, 248), (194, 168, 210), (180, 210, 226), (236, 184, 206)),
    ((255, 246, 238), (238, 204, 166), (234, 184, 204), (212, 188, 222)),
]


def probe_duration(path: Path) -> int:
    res = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return max(1, round(float(res.stdout.strip())))


def render_cover_webp(out_webp: Path, seed: int, motif: str) -> None:
    width = 480
    height = 480
    rng = random.Random(seed)
    c0, c1, c2, c3 = PALETTES[seed % len(PALETTES)]

    orbs = [
        (rng.uniform(0.16, 0.42), rng.uniform(0.16, 0.44), rng.uniform(0.32, 0.50), c1, 0.72),
        (rng.uniform(0.58, 0.86), rng.uniform(0.24, 0.56), rng.uniform(0.34, 0.52), c2, 0.68),
        (rng.uniform(0.28, 0.72), rng.uniform(0.62, 0.88), rng.uniform(0.34, 0.54), c3, 0.74),
    ]
    stars = [
        (rng.uniform(0.08, 0.92), rng.uniform(0.08, 0.92), rng.uniform(0.003, 0.008), rng.uniform(0.5, 0.95))
        for _ in range(24)
    ]
    hero_stars = [
        (rng.uniform(0.22, 0.78), rng.uniform(0.20, 0.76), rng.uniform(0.036, 0.06))
        for _ in range(2)
    ]

    cx = rng.uniform(0.44, 0.56)
    cy = rng.uniform(0.42, 0.54)
    ring_r = rng.uniform(0.21, 0.28)
    wave_phase = rng.uniform(0, math.tau)

    buf = bytearray(width * height * 3)
    idx = 0
    for y in range(height):
        ny = y / height
        for x in range(width):
            nx = x / width
            grad = 0.52 * nx + 0.48 * ny
            r = c0[0] * (1.0 - grad) + c1[0] * grad
            g = c0[1] * (1.0 - grad) + c1[1] * grad
            b = c0[2] * (1.0 - grad) + c1[2] * grad

            for ox, oy, rad, col, alpha in orbs:
                dx = nx - ox
                dy = ny - oy
                w = math.exp(-(dx * dx + dy * dy) / (rad * rad)) * alpha
                r = r * (1.0 - w) + col[0] * w
                g = g * (1.0 - w) + col[1] * w
                b = b * (1.0 - w) + col[2] * w

            ribbon_y = 0.54 + 0.12 * math.sin(nx * 3.8 + wave_phase) + 0.05 * math.cos(nx * 6.4 - wave_phase)
            ribbon = math.exp(-((ny - ribbon_y) ** 2) / 0.005) * 0.28
            r = r * (1.0 - ribbon) + 255.0 * ribbon
            g = g * (1.0 - ribbon) + 250.0 * ribbon
            b = b * (1.0 - ribbon) + 247.0 * ribbon

            dx = nx - cx
            dy = ny - cy
            dist = math.sqrt(dx * dx + dy * dy)
            if motif == "moonlight":
                glow = math.exp(-((dist - ring_r) ** 2) / 0.00018) * 0.55 + math.exp(-(dist * dist) / (ring_r * ring_r * 0.48)) * 0.25
            elif motif == "stage":
                glow = (
                    math.exp(-((nx - 0.34 - ny * 0.14) ** 2) / 0.015) * (1.0 - ny * 0.5) * 0.34
                    + math.exp(-((nx - 0.66 + ny * 0.14) ** 2) / 0.015) * (1.0 - ny * 0.5) * 0.30
                    + math.exp(-((dist - ring_r) ** 2) / 0.00022) * 0.34
                )
            else:
                glow = math.exp(-((dist - ring_r) ** 2) / 0.00016) * 0.44 + math.exp(-((dist - ring_r * 0.68) ** 2) / 0.00016) * 0.32

            if glow > 0.001:
                gc = min(0.84, glow)
                r = r * (1.0 - gc) + 255.0 * gc
                g = g * (1.0 - gc) + 251.0 * gc
                b = b * (1.0 - gc) + 248.0 * gc

            noise = (((x * 374761393 + y * 668265263 + seed * 1442695041) & 255) / 255.0 - 0.5) * 4.0
            buf[idx] = max(0, min(255, int(r + noise)))
            buf[idx + 1] = max(0, min(255, int(g + noise)))
            buf[idx + 2] = max(0, min(255, int(b + noise)))
            idx += 3

    def add_glow(px: int, py: int, intensity: float) -> None:
        if 0 <= px < width and 0 <= py < height and intensity > 0.01:
            p = (py * width + px) * 3
            a = min(0.95, intensity)
            buf[p] = min(255, int(buf[p] * (1.0 - a) + 255.0 * a))
            buf[p + 1] = min(255, int(buf[p + 1] * (1.0 - a) + 251.0 * a))
            buf[p + 2] = min(255, int(buf[p + 2] * (1.0 - a) + 248.0 * a))

    for sx, sy, sr, bright in stars:
        cx_i, cy_i = int(sx * width), int(sy * height)
        rad_px = max(2, int(sr * width))
        for dy in range(-rad_px * 2, rad_px * 2 + 1):
            for dx in range(-rad_px * 2, rad_px * 2 + 1):
                d2 = (dx * dx + dy * dy) / max(1.0, float(rad_px * rad_px))
                add_glow(cx_i + dx, cy_i + dy, math.exp(-d2 * 1.4) * bright)

    for sx, sy, size in hero_stars:
        cx_i, cy_i = int(sx * width), int(sy * height)
        arm = max(10, int(size * width))
        for dy in range(-arm, arm + 1):
            for dx in range(-arm, arm + 1):
                ux, uy = abs(dx) / arm, abs(dy) / arm
                val = math.exp(-(ux * ux + uy * uy) * 18.0) * 0.9 + (
                    math.exp(-uy * 26.0) * max(0.0, 1.0 - ux) ** 1.7
                    + math.exp(-ux * 26.0) * max(0.0, 1.0 - uy) ** 1.7
                ) * 0.72
                add_glow(cx_i + dx, cy_i + dy, val)

    with tempfile.NamedTemporaryFile(suffix=".ppm", delete=False) as tmp:
        ppm_path = Path(tmp.name)

    try:
        with open(ppm_path, "wb") as f:
            f.write(f"P6\n{width} {height}\n255\n".encode("ascii"))
            f.write(buf)
        out_webp.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(ppm_path), "-c:v", "libwebp", "-quality", "82", str(out_webp)],
            check=True,
        )
    finally:
        if ppm_path.exists():
            ppm_path.unlink()


def main() -> None:
    if not SRC_DIR.exists():
        raise SystemExit(f"Source directory not found: {SRC_DIR}")

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    COVERS_DIR.mkdir(parents=True, exist_ok=True)

    existing_by_id: dict[str, dict] = {}
    if PLAYLIST_JSON.exists():
        try:
            for prev in json.loads(PLAYLIST_JSON.read_text(encoding="utf-8")):
                if isinstance(prev, dict) and prev.get("id"):
                    existing_by_id[prev["id"]] = prev
        except Exception:
            existing_by_id = {}

    for f in AUDIO_DIR.iterdir():
        if f.is_file():
            f.unlink()

    playlist = []
    total_audio_bytes = 0

    for idx, item in enumerate(TRACK_CATALOG, start=1):
        src_file = SRC_DIR / item["src"]
        if not src_file.exists():
            raise SystemExit(f"Missing audio file: {src_file}")

        out_mp3 = AUDIO_DIR / f"{item['id']}.mp3"
        out_webp = COVERS_DIR / f"{item['id']}.webp"

        shutil.copy2(src_file, out_mp3)

        dur = probe_duration(out_mp3)

        prev = existing_by_id.get(item["id"], {})
        prev_cover = prev.get("cover")
        if isinstance(prev_cover, str) and (ROOT / "public" / prev_cover).exists():
            cover_rel = prev_cover
        else:
            if not out_webp.exists():
                render_cover_webp(out_webp, 500 + idx, item["motif"])
            cover_rel = f"images/covers/{item['id']}.webp"

        merged_links = dict(item["links"])
        if isinstance(prev.get("links"), dict):
            merged_links.update(prev["links"])

        size_bytes = out_mp3.stat().st_size
        total_audio_bytes += size_bytes

        entry = {
            "id": item["id"],
            "orderLabel": str(idx).zfill(2),
            "title": item["title"],
            "subtitle": item["subtitle"],
            "artist": item["artist"],
            "album": prev.get("album") or item["album"],
            "contextLine": item["contextLine"],
            "roleTag": item["roleTag"],
            "category": item["category"],
            "categoryKey": item["categoryKey"],
            "releaseDate": item["releaseDate"],
            "duration": dur,
            "description": item["description"],
            "featured": bool(item.get("featured", False)),
            "cover": cover_rel,
            "audio": f"audio/{item['id']}.mp3",
            "links": merged_links,
        }
        if item.get("collaborators"):
            entry["collaborators"] = item["collaborators"]
        if prev.get("credits"):
            entry["credits"] = prev["credits"]

        playlist.append(entry)
        print(f"  [{entry['orderLabel']}] {entry['title']} -> {size_bytes/1024/1024:.2f}MB ({dur}s)")

    # 校验 music/ 中所有音频均已收录
    catalog_srcs = {item["src"] for item in TRACK_CATALOG}
    actual_srcs = {f.name for f in SRC_DIR.iterdir() if f.is_file() and f.suffix.lower() in {".mp3", ".flac", ".wav", ".m4a", ".ogg"}}
    missing = actual_srcs - catalog_srcs
    if missing:
        print(f"WARNING: Unmapped files in music/: {missing}")

    PLAYLIST_JSON.write_text(json.dumps(playlist, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Synced {len(playlist)} tracks to {PLAYLIST_JSON}. Total audio: {total_audio_bytes/1024/1024:.2f} MB")


if __name__ == "__main__":
    main()
