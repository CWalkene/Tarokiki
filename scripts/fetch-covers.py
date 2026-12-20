"""
从公开音乐元数据接口（网易云音乐歌曲详情、Apple Music / iTunes Search、QQ 音乐搜索）
获取每首曲目对应的官方专辑封面，并本地转码为轻量 600x600 .webp 存放在 public/images/covers/。
"""

import json
import re
import subprocess
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COVERS_DIR = ROOT / "public" / "images" / "covers"
PLAYLIST_JSON = ROOT / "public" / "playlist.json"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
}

MATCH_KEYWORDS = (
    "鸣潮",
    "tarokiki",
    "飞行雪绒",
    "wuthering",
    "kuro",
    "先约电台",
    "jixwang",
    "emi evans",
)

NETEASE_SONG_ID_RE = re.compile(r"[?&]id=(\d+)")

# 每首歌的精确检索策略（优先从 playlist.json 解析已知网易云 songId -> 网易云搜索 -> Apple Music/iTunes 搜索）
COVER_QUERIES: dict[str, dict] = {
    "voyaging-stars-farewell": {
        "itunes": ["远航星的告别", "Voyaging Star's Farewell Wuthering Waves", "远航星的告别 鸣潮"],
        "netease_q": ["远航星的告别 Tarokiki", "远航星的告别 鸣潮"],
    },
    "the-moored-boat": {
        "itunes": ["停泊的舟 鸣潮", "The Moored Boat Wuthering Waves", "停泊的舟"],
        "netease_q": ["停泊的舟 飞行雪绒", "停泊的舟 鸣潮"],
    },
    "paper-plane": {
        "itunes": ["纸飞机 鸣潮", "纸飞机 飞行雪绒", "Paper Plane Wuthering Waves"],
        "netease_q": ["纸飞机 鸣潮", "纸飞机 飞行雪绒"],
    },
    "a-small-miracle": {
        "itunes": ["小小奇迹 鸣潮", "A Small Miracle Wuthering Waves", "小小奇迹 飞行雪绒"],
        "netease_q": ["小小奇迹 鸣潮", "小小奇迹 飞行雪绒"],
    },
    "a-small-miracle-unreleased": {
        "itunes": ["小小奇迹 鸣潮", "A Small Miracle Wuthering Waves"],
        "netease_q": ["小小奇迹 鸣潮", "小小奇迹 飞行雪绒"],
    },
    "scattered-petals": {
        "itunes": ["碎花 鸣潮", "碎花 飞行雪绒", "鸣潮先约电台 碎花"],
        "netease_q": ["碎花 鸣潮先约电台", "碎花 飞行雪绒"],
    },
    "indigo-universe": {
        "itunes": ["靛青宇宙 鸣潮", "Indigo Universe Wuthering Waves", "靛青宇宙 飞行雪绒"],
        "netease_q": ["靛青宇宙 鸣潮", "靛青宇宙 飞行雪绒"],
    },
    "fleet-snowfluff-practice": {
        "itunes": ["飞行雪绒的练习时间", "飞向春天 鸣潮", "Wuthering Waves 飞行雪绒"],
        "netease_q": ["飞行雪绒的练习时间", "飞向春天 鸣潮先约电台"],
    },
    "blessing": {
        "itunes": ["祝福 鸣潮", "飞向春天 鸣潮", "鸣潮 拉海洛"],
        "netease_q": ["祝福 鸣潮先约电台", "飞向春天 鸣潮"],
    },
    "unfinished-miracle": {
        "itunes": ["未完成的奇迹 鸣潮", "飞向春天 鸣潮", "Wuthering Waves 飞向春天"],
        "netease_q": ["未完成的奇迹 鸣潮", "飞向春天 鸣潮"],
    },
    "sing-among-digital-stars": {
        "itunes": ["于电子星海轻歌", "Sing Among Digital Stars", "飞向春天 鸣潮"],
        "netease_q": ["于电子星海轻歌", "飞向春天 鸣潮"],
    },
    "unwavering-startorch-cn": {
        "itunes": ["星炬不熄 鸣潮", "Unwavering Startorch", "星炬不熄"],
        "netease_q": ["星炬不熄 鸣潮", "星炬不熄 Tarokiki"],
    },
    "whispers-of-stars": {
        "itunes": ["万千星语 鸣潮", "Whispers of Stars Wuthering Waves", "万千星语"],
        "netease_q": ["万千星语 鸣潮", "万千星语 Tarokiki"],
    },
    "when-blue-falls-into-night": {
        "itunes": ["当蓝色坠落成夜", "不可度量的独一 鸣潮", "When Blue Falls into Night"],
        "netease_q": ["当蓝色坠落成夜 鸣潮", "不可度量的独一"],
    },
    "ode-to-nameless-martyr": {
        "itunes": ["致以无名的抗争者", "Ode to the Nameless Martyr", "无名长诗 鸣潮"],
        "netease_q": ["致以无名的抗争者", "无名长诗 鸣潮"],
    },
    "i-answer-to-myself": {
        "itunes": ["我做出我的解答", "I Answer to Myself Wuthering Waves", "无名长诗 鸣潮"],
        "netease_q": ["我做出我的解答", "无名长诗 鸣潮"],
    },
    "monologue-of-a-glimmering-star": {
        "itunes": ["烁星的独白", "酣欢荣耀 鸣潮", "Monologue of a Glimmering Star"],
        "netease_q": ["烁星的独白", "酣欢荣耀 鸣潮"],
    },
    "eversinging-song": {
        "itunes": ["永不结束的歌 鸣潮", "Eversinging Song Wuthering Waves", "永不结束的歌"],
        "netease_q": ["永不结束的歌 鸣潮", "Eversinging Song"],
    },
    "whispered-whims-of-the-wind": {
        "itunes": ["风语者的即兴舞宴", "旋律渐叙 鸣潮", "Whispered Whims of the Wind"],
        "netease_q": ["风语者的即兴舞宴", "旋律渐叙 鸣潮"],
    },
    "brand-new-sky": {
        "itunes": ["Brand New Sky 鸣潮", "Brand New Sky Wuthering Waves", "致予新世界 鸣潮"],
        "netease_q": ["Brand New Sky 鸣潮", "新世界的天空 鸣潮"],
    },
    "deadline-disco": {
        "itunes": ["Deadline Disco Wuthering Waves", "极限迪斯科 鸣潮", "Deadline Disco 鸣潮"],
        "netease_q": ["Deadline Disco 鸣潮", "极限迪斯科 鸣潮"],
    },
}


