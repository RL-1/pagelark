// Generates the seed illustrations as SVG: flat overprinting inks on paper with
// grain, like a two- or three-colour risograph print. All art here is original.
// Run: node dev/art.mjs   (writes media/*.svg)

import { writeFileSync, mkdirSync } from 'node:fs';

const OUT = new URL('../media/', import.meta.url);
mkdirSync(OUT, { recursive: true });

function svg(w, h, paper, body, { grain = 0.5, seed = 4 } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
<defs>
<filter id="grain" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="${seed}" stitchTiles="stitch"/>
<feColorMatrix values="0 0 0 0 0.16  0 0 0 0 0.12  0 0 0 0 0.10  0 0 0 1.6 -0.62"/>
</filter>
</defs>
<rect width="${w}" height="${h}" fill="${paper}"/>
<g style="mix-blend-mode:multiply">
${body}
</g>
<rect width="${w}" height="${h}" filter="url(#grain)" opacity="${grain}"/>
</svg>
`;
}

const ink = (c, o = 1) => `fill="${c}"${o < 1 ? ` fill-opacity="${o}"` : ''}`;
const lines = (x1, x2, y0, n, gap, color, w = 3, o = 1) =>
  Array.from({ length: n }, (_, i) => `<line x1="${x1}" x2="${x2}" y1="${y0 + i * gap}" y2="${y0 + i * gap}" stroke="${color}" stroke-width="${w}" stroke-opacity="${o}" stroke-linecap="round"/>`).join('');
const wave = (y, w, amp, len, color, sw = 3, o = 1) => {
  let d = `M0 ${y}`;
  for (let x = 0; x <= w; x += len) d += ` q${len / 4} ${-amp} ${len / 2} 0 t${len / 2} 0`;
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-opacity="${o}" stroke-linecap="round"/>`;
};

// ---------- Story 1: the ferry (teal + coral) ----------
const T = '#2c6f7b';
const C = '#e3735e';
const P1 = '#ece4d8';

const ferryCover = svg(600, 900, P1, `
<rect width="600" height="600" ${ink(T)}/>
<circle cx="170" cy="190" r="70" ${ink(C)}/>
<path d="M470 330 L600 240 L600 420 Z" ${ink(C, 0.55)}/>
<path d="M470 330 L0 170 L0 290 Z" ${ink(C, 0.35)}/>
<rect x="452" y="330" width="36" height="250" ${ink(P1)}/>
<rect x="452" y="330" width="36" height="250" ${ink(C, 0.85)}/>
<rect x="446" y="300" width="48" height="36" ${ink(T)}/>
<circle cx="470" cy="330" r="14" fill="#f6e9c9"/>
<rect x="0" y="420" width="600" height="46" rx="23" fill="${P1}" fill-opacity="0.55"/>
<rect x="60" y="500" width="460" height="30" rx="15" fill="${P1}" fill-opacity="0.4"/>
<rect x="0" y="600" width="600" height="300" ${ink(T, 0.82)}/>
${lines(30, 570, 640, 9, 28, P1, 4, 0.5)}
<path d="M180 640 h170 l-24 36 h-122 z" ${ink(C)}/>
<rect x="232" y="604" width="54" height="38" ${ink(C)}/>
<rect x="242" y="612" width="14" height="12" fill="${P1}"/>
<path d="M180 640 h170 l-24 36 h-122 z" ${ink(T, 0.5)}/>
`, { seed: 7 });

const ferryPier = svg(1200, 800, P1, `
<rect width="1200" height="430" ${ink(T, 0.35)}/>
<rect x="0" y="300" width="1200" height="60" rx="30" fill="${P1}" fill-opacity="0.7"/>
<path d="M760 360 h260 l-30 40 h-200 z" ${ink(T, 0.45)}/>
<rect x="840" y="318" width="90" height="44" ${ink(T, 0.4)}/>
<rect x="0" y="430" width="1200" height="370" ${ink(T, 0.78)}/>
${lines(40, 1160, 470, 10, 30, P1, 4, 0.45)}
<path d="M0 560 L520 520 L540 800 L0 800 Z" ${ink(C, 0.9)}/>
<path d="M0 560 L520 520 L540 800 L0 800 Z" ${ink(T, 0.25)}/>
${[80, 200, 320, 440].map((x) => `<rect x="${x}" y="${560 - x * 0.08}" width="22" height="${260}" ${ink(T)}/>`).join('')}
<rect x="300" y="430" width="44" height="74" rx="18" ${ink(T)}/>
<rect x="304" y="380" width="36" height="56" rx="18" ${ink(C)}/>
<circle cx="322" cy="364" r="20" ${ink(T)}/>
<rect x="346" y="470" width="40" height="34" rx="4" ${ink(C)}/>
`, { seed: 11 });

