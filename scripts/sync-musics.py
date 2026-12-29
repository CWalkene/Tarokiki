"""
将 raw/music/ 下的曲库音频同步到 public/audio/，为缺失封面的曲目生成轻量暖奶油梦境风 .svg 占位封面，
并在保留已有官方封面与署名元数据的前提下按实际时长更新 public/playlist.json。
"""

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / "raw" / "music"
AUDIO_DIR = ROOT / "public" / "audio"
COVERS_DIR = ROOT / "public" / "images" / "covers"
PLAYLIST_JSON = ROOT / "public" / "playlist.json"

# 由代码单独注入、不写入 public/playlist.json 的独立音频文件（如圣诞限定曲目）
PRESERVED_AUDIO_FILES = {
    "we-wish-you-a-merry-christmas-phoebe.mp3",
    "all-i-want-for-christmas-is-you-phoebe.mp3",
}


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
            "youtube": "https://www.youtube.com/watch?v=0HrdRGuF2Y8",
            "spotify": "https://open.spotify.com/track/3uI2KolgU1Pt41ywffsggr",
        },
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
        "releaseDate": "2026-06",
        "description": "昂扬开阔的巡演主题乐章，清透声线与辽阔晴空意象共同开启通往新世界的篇章。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/0024yRpJ0NyfKO",
            "netease": "https://music.163.com/#/song?id=3395393730",
            "youtube": "https://www.youtube.com/watch?v=78masZti800",
            "spotify": "https://open.spotify.com/track/6Mfix6RiYi6J5EbwWzcm3O",
        },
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
        "releaseDate": "2026-02",
        "description": "把旅途中细碎闪光的瞬间织成温暖旋律，温柔唱出平凡日常里的微小奇迹。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/0003iPUV2gMTtx",
            "netease": "https://music.163.com/#/song?id=3346496228",
            "youtube": "https://www.youtube.com/watch?v=bPS8Ii6Ef14",
            "spotify": "https://open.spotify.com/track/1EQJYQig9G42PucVTkIOvn",
        },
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
        "releaseDate": "2026-03",
        "description": "如深夜轻靠岸边的一叶小舟，克制细腻的呼吸感将未说出口的告别轻轻安放。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/002ZeKSj1hwHCp",
            "netease": "https://music.163.com/#/song?id=3360104038",
            "youtube": "https://www.youtube.com/watch?v=lPQ2AqeMsII",
            "spotify": "https://open.spotify.com/track/2SZEV1er0SroSDfBM7P4tt",
        },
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
        "releaseDate": "2026-01",
        "description": "折进微风里的温柔心事，随着轻盈明亮的旋律掠过晴空与黄昏。",
        "links": {
            "bilibili": "https://www.bilibili.com/video/BV1QAkcBtENr/",
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/001frlqt2WvLWd",
            "netease": "https://music.163.com/#/song?id=3340137252",
            "youtube": "https://www.youtube.com/watch?v=BA5-6cVIRQQ",
            "spotify": "https://open.spotify.com/track/6nZlSXP6aqHUU7SJpYQzIC",
        },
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
        "releaseDate": "2026-02",
        "description": "带着灵动俏皮星光感的特别未发布版本，如彩蛋般珍藏于电台歌单之中。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/003sxA7H1XqCEH",
            "netease": "https://music.163.com/#/song?id=3347283450",
            "youtube": "https://www.youtube.com/watch?v=GdKJ5FZ0KXc",
            "spotify": "https://open.spotify.com/track/6rZI1eM4vgjr2gI75P8ThO",
        },
    },
    {
        "src": "碎花.mp3",
        "id": "scattered-petals",
        "title": "碎花",
        "subtitle": "Scattered Petals",
        "artist": "Tarokiki / 飞行雪绒",
        "collaborators": "DEN邓杰 / 飞行雪绒",
        "album": "《鸣潮》先约电台 碎花 EP",
        "contextLine": "《鸣潮》先约电台出品 / 飞行雪绒同名 EP",
        "roleTag": "飞行雪绒 EP",
        "category": "飞行雪绒",
        "categoryKey": "fleet-snowfluff",
        "releaseDate": "2026-01",
        "description": "如细雨微风中轻轻飘落的花瓣，柔美通透的声线勾勒出初春般的松弛与浪漫。",
        "links": {
            "bilibili": "https://www.bilibili.com/video/BV1DnrZBJErx/",
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/00384bup3kREPq",
            "netease": "https://music.163.com/#/song?id=3340139184",
            "youtube": "https://www.youtube.com/watch?v=SeNRcGbpR4M",
            "spotify": "https://open.spotify.com/track/5l6DaGkAC2LIsaQPVgGefV",
        },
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
        "releaseDate": "2026-01",
        "description": "在靛蓝与星雾交汇的深空意象里，空灵人声缓缓流淌出宁静辽阔的梦境感。",
        "links": {
            "bilibili": "https://www.bilibili.com/video/BV1gnrZBJEHs/",
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/000pz1Bc0smetp",
            "netease": "https://music.163.com/#/song?id=3340137263",
            "youtube": "https://www.youtube.com/watch?v=Oy1S_lHGIZI",
            "spotify": "https://open.spotify.com/track/6iZusZZ1u6nmxZaBjVyo1C",
        },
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
        "releaseDate": "2026-02",
        "description": "仿佛推开练歌房的门，听见轻松自在、充满温度的声乐练习片段。",
        "links": {
            "bilibili": "https://www.bilibili.com/video/BV1meFpztEP3/",
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/001VnuBx1JDp92",
            "netease": "https://music.163.com/#/song?id=3347320322",
            "youtube": "https://www.youtube.com/watch?v=sv3YtuidrQA",
            "spotify": "https://open.spotify.com/track/6e0GruLKUhPEQz9c4e17GI",
        },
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
        "releaseDate": "2026-06",
        "description": "寄托着守望与告别后的温柔祝愿，轻柔却极具穿透力地抚慰人心。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/003nl8b72oaGGe",
            "netease": "https://music.163.com/#/song?id=3394416619",
            "youtube": "https://www.youtube.com/watch?v=qVQE0s5rb9s",
            "spotify": "https://open.spotify.com/track/402LxKEzNNMPsFMJ8p2Heh",
        },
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
        "releaseDate": "2026-02",
        "description": "短小而隽永的剧情插曲段落，如未落笔的尾句，在心底留下悠长余韵。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/004Xf8mG0PyOYe",
            "netease": "https://music.163.com/#/song?id=3347277673",
            "youtube": "https://www.youtube.com/watch?v=WNv4emxG4eE",
            "spotify": "https://open.spotify.com/track/4q0RC9s4GIWy00qmZ3yeEj",
        },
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
        "releaseDate": "2026-02",
        "description": "晶莹空灵的短篇吟唱，仿佛在璀璨电子星海间飘过的一缕轻柔回声。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/001AQuIs4TsyIl",
            "netease": "https://music.163.com/#/song?id=3347284903",
            "youtube": "https://www.youtube.com/watch?v=EjGmp6D-dMc",
            "spotify": "https://open.spotify.com/track/5OSMsWKWho5wuHlqN6AdL4",
        },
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
        "releaseDate": "2026-02",
        "description": "兼具温柔气声与高音穿透力的希望之歌，在黎明之前点燃永不熄灭的星火。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/000nMgTC3lDi8o",
            "netease": "https://music.163.com/#/song?id=3345751807",
            "youtube": "https://www.youtube.com/watch?v=5wT4LltBpM8",
            "spotify": "https://open.spotify.com/track/1DndjQTxYilsEQ5MdT8uxD",
        },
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
        "releaseDate": "2025-12",
        "description": "跳脱抒情框架的复古迪斯科与电子节拍，展现 Tarokiki 灵动俏皮的爵士流行律动感。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/002yNnMk1XOF5w",
            "netease": "https://music.163.com/#/song?id=3334365171",
            "youtube": "https://www.youtube.com/watch?v=y9TOk-1TiLE",
            "spotify": "https://open.spotify.com/track/3NAlUPuUJxqJ0g7Brejodb",
        },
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
        "releaseDate": "2025-07",
        "description": "轻盈如风铃般的旋律裹挟温柔耳语，像深夜里轻轻拂过耳畔的潮汐与星光。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/003bmXtC0yneUN",
            "netease": "https://music.163.com/#/song?id=2722452370",
            "youtube": "https://www.youtube.com/watch?v=iz2uJd1UWmo",
            "spotify": "https://open.spotify.com/track/4649LRs5g7oAh3n3Jy67H9",
        },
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
            "youtube": "https://www.youtube.com/watch?v=bebzgo7cgMI",
            "spotify": "https://open.spotify.com/track/5rl2bfo6TxkvQj1kroAC5f",
        },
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
            "youtube": "https://www.youtube.com/watch?v=AuMcCiwNazo",
            "spotify": "https://open.spotify.com/track/6YXIAkhAOZLORYLTC0ZqRg",
        },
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
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/001Umypw2W5qoA",
            "netease": "https://music.163.com/#/song?id=2722453169",
            "youtube": "https://www.youtube.com/watch?v=wzA6mzJqD5g",
            "spotify": "https://open.spotify.com/track/1GQhxS4l3t3c7YGPo7Jr2H",
        },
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
        "releaseDate": "2025-06",
        "description": "微光闪烁般的独白乐章，也是游戏内可珍藏于留声奏者的动人旋律。",
        "links": {
            "qqmusic": "https://y.qq.com/n/ryqq/songDetail/002r1FSX0qnkoD",
            "netease": "https://music.163.com/#/song?id=2715138875",
            "youtube": "https://www.youtube.com/watch?v=4t7Od3kE0Ws",
            "spotify": "https://open.spotify.com/track/4bVH57gs9pBGrNfpokSHLW",
        },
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
            "youtube": "https://www.youtube.com/watch?v=zWm8BVuheJ8",
            "spotify": "https://open.spotify.com/track/3sqgTY2pxGWaaYLN1B4B4L",
        },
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
            "youtube": "https://www.youtube.com/watch?v=hzXFajIulGA",
            "spotify": "https://open.spotify.com/track/1tkG7d12oBIE5xwEozn3OH",
        },
    },
]