def http_get_json(url: str, extra_headers: dict | None = None) -> dict | None:
    req = urllib.request.Request(url, headers={**HEADERS, **(extra_headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            return json.loads(resp.read().decode("utf-8", errors="ignore"))
    except Exception as exc:
        print(f"  [WARN] GET JSON failed ({url}): {exc}")
        return None


def extract_netease_song_id(track: dict) -> int | None:
    netease_url = track.get("links", {}).get("netease", "")
    if "/song" not in netease_url:
        return None
    match = NETEASE_SONG_ID_RE.search(netease_url)
    return int(match.group(1)) if match else None


def get_netease_cover_by_id(song_id: int) -> tuple[str | None, str | None]:
    url = f"https://music.163.com/api/song/detail/?id={song_id}&ids=%5B{song_id}%5D"
    data = http_get_json(url, {"Referer": "https://music.163.com/"})
    if not data or not data.get("songs"):
        return None, None
    song = data["songs"][0]
    pic = song.get("album", {}).get("picUrl")
    album = song.get("album", {}).get("name")
    if pic:
        return f"{pic}?param=600y600", album
    return None, album


def search_netease_cover(queries: list[str]) -> tuple[str | None, int | None, str | None]:
    for q in queries:
        url = f"https://music.163.com/api/search/get/web?csrf_token=&type=1&offset=0&limit=5&s={urllib.parse.quote(q)}"
        data = http_get_json(url, {"Referer": "https://music.163.com/"})
        songs = (data or {}).get("result", {}).get("songs") or []
        for s in songs:
            artists = " ".join(a.get("name", "") for a in s.get("artists", []))
            alb = s.get("album", {}).get("name", "")
            hay = f"{s.get('name', '')} {artists} {alb}".lower()
            if any(k in hay for k in MATCH_KEYWORDS):
                sid = s.get("id")
                if sid:
                    pic, alb_name = get_netease_cover_by_id(sid)
                    if pic:
                        return pic, sid, alb_name or alb
    return None, None, None


def search_itunes_cover(queries: list[str]) -> tuple[str | None, str | None]:
    for country in ("cn", "jp", "us"):
        for q in queries:
            url = f"https://itunes.apple.com/search?term={urllib.parse.quote(q)}&media=music&entity=song&country={country}&limit=6"
            data = http_get_json(url)
            results = (data or {}).get("results") or []
            for item in results:
                hay = f"{item.get('trackName', '')} {item.get('artistName', '')} {item.get('collectionName', '')}".lower()
                if any(k in hay for k in MATCH_KEYWORDS):
                    art = item.get("artworkUrl100")
                    if art:
                        hi_res = art.replace("100x100bb", "600x600bb")
                        return hi_res, item.get("collectionName")
    return None, None


def download_and_convert_webp(img_url: str, out_webp: Path) -> bool:
    req = urllib.request.Request(img_url, headers=HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read()
        if len(raw) < 2000:
            return False
    except Exception as exc:
        print(f"  [WARN] Cover download failed ({img_url}): {exc}")
        return False

    with tempfile.NamedTemporaryFile(suffix=".img", delete=False) as tmp:
        tmp.write(raw)
        tmp_path = Path(tmp.name)

    try:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                str(tmp_path),
                "-vf",
                "scale='min(600,iw)':'min(600,ih)':force_original_aspect_ratio=decrease",
                "-c:v",
                "libwebp",
                "-quality",
                "86",
                str(out_webp),
            ],
            check=True,
        )
        return out_webp.exists() and out_webp.stat().st_size > 1500
    except Exception as exc:
        print(f"  [WARN] Cover transcode failed ({out_webp.name}): {exc}")
        return False
    finally:
        if tmp_path.exists():
            tmp_path.unlink()


def main() -> None:
    playlist = json.loads(PLAYLIST_JSON.read_text(encoding="utf-8"))
    found_count = 0
    fallback_ids = []

    for track in playlist:
        tid = track["id"]
        spec = COVER_QUERIES.get(tid, {})
        img_url = None
        source = None
        found_netease_id = extract_netease_song_id(track)

        # 1. 已知网易云精确 songId
        if found_netease_id:
            img_url, _ = get_netease_cover_by_id(found_netease_id)
            if img_url:
                source = f"netease-id:{found_netease_id}"

        # 2. 网易云音乐搜索
        if not img_url and spec.get("netease_q"):
            img_url, sid, _ = search_netease_cover(spec["netease_q"])
            if img_url:
                source = f"netease-search:{sid}"
                found_netease_id = sid

        # 3. Apple Music / iTunes 官方接口兜底
        if not img_url and spec.get("itunes"):
            img_url, _ = search_itunes_cover(spec["itunes"])
            if img_url:
                source = "itunes"

        out_webp = COVERS_DIR / f"{tid}.webp"
        if img_url and download_and_convert_webp(img_url, out_webp):
            found_count += 1
            track["cover"] = f"images/covers/{tid}.webp"
            # 若搜索到了精确的网易云直链且当前还是搜索链接，顺手升级为直链
            if found_netease_id and "/search/" in track.get("links", {}).get("netease", ""):
                track["links"]["netease"] = f"https://music.163.com/#/song?id={found_netease_id}"
            print(f"  [OK] {tid} ({track['title']}) <- {source} ({out_webp.stat().st_size // 1024}KB)")
        else:
            fallback_ids.append((tid, track["title"]))
            print(f"  [MISS] {tid} ({track['title']})")

    PLAYLIST_JSON.write_text(json.dumps(playlist, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\nDone: {found_count}/{len(playlist)} official album covers downloaded.")
    if fallback_ids:
        print("Missing covers:", fallback_ids)


if __name__ == "__main__":
    main()