const ferryMap = svg(1200, 800, '#efe3cf', `
<rect x="90" y="70" width="1020" height="660" ${ink('#d9b98a', 0.55)}/>
<path d="M90 70 h1020 v660 h-1020 z" fill="none" stroke="${T}" stroke-width="4"/>
<path d="M120 100 h960 v600 h-960 z" fill="none" stroke="${T}" stroke-width="1.5"/>
<path d="M120 380 C 260 330 330 470 460 420 S 640 300 700 360 S 820 520 960 470 L1080 500 L1080 700 L120 700 Z" ${ink(T, 0.35)}/>
<path d="M620 100 C 600 200 700 240 760 220 S 900 160 1080 200 L1080 100 Z" ${ink(T, 0.35)}/>
${lines(160, 520, 560, 4, 34, T, 2, 0.45)}
<path d="M300 520 C 380 470 470 470 560 430 S 760 330 860 300 S 960 260 990 240" fill="none" stroke="#3b2b22" stroke-width="3" stroke-dasharray="2 10" stroke-linecap="round"/>
<circle cx="990" cy="240" r="18" fill="none" stroke="${C}" stroke-width="5"/>
<g transform="translate(250 230)">
<circle r="70" fill="none" stroke="${T}" stroke-width="2"/>
<path d="M0 -92 L14 0 L0 92 L-14 0 Z" ${ink(C)}/>
<path d="M-92 0 L0 14 L92 0 L0 -14 Z" ${ink(T)}/>
</g>
<circle cx="760" cy="560" r="60" ${ink('#8a5a3a', 0.18)}/>
<circle cx="300" cy="640" r="34" ${ink('#8a5a3a', 0.15)}/>
`, { seed: 2, grain: 0.6 });

const ferryBay = svg(1200, 800, P1, `
<rect width="1200" height="380" ${ink(C, 0.45)}/>
<circle cx="900" cy="170" r="90" ${ink(C)}/>
<path d="M0 380 C 160 250 320 260 420 330 C 470 360 520 380 560 380 Z" ${ink(T, 0.9)}/>
<path d="M700 380 C 820 280 1000 230 1200 280 L1200 380 Z" ${ink(T, 0.9)}/>
<rect x="0" y="380" width="1200" height="200" ${ink(T, 0.6)}/>
${lines(60, 1140, 410, 6, 28, P1, 4, 0.5)}
<path d="M0 580 C 300 540 900 540 1200 580 L1200 800 L0 800 Z" fill="#f3e9d6"/>
<path d="M0 580 C 300 540 900 540 1200 580 L1200 800 L0 800 Z" ${ink('#d9b98a', 0.45)}/>
<path d="M470 640 C 470 600 760 596 770 636 L780 690 C 700 712 540 712 460 690 Z" ${ink(T, 0.75)}/>
<path d="M470 640 C 470 600 760 596 770 636" fill="none" stroke="${P1}" stroke-width="3" stroke-opacity="0.6"/>
<path d="M574 624 v24 M612 636 h24 M624 624 v24 M662 624 v24" fill="none" stroke="${P1}" stroke-width="4" stroke-linecap="round"/>
<path d="M860 690 C 862 670 930 666 936 688 L940 704 C 910 712 880 712 856 704 Z" ${ink(T, 0.55)}/>
`, { seed: 5 });

// ---------- Story 2: the glassblower (amber + cobalt) ----------
const A = '#d9692b';
const B = '#2f4c8c';
const P2 = '#efe2d1';

const mill = (x, y, s, color, o = 1) => `
<g transform="translate(${x} ${y}) scale(${s})">
<path d="M-26 0 L-18 -150 H18 L26 0 Z" ${ink(color, o)}/>
<path d="M-24 -150 L0 -186 L24 -150 Z" ${ink(color, o)}/>
<g transform="translate(0 -150)">
${[0, 90, 180, 270].map((r) => `<rect x="-9" y="-130" width="18" height="122" rx="3" transform="rotate(${r + 20})" ${ink(color, o)}/>`).join('')}
<circle r="10" fill="${P2}"/>
</g></g>`;

