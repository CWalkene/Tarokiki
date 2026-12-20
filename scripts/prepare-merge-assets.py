"""将 raw/merge-tarokiki/1~7.png 直接居中裁成抗锯齿圆形并导出为轻量 WebP 素材。"""

from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / "raw" / "merge-tarokiki"
OUT_DIR = ROOT / "public" / "images" / "merge-tarokiki"

# 按合成等级由小到大匹配渲染尺寸（兼顾 2x/3x 高分屏清晰度与体积）
TIER_SIZES = {
    1: 160,
    2: 176,
    3: 192,
    4: 224,
    5: 256,
    6: 288,
    7: 320,
    8: 360,
    9: 420,
}


def make_circle_webp(src: Path, dst: Path, size: int) -> None:
    with Image.open(src) as img:
        img = img.convert("RGBA")
        w, h = img.size
        # 居中取最大正方形，再直接裁成圆形
        side = min(w, h)
        left = (w - side) // 2
        top = (h - side) // 2
        square = img.crop((left, top, left + side, top + side))

        # 2x 超采样抗锯齿遮罩
        ss_size = size * 2
        resized = square.resize((ss_size, ss_size), Image.Resampling.LANCZOS)

        mask = Image.new("L", (ss_size, ss_size), 0)
        draw = ImageDraw.Draw(mask)
        draw.ellipse((0, 0, ss_size - 1, ss_size - 1), fill=255)

        out = Image.new("RGBA", (ss_size, ss_size), (0, 0, 0, 0))
        out.paste(resized, (0, 0), mask)
        out = out.resize((size, size), Image.Resampling.LANCZOS)

        out.save(dst, format="WEBP", quality=86, method=6)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for tier, size in TIER_SIZES.items():
        src = SRC_DIR / f"{tier}.png"
        dst = OUT_DIR / f"{tier}.webp"
        if not src.exists():
            raise FileNotFoundError(f"缺少素材文件: {src}")
        make_circle_webp(src, dst, size)
        print(f"tier {tier}: {src.name} -> {dst.relative_to(ROOT)} ({size}x{size}, {dst.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
