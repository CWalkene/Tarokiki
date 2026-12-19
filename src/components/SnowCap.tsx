import React, { useId } from 'react';

export type SnowCapVariant = 'desktop-header' | 'mobile-nav' | 'footer';

interface SnowCapProps {
  variant: SnowCapVariant;
}

interface DriftGeometry {
  viewBox: string;
  backPath: string;
  frontPath: string;
  bellyShadePath: string;
  rimHighlightPath: string;
  frostArcs: ReadonlyArray<string>;
  grains: ReadonlyArray<{ cx: number; cy: number; rx: number; ry: number }>;
  glints: ReadonlyArray<{ x: number; y: number; r: number; cls: string }>;
}

const DESKTOP_HEADER: DriftGeometry = {
  viewBox: '0 0 1104 34',
  backPath:
    'M 0 17.8 C 4 12.2, 16 8.4, 34 7.8 C 56 7.1, 74 2.8, 102 3.1 C 128 3.4, 144 8.2, 174 8.6 C 204 9.0, 224 5.2, 256 5.0 C 288 4.8, 308 8.4, 342 8.2 C 378 8.0, 398 3.8, 434 3.6 C 470 3.4, 492 7.8, 526 7.2 C 556 6.6, 574 2.2, 610 2.6 C 644 3.0, 666 7.8, 700 8.1 C 736 8.4, 758 4.2, 796 4.4 C 832 4.6, 856 8.6, 892 8.4 C 928 8.2, 954 3.2, 990 3.4 C 1024 3.6, 1044 7.8, 1070 8.8 C 1086 9.4, 1098 13.0, 1104 17.8 C 1096 16.0, 1086 14.8, 1074 14.0 C 1054 12.8, 1034 15.8, 1012 16.6 C 986 17.5, 964 13.6, 938 13.6 C 908 13.6, 894 17.8, 868 18.2 C 842 18.6, 828 14.0, 798 13.6 C 766 13.2, 748 16.4, 720 16.0 C 692 15.6, 678 13.4, 650 13.8 C 626 14.2, 612 19.4, 586 19.8 C 560 20.2, 544 14.4, 514 13.8 C 482 13.2, 466 16.6, 438 17.0 C 408 17.4, 392 13.8, 362 13.6 C 330 13.4, 314 16.8, 286 17.4 C 258 18.0, 240 13.6, 210 13.6 C 180 13.6, 162 18.2, 136 18.8 C 108 19.4, 92 14.2, 62 13.8 C 36 13.4, 16 14.8, 0 17.8 Z',
  frontPath:
    'M 12 13.2 C 26 9.8, 44 8.6, 66 7.8 C 82 7.2, 92 4.6, 110 4.9 C 128 5.2, 138 8.8, 158 10.6 C 142 14.2, 128 17.4, 110 16.8 C 90 16.2, 74 12.6, 52 12.4 C 36 12.2, 22 13.0, 12 13.2 Z M 372 10.4 C 392 6.8, 410 4.8, 434 4.8 C 458 4.8, 476 7.8, 496 10.8 C 474 13.4, 456 15.6, 434 15.4 C 412 15.2, 392 12.4, 372 10.4 Z M 554 9.8 C 570 5.4, 588 3.6, 610 3.9 C 632 4.2, 650 7.6, 666 11.4 C 644 13.6, 624 18.6, 598 18.2 C 576 17.8, 566 12.6, 554 9.8 Z M 748 10.6 C 764 6.6, 780 5.2, 800 5.5 C 822 5.8, 838 8.8, 856 11.6 C 836 14.4, 822 17.0, 800 16.4 C 778 15.8, 764 13.0, 748 10.6 Z M 932 10.8 C 950 6.2, 968 4.6, 992 4.8 C 1018 5.0, 1038 8.2, 1058 11.6 C 1036 13.8, 1016 15.8, 994 15.4 C 970 15.0, 952 12.8, 932 10.8 Z',
  bellyShadePath:
    'M 64 13.4 C 92 14.0, 110 18.8, 136 18.4 C 162 18.0, 180 13.4, 210 13.4 C 240 13.4, 258 17.8, 286 17.2 C 314 16.6, 330 13.2, 362 13.4 C 392 13.6, 408 17.2, 438 16.8 C 466 16.4, 482 13.0, 514 13.6 C 544 14.2, 560 20.0, 586 19.6 C 612 19.2, 626 14.0, 650 13.6 C 678 13.2, 692 15.4, 720 15.8 C 748 16.2, 766 13.0, 798 13.4 C 828 13.8, 842 18.4, 868 18.0 C 894 17.6, 908 13.4, 938 13.4 C 964 13.4, 986 17.2, 1012 16.4 C 1034 15.6, 1052 12.8, 1072 13.6',
  rimHighlightPath:
    'M 22 10.6 C 48 9.2, 74 4.2, 102 4.3 C 122 4.4, 138 7.8, 158 8.8 M 214 8.2 C 232 6.0, 248 5.9, 272 6.2 M 396 6.8 C 414 4.6, 434 4.4, 456 5.4 M 568 6.0 C 588 3.6, 610 3.5, 632 4.8 M 762 6.4 C 782 5.0, 804 5.2, 822 6.6 M 954 6.2 C 974 4.4, 996 4.4, 1018 5.8',
  frostArcs: ['M 82 14.8 Q 108 19.4 136 16.8', 'M 564 15.8 Q 588 21.0 612 17.2', 'M 848 15.2 Q 870 19.0 890 16.2'],
  grains: [
    { cx: 158, cy: 21.5, rx: 1.8, ry: 1.2 },
    { cx: 304, cy: 20.6, rx: 1.3, ry: 0.9 },
    { cx: 452, cy: 20.2, rx: 1.5, ry: 1.0 },
    { cx: 618, cy: 22.8, rx: 1.9, ry: 1.2 },
    { cx: 734, cy: 19.4, rx: 1.2, ry: 0.9 },
    { cx: 904, cy: 21.4, rx: 1.6, ry: 1.0 },
    { cx: 1024, cy: 19.8, rx: 1.3, ry: 0.9 },
  ],
  glints: [
    { x: 104, y: 5.5, r: 4.0, cls: 'snow-glint' },
    { x: 436, y: 5.6, r: 3.4, cls: 'snow-glint snow-glint--b' },
    { x: 608, y: 4.8, r: 4.2, cls: 'snow-glint snow-glint--c' },
    { x: 992, y: 5.4, r: 3.6, cls: 'snow-glint snow-glint--d' },
  ],
};