const glassCover = svg(600, 900, P2, `
<rect width="600" height="900" ${ink(B, 0.85)}/>
<circle cx="300" cy="330" r="210" ${ink(A, 0.9)}/>
<path d="M300 140 C 330 140 340 170 336 230 C 400 270 430 360 420 470 C 410 600 380 640 300 640 C 220 640 190 600 180 470 C 170 360 200 270 264 230 C 260 170 270 140 300 140 Z" fill="${P2}" fill-opacity="0.92"/>
<path d="M300 140 C 330 140 340 170 336 230 C 400 270 430 360 420 470 C 410 600 380 640 300 640 C 220 640 190 600 180 470 C 170 360 200 270 264 230 C 260 170 270 140 300 140 Z" fill="none" stroke="${B}" stroke-width="5"/>
<path d="M210 520 C 260 470 340 560 390 500" fill="none" stroke="${B}" stroke-width="5" stroke-linecap="round"/>
<path d="M226 420 C 280 380 330 450 376 400" fill="none" stroke="${A}" stroke-width="6" stroke-linecap="round"/>
<path d="M236 330 C 280 300 330 350 366 316" fill="none" stroke="${B}" stroke-width="4" stroke-linecap="round" stroke-opacity="0.7"/>
<circle cx="300" cy="600" r="9" ${ink(A)}/>
<rect x="0" y="700" width="600" height="200" ${ink(B)}/>
${mill(110, 790, 0.62, A, 0.9)}
${mill(480, 800, 0.5, A, 0.75)}
<path d="M0 800 h600 v100 h-600z" ${ink(B, 0.6)}/>
`, { seed: 9 });

const glassCity = svg(1200, 800, P2, `
<rect width="1200" height="800" ${ink(A, 0.22)}/>
<circle cx="980" cy="160" r="80" ${ink(A, 0.8)}/>
${mill(220, 520, 1.1, B, 0.85)}
${mill(560, 560, 0.85, B, 0.7)}
${mill(860, 530, 1.0, B, 0.8)}
<path d="M0 520 h120 v-60 h60 v60 h40 v-120 l40 -40 l40 40 v120 h80 v-80 h90 v100 h110 v-140 h30 v-40 h30 v40 h30 v140 h100 v-70 h90 v80 h140 v-50 h60 v50 h90 V800 H0 Z" ${ink(B)}/>
${[150, 290, 470, 640, 1010].map((x) => `<rect x="${x}" y="${600 + (x % 3) * 20}" width="18" height="26" ${ink(A)}/>`).join('')}
<path d="M60 250 C 200 230 260 280 380 260" fill="none" stroke="${B}" stroke-width="3" stroke-dasharray="1 12" stroke-linecap="round" stroke-opacity="0.6"/>
`, { seed: 12 });

const glassBottle = svg(1200, 800, P2, `
<rect width="1200" height="800" ${ink(B, 0.9)}/>
<path d="M0 620 h1200 v180 h-1200z" ${ink(A, 0.55)}/>
<circle cx="600" cy="420" r="260" ${ink(A, 0.35)}/>
<circle cx="600" cy="420" r="170" ${ink(A, 0.45)}/>
<path d="M600 150 C 624 150 630 172 628 220 C 690 250 720 330 716 440 C 712 560 690 620 600 620 C 510 620 488 560 484 440 C 480 330 510 250 572 220 C 570 172 576 150 600 150 Z" fill="${P2}" fill-opacity="0.85"/>
<path d="M600 150 C 624 150 630 172 628 220 C 690 250 720 330 716 440 C 712 560 690 620 600 620 C 510 620 488 560 484 440 C 480 330 510 250 572 220 C 570 172 576 150 600 150 Z" fill="none" stroke="${P2}" stroke-width="6"/>
<path d="M520 230 C 540 226 560 222 572 220 M628 220 C 650 224 670 230 680 236" fill="none" stroke="${B}" stroke-width="5" stroke-linecap="round"/>
<circle cx="606" cy="586" r="12" ${ink(B)}/>
<circle cx="606" cy="586" r="24" fill="none" stroke="${B}" stroke-width="2" stroke-opacity="0.5"/>
<path d="M120 640 L240 560 L360 640 Z" ${ink(B, 0.6)}/>
<rect x="60" y="640" width="1080" height="14" ${ink(B, 0.6)}/>
`, { seed: 6 });

