"""从 fonts/NiShiWoDeKeAiBaoBei-2.ttf 生成轻量站内手写字体子集 (.woff)。"""

from pathlib import Path
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
SOURCE_FONT = ROOT / "fonts" / "NiShiWoDeKeAiBaoBei-2.ttf"
OUTPUT_FONT = ROOT / "public" / "fonts" / "footer-motto-handwriting-subset.woff"

SUBSET_TEXT = "".join(
    [
        "德才兼备芋头琦，你看又唱暖人心",
        "距离年还有已过去",
        "新年快乐倒计时天分秒",
        "0123456789 ：·。、！",
    ]
)


def main() -> None:
    if not SOURCE_FONT.exists():
        raise FileNotFoundError(f"未找到原始字体文件: {SOURCE_FONT}")

    font = TTFont(SOURCE_FONT)
    options = Options()
    options.flavor = "woff"
    options.layout_features = ["*"]
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6]

    subsetter = Subsetter(options=options)
    subsetter.populate(text=SUBSET_TEXT)
    subsetter.subset(font)

    OUTPUT_FONT.parent.mkdir(parents=True, exist_ok=True)
    font.save(OUTPUT_FONT)

    verify = TTFont(OUTPUT_FONT)
    chars = "".join(chr(c) for c in sorted(verify.getBestCmap().keys()))
    size_kb = OUTPUT_FONT.stat().st_size / 1024
    print(f"Generated {OUTPUT_FONT.relative_to(ROOT)} ({size_kb:.2f} KB)")
    print(f"Included glyphs ({len(chars)}): {chars}")


if __name__ == "__main__":
    main()