const MOBILE_NAV: DriftGeometry = {
  viewBox: '0 0 416 22',
  backPath:
    'M 0 11.4 C 4 7.6, 12 5.4, 24 5.0 C 40 4.6, 52 1.8, 72 2.0 C 92 2.2, 108 5.2, 130 5.4 C 154 5.6, 168 2.4, 194 2.4 C 222 2.4, 236 5.4, 260 5.6 C 286 5.8, 304 2.0, 330 2.1 C 354 2.2, 368 5.2, 386 5.4 C 398 5.5, 408 7.8, 416 11.4 C 408 10.0, 398 9.2, 386 8.8 C 368 8.2, 356 10.6, 338 11.0 C 318 11.4, 304 8.6, 282 8.6 C 260 8.6, 246 11.4, 224 11.6 C 202 11.8, 186 8.8, 164 8.6 C 142 8.4, 128 11.2, 108 11.6 C 88 12.0, 72 8.8, 52 8.6 C 32 8.4, 16 9.4, 0 11.4 Z',
  frontPath:
    'M 40 6.8 C 52 3.8, 64 3.0, 78 3.2 C 92 3.4, 104 5.8, 114 7.4 C 98 9.6, 86 10.6, 72 10.0 C 58 9.4, 48 8.0, 40 6.8 Z M 166 6.4 C 178 3.8, 190 3.2, 206 3.4 C 220 3.6, 232 6.0, 242 8.2 C 226 10.4, 212 10.8, 198 10.0 C 184 9.2, 174 7.8, 166 6.4 Z M 302 6.8 C 316 3.6, 330 3.0, 344 3.2 C 358 3.4, 368 5.8, 376 7.4 C 360 9.6, 346 10.2, 332 9.6 C 318 9.0, 310 8.0, 302 6.8 Z',
  bellyShadePath:
    'M 42 8.4 C 60 8.6, 76 11.8, 98 11.4 C 118 11.0, 134 8.4, 158 8.4 C 182 8.4, 198 11.6, 222 11.4 C 246 11.2, 260 8.4, 282 8.4 C 304 8.4, 318 11.2, 338 10.8 C 356 10.4, 368 8.2, 386 8.6',
  rimHighlightPath:
    'M 52 3.6 C 66 2.8, 82 2.8, 96 4.0 M 178 3.8 C 194 3.0, 210 3.0, 224 4.2 M 316 3.6 C 330 2.8, 346 2.8, 360 4.0',
  frostArcs: ['M 68 9.6 Q 92 12.6 114 10.4', 'M 196 9.8 Q 222 12.8 242 10.4'],
  grains: [
    { cx: 124, cy: 13.4, rx: 1.2, ry: 0.85 },
    { cx: 256, cy: 13.6, rx: 1.3, ry: 0.9 },
    { cx: 356, cy: 12.6, rx: 1.1, ry: 0.8 },
  ],
  glints: [
    { x: 74, y: 3.4, r: 2.8, cls: 'snow-glint' },
    { x: 332, y: 3.4, r: 2.6, cls: 'snow-glint snow-glint--c' },
  ],
};

