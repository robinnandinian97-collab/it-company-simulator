import { CanvasTexture, MeshStandardMaterial, SRGBColorSpace } from 'three';
import type { Age, Expression, Figure } from '@/data/characters';

/**
 * Gesichter als Canvas-Textur auf einer Kugelschale vor dem Kopf (Augen, Brauen, Mund, Wangen).
 * Die Schale deckt φ ±0,9 rad um die Blickrichtung und θ 0,85…2,55 rad (vom Scheitel) ab; `FACE_UV`
 * rechnet Winkel in Pixel um. Je Kombination aus Gesicht, Ausdruck, Lidschlag und Mundstellung entsteht
 * einmal ein Material (Cache) – Mimik wechselt nur das Material, die Geometrie bleibt.
 */

export interface FaceSpec {
  skin: string;
  eye: string;
  brow: string;
  figure: Figure;
  age: Age;
  variant: number;
  /** Bartschatten (Dreitage-/Vollbart) */
  stubble: string | null;
}

export const FACE_UV = {
  size: 256,
  phi: 1.8,
  thetaStart: 0.85,
  thetaLength: 1.7,
  /** Pixelposition zu Winkelversatz (dφ seitlich, θ vom Scheitel) */
  px: (dPhi: number, theta: number): [number, number] => [128 + (dPhi / 1.8) * 256, ((theta - 0.85) / 1.7) * 256],
};

/** Varianten: Augengröße, Augenabstand, Brauenstärke, Mundbreite, Besonderheit */
const VARIANTS = [
  { eye: 1.0, gap: 1.0, brow: 1.0, mouth: 1.0, extra: '' },
  { eye: 0.9, gap: 0.95, brow: 1.35, mouth: 1.1, extra: '' },
  { eye: 1.12, gap: 1.03, brow: 0.8, mouth: 0.9, extra: 'freckles' },
  { eye: 0.95, gap: 1.07, brow: 1.15, mouth: 1.05, extra: 'mole' },
  { eye: 1.06, gap: 0.98, brow: 0.95, mouth: 0.95, extra: 'dimples' },
  { eye: 0.86, gap: 1.02, brow: 1.25, mouth: 1.15, extra: 'scar' },
];

const shade = (hex: string, f: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
};