const glassSpire = svg(1200, 800, P2, `
<rect width="1200" height="800" ${ink(A, 0.3)}/>
${[0, 1, 2, 3, 4].map((i) => wave(150 + i * 120, 1200, 18 + i * 3, 160 + i * 20, B, 4, 0.35 + i * 0.1)).join('')}
<path d="M560 800 V430 L600 300 L640 430 V800 Z" ${ink(B)}/>
<rect x="596" y="160" width="8" height="150" ${ink(B)}/>
<path d="M600 196 C 640 176 700 176 740 196 L700 206 L760 214 C 700 236 640 226 600 214 Z" ${ink(A)}/>
<path d="M600 196 L560 186 L578 204 Z" ${ink(A)}/>
<circle cx="640" cy="196" r="5" fill="${P2}"/>
<path d="M520 470 C 520 430 548 410 560 408 L560 520 C 548 520 520 510 520 470 Z" ${ink(A, 0.85)}/>
<path d="M512 512 h56" stroke="${A}" stroke-width="6" stroke-linecap="round"/>
<circle cx="540" cy="530" r="9" ${ink(A)}/>
<path d="M540 380 v28" stroke="${B}" stroke-width="3"/>
${Array.from({ length: 14 }, (_, i) => `<rect x="${80 + i * 80}" y="${120 + ((i * 53) % 160)}" width="26" height="12" rx="2" transform="rotate(${(i * 37) % 60 - 30} ${93 + i * 80} ${126 + ((i * 53) % 160)})" fill="${P2}" fill-opacity="0.9"/>`).join('')}
`, { seed: 14 });

// ---------- Story 3: the bakery (plum + wheat) ----------
const M = '#74386f';
const W = '#e2a73c';
const P3 = '#f1e7da';

const bakeryCover = svg(600, 900, P3, `
<rect width="600" height="900" ${ink(M, 0.88)}/>
<rect x="70" y="150" width="460" height="560" rx="230" ${ink(W, 0.95)}/>
<rect x="70" y="150" width="460" height="560" rx="230" fill="none" stroke="${P3}" stroke-width="6"/>
<path d="M300 150 V710 M70 400 H530" stroke="${M}" stroke-width="10" stroke-opacity="0.75"/>
<ellipse cx="300" cy="600" rx="170" ry="70" ${ink(M, 0.45)}/>
<path d="M150 590 C 160 520 240 500 300 500 C 360 500 440 520 450 590 C 440 630 360 640 300 640 C 240 640 160 630 150 590 Z" fill="${P3}"/>
<path d="M150 590 C 160 520 240 500 300 500 C 360 500 440 520 450 590 C 440 630 360 640 300 640 C 240 640 160 630 150 590 Z" ${ink(W, 0.9)}/>
<path d="M220 540 c 20 30 30 50 26 74 M300 530 c 16 30 20 60 14 86 M380 540 c 10 30 8 50 -4 74" fill="none" stroke="${M}" stroke-width="6" stroke-linecap="round" stroke-opacity="0.8"/>
<path d="M250 440 c -14 -26 14 -40 0 -66 M300 430 c -14 -26 14 -40 0 -66 M350 440 c -14 -26 14 -40 0 -66" fill="none" stroke="${P3}" stroke-width="6" stroke-linecap="round"/>
<rect x="0" y="770" width="600" height="130" ${ink(M)}/>
<g transform="translate(460 250)"><circle r="44" fill="${P3}"/><circle r="44" fill="none" stroke="${M}" stroke-width="5"/><path d="M0 -28 V0 L-18 12" stroke="${M}" stroke-width="6" stroke-linecap="round" fill="none"/></g>
`, { seed: 8 });