const FOOTER_DESKTOP: DriftGeometry = {
  viewBox: '0 0 1108 50',
  backPath:
    'M 0 28.4 C 6 19.2, 20 12.2, 42 11.0 C 70 9.4, 96 3.4, 134 3.8 C 172 4.2, 198 11.6, 236 12.2 C 274 12.8, 304 5.8, 346 5.6 C 388 5.4, 418 12.6, 460 12.8 C 502 13.0, 534 4.6, 578 4.4 C 622 4.2, 656 12.2, 698 12.6 C 742 13.0, 774 6.2, 818 6.4 C 862 6.6, 894 12.8, 936 12.0 C 974 11.2, 1002 3.8, 1040 4.4 C 1072 5.0, 1094 12.6, 1108 28.4 C 1098 24.4, 1086 21.8, 1068 20.8 C 1042 19.4, 1022 25.4, 994 26.6 C 966 27.8, 944 21.2, 912 20.8 C 878 20.4, 858 29.8, 826 30.8 C 794 31.8, 772 22.0, 738 21.2 C 702 20.4, 678 26.2, 646 25.8 C 614 25.4, 594 21.4, 562 21.8 C 532 22.2, 514 33.4, 480 34.0 C 446 34.6, 424 22.2, 390 21.4 C 354 20.6, 330 27.2, 294 27.8 C 258 28.4, 234 21.4, 198 21.2 C 164 21.0, 140 31.2, 106 32.0 C 74 32.8, 52 22.6, 26 22.4 C 14 22.3, 6 24.8, 0 28.4 Z',
  frontPath:
    'M 22 18.6 C 42 12.8, 66 10.6, 94 8.2 C 114 6.4, 128 5.2, 148 5.6 C 174 6.0, 192 12.4, 214 16.2 C 188 21.6, 166 27.4, 134 27.2 C 102 27.0, 78 20.6, 52 19.6 C 38 19.0, 28 18.8, 22 18.6 Z M 286 15.8 C 308 9.2, 326 7.0, 354 7.4 C 382 7.8, 402 12.4, 424 16.8 C 396 22.4, 374 24.8, 344 24.2 C 316 23.6, 298 19.6, 286 15.8 Z M 506 16.2 C 526 9.4, 548 6.2, 578 6.4 C 608 6.6, 632 11.4, 654 16.8 C 626 22.4, 600 28.8, 566 28.2 C 534 27.6, 518 20.6, 506 16.2 Z M 758 16.4 C 778 10.0, 798 7.8, 824 8.2 C 852 8.6, 872 13.4, 892 17.8 C 864 23.8, 842 28.2, 814 27.6 C 786 27.0, 770 21.0, 758 16.4 Z M 970 15.8 C 990 9.0, 1010 6.0, 1038 6.4 C 1066 6.8, 1084 12.0, 1094 19.2 C 1072 22.0, 1046 24.4, 1020 23.8 C 994 23.2, 980 19.6, 970 15.8 Z',
  bellyShadePath:
    'M 48 22.4 C 76 23.0, 96 32.0, 126 31.6 C 158 31.2, 180 21.2, 212 21.0 C 246 20.8, 268 28.2, 298 27.6 C 330 27.0, 354 20.6, 390 21.2 C 424 21.8, 446 34.4, 480 33.8 C 514 33.2, 532 22.0, 562 21.6 C 594 21.2, 614 25.2, 646 25.6 C 678 26.0, 702 20.2, 738 21.0 C 772 21.8, 794 31.6, 826 30.6 C 858 29.6, 878 20.2, 912 20.6 C 944 21.0, 966 27.6, 994 26.4 C 1022 25.2, 1042 19.4, 1068 20.6',
  rimHighlightPath:
    'M 52 12.8 C 86 9.8, 108 5.4, 138 5.8 C 162 6.0, 182 9.8, 204 11.4 M 316 9.8 C 338 6.8, 360 6.8, 386 8.6 M 536 9.6 C 558 5.8, 582 5.8, 610 7.6 M 784 9.8 C 806 7.4, 830 7.6, 854 9.8 M 994 9.6 C 1018 5.8, 1040 5.8, 1062 8.2',
  frostArcs: [
    'M 80 25.8 Q 112 34.2 146 28.4',
    'M 448 26.8 Q 480 36.2 512 29.2',
    'M 796 24.8 Q 828 33.4 858 27.6',
  ],
  grains: [
    { cx: 162, cy: 36.2, rx: 2.3, ry: 1.5 },
    { cx: 266, cy: 33.0, rx: 1.6, ry: 1.1 },
    { cx: 432, cy: 35.8, rx: 1.8, ry: 1.2 },
    { cx: 498, cy: 39.2, rx: 2.4, ry: 1.6 },
    { cx: 662, cy: 31.6, rx: 1.5, ry: 1.0 },
    { cx: 816, cy: 35.6, rx: 2.1, ry: 1.3 },
    { cx: 954, cy: 32.8, rx: 1.6, ry: 1.1 },
    { cx: 1034, cy: 31.0, rx: 1.8, ry: 1.2 },
  ],
  glints: [
    { x: 132, y: 7.4, r: 5.0, cls: 'snow-glint' },
    { x: 352, y: 8.6, r: 4.0, cls: 'snow-glint snow-glint--b' },
    { x: 576, y: 7.6, r: 5.2, cls: 'snow-glint snow-glint--c' },
    { x: 1036, y: 7.8, r: 4.6, cls: 'snow-glint snow-glint--d' },
  ],
};

