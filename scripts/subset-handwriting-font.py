"""从 raw/fonts/NiShiWoDeKeAiBaoBei-2.ttf 生成轻量站内手写字体子集（页脚/倒计时标题 + 烟花祝福语）。"""

import json
from pathlib import Path
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
SOURCE_FONT = ROOT / "raw" / "fonts" / "NiShiWoDeKeAiBaoBei-2.ttf"
FOOTER_OUTPUT_FONT = ROOT / "public" / "fonts" / "footer-motto-handwriting-subset.woff2"
FIREWORK_OUTPUT_FONT = ROOT / "public" / "fonts" / "firework-handwriting-subset.woff2"
FIREWORK_MESSAGES_JSON = ROOT / "public" / "firework-messages.json"

FOOTER_SUBSET_TEXT = "".join(
    [
        "德才兼顾芋头琦，你看又唱暖人心",
        "鸣潮往复，文明不屈",
        "距离年还有已过去",
        "新年快乐倒计时天分秒",
        "留一片夜空，等某人到场",
        "请在此稍等片刻，活动马上开始....",
        "特别时刻即将开启",
        "0123456789 ：·。、！",
    ]
)


def collect_firework_chars() -> str:
    chars: set[str] = set("—-—·，。！？、；：～ 能遇见你，遇见大家，真的很幸运。")
    if FIREWORK_MESSAGES_JSON.exists():
        data = json.loads(FIREWORK_MESSAGES_JSON.read_text(encoding="utf-8"))
        if isinstance(data, list):
            for entry in data:
                if not isinstance(entry, dict):
                    continue
                text = entry.get("text")
                if isinstance(text, str):
                    chars.update(text)
                elif isinstance(text, list):
                    for line in text:
                        if isinstance(line, str):
                            chars.update(line)
                author = entry.get("author")
                if isinstance(author, str):
                    chars.update(author)
    chars.discard("\n")
    chars.discard("\r")
    return "".join(sorted(chars))


def build_subset(text: str, output_path: Path) -> None:
    font = TTFont(SOURCE_FONT)
    options = Options()
    options.flavor = "woff2"
    options.layout_features = ["*"]
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6]

    subsetter = Subsetter(options=options)
    subsetter.populate(text=text)
    subsetter.subset(font)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    font.flavor = "woff2"
    font.save(output_path)

    verify = TTFont(output_path)
    chars = "".join(chr(c) for c in sorted(verify.getBestCmap().keys()))
    size_kb = output_path.stat().st_size / 1024
    print(f"Generated {output_path.relative_to(ROOT)} ({size_kb:.2f} KB)")
    print(f"Included glyphs ({len(chars)}): {chars}")


def main() -> None:
    if not SOURCE_FONT.exists():
        raise FileNotFoundError(f"未找到原始字体文件: {SOURCE_FONT}")

    build_subset(FOOTER_SUBSET_TEXT, FOOTER_OUTPUT_FONT)
    firework_text = collect_firework_chars()
    build_subset(firework_text, FIREWORK_OUTPUT_FONT)


if __name__ == "__main__":
    main()