PALETTES = [
    ("#fff4f0", "#ecb0c8", "#c2a6d0", "#f2d4b0"),
    ("#fcf3f6", "#bad6e2", "#e4bad0", "#f4e0d6"),
    ("#f4f2fa", "#b0cce0", "#bea6d0", "#ecc6d8"),
    ("#fef4ee", "#eac4a4", "#daaec9", "#f4dad2"),
    ("#fff6f4", "#f0bad0", "#eed4ae", "#c4dee8"),
    ("#f8f8fa", "#badbe4", "#f4cedc", "#f2e2c6"),
    ("#f6f0f8", "#c2a8d2", "#b4d2e2", "#ecb8ce"),
    ("#fff6ee", "#eecca6", "#eab8cc", "#d4bcde"),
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


def render_placeholder_cover_svg(out_svg: Path, seed: int) -> None:
    c0, c1, c2, c3 = PALETTES[seed % len(PALETTES)]
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="{c0}"/>
      <stop offset="100%" stop-color="{c1}"/>
    </linearGradient>
    <radialGradient id="orb1" cx="28%" cy="30%" r="48%">
      <stop offset="0%" stop-color="{c2}" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="{c2}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="orb2" cx="72%" cy="74%" r="46%">
      <stop offset="0%" stop-color="{c3}" stop-opacity="0.75"/>
      <stop offset="100%" stop-color="{c3}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="480" height="480" fill="url(#bg)"/>
  <rect width="480" height="480" fill="url(#orb1)"/>
  <rect width="480" height="480" fill="url(#orb2)"/>
  <circle cx="240" cy="240" r="118" fill="none" stroke="#fffbf8" stroke-opacity="0.65" stroke-width="2.5"/>
  <path d="M240 198 L245 235 L282 240 L245 245 L240 282 L235 245 L198 240 L235 235 Z" fill="#fffbf8" fill-opacity="0.88"/>
</svg>
"""
    out_svg.parent.mkdir(parents=True, exist_ok=True)
    out_svg.write_text(svg, encoding="utf-8")


def replace_audio_dir(staging_dir: Path, audio_dir: Path) -> None:
    # Windows 下 os.replace 无法直接覆盖非空目录，改为备份旧目录并失败回滚
    if not audio_dir.exists():
        staging_dir.rename(audio_dir)
        return

    suffix = staging_dir.name.removeprefix(".audio-sync-")
    backup_dir = audio_dir.parent / f".audio-backup-{suffix}"
    audio_dir.rename(backup_dir)
    moved_paths: list[tuple[Path, Path]] = []
    try:
        staging_dir.rename(audio_dir)
        # 保留非曲库同步的子目录（如 phoebe/ 语音资源）及显式白名单文件（如圣诞限定音频），避免替换目录时误删
        for entry in backup_dir.iterdir():
            should_preserve = entry.is_dir() or entry.name in PRESERVED_AUDIO_FILES
            if not should_preserve:
                continue
            target = audio_dir / entry.name
            if not target.exists():
                shutil.move(str(entry), str(target))
                moved_paths.append((entry, target))
    except Exception:
        for src, dst in reversed(moved_paths):
            if dst.exists() and not src.exists():
                try:
                    shutil.move(str(dst), str(src))
                except Exception:
                    pass
        if backup_dir.exists():
            if audio_dir.exists() and not staging_dir.exists():
                try:
                    audio_dir.rename(staging_dir)
                except Exception:
                    pass
            if not audio_dir.exists():
                backup_dir.rename(audio_dir)
        raise

    remaining_preserved = [
        p.name for p in backup_dir.iterdir() if p.is_dir() or p.name in PRESERVED_AUDIO_FILES
    ]
    if remaining_preserved:
        print(f"WARNING: Preserved entries still in backup, kept {backup_dir}: {remaining_preserved}")
        return

    shutil.rmtree(backup_dir, ignore_errors=True)
    if backup_dir.exists():
        print(f"WARNING: Failed to remove backup directory: {backup_dir}")


def main() -> None:
    if not SRC_DIR.exists():
        raise SystemExit(f"Source directory not found: {SRC_DIR}")

    AUDIO_DIR.parent.mkdir(parents=True, exist_ok=True)
    COVERS_DIR.mkdir(parents=True, exist_ok=True)

    existing_by_id: dict[str, dict] = {}
    if PLAYLIST_JSON.exists():
        try:
            for prev in json.loads(PLAYLIST_JSON.read_text(encoding="utf-8")):
                if isinstance(prev, dict) and prev.get("id"):
                    existing_by_id[prev["id"]] = prev
        except Exception:
            existing_by_id = {}

    missing_srcs = [SRC_DIR / item["src"] for item in TRACK_CATALOG if not (SRC_DIR / item["src"]).exists()]
    if missing_srcs:
        missing_list = "\n  ".join(str(p) for p in missing_srcs)
        raise SystemExit(f"Missing audio files (aborted before modifying public/audio):\n  {missing_list}")

    staging_dir = Path(tempfile.mkdtemp(prefix=".audio-sync-", dir=str(AUDIO_DIR.parent)))
    staged_results: list[tuple[int, dict, int, int]] = []
    try:
        for idx, item in enumerate(TRACK_CATALOG, start=1):
            src_file = SRC_DIR / item["src"]
            staged_mp3 = staging_dir / f"{item['id']}.mp3"
            shutil.copy2(src_file, staged_mp3)
            dur = probe_duration(staged_mp3)
            size_bytes = staged_mp3.stat().st_size
            staged_results.append((idx, item, dur, size_bytes))
        replace_audio_dir(staging_dir, AUDIO_DIR)
    finally:
        if staging_dir.exists():
            shutil.rmtree(staging_dir, ignore_errors=True)

    playlist = []
    total_audio_bytes = 0

    for idx, item, dur, size_bytes in staged_results:
        out_webp = COVERS_DIR / f"{item['id']}.webp"
        out_svg = COVERS_DIR / f"{item['id']}.svg"

        prev = existing_by_id.get(item["id"], {})
        prev_cover = prev.get("cover")
        if isinstance(prev_cover, str) and prev_cover and (ROOT / "public" / prev_cover).is_file():
            cover_rel = prev_cover
        elif out_webp.exists():
            cover_rel = f"images/covers/{item['id']}.webp"
        else:
            if not out_svg.exists():
                render_placeholder_cover_svg(out_svg, 500 + idx)
            cover_rel = f"images/covers/{item['id']}.svg"

        merged_links = dict(item["links"])
        if isinstance(prev.get("links"), dict):
            merged_links.update(prev["links"])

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

    # 检查是否有尚未录入曲库的源音频
    catalog_srcs = {item["src"] for item in TRACK_CATALOG}
    actual_srcs = {f.name for f in SRC_DIR.iterdir() if f.is_file() and f.suffix.lower() in {".mp3", ".flac", ".wav", ".m4a", ".ogg"}}
    missing = actual_srcs - catalog_srcs
    if missing:
        print(f"WARNING: Unmapped files in {SRC_DIR.relative_to(ROOT)}: {missing}")

    PLAYLIST_JSON.write_text(json.dumps(playlist, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Synced {len(playlist)} tracks to {PLAYLIST_JSON}. Total audio: {total_audio_bytes/1024/1024:.2f} MB")


if __name__ == "__main__":
    main()