const bakeryWindow = svg(1200, 800, P3, `
<rect width="1200" height="800" ${ink(M, 0.85)}/>
<rect x="160" y="110" width="880" height="560" ${ink(W, 0.85)}/>
<path d="M600 110 V670 M160 390 H1040" stroke="${M}" stroke-width="14"/>
<rect x="160" y="110" width="880" height="560" fill="none" stroke="${M}" stroke-width="22"/>
<rect x="250" y="440" width="270" height="150" rx="8" fill="${P3}"/>
<path d="M286 500 h196 M286 540 h140" stroke="${M}" stroke-width="10" stroke-linecap="round"/>
<path d="M690 600 C 700 540 760 520 830 520 C 900 520 960 540 970 600 Z" ${ink(M, 0.55)}/>
<rect x="120" y="670" width="960" height="30" ${ink(M)}/>
<g transform="translate(830 260)"><circle r="70" fill="${P3}"/><circle r="70" fill="none" stroke="${M}" stroke-width="6"/><path d="M0 -46 V0 L30 0" stroke="${M}" stroke-width="8" stroke-linecap="round" fill="none"/></g>
<path d="M390 240 c 40 -30 80 30 120 0" fill="none" stroke="${M}" stroke-width="6" stroke-linecap="round" stroke-opacity="0.5"/>
`, { seed: 3 });

const bakeryLoaf = svg(1200, 800, P3, `
<rect width="1200" height="520" ${ink(W, 0.4)}/>
<rect x="0" y="520" width="1200" height="280" ${ink(M, 0.75)}/>
${lines(0, 1200, 560, 7, 34, P3, 2, 0.25)}
<path d="M300 520 C 310 400 470 360 600 360 C 730 360 890 400 900 520 C 880 580 730 590 600 590 C 470 590 320 580 300 520 Z" ${ink(W)}/>
<path d="M300 520 C 310 400 470 360 600 360 C 730 360 890 400 900 520 C 880 580 730 590 600 590 C 470 590 320 580 300 520 Z" ${ink(M, 0.22)}/>
<path d="M430 420 c 40 40 50 80 40 120 M600 400 c 24 40 30 90 20 136 M760 420 c 16 40 14 80 -8 120" fill="none" stroke="${P3}" stroke-width="10" stroke-linecap="round" stroke-opacity="0.8"/>
<path d="M520 300 c -20 -40 20 -60 0 -100 M600 290 c -20 -40 20 -60 0 -100 M680 300 c -20 -40 20 -60 0 -100" fill="none" stroke="${M}" stroke-width="6" stroke-linecap="round" stroke-opacity="0.5"/>
<rect x="980" y="380" width="110" height="160" rx="16" ${ink(B, 0.75)}/>
<rect x="972" y="362" width="126" height="30" rx="8" ${ink(B, 0.9)}/>
<path d="M120 470 h120 l-12 60 h-96 z" ${ink(M, 0.6)}/>
`, { seed: 10 });

const bakeryDawn = svg(1200, 800, P3, `
<rect width="1200" height="800" ${ink(M)}/>
<rect width="1200" height="260" ${ink(W, 0.35)}/>
<path d="M0 260 h1200" stroke="${W}" stroke-width="6" stroke-opacity="0.5"/>
<path d="M0 800 V300 L120 220 L240 300 V800 Z" ${ink(M)}/>
<path d="M960 800 V320 L1080 240 L1200 320 V800 Z" ${ink(M)}/>
<rect x="260" y="330" width="260" height="470" ${ink(M, 0.6)}/>
<rect x="680" y="350" width="260" height="450" ${ink(M, 0.6)}/>
<rect x="320" y="450" width="140" height="120" ${ink(W)}/>
<rect x="740" y="470" width="140" height="120" ${ink(W)}/>
<path d="M390 450 v120 M320 510 h140 M810 470 v120 M740 530 h140" stroke="${M}" stroke-width="8"/>
<path d="M0 760 h1200" stroke="${W}" stroke-width="3" stroke-dasharray="40 30" stroke-opacity="0.4"/>
<circle cx="600" cy="140" r="40" ${ink(W, 0.9)}/>
`, { seed: 13 });

const files = {
  'ferry-cover.svg': ferryCover,
  'ferry-pier.svg': ferryPier,
  'ferry-map.svg': ferryMap,
  'ferry-bay.svg': ferryBay,
  'glass-cover.svg': glassCover,
  'glass-city.svg': glassCity,
  'glass-bottle.svg': glassBottle,
  'glass-spire.svg': glassSpire,
  'bakery-cover.svg': bakeryCover,
  'bakery-window.svg': bakeryWindow,
  'bakery-loaf.svg': bakeryLoaf,
  'bakery-dawn.svg': bakeryDawn,
};
for (const [name, body] of Object.entries(files)) writeFileSync(new URL(name, OUT), body.replace(/\n{2,}/g, '\n'));
console.log('wrote', Object.keys(files).length, 'svg files');