const FOOTER_MOBILE: DriftGeometry = {
  viewBox: '0 0 360 34',
  backPath:
    'M 0 19.6 C 5 12.6, 14 8.0, 28 7.4 C 46 6.6, 62 2.4, 86 2.8 C 110 3.2, 126 8.2, 150 8.6 C 174 9.0, 192 3.2, 220 3.4 C 248 3.6, 266 8.6, 290 8.4 C 314 8.2, 330 4.0, 346 8.6 C 354 11.0, 358 14.8, 360 19.6 C 352 16.6, 344 15.0, 332 14.6 C 314 14.0, 300 18.8, 280 19.2 C 258 19.6, 244 14.8, 222 14.6 C 198 14.4, 182 22.0, 158 22.6 C 134 23.2, 118 14.8, 94 14.4 C 70 14.0, 56 20.4, 34 19.8 C 18 19.4, 8 17.6, 0 19.6 Z',
  frontPath:
    'M 42 10.6 C 56 5.6, 70 4.0, 88 4.4 C 106 4.8, 120 8.8, 132 12.2 C 114 16.0, 98 17.6, 80 17.0 C 62 16.4, 50 13.6, 42 10.6 Z M 176 11.0 C 190 5.8, 204 4.6, 222 4.8 C 240 5.0, 254 9.0, 266 12.6 C 248 16.4, 232 19.2, 212 18.6 C 192 18.0, 184 14.4, 176 11.0 Z',
  bellyShadePath:
    'M 28 16.2 C 48 16.8, 62 20.6, 84 20.0 C 104 19.4, 118 14.6, 138 14.8 C 158 15.0, 172 22.6, 194 22.2 C 216 21.8, 232 14.6, 256 14.8 C 276 15.0, 290 19.4, 310 18.8 C 326 18.2, 336 14.6, 350 15.4',
  rimHighlightPath:
    'M 58 4.8 C 74 3.8, 92 3.8, 108 5.4 M 192 5.2 C 208 4.2, 226 4.2, 242 5.8',
  frostArcs: ['M 136 18.8 Q 158 24.4 182 20.2', 'M 262 16.6 Q 282 21.0 300 17.8'],
  grains: [
    { cx: 68, cy: 23.6, rx: 1.5, ry: 1.0 },
    { cx: 164, cy: 26.2, rx: 1.8, ry: 1.15 },
    { cx: 286, cy: 22.8, rx: 1.4, ry: 0.95 },
  ],
  glints: [
    { x: 86, y: 4.8, r: 3.4, cls: 'snow-glint' },
    { x: 222, y: 5.0, r: 3.6, cls: 'snow-glint snow-glint--c' },
  ],
};

function starPath(cx: number, cy: number, r: number): string {
  const inner = r * 0.24;
  return `M ${cx} ${cy - r} L ${cx + inner} ${cy - inner} L ${cx + r} ${cy} L ${cx + inner} ${cy + inner} L ${cx} ${cy + r} L ${cx - inner} ${cy + inner} L ${cx - r} ${cy} L ${cx - inner} ${cy - inner} Z`;
}

