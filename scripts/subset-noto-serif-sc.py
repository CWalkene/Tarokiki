"""从 NotoSerifSC-VF.ttf 实例化 Medium (500) 字重并生成覆盖全站中文文案的轻量 WOFF2 子集。"""

import os
import re
from pathlib import Path
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
OUTPUT_FONT = ROOT / "public" / "fonts" / "noto-serif-sc-subset.woff2"
SOURCE_CANDIDATES = [
    ROOT / "raw" / "fonts" / "NotoSerifSC-VF.ttf",
    Path(r"C:\Windows\Fonts\NotoSerifSC-VF.ttf"),
]

# 覆盖全站展示标题、中文文案与常用中文标点
CJK_AND_PUNCT_RE = re.compile(
    r"[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef\u2014\u2018-\u201f\u2026\u00b7]"
)


def resolve_source_font() -> Path:
    env_path = os.environ.get("NOTO_SERIF_SC_FONT")
    if env_path:
        candidate = Path(env_path)
        if candidate.exists():
            return candidate
        raise FileNotFoundError(f"环境变量 NOTO_SERIF_SC_FONT 指向的文件不存在: {candidate}")

    for candidate in SOURCE_CANDIDATES:
        if candidate.exists():
            return candidate

    raise FileNotFoundError(
        "未找到 NotoSerifSC-VF.ttf，请将其放到 raw/fonts/NotoSerifSC-VF.ttf "
        "或通过环境变量 NOTO_SERIF_SC_FONT 指定路径"
    )


def collect_site_chars() -> str:
    chars: set[str] = set()
    scan_files = [
        *ROOT.joinpath("src").rglob("*.ts"),
        *ROOT.joinpath("src").rglob("*.tsx"),
        ROOT / "index.html",
        *ROOT.joinpath("public").glob("*.json"),
    ]
    for path in scan_files:
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        chars.update(CJK_AND_PUNCT_RE.findall(text))
    return "".join(sorted(chars))


def build_subset(source_font: Path, text: str, output_path: Path) -> None:
    font = TTFont(source_font)
    if "fvar" in font:
        font = instantiateVariableFont(font, {"wght": 500}, inplace=True)

    options = Options()
    options.flavor = "woff2"
    options.layout_features = ["*"]
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 256, 261, 265]

    subsetter = Subsetter(options=options)
    subsetter.populate(text=text)
    subsetter.subset(font)

    font.flavor = "woff2"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    font.save(output_path)

    verify = TTFont(output_path)
    included = "".join(chr(c) for c in sorted(verify.getBestCmap().keys()))
    size_kb = output_path.stat().st_size / 1024
    print(f"Source: {source_font}")
    print(f"Generated {output_path.relative_to(ROOT)} ({size_kb:.2f} KB)")
    print(f"OS/2 weight: {verify['OS/2'].usWeightClass}, fvar: {'fvar' in verify}")
    print(f"Included glyphs: {len(included)}")


def main() -> None:
    source_font = resolve_source_font()
    site_text = collect_site_chars()
    build_subset(source_font, site_text, OUTPUT_FONT)


if __name__ == "__main__":
    main()
