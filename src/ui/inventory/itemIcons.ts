/**
 * Gegenstands-Icons des Inventars (Erweiterung W1): gezeichnete SVGs (64 × 64) im dunklen Stil mit Leuchtakzenten.
 * Jedes Icon nutzt die Verläufe aus defs(); IDs sind je Instanz eindeutig.
 */

let seq = 0;

/** Grundfarben */
const C = {
  edge: '#5b6b82',
  dark: '#121820',
  glow: '#ff9d3c',
  cyan: '#45d8ff',
  steel: '#9aa8ba',
};

type Draw = (id: (n: string) => string) => string;

const body = (id: (n: string) => string) => `url(#${id('b')})`;
const metal = (id: (n: string) => string) => `url(#${id('m')})`;
const glowF = (id: (n: string) => string) => `url(#${id('g')})`;

const ICONS: Record<string, Draw> = {
  flashlight: (i) => `
    <g transform="rotate(-35 32 32)">
      <rect x="14" y="26" width="30" height="12" rx="3" fill="${body(i)}" stroke="${C.edge}"/>
      <path d="M44 23h8l4 3v12l-4 3h-8z" fill="${metal(i)}" stroke="${C.edge}"/>
      <rect x="20" y="29" width="5" height="6" rx="1" fill="${C.glow}" filter="${glowF(i)}"/>
      <path d="M28 27v10M32 27v10M36 27v10" stroke="${C.dark}" stroke-width="1.5"/>
      <ellipse cx="56" cy="32" rx="2" ry="5.5" fill="#fff6d8" filter="${glowF(i)}"/>
    </g>`,
  headlamp: (i) => `
    <path d="M10 34c0-12 44-12 44 0" fill="none" stroke="#2a3442" stroke-width="6"/>
    <path d="M10 34c0-12 44-12 44 0" fill="none" stroke="${C.edge}" stroke-width="1"/>
    <rect x="22" y="30" width="20" height="14" rx="4" fill="${body(i)}" stroke="${C.edge}"/>
    <circle cx="32" cy="37" r="5" fill="#ff4a3a" filter="${glowF(i)}"/>
    <circle cx="32" cy="37" r="2" fill="#ffd0c8"/>`,
  lockpick: (i) => `
    <rect x="12" y="14" width="40" height="36" rx="5" fill="${body(i)}" stroke="${C.edge}"/>
    <path d="M18 24h22l4-4M18 32h26l3 3-3 3M18 40h20q4 0 4-4" fill="none" stroke="${metal(i)}" stroke-width="2.4" stroke-linecap="round"/>
    <rect x="15" y="20" width="6" height="24" rx="2" fill="${C.dark}"/>
    <circle cx="47" cy="44" r="2" fill="${C.glow}" filter="${glowF(i)}"/>`,
  wedge: (i) => `
    <path d="M10 44l44-20v8L14 48z" fill="${body(i)}" stroke="${C.edge}"/>
    <path d="M14 48l40-16v4L18 50z" fill="${C.dark}"/>
    <path d="M30 37l16-7" stroke="${C.cyan}" stroke-width="1.5" filter="${glowF(i)}"/>`,
  screwdriver: (i) => `
    <g transform="rotate(-40 32 32)">
      <rect x="10" y="26" width="22" height="12" rx="5" fill="${body(i)}" stroke="${C.edge}"/>
      <path d="M14 29h14M14 35h14" stroke="${C.glow}" stroke-width="1.4" filter="${glowF(i)}"/>
      <rect x="32" y="30" width="20" height="4" fill="${metal(i)}"/>
      <path d="M52 30l4 2-4 2z" fill="${C.steel}"/>
    </g>`,
  gloves: (i) => `
    <path d="M20 52V30l-4-10q-1-4 3-4l4 8V12q0-3 3-3t3 3v12V8q0-3 3-3t3 3v16V11q0-3 3-3t3 3v17l3-6q2-3 4-1t0 5l-6 14v12z" fill="${body(i)}" stroke="${C.edge}"/>
    <rect x="19" y="48" width="26" height="7" rx="2" fill="${C.dark}" stroke="${C.edge}"/>
    <path d="M24 51h16" stroke="${C.glow}" stroke-width="1.6" filter="${glowF(i)}"/>`,
  shoes: (i) => `
    <path d="M8 44V30q0-4 4-4h12l6 8 16 3q10 2 10 9v2H8z" fill="${body(i)}" stroke="${C.edge}"/>
    <path d="M8 46h48v4q0 3-3 3H11q-3 0-3-3z" fill="${C.dark}" stroke="${C.edge}"/>
    <path d="M26 32l4 4M30 30l4 4M34 33l3 3" stroke="${C.steel}" stroke-width="1.4"/>
    <path d="M12 49h40" stroke="${C.cyan}" stroke-width="1.2" filter="${glowF(i)}"/>`,
  satchel: (i) => `
    <path d="M14 14q18 22 36 0" fill="none" stroke="#2a3442" stroke-width="4"/>
    <rect x="12" y="24" width="40" height="28" rx="5" fill="${body(i)}" stroke="${C.edge}"/>
    <path d="M12 30h40v8q-20 6-40 0z" fill="#202935" stroke="${C.edge}"/>
    <rect x="29" y="35" width="6" height="6" rx="1" fill="${C.glow}" filter="${glowF(i)}"/>`,
  backpack: (i) => `
    <path d="M22 14q0-8 10-8t10 8" fill="none" stroke="${C.edge}" stroke-width="3"/>
    <rect x="14" y="14" width="36" height="42" rx="9" fill="${body(i)}" stroke="${C.edge}"/>
    <rect x="20" y="34" width="24" height="16" rx="4" fill="#202935" stroke="${C.edge}"/>
    <path d="M20 26h24" stroke="${C.dark}" stroke-width="2"/>
    <path d="M24 40h16" stroke="${C.glow}" stroke-width="2" filter="${glowF(i)}"/>
    <circle cx="44" cy="20" r="1.8" fill="${C.cyan}" filter="${glowF(i)}"/>`,
  phone: (i) => `
    <rect x="20" y="6" width="24" height="52" rx="5" fill="${body(i)}" stroke="${C.edge}"/>
    <rect x="23" y="11" width="18" height="40" rx="2" fill="#0a1a26"/>
    <path d="M26 18h12M26 24h8M26 30h10" stroke="${C.cyan}" stroke-width="1.6" filter="${glowF(i)}"/>
    <circle cx="32" cy="42" r="4" fill="none" stroke="${C.glow}" stroke-width="1.4"/>
    <rect x="29" y="53" width="6" height="1.6" rx="0.8" fill="${C.edge}"/>`,
  tablet: (i) => `
    <rect x="10" y="10" width="44" height="44" rx="5" fill="${body(i)}" stroke="${C.edge}"/>
    <rect x="14" y="14" width="36" height="36" rx="2" fill="#0a1a26"/>
    <path d="M18 40l8-8 6 5 10-12 6 6" fill="none" stroke="${C.cyan}" stroke-width="1.8" filter="${glowF(i)}"/>
    <circle cx="22" cy="22" r="3" fill="${C.glow}" filter="${glowF(i)}"/>`,
  console: (i) => `
    <path d="M10 22l22-10 22 10v20L32 54 10 42z" fill="${body(i)}" stroke="${C.edge}"/>
    <path d="M10 22l22 10 22-10M32 32v22" fill="none" stroke="${C.edge}"/>
    <path d="M16 30l12 6" stroke="${C.cyan}" stroke-width="1.6" filter="${glowF(i)}"/>
    <circle cx="44" cy="38" r="2.2" fill="${C.glow}" filter="${glowF(i)}"/>`,
  headphones: (i) => `
    <path d="M14 38v-6a18 18 0 0 1 36 0v6" fill="none" stroke="${C.edge}" stroke-width="4"/>
    <rect x="9" y="34" width="12" height="20" rx="5" fill="${body(i)}" stroke="${C.edge}"/>
    <rect x="43" y="34" width="12" height="20" rx="5" fill="${body(i)}" stroke="${C.edge}"/>
    <circle cx="15" cy="44" r="2.4" fill="${C.cyan}" filter="${glowF(i)}"/>
    <circle cx="49" cy="44" r="2.4" fill="${C.cyan}" filter="${glowF(i)}"/>`,
  watch: (i) => `
    <rect x="24" y="4" width="16" height="56" rx="4" fill="#232c38" stroke="${C.edge}"/>
    <circle cx="32" cy="32" r="14" fill="${metal(i)}" stroke="${C.edge}"/>
    <circle cx="32" cy="32" r="11" fill="#0c141d"/>
    <path d="M32 32V24M32 32l6 3" stroke="${C.glow}" stroke-width="1.8" stroke-linecap="round" filter="${glowF(i)}"/>
    <rect x="46" y="29" width="3" height="6" rx="1" fill="${C.steel}"/>`,
  laptop: (i) => `
    <path d="M14 12h36q3 0 3 3v25H11V15q0-3 3-3z" fill="${body(i)}" stroke="${C.edge}"/>
    <rect x="15" y="16" width="34" height="20" fill="#0a1a26"/>
    <path d="M19 22h16M19 27h22M19 32h10" stroke="${C.cyan}" stroke-width="1.5" filter="${glowF(i)}"/>
    <path d="M6 42h52l-4 8H10z" fill="${metal(i)}" stroke="${C.edge}"/>
    <rect x="27" y="43.5" width="10" height="2" rx="1" fill="${C.dark}"/>`,
  'laptop-gaming': (i) => `
    <path d="M14 10h36q3 0 3 3v27H11V13q0-3 3-3z" fill="${body(i)}" stroke="${C.edge}"/>
    <rect x="15" y="14" width="34" height="22" fill="#14081f"/>
    <path d="M20 30l8-9 6 6 8-10" fill="none" stroke="#c070ff" stroke-width="1.8" filter="${glowF(i)}"/>
    <path d="M6 42h52l-4 9H10z" fill="#1d2430" stroke="${C.edge}"/>
    <path d="M12 46h40" stroke="${C.glow}" stroke-width="2" filter="${glowF(i)}"/>`,
  gpu: (i) => `
    <rect x="6" y="18" width="52" height="26" rx="3" fill="${body(i)}" stroke="${C.edge}"/>
    <circle cx="21" cy="31" r="9" fill="${C.dark}" stroke="${C.edge}"/>
    <circle cx="43" cy="31" r="9" fill="${C.dark}" stroke="${C.edge}"/>
    <path d="M21 22v18M12 31h18M43 22v18M34 31h18" stroke="#3a4656" stroke-width="2"/>
    <rect x="10" y="44" width="30" height="5" fill="${C.glow}" opacity="0.85"/>
    <path d="M8 20h48" stroke="${C.cyan}" stroke-width="1.2" filter="${glowF(i)}"/>`,
  ram: () => `
    <rect x="4" y="22" width="56" height="18" rx="2" fill="#1f5a3a" stroke="${C.edge}"/>
    <rect x="9" y="26" width="9" height="9" fill="${C.dark}"/><rect x="21" y="26" width="9" height="9" fill="${C.dark}"/>
    <rect x="33" y="26" width="9" height="9" fill="${C.dark}"/><rect x="45" y="26" width="9" height="9" fill="${C.dark}"/>
    <path d="M6 40v4M10 40v4M14 40v4M18 40v4M22 40v4M26 40v4M34 40v4M38 40v4M42 40v4M46 40v4M50 40v4M54 40v4" stroke="${C.glow}" stroke-width="1.6"/>`,
  usb: (i) => `
    <g transform="rotate(-30 32 32)">
      <rect x="10" y="24" width="32" height="16" rx="4" fill="${body(i)}" stroke="${C.edge}"/>
      <rect x="42" y="27" width="14" height="10" fill="${metal(i)}" stroke="${C.edge}"/>
      <rect x="46" y="29.5" width="3" height="2" fill="${C.dark}"/><rect x="51" y="29.5" width="3" height="2" fill="${C.dark}"/>
      <rect x="15" y="29" width="16" height="6" rx="1" fill="#0b1620"/>
      <circle cx="37" cy="32" r="2" fill="${C.glow}" filter="${glowF(i)}"/>
    </g>`,
  hdd: (i) => `
    <rect x="12" y="8" width="40" height="48" rx="5" fill="${body(i)}" stroke="${C.edge}"/>
    <circle cx="32" cy="28" r="12" fill="${metal(i)}" stroke="${C.edge}"/>
    <circle cx="32" cy="28" r="3" fill="${C.dark}"/>
    <path d="M44 44l-10-14" stroke="${C.steel}" stroke-width="2"/>
    <circle cx="20" cy="49" r="2" fill="${C.cyan}" filter="${glowF(i)}"/>`,
  sdcard: (i) => `
    <path d="M18 8h22l8 8v40H18z" fill="${body(i)}" stroke="${C.edge}"/>
    <path d="M22 8v8M27 8v8M32 8v8M37 8v8" stroke="${C.glow}" stroke-width="2"/>
    <rect x="22" y="30" width="20" height="16" rx="2" fill="#0b1620"/>
    <path d="M25 38h14" stroke="${C.cyan}" stroke-width="1.6" filter="${glowF(i)}"/>`,
  cash: () => `
    <rect x="8" y="20" width="44" height="24" rx="3" fill="#24493a" stroke="#4f8a6c" transform="rotate(-8 30 32)"/>
    <rect x="12" y="22" width="44" height="24" rx="3" fill="#2d5d48" stroke="#5fa27f"/>
    <circle cx="34" cy="34" r="7" fill="none" stroke="#9fe0b9" stroke-width="1.6"/>
    <path d="M34 30v8M31.5 32h4" stroke="#9fe0b9" stroke-width="1.4"/>
    <path d="M16 26h6M46 42h6" stroke="#9fe0b9" stroke-width="1.4"/>`,
  wallet: (i) => `
    <path d="M10 20h40q4 0 4 4v24q0 4-4 4H14q-4 0-4-4z" fill="#3a2a22" stroke="#6f5545"/>
    <path d="M10 20l30-8q4-1 4 3v5" fill="#4a362b" stroke="#6f5545"/>
    <rect x="38" y="30" width="18" height="12" rx="3" fill="#2a1e18" stroke="#6f5545"/>
    <circle cx="45" cy="36" r="2.2" fill="${C.glow}" filter="${glowF(i)}"/>`,
  ring: (i) => `
    <ellipse cx="32" cy="38" rx="16" ry="14" fill="none" stroke="#e0b44a" stroke-width="5"/>
    <ellipse cx="32" cy="38" rx="16" ry="14" fill="none" stroke="#fff0b8" stroke-width="1" opacity="0.6"/>
    <path d="M26 22l6-10 6 10-6 4z" fill="#8fe9ff" stroke="#d6faff" filter="${glowF(i)}"/>`,
  necklace: (i) => `
    <path d="M12 10q20 40 40 0" fill="none" stroke="#c9d3df" stroke-width="2" stroke-dasharray="2 2"/>
    <path d="M32 40l7 8-7 10-7-10z" fill="#b14dff" stroke="#e6c8ff" filter="${glowF(i)}"/>`,
  keys: (i) => `
    <circle cx="22" cy="22" r="10" fill="none" stroke="${C.steel}" stroke-width="3"/>
    <path d="M28 28l20 20M40 40l4-4M44 44l4-4" stroke="${metal(i)}" stroke-width="4" stroke-linecap="round"/>
    <rect x="12" y="34" width="10" height="16" rx="3" fill="${body(i)}" stroke="${C.edge}"/>
    <circle cx="17" cy="42" r="1.8" fill="${C.glow}" filter="${glowF(i)}"/>`,
  can: (i) => `
    <rect x="20" y="10" width="24" height="44" rx="5" fill="${body(i)}" stroke="${C.edge}"/>
    <ellipse cx="32" cy="11" rx="12" ry="3" fill="${metal(i)}"/>
    <path d="M26 24l8 6-6 4 8 8" fill="none" stroke="#7dff5a" stroke-width="2.4" filter="${glowF(i)}"/>`,
  notebook: (i) => `
    <rect x="14" y="8" width="34" height="48" rx="3" fill="${body(i)}" stroke="${C.edge}"/>
    <path d="M18 8v48" stroke="${C.dark}" stroke-width="3"/>
    <path d="M24 20h18M24 27h18M24 34h12" stroke="${C.steel}" stroke-width="1.4"/>
    <path d="M44 40l10-18 3 2-10 18z" fill="${C.glow}"/>`,
};

function defs(id: (n: string) => string): string {
  return `<defs>
    <linearGradient id="${id('b')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a4758"/><stop offset="1" stop-color="#1b232e"/></linearGradient>
    <linearGradient id="${id('m')}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d4dce6"/><stop offset="0.5" stop-color="#7d8a9c"/><stop offset="1" stop-color="#4b5666"/></linearGradient>
    <filter id="${id('g')}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="1.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>`;
}

export const hasItemIcon = (key: string): boolean => key in ICONS;

/** Alle Icon-Schlüssel (Export nach Godot, G5a) */
export const itemIconKeys = (): string[] => Object.keys(ICONS);

/** SVG-Quelltext eines Icons (ohne DOM; auch für den Export nach Godot) */
export function itemIconSvg(key: string, size = 48, extra = ''): string {
  const n = ++seq;
  const id = (k: string) => `ii${n}${k}`;
  const draw = ICONS[key] ?? ICONS.notebook;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64"${extra}>${defs(id)}${draw(id)}</svg>`;
}

/** SVG-Icon eines Gegenstands */
export function itemIcon(key: string, size = 48): SVGSVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = itemIconSvg(key, size, ' aria-hidden="true" class="item-icon"');
  return wrap.firstElementChild as SVGSVGElement;
}