const DriftSvg: React.FC<{ geom: DriftGeometry; idPrefix: string; blurStd: number }> = ({
  geom,
  idPrefix,
  blurStd,
}) => {
  const bodyGradId = `${idPrefix}-body`;
  const frontGradId = `${idPrefix}-front`;
  const shadowFilterId = `${idPrefix}-shadow`;
  const softFilterId = `${idPrefix}-soft`;

  return (
    <svg
      className="snow-cap-svg"
      viewBox={geom.viewBox}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bodyGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--snow-hi)" />
          <stop offset="46%" stopColor="var(--snow-mid)" />
          <stop offset="82%" stopColor="var(--snow-shade)" />
          <stop offset="100%" stopColor="var(--snow-shade-deep)" />
        </linearGradient>
        <linearGradient id={frontGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--snow-hi)" stopOpacity="0.98" />
          <stop offset="68%" stopColor="var(--snow-mid)" stopOpacity="0.88" />
          <stop offset="100%" stopColor="var(--snow-shade)" stopOpacity="0.52" />
        </linearGradient>
        <filter id={shadowFilterId} x="-4%" y="-25%" width="108%" height="185%">
          <feDropShadow
            dx="0"
            dy="2.2"
            stdDeviation={blurStd}
            floodColor="var(--snow-cast)"
            floodOpacity="1"
          />
        </filter>
        <filter id={softFilterId} x="-6%" y="-40%" width="112%" height="180%">
          <feGaussianBlur stdDeviation="1.15" />
        </filter>
      </defs>

      <g filter={`url(#${shadowFilterId})`}>
        <path d={geom.backPath} fill={`url(#${bodyGradId})`} />
      </g>

      <path d={geom.frontPath} fill={`url(#${frontGradId})`} />

      <path
        d={geom.bellyShadePath}
        fill="none"
        stroke="var(--snow-edge)"
        strokeWidth="1.25"
        strokeLinecap="round"
        opacity="0.85"
      />

      {geom.frostArcs.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="none"
          stroke="var(--snow-hi)"
          strokeWidth="1.1"
          strokeLinecap="round"
          opacity="0.55"
        />
      ))}

      <path
        d={geom.rimHighlightPath}
        fill="none"
        stroke="var(--snow-rim)"
        strokeWidth="2.1"
        strokeLinecap="round"
        filter={`url(#${softFilterId})`}
        opacity="0.88"
      />

      {geom.grains.map((g, i) => (
        <g key={i}>
          <ellipse
            cx={g.cx}
            cy={g.cy + 0.9}
            rx={g.rx * 1.15}
            ry={g.ry * 1.05}
            fill="var(--snow-grain-shadow)"
          />
          <ellipse cx={g.cx} cy={g.cy} rx={g.rx} ry={g.ry} fill="var(--snow-grain)" />
        </g>
      ))}

      {geom.glints.map((s, i) => (
        <path
          key={i}
          d={starPath(s.x, s.y, s.r)}
          fill="var(--snow-sparkle)"
          className={s.cls}
        />
      ))}
    </svg>
  );
};

export const SnowCap: React.FC<SnowCapProps> = ({ variant }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  if (variant === 'desktop-header') {
    return (
      <div aria-hidden="true" className="snow-cap-layer snow-cap-desktop-header">
        <span className="snow-cap-frost-strip" />
        <DriftSvg geom={DESKTOP_HEADER} idPrefix={`sc-dh-${uid}`} blurStd={2.0} />
      </div>
    );
  }

  if (variant === 'mobile-nav') {
    return (
      <div aria-hidden="true" className="snow-cap-layer snow-cap-mobile-nav">
        <DriftSvg geom={MOBILE_NAV} idPrefix={`sc-mn-${uid}`} blurStd={1.4} />
      </div>
    );
  }

  return (
    <>
      <div aria-hidden="true" className="snow-cap-layer snow-cap-footer-desktop hidden md:block">
        <span className="snow-cap-frost-strip" />
        <DriftSvg geom={FOOTER_DESKTOP} idPrefix={`sc-fd-${uid}`} blurStd={2.6} />
      </div>
      <div aria-hidden="true" className="snow-cap-layer snow-cap-footer-mobile md:hidden">
        <DriftSvg geom={FOOTER_MOBILE} idPrefix={`sc-fm-${uid}`} blurStd={1.8} />
      </div>
    </>
  );
};