function drawFace(c: CanvasRenderingContext2D, f: FaceSpec, expr: Expression, blink: boolean, mouthOpen: boolean): void {
  const V = VARIANTS[f.variant % VARIANTS.length];
  const [cx] = FACE_UV.px(0, 1.5);
  const eyeY = FACE_UV.px(0, 1.52)[1];
  const gap = 43 * V.gap;
  const ew = 19 * V.eye;
  const eh = (f.figure === 'w' ? 22 : 20) * V.eye;
  const happy = expr === 'gluecklich';
  const angry = expr === 'wuetend';
  const tired = expr === 'muede';
  const surprised = expr === 'ueberrascht';
  c.lineCap = 'round';
  c.lineJoin = 'round';

  // Bartschatten
  if (f.stubble) {
    const [, my] = FACE_UV.px(0, 2.05);
    const g = c.createRadialGradient(cx, my + 18, 10, cx, my + 10, 90);
    g.addColorStop(0, f.stubble + '70');
    g.addColorStop(0.7, f.stubble + '38');
    g.addColorStop(1, f.stubble + '00');
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(cx, my + 22, 92, 58, 0, 0, Math.PI * 2);
    c.fill();
    // Oberlippe frei lassen wäre unrealistisch – leicht dunkler Bereich über dem Mund
  }

  // Wangen (dezente Röte)
  for (const s of [-1, 1]) {
    const g = c.createRadialGradient(cx + s * 52, eyeY + 42, 2, cx + s * 52, eyeY + 42, 24);
    g.addColorStop(0, `rgba(220,110,100,${happy ? 0.32 : angry ? 0.3 : 0.16})`);
    g.addColorStop(1, 'rgba(220,110,100,0)');
    c.fillStyle = g;
    c.fillRect(cx + s * 52 - 26, eyeY + 16, 52, 52);
  }
  // Augenringe bei Müdigkeit
  if (tired)
    for (const s of [-1, 1]) {
      c.fillStyle = 'rgba(90,60,90,0.22)';
      c.beginPath();
      c.ellipse(cx + s * gap, eyeY + eh * 0.95, ew * 0.95, 6, 0, 0, Math.PI * 2);
      c.fill();
    }
  // Nasenschatten
  c.fillStyle = shade(f.skin, 0.72);
  c.globalAlpha = 0.45;
  c.beginPath();
  c.ellipse(cx, FACE_UV.px(0, 1.82)[1], 10, 4, 0, 0, Math.PI * 2);
  c.fill();
  c.globalAlpha = 1;

  // Augen
  for (const s of [-1, 1]) {
    const x = cx + s * gap;
    const w = surprised ? ew * 1.12 : ew;
    const h = surprised ? eh * 1.2 : happy ? eh * 0.82 : angry ? eh * 0.8 : eh;
    if (blink) {
      c.strokeStyle = '#2a1c16';
      c.lineWidth = 3.2;
      c.beginPath();
      c.moveTo(x - w, eyeY + 2);
      c.quadraticCurveTo(x, eyeY + 8, x + w, eyeY + 2);
      c.stroke();
      continue;
    }
    // Lederhaut
    c.fillStyle = '#fbfbfa';
    c.beginPath();
    c.ellipse(x, eyeY, w, h, 0, 0, Math.PI * 2);
    c.fill();
    // Iris + Pupille + Glanzpunkt
    const ir = (surprised ? 0.62 : 0.74) * Math.min(w, h);
    const ix = x + s * -1.2;
    const iy = eyeY + (tired ? 3 : 1);
    const ig = c.createRadialGradient(ix, iy - 2, 1, ix, iy, ir);
    ig.addColorStop(0, shade(f.eye, 1.5));
    ig.addColorStop(1, shade(f.eye, 0.75));
    c.fillStyle = ig;
    c.beginPath();
    c.arc(ix, iy, ir, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#120c0a';
    c.beginPath();
    c.arc(ix, iy, ir * (surprised ? 0.38 : 0.5), 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.95)';
    c.beginPath();
    c.arc(ix - ir * 0.35, iy - ir * 0.4, ir * 0.24, 0, Math.PI * 2);
    c.fill();
    // Lider: Müdigkeit/Wut decken den oberen Teil ab, Freude den unteren
    c.fillStyle = f.skin;
    if (tired || angry) {
      c.beginPath();
      if (tired) c.rect(x - w - 2, eyeY - h - 2, w * 2 + 4, h * 0.95);
      else {
        c.moveTo(x - w - 2, eyeY - h - 2);
        c.lineTo(x + w + 2, eyeY - h - 2);
        c.lineTo(x + w + 2, eyeY - h * (s > 0 ? 0.15 : 0.55));
        c.lineTo(x - w - 2, eyeY - h * (s > 0 ? 0.55 : 0.15));
      }
      c.fill();
    }
    if (happy) {
      c.beginPath();
      c.ellipse(x, eyeY + h * 1.15, w * 1.3, h * 0.65, 0, 0, Math.PI * 2);
      c.fill();
    }
    // Lidstrich / Wimpern
    c.strokeStyle = '#24170f';
    c.lineWidth = f.figure === 'w' ? 3.6 : 2.4;
    c.beginPath();
    const top = tired ? eyeY - h * 0.05 : eyeY - h;
    c.moveTo(x - w * 1.02, tired ? top : eyeY - h * 0.25);
    c.quadraticCurveTo(x, tired ? top - 2 : top - 3, x + w * 1.02, tired ? top : eyeY - h * 0.25);
    c.stroke();
    if (f.figure === 'w') {
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x + s * w * 0.95, eyeY - h * 0.35);
      c.lineTo(x + s * (w + 5), eyeY - h * 0.6);
      c.stroke();
    }
  }

  // Brauen
  c.strokeStyle = f.brow;
  c.lineWidth = (f.figure === 'w' ? 4.5 : 6.5) * V.brow;
  for (const s of [-1, 1]) {
    const x = cx + s * gap;
    const by = eyeY - eh - (surprised ? 16 : happy ? 11 : 8);
    // inneres (zur Mitte) und äußeres Ende
    const inner = angry ? by + 9 : tired ? by - 2 : surprised ? by - 3 : by;
    const outer = angry ? by - 3 : tired ? by + 6 : by + 1;
    c.beginPath();
    c.moveTo(x - s * ew * 0.95, inner);
    c.quadraticCurveTo(x, Math.min(inner, outer) - 4, x + s * ew * 1.15, outer);
    c.stroke();
  }

  // Mund
  const [, my] = FACE_UV.px(0, 2.02);
  const mw = 21 * V.mouth;
  const lip = f.figure === 'w' ? '#b8525a' : shade(f.skin, 0.55);
  c.lineWidth = 3.5;
  c.strokeStyle = shade(f.skin, 0.4);
  if (mouthOpen || surprised) {
    const h = surprised ? 15 : happy ? 12 : 9;
    const w = surprised ? mw * 0.55 : mw * 0.8;
    c.fillStyle = '#4a1e1e';
    c.beginPath();
    c.ellipse(cx, my + 3, w, h, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#c45a5a';
    c.beginPath();
    c.ellipse(cx, my + 3 + h * 0.55, w * 0.6, h * 0.35, 0, 0, Math.PI * 2);
    c.fill();
    if (!surprised) {
      c.fillStyle = '#f4f1ea';
      c.fillRect(cx - w * 0.7, my + 3 - h + 1, w * 1.4, h * 0.35);
    }
    c.strokeStyle = lip;
    c.lineWidth = 2.5;
    c.beginPath();
    c.ellipse(cx, my + 3, w, h, 0, 0, Math.PI * 2);
    c.stroke();
  } else if (happy) {
    c.fillStyle = '#4a1e1e';
    c.beginPath();
    c.moveTo(cx - mw * 1.05, my - 3);
    c.quadraticCurveTo(cx, my + 24, cx + mw * 1.05, my - 3);
    c.closePath();
    c.fill();
    c.fillStyle = '#f4f1ea';
    c.beginPath();
    c.moveTo(cx - mw * 0.95, my - 2);
    c.quadraticCurveTo(cx, my + 4, cx + mw * 0.95, my - 2);
    c.closePath();
    c.fill();
    c.strokeStyle = lip;
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(cx - mw * 1.05, my - 3);
    c.quadraticCurveTo(cx, my + 24, cx + mw * 1.05, my - 3);
    c.stroke();
  } else if (angry) {
    c.strokeStyle = lip;
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(cx - mw * 0.85, my + 7);
    c.quadraticCurveTo(cx, my - 6, cx + mw * 0.85, my + 7);
    c.stroke();
  } else if (tired) {
    c.strokeStyle = lip;
    c.lineWidth = 3.5;
    c.beginPath();
    c.moveTo(cx - mw * 0.6, my + 3);
    c.quadraticCurveTo(cx, my + 1, cx + mw * 0.6, my + 4);
    c.stroke();
  } else {
    c.strokeStyle = lip;
    c.lineWidth = f.figure === 'w' ? 5 : 3.8;
    c.beginPath();
    c.moveTo(cx - mw * 0.8, my);
    c.quadraticCurveTo(cx, my + 7, cx + mw * 0.8, my);
    c.stroke();
  }

  // Besonderheiten
  if (V.extra === 'freckles') {
    c.fillStyle = shade(f.skin, 0.7);
    for (let i = 0; i < 18; i++) {
      const a = (i * 2.399) % (Math.PI * 2);
      const r = 6 + ((i * 7) % 16);
      for (const s of [-1, 1]) {
        c.beginPath();
        c.arc(cx + s * (40 + Math.cos(a) * r), eyeY + 34 + Math.sin(a) * r * 0.5, 1.6, 0, Math.PI * 2);
        c.fill();
      }
    }
  } else if (V.extra === 'mole') {
    c.fillStyle = shade(f.skin, 0.45);
    c.beginPath();
    c.arc(cx + 34, my - 8, 2.6, 0, Math.PI * 2);
    c.fill();
  } else if (V.extra === 'dimples' && happy) {
    c.strokeStyle = shade(f.skin, 0.65);
    c.lineWidth = 2;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.arc(cx + s * (mw + 12), my + 2, 4, 0, Math.PI);
      c.stroke();
    }
  } else if (V.extra === 'scar') {
    c.strokeStyle = shade(f.skin, 0.78);
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(cx + gap + 10, eyeY - eh - 18);
    c.lineTo(cx + gap + 4, eyeY - eh - 4);
    c.stroke();
  }
  // Falten bei älteren Figuren
  if (f.age === 'alt') {
    c.strokeStyle = shade(f.skin, 0.72);
    c.lineWidth = 1.8;
    for (const s of [-1, 1]) {
      for (let i = 0; i < 2; i++) {
        c.beginPath();
        c.moveTo(cx + s * (gap + ew + 3), eyeY - 4 + i * 6);
        c.lineTo(cx + s * (gap + ew + 11), eyeY - 7 + i * 9);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(cx + s * 22, FACE_UV.px(0, 1.86)[1]);
      c.quadraticCurveTo(cx + s * 34, my - 4, cx + s * 30, my + 10);
      c.stroke();
    }
    c.beginPath();
    c.moveTo(cx - 30, 22);
    c.quadraticCurveTo(cx, 16, cx + 30, 22);
    c.stroke();
  }
}

const faceMaterials = new Map<string, MeshStandardMaterial>();

/** Material für Gesicht + Ausdruck + Lidschlag + Mundstellung (aus dem Cache) */
export function faceMaterial(f: FaceSpec, expr: Expression, blink = false, mouthOpen = false): MeshStandardMaterial {
  const key = `${f.skin}|${f.eye}|${f.brow}|${f.figure}|${f.age}|${f.variant}|${f.stubble}|${expr}|${blink ? 1 : 0}|${mouthOpen ? 1 : 0}`;
  let m = faceMaterials.get(key);
  if (!m) {
    const canvas = document.createElement('canvas');
    canvas.width = FACE_UV.size;
    canvas.height = FACE_UV.size;
    drawFace(canvas.getContext('2d')!, f, expr, blink, mouthOpen);
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 4;
    // weich überblendet (Wangen, Bartschatten); die Schale liegt immer vor dem undurchsichtigen Kopf
    m = new MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.01, depthWrite: false, roughness: 0.55, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.name = 'face';
    faceMaterials.set(key, m);
  }
  return m;
}

/** Anzahl erzeugter Gesichtsmaterialien (Diagnose) */
export const faceMaterialCount = (): number => faceMaterials.size;
