import { CanvasTexture, type MeshStandardMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture, TextureLoader } from 'three';
/**
 * Prozedurale Canvas-Texturen. So entstehen detaillierte Oberflächen ganz ohne
 * externe Bilddateien – keine fehlenden Assets.
 *
 * Oberflächentexturen (Böden, Wände, Decken, Holz, Stoff …) sind „skalierbar“: Die Einstellung
 * Texturqualität zeichnet sie in anderer Auflösung neu. Zusätzlich lassen sich aus der Farbtextur
 * Normal- und Rauheitskarten ableiten (`registerDetail`), die nur ab Texturqualität „Hoch“ aktiv sind.
 * Zeichenfunktionen arbeiten immer in logischen Pixeln (w × h); Pixeloperationen (Rauschen)
 * nutzen die echte Canvasgröße.
 */
type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

let maxAnisotropy = 4;
let anisotropy = 4;
let textureScale = 1;
export const setMaxAnisotropy = (v: number): void => {
  maxAnisotropy = v;
  anisotropy = Math.min(anisotropy, v);
};

interface ScalableEntry {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  draw: Draw;
  textures: Set<Texture>;
  /** erhöht sich bei jedem Neuzeichnen (abgeleitete Karten veralten) */
  version: number;
}
const scalable = new Map<HTMLCanvasElement, ScalableEntry>();
const allTextures = new Set<Texture>();

function paint(entry: ScalableEntry): void {
  const { canvas, w, h, draw } = entry;
  canvas.width = Math.max(4, Math.round(w * textureScale));
  canvas.height = Math.max(4, Math.round(h * textureScale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D-Kontext nicht verfügbar');
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  draw(ctx, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  entry.version++;
}

export function canvasTexture(w: number, h: number, draw: Draw, repeat = true, opts: { scalable?: boolean } = {}): CanvasTexture {
  const canvas = document.createElement('canvas');
  let tex: CanvasTexture;
  if (opts.scalable) {
    const entry: ScalableEntry = { canvas, w, h, draw, textures: new Set(), version: 0 };
    paint(entry);
    scalable.set(canvas, entry);
    tex = new CanvasTexture(canvas);
    entry.textures.add(tex);
  } else {
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D-Kontext nicht verfügbar');
    draw(ctx, w, h);
    tex = new CanvasTexture(canvas);
  }
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = Math.min(maxAnisotropy, Math.max(anisotropy, 4));
  if (repeat) {
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
  }
  allTextures.add(tex);
  return tex;
}

/** Oberflächentextur (skalierbar, wiederholend) */
export const surfaceTexture = (w: number, h: number, draw: Draw): CanvasTexture => canvasTexture(w, h, draw, true, { scalable: true });

/** Kopie mit eigener Wiederholung (teilt das Bild; wird bei Qualitätswechseln mitgeführt) */
export function repeatTexture(tex: Texture, x: number, y: number): Texture {
  const t = tex.clone();
  t.repeat.set(x, y);
  t.needsUpdate = true;
  scalable.get(tex.image as HTMLCanvasElement)?.textures.add(t);
  allTextures.add(t);
  return t;
}

/** Deterministischer Zufall, damit die Welt bei jedem Start gleich aussieht. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Feines Pixelrauschen über die ganze Canvas */
function noise(ctx: CanvasRenderingContext2D, _w: number, _h: number, amount: number, seed: number): void {
  const { width, height } = ctx.canvas;
  const rnd = seeded(seed);
  const img = ctx.getImageData(0, 0, width, height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * amount;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/** Kachelbares Wertrauschen (0..1), `cells` Zellen je Kante */
function valueNoise(seed: number, cells: number): (u: number, v: number) => number {
  const rnd = seeded(seed);
  const grid = new Float32Array(cells * cells).map(() => rnd());
  const at = (i: number, j: number) => grid[(((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells)];
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
    return a + (b - a) * sy;
  };
}

/** Großflächige Wolken (Fleckigkeit, Gebrauchsspuren) – multipliziert die Helligkeit */
function mottle(ctx: CanvasRenderingContext2D, amount: number, seed: number, cells = 6): void {
  // Rauschen klein berechnen und weich hochskaliert überblenden (schnell, auch bei großen Texturen)
  const n = 48;
  const n1 = valueNoise(seed, cells);
  const n2 = valueNoise(seed + 7, cells * 3);
  const small = document.createElement('canvas');
  small.width = small.height = n;
  const sctx = small.getContext('2d')!;
  const img = sctx.createImageData(n, n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const f = ((n1(x / n, y / n) - 0.5) * 0.7 + (n2(x / n, y / n) - 0.5) * 0.3) * amount * 2.4;
      const v = Math.max(0, Math.min(255, 128 + f * 255));
      const i = (y * n + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  sctx.putImageData(img, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'soft-light';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(small, 0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

/** Feine Kratzer (Gebrauchsspuren) */
function scratches(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, seed: number, color = 'rgba(255,255,255,0.05)'): void {
  const rnd = seeded(seed);
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.7;
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const a = rnd() * Math.PI;
    const l = 8 + rnd() * 40;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (rnd() - 0.5) * 6, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------- Oberflächen

/** Holzdielen / Parkett (Kachel = 2 m x 2 m) */
export const woodFloor = (): Texture =>
  surfaceTexture(1024, 1024, (ctx, w, h) => {
    const rnd = seeded(11);
    const rows = 10;
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * 400;
      while (x < w) {
        const len = 260 + rnd() * 300;
        const base = 118 + rnd() * 34;
        const warm = rnd() * 10;
        const g = ctx.createLinearGradient(x, 0, x + len, 0);
        g.addColorStop(0, `rgb(${base + 40 + warm}, ${base + 8}, ${base - 32})`);
        g.addColorStop(0.5, `rgb(${base + 34 + warm}, ${base + 4}, ${base - 34})`);
        g.addColorStop(1, `rgb(${base + 42 + warm}, ${base + 10}, ${base - 28})`);
        ctx.fillStyle = g;
        ctx.fillRect(x, r * rh, len, rh);
        // Maserung (Fladern + feine Linien)
        ctx.lineWidth = 1.1;
        for (let k = 0; k < 14; k++) {
          const y = r * rh + rnd() * rh;
          ctx.strokeStyle = `rgba(${60 + rnd() * 20},${34},${12},${0.05 + rnd() * 0.09})`;
          ctx.beginPath();
          ctx.moveTo(x, y);
          const amp = (rnd() - 0.5) * 8;
          ctx.bezierCurveTo(x + len * 0.3, y + amp, x + len * 0.6, y - amp, x + len, y + (rnd() - 0.5) * 3);
          ctx.stroke();
        }
        // Äste
        if (rnd() > 0.72) {
          const kx = x + 40 + rnd() * (len - 80);
          const ky = r * rh + rh * (0.3 + rnd() * 0.4);
          const kg = ctx.createRadialGradient(kx, ky, 0, kx, ky, 9);
          kg.addColorStop(0, 'rgba(60,32,12,0.7)');
          kg.addColorStop(1, 'rgba(60,32,12,0)');
          ctx.fillStyle = kg;
          ctx.beginPath();
          ctx.ellipse(kx, ky, 14, 6, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        // Stoßfuge mit leichter Fase
        ctx.fillStyle = 'rgba(25,14,6,0.6)';
        ctx.fillRect(x, r * rh, 2, rh);
        ctx.fillStyle = 'rgba(255,240,220,0.08)';
        ctx.fillRect(x + 2, r * rh, 1.5, rh);
        x += len;
      }
      ctx.fillStyle = 'rgba(25,14,6,0.55)';
      ctx.fillRect(0, r * rh, w, 2);
      ctx.fillStyle = 'rgba(255,240,220,0.07)';
      ctx.fillRect(0, r * rh + 2, w, 1.5);
    }
    mottle(ctx, 0.12, 31, 5);
    scratches(ctx, w, h, 160, 12, 'rgba(255,235,210,0.07)');
    noise(ctx, w, h, 10, 3);
  });

/** Teppichfliesen 50 x 50 cm (Kachel = 2 m) */
export const carpet = (tone = 58): Texture =>
  surfaceTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = `rgb(${tone}, ${tone + 4}, ${tone + 10})`;
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded(tone);
    // Schlingenstruktur: kurze, gegeneinander laufende Fasern je Fliese
    const n = 4;
    const s = w / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const rot = (i + j) % 2 === 0;
        ctx.fillStyle = rot ? 'rgba(255,255,255,0.012)' : 'rgba(0,0,0,0.012)';
        ctx.fillRect(i * s, j * s, s, s);
        for (let k = 0; k < 240; k++) {
          const x = i * s + rnd() * s;
          const y = j * s + rnd() * s;
          ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
          if (rot) ctx.fillRect(x, y, 3, 1);
          else ctx.fillRect(x, y, 1, 3);
        }
      }
    noise(ctx, w, h, 30, 5);
    mottle(ctx, 0.08, tone + 3, 4);
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    for (let i = 0; i <= n; i++) {
      ctx.beginPath();
      ctx.moveTo((i * w) / n, 0);
      ctx.lineTo((i * w) / n, h);
      ctx.moveTo(0, (i * h) / n);
      ctx.lineTo(w, (i * h) / n);
      ctx.stroke();
    }
  });

/** Epoxid-/Betonboden der Werkstatt (Kachel = 4 m) */
export const epoxyFloor = (): Texture =>
  surfaceTexture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#7d838b';
    ctx.fillRect(0, 0, w, h);
    mottle(ctx, 0.16, 91, 5);
    noise(ctx, w, h, 22, 9);
    const rnd = seeded(4);
    // Einstreuung (Chips)
    for (let i = 0; i < 2600; i++) {
      const c = rnd();
      ctx.fillStyle = c > 0.66 ? 'rgba(235,238,242,0.22)' : c > 0.33 ? 'rgba(30,34,40,0.22)' : 'rgba(120,140,165,0.2)';
      ctx.fillRect(rnd() * w, rnd() * h, 1.5 + rnd() * 2, 1.5 + rnd() * 2);
    }
    // Rollspuren und Kratzer
    scratches(ctx, w, h, 220, 41, 'rgba(255,255,255,0.06)');
    scratches(ctx, w, h, 120, 42, 'rgba(0,0,0,0.07)');
    // Dehnfuge
    ctx.fillStyle = 'rgba(30,32,36,0.45)';
    ctx.fillRect(0, h / 2 - 1, w, 2);
    ctx.fillRect(w / 2 - 1, 0, 2, h);
  });

/** Doppelboden im Serverraum, 60 x 60 cm Platten, teils gelocht (Kachel = 2,4 m) */
export const raisedFloor = (): Texture =>
  surfaceTexture(1024, 1024, (ctx, w, h) => {
    const n = 4;
    const s = w / n;
    const rnd = seeded(17);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const tone = 150 + rnd() * 10;
        ctx.fillStyle = `rgb(${tone},${tone + 6},${tone + 14})`;
        ctx.fillRect(i * s, j * s, s, s);
        if ((i === 1 || i === 2) && j % 2 === 0) {
          // Lochplatte (Kaltluft)
          for (let a = 18; a < s - 18; a += 14)
            for (let b = 18; b < s - 18; b += 14) {
              ctx.fillStyle = '#3e434a';
              ctx.beginPath();
              ctx.arc(i * s + a, j * s + b, 4, 0, Math.PI * 2);
              ctx.fill();
            }
        }
        // Kantenschutz (Kunststoffleiste) + Fase
        ctx.strokeStyle = '#3c4148';
        ctx.lineWidth = 6;
        ctx.strokeRect(i * s + 3, j * s + 3, s - 6, s - 6);
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(i * s + 7, j * s + 7, s - 14, s - 14);
      }
    mottle(ctx, 0.08, 18, 4);
    scratches(ctx, w, h, 140, 19, 'rgba(0,0,0,0.08)');
    noise(ctx, w, h, 10, 8);
  });

/** Rasterdecke 62,5 cm Mineralfaserplatten (Kachel = 2,5 m) */
export const ceilingTiles = (): Texture =>
  surfaceTexture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#d9dbde';
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded(2);
    // Fissurierung der Mineralfaserplatten
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = `rgba(140,144,150,${0.06 + rnd() * 0.1})`;
      const x = rnd() * w;
      const y = rnd() * h;
      ctx.fillRect(x, y, 1 + rnd() * 4, 1 + rnd() * 1.5);
    }
    noise(ctx, w, h, 10, 2);
    mottle(ctx, 0.05, 6, 4);
    // T-Profile: hell mit Schattenkante
    const n = 4;
    for (let i = 0; i <= n; i++) {
      const p = (i * w) / n;
      ctx.fillStyle = '#eef0f2';
      ctx.fillRect(p - 4, 0, 8, h);
      ctx.fillRect(0, p - 4, w, 8);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(p + 4, 0, 2, h);
      ctx.fillRect(0, p + 4, w, 2);
    }
  });

/** Wandputz / Raufaser, gestrichen */
export const wallPlaster = (r: number, g: number, b: number): Texture =>
  surfaceTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded(r + g);
    // Raufaser-Körnung
    for (let i = 0; i < 5200; i++) {
      const v = rnd();
      ctx.fillStyle = v > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.07)';
      const s = 0.8 + rnd() * 2.2;
      ctx.fillRect(rnd() * w, rnd() * h, s, s);
    }
    noise(ctx, w, h, 6, r + g);
    mottle(ctx, 0.04, r + b, 3);
  });

/** Holzfurnier (Eiche) für Tischplatten */
export const woodVeneer = (): Texture =>
  surfaceTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#b48a5a';
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded(55);
    for (let i = 0; i < 90; i++) {
      const y = rnd() * h;
      ctx.strokeStyle = `rgba(${90 + rnd() * 30},${55},${25},${0.08 + rnd() * 0.16})`;
      ctx.lineWidth = 0.6 + rnd() * 1.8;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.01 + i) * 4 + (rnd() - 0.5) * 1.5);
      ctx.stroke();
    }
    mottle(ctx, 0.1, 56, 3);
    noise(ctx, w, h, 8, 57);
  });

/** Gewebe (Polster, Bürostühle) */
export const fabricWeave = (): Texture =>
  surfaceTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#e4e4e4';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4)
      for (let x = 0; x < w; x += 4) {
        const on = ((x + y) / 4) % 2 === 0;
        ctx.fillStyle = on ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)';
        ctx.fillRect(x, y, on ? 4 : 2, on ? 2 : 4);
      }
    noise(ctx, w, h, 18, 61);
  });

/** Gebürstetes Metall (helle Basis, wird mit der Materialfarbe eingefärbt) */
export const brushedMetal = (): Texture =>
  surfaceTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#ececec';
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded(71);
    for (let i = 0; i < 900; i++) {
      const y = rnd() * h;
      ctx.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${rnd() * 0.06})` : `rgba(0,0,0,${rnd() * 0.05})`;
      ctx.fillRect(0, y, w, 0.6 + rnd());
    }
    scratches(ctx, w, h, 60, 72, 'rgba(255,255,255,0.08)');
  });

/** Feine Kunststoffnarbung (Gehäuse, Möbelkanten) */
export const plasticGrain = (): Texture =>
  surfaceTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded(81);
    for (let i = 0; i < 3000; i++) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
      ctx.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
    }
    mottle(ctx, 0.04, 82, 3);
  });

/** Tastatur-Draufsicht mit Tastenbeschriftung */
export const keyboardTop = (): Texture =>
  canvasTexture(
    1024,
    320,
    (ctx, w, h) => {
      ctx.fillStyle = '#121418';
      ctx.fillRect(0, 0, w, h);
      const rows = [
        ['Esc', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'ß', '´', '⌫'],
        ['⇥', 'Q', 'W', 'E', 'R', 'T', 'Z', 'U', 'I', 'O', 'P', 'Ü', '+', '↵'],
        ['⇪', 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'Ö', 'Ä', '#'],
        ['⇧', 'Y', 'X', 'C', 'V', 'B', 'N', 'M', ',', '.', '-', '⇧'],
        ['Strg', '⊞', 'Alt', '', 'AltGr', 'Fn', '≡', 'Strg'],
      ];
      const kh = (h - 28) / 5;
      const kw = (w - 32) / 15;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      rows.forEach((keys, r) => {
        let x = 16;
        keys.forEach((label, k) => {
          let width = kw - 6;
          if (r === 4 && k === 3) width = kw * 5.6;
          if ((r === 3 && (k === 0 || k === keys.length - 1)) || (r === 0 && k === keys.length - 1)) width = kw * 1.6;
          if (r === 2 && k === 0) width = kw * 1.4;
          const y = 14 + r * kh;
          const g = ctx.createLinearGradient(0, y, 0, y + kh - 6);
          g.addColorStop(0, '#30353d');
          g.addColorStop(1, '#22262c');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.roundRect(x, y, width, kh - 6, 6);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.07)';
          ctx.fillRect(x + 3, y + 2, width - 6, 2);
          if (label) {
            ctx.fillStyle = '#c8ced8';
            ctx.font = `500 ${label.length > 2 ? 15 : 20}px "Segoe UI", Arial, sans-serif`;
            ctx.fillText(label, x + width / 2, y + (kh - 6) / 2);
          }
          x += width + 6;
        });
      });
    },
    false,
  );

/** Leiterplatte (Mainboard/GPU/RAM) mit Leiterbahnen, Bauteilen und Bestückungsdruck */
export const pcbTexture = (base = '#1d4d33'): Texture =>
  canvasTexture(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      const rnd = seeded(21);
      // Leiterbahnen (rechtwinklig mit 45°-Knicken)
      ctx.strokeStyle = 'rgba(205,180,100,0.28)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 140; i++) {
        let x = rnd() * w;
        let y = rnd() * h;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let s = 0; s < 3; s++) {
          const l = 10 + rnd() * 60;
          const dir = Math.floor(rnd() * 4);
          if (dir === 0) x += l;
          else if (dir === 1) y += l;
          else if (dir === 2) {
            x += l * 0.7;
            y += l * 0.7;
          } else x -= l;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // Durchkontaktierungen
      ctx.fillStyle = 'rgba(215,190,110,0.55)';
      for (let i = 0; i < 260; i++) {
        ctx.beginPath();
        ctx.arc(rnd() * w, rnd() * h, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      // SMD-Bauteile, Chips
      for (let i = 0; i < 120; i++) {
        const c = rnd();
        ctx.fillStyle = c > 0.7 ? '#0c0d0f' : c > 0.4 ? '#a8a49a' : '#6b4a2a';
        ctx.fillRect(rnd() * w, rnd() * h, 3 + rnd() * 6, 2 + rnd() * 3);
      }
      for (let i = 0; i < 6; i++) {
        const x = rnd() * (w - 60);
        const y = rnd() * (h - 60);
        const s = 22 + rnd() * 30;
        ctx.fillStyle = '#111316';
        ctx.fillRect(x, y, s, s);
        ctx.fillStyle = 'rgba(200,200,190,0.5)';
        for (let p = 2; p < s; p += 4) {
          ctx.fillRect(x - 2, y + p, 2, 2);
          ctx.fillRect(x + s, y + p, 2, 2);
        }
      }
      // Bestückungsdruck
      ctx.fillStyle = 'rgba(240,240,235,0.55)';
      ctx.font = '600 10px Consolas, monospace';
      for (let i = 0; i < 24; i++) ctx.fillText(['R', 'C', 'U', 'L', 'Q'][i % 5] + Math.floor(rnd() * 200), rnd() * w, rnd() * h);
    },
    false,
  );

/** Text-Schild (Türschilder, Logos) */
export function labelTexture(
  lines: string[],
  opts: { w?: number; h?: number; bg?: string; fg?: string; accent?: string; font?: number; align?: CanvasTextAlign } = {},
): Texture {
  const { w = 512, h = 128, bg = '#1b2430', fg = '#e8eef6', accent = '#3b8cff', font = 44, align = 'left' } = opts;
  return canvasTexture(
    w,
    h,
    (ctx) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      if (accent) {
        ctx.fillStyle = accent;
        ctx.fillRect(0, 0, 10, h);
      }
      ctx.fillStyle = fg;
      ctx.textBaseline = 'middle';
      ctx.textAlign = align;
      const x = align === 'center' ? w / 2 : 34;
      lines.forEach((line, i) => {
        const size = i === 0 ? font : font * 0.55;
        ctx.font = `${i === 0 ? 600 : 400} ${size}px "Segoe UI", Inter, Arial, sans-serif`;
        if (i > 0) ctx.fillStyle = '#9fb0c4';
        const y = lines.length === 1 ? h / 2 : h * (0.38 + i * 0.32);
        ctx.fillText(line, x, y);
      });
    },
    false,
  );
}

/** Nächtliche Skyline: dunkler Himmel, beleuchtete Fenster, Straßenlicht */
export const skylineNight = (seed: number): Texture =>
  canvasTexture(
    512,
    512,
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#070b18');
      g.addColorStop(0.6, '#141c34');
      g.addColorStop(0.8, '#2a2836');
      g.addColorStop(1, '#1a1a20');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const rnd = seeded(seed + 1000);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      for (let i = 0; i < 40; i++) ctx.fillRect(rnd() * w, rnd() * h * 0.45, 1.4, 1.4);
      let x = 0;
      const r2 = seeded(seed);
      while (x < w) {
        const bw = 40 + r2() * 90;
        const bh = h * (0.25 + r2() * 0.4);
        r2();
        ctx.fillStyle = '#0d1018';
        ctx.fillRect(x, h - bh, bw, bh);
        for (let wy = h - bh + 10; wy < h - 10; wy += 16)
          for (let wx = x + 6; wx < x + bw - 8; wx += 12) {
            const lit = r2() > 0.35 && rnd() > 0.55;
            if (lit) {
              ctx.fillStyle = rnd() > 0.3 ? 'rgba(255,214,140,0.9)' : 'rgba(170,200,255,0.8)';
              ctx.fillRect(wx, wy, 6, 8);
            }
          }
        x += bw + 4;
      }
      const glow = ctx.createLinearGradient(0, h * 0.85, 0, h);
      glow.addColorStop(0, 'rgba(255,170,80,0)');
      glow.addColorStop(1, 'rgba(255,170,80,0.35)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, h * 0.85, w, h * 0.15);
    },
    false,
  );

/** Skyline bei Tag für Fensterflächen (Himmel mit Wolken, Gebäude mit Fensterreihen, Bäume) */
export const skyline = (seed: number): Texture =>
  canvasTexture(
    1024,
    1024,
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#6f9fd8');
      g.addColorStop(0.5, '#b9d2ec');
      g.addColorStop(0.72, '#e6e4dc');
      g.addColorStop(1, '#8c949e');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const rnd = seeded(seed);
      // Wolken
      for (let i = 0; i < 18; i++) {
        const cx = rnd() * w;
        const cy = h * (0.08 + rnd() * 0.3);
        for (let k = 0; k < 6; k++) {
          const r = 30 + rnd() * 60;
          const cg = ctx.createRadialGradient(cx + k * 30, cy + (rnd() - 0.5) * 20, 0, cx + k * 30, cy, r);
          cg.addColorStop(0, 'rgba(255,255,255,0.55)');
          cg.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = cg;
          ctx.fillRect(cx + k * 30 - r, cy - r, r * 2, r * 2);
        }
      }
      // Hintere Gebäudereihe (dunstig), vordere Reihe mit Details
      for (const [layer, haze] of [[0, 0.55], [1, 0]] as const) {
        let x = -rnd() * 60;
        while (x < w) {
          const bw = 80 + rnd() * 180;
          const bh = h * (layer === 0 ? 0.3 + rnd() * 0.25 : 0.18 + rnd() * 0.3);
          const shade = 105 + rnd() * 60;
          const top = h - bh;
          const bg = ctx.createLinearGradient(x, 0, x + bw, 0);
          bg.addColorStop(0, `rgb(${shade - 18},${shade - 6},${shade + 12})`);
          bg.addColorStop(1, `rgb(${shade - 38},${shade - 26},${shade - 8})`);
          ctx.fillStyle = bg;
          ctx.fillRect(x, top, bw, bh);
          if (haze) {
            ctx.fillStyle = `rgba(200,215,230,${haze})`;
            ctx.fillRect(x, top, bw, bh);
          } else {
            for (let wy = top + 14; wy < h - 14; wy += 26)
              for (let wx = x + 10; wx < x + bw - 16; wx += 20) {
                ctx.fillStyle = rnd() > 0.3 ? 'rgba(170,200,230,0.55)' : 'rgba(60,75,95,0.6)';
                ctx.fillRect(wx, wy, 12, 15);
              }
            ctx.fillStyle = 'rgba(0,0,0,0.12)';
            ctx.fillRect(x, top, bw, 6);
          }
          x += bw + 6 + rnd() * 20;
        }
      }
      // Bäume im Vordergrund
      for (let i = 0; i < 16; i++) {
        const tx = rnd() * w;
        const r = 50 + rnd() * 70;
        const tg = ctx.createRadialGradient(tx - r * 0.3, h - r * 0.9, r * 0.1, tx, h - r * 0.6, r);
        tg.addColorStop(0, `rgb(${90 + rnd() * 30},${130 + rnd() * 30},70)`);
        tg.addColorStop(1, `rgb(${40 + rnd() * 20},${75 + rnd() * 20},45)`);
        ctx.fillStyle = tg;
        ctx.beginPath();
        ctx.arc(tx, h - r * 0.5, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    false,
  );

// ---------------------------------------------------------------- Detailkarten + Qualität

export interface DetailOptions {
  /** Stärke der Normalkarte (Höhe = Helligkeit der Farbtextur) */
  normal?: number;
  /** Rauheitsbereich (min, max) – dunkle Stellen (Fugen) rauer, sofern nicht invertiert */
  rough?: [number, number];
  /** helle Stellen sind rauer (z. B. Kratzer auf glatten Flächen) */
  roughBright?: boolean;
}

/** Abgeleitete Karten je Quell-Canvas: eine Normalkarte (Stärke über material.normalScale) und
 * Rauheitskarten je Verhältnis min/max – geteilt von allen Materialien mit derselben Farbtextur. */
interface Derived {
  version: number;
  lum: Float32Array;
  normal: HTMLCanvasElement;
  normalTex: CanvasTexture;
  rough: Map<string, CanvasTexture>;
  /** Kopien mit eigener Wiederholung (teilen das Bild der Basistexturen) */
  clones: Texture[];
}
const derived = new Map<HTMLCanvasElement, Derived>();

interface DetailEntry {
  mat: MeshStandardMaterial;
  baseRoughness: number;
  opts: Required<DetailOptions>;
  normalTex: Texture | null;
  roughTex: Texture | null;
  /** Foto-PBR-Satz (Normal-/Rauheitskarte aus der Datei statt abgeleitet) */
  photo?: { normal: Texture; rough: Texture; scale: number };
}
const detailEntries: DetailEntry[] = [];
let detailMaps = false;

const wearGrid = (() => {
  const n = valueNoise(97, 5);
  const g = new Float32Array(64 * 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) g[y * 64 + x] = n(x / 64, y / 64);
  return g;
})();

function luminance(src: HTMLCanvasElement): Float32Array {
  const w = src.width;
  const h = src.height;
  const data = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h);
  for (let i = 0, j = 0; i < lum.length; i++, j += 4) lum[i] = (data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114) / 255;
  return lum;
}

/** Normalkarte (Sobel, kachelbar) in die Canvas schreiben */
function paintNormal(lum: Float32Array, w: number, h: number, out: HTMLCanvasElement): void {
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const s = (w / 512) * 2;
  for (let y = 0; y < h; y++) {
    const up = ((y - 1 + h) % h) * w;
    const mid = y * w;
    const dn = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const l = (x - 1 + w) % w;
      const r = (x + 1) % w;
      const dx = lum[up + r] + 2 * lum[mid + r] + lum[dn + r] - lum[up + l] - 2 * lum[mid + l] - lum[dn + l];
      const dy = lum[dn + l] + 2 * lum[dn + x] + lum[dn + r] - lum[up + l] - 2 * lum[up + x] - lum[up + r];
      const nx = -dx * s;
      const ny = dy * s;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const i = (mid + x) * 4;
      d[i] = (nx * inv * 0.5 + 0.5) * 255;
      d[i + 1] = (ny * inv * 0.5 + 0.5) * 255;
      d[i + 2] = (inv * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Rauheitskarte: Wert = (ratio + (1 − ratio) · t), Material-Rauheit = Maximum */
function paintRough(lum: Float32Array, w: number, h: number, ratio: number, bright: boolean, out: HTMLCanvasElement): void {
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const wy = ((y * 64) / h) | 0;
    for (let x = 0; x < w; x++) {
      const l = lum[y * w + x];
      const t = Math.min(1, Math.max(0, (bright ? l : 1 - l) * 0.65 + wearGrid[wy * 64 + (((x * 64) / w) | 0)] * 0.35));
      const v = (ratio + (1 - ratio) * t) * 255;
      const i = (y * w + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

const linearTex = (c: HTMLCanvasElement): CanvasTexture => {
  const t = new CanvasTexture(c);
  t.colorSpace = NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = anisotropy;
  allTextures.add(t);
  return t;
};

function derivedFor(src: HTMLCanvasElement): Derived {
  const version = scalable.get(src)?.version ?? 0;
  let d = derived.get(src);
  if (!d) {
    const lum = luminance(src);
    const normal = document.createElement('canvas');
    paintNormal(lum, src.width, src.height, normal);
    d = { version, lum, normal, normalTex: linearTex(normal), rough: new Map(), clones: [] };
    derived.set(src, d);
  } else if (d.version !== version) {
    // Quelle wurde in anderer Auflösung neu gezeichnet → Karten neu berechnen
    d.version = version;
    d.lum = luminance(src);
    paintNormal(d.lum, src.width, src.height, d.normal);
    for (const [key, t] of d.rough) {
      const [ratio, bright] = key.split('|');
      paintRough(d.lum, src.width, src.height, Number(ratio), bright === '1', t.image as HTMLCanvasElement);
    }
    for (const t of [d.normalTex, ...d.rough.values(), ...d.clones]) {
      t.dispose();
      t.needsUpdate = true;
    }
  }
  return d;
}

/**
 * Material erhält ab Texturqualität „Hoch“ eine aus seiner Farbtextur abgeleitete Normal- und
 * Rauheitskarte (gleiche Wiederholung). Darunter bleibt es bei der festen Rauheit.
 */
export function registerDetail(mat: MeshStandardMaterial, opts: DetailOptions = {}): MeshStandardMaterial {
  const map = mat.map;
  if (!map) return mat;
  const full: Required<DetailOptions> = { normal: opts.normal ?? 1, rough: opts.rough ?? [mat.roughness * 0.8, Math.min(1, mat.roughness * 1.15)], roughBright: opts.roughBright ?? false };
  const entry: DetailEntry = { mat, baseRoughness: mat.roughness, opts: full, normalTex: null, roughTex: null };
  detailEntries.push(entry);
  if (detailMaps) queueDetail(entry);
  return mat;
}

/**
 * Detailkarten werden nicht beim Aufbau berechnet, sondern in kleinen Portionen danach
 * (≤ 12 ms je Durchgang) – der Ladebildschirm bleibt kurz, die Struktur „blendet“ kurz danach ein.
 */
const pending = new Set<DetailEntry>();
let pumping = false;
function queueDetail(e: DetailEntry): void {
  pending.add(e);
  if (pumping) return;
  pumping = true;
  const pump = () => {
    const t0 = performance.now();
    for (const p of pending) {
      pending.delete(p);
      if (detailMaps) enableDetail(p);
      if (performance.now() - t0 > 12) break;
    }
    if (pending.size) setTimeout(pump, 0);
    else pumping = false;
  };
  setTimeout(pump, 0);
}

/** Noch ausstehende Detailkarten (für Tests/Diagnose) */
export const pendingDetails = (): number => pending.size;

function enableDetail(e: DetailEntry): void {
  if (e.photo) {
    const m = e.mat;
    if (m.normalMap !== e.photo.normal) {
      m.normalMap = e.photo.normal;
      m.normalScale.set(e.photo.scale, e.photo.scale);
      m.roughnessMap = e.photo.rough;
      m.roughness = 1;
      m.needsUpdate = true;
    }
    return;
  }
  const map = e.mat.map!;
  const src = map.image as HTMLCanvasElement;
  const d = derivedFor(src);
  const [rmin, rmax] = e.opts.rough;
  const ratio = Math.round((rmin / Math.max(0.01, rmax)) * 20) / 20;
  const key = `${ratio}|${e.opts.roughBright ? 1 : 0}`;
  let rough = d.rough.get(key);
  if (!rough) {
    const c = document.createElement('canvas');
    paintRough(d.lum, src.width, src.height, ratio, e.opts.roughBright, c);
    d.rough.set(key, (rough = linearTex(c)));
  }
  if (!e.normalTex) {
    const copy = (base: Texture) => {
      const t = base.clone();
      t.repeat.copy(map.repeat);
      t.offset.copy(map.offset);
      t.wrapS = map.wrapS;
      t.wrapT = map.wrapT;
      t.needsUpdate = true;
      d.clones.push(t);
      allTextures.add(t);
      return t;
    };
    e.normalTex = copy(d.normalTex);
    e.roughTex = copy(rough);
  }
  const m = e.mat;
  if (m.normalMap !== e.normalTex) {
    m.normalMap = e.normalTex;
    m.normalScale.set(e.opts.normal, e.opts.normal);
    m.roughnessMap = e.roughTex;
    m.roughness = rmax;
    m.needsUpdate = true;
  }
}

function disableDetail(e: DetailEntry): void {
  const m = e.mat;
  if (m.normalMap) {
    m.normalMap = null;
    m.roughnessMap = null;
    m.roughness = e.baseRoughness;
    m.needsUpdate = true;
  }
}

/** Texturqualität umsetzen: Auflösung neu zeichnen, Detailkarten an/aus, Anisotropie */
export function applyTextureQuality(q: { scale: number; detailMaps: boolean; anisotropy: number }): void {
  const scaleChanged = q.scale !== textureScale;
  if (scaleChanged) {
    textureScale = q.scale;
    for (const entry of scalable.values()) {
      paint(entry);
      for (const t of entry.textures) {
        t.dispose();
        t.needsUpdate = true;
      }
    }
  }
  detailMaps = q.detailMaps;
  for (const e of detailEntries) {
    if (detailMaps) {
      if (e.mat.normalMap !== e.normalTex || !e.normalTex || scaleChanged) queueDetail(e);
    } else {
      pending.delete(e);
      disableDetail(e);
    }
  }
  const an = Math.max(1, Math.min(maxAnisotropy, q.anisotropy));
  if (an !== anisotropy) {
    anisotropy = an;
    for (const t of allTextures) {
      t.anisotropy = an;
      t.needsUpdate = true;
    }
  }
}

/** Für die Leistungsanzeige/Tests: Anzahl skalierbarer Texturen und aktuelle Pixelzahl */
export function textureStats(): { surfaces: number; pixels: number; detailMaterials: number; scale: number } {
  let pixels = 0;
  for (const e of scalable.values()) pixels += e.canvas.width * e.canvas.height;
  return { surfaces: scalable.size, pixels, detailMaterials: detailEntries.filter((e) => e.mat.normalMap).length, scale: textureScale };
}

// ------------------------------------------------------------------ Fototexturen (CC0, Poly Haven)
/**
 * Fotografierte PBR-Oberfläche (Farbe, Normal-, Rauheitskarte; 1k-JPG unter `public/assets/textures`) statt der
 * gezeichneten Canvas-Textur. Lädt im Hintergrund; bis dahin bleibt die prozedurale Textur sichtbar. Normal-/Rauheits-
 * karte folgen der Einstellung „Detailkarten“ wie bisher. `repeat` = Wiederholungen je UV-Einheit des Materials.
 */
export function usePhotoTextures(mat: MeshStandardMaterial, set: { name: string; repeat: number; normal?: number; tint?: number }): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  const loader = new TextureLoader();
  const base = `${import.meta.env.BASE_URL}assets/textures/${set.name}`;
  const load = (kind: string, color: boolean) =>
    loader.loadAsync(`${base}_${kind}_1k.jpg`).then((t) => {
      t.wrapS = t.wrapT = RepeatWrapping;
      t.repeat.set(set.repeat, set.repeat);
      t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
      t.anisotropy = anisotropy;
      allTextures.add(t);
      return t;
    });
  return Promise.all([load('diff', true), load('nor_gl', false), load('rough', false)])
    .then(([diff, normal, rough]) => {
      mat.map = diff;
      if (set.tint !== undefined) mat.color.setScalar(set.tint);
      mat.needsUpdate = true;
      const entry = detailEntries.find((e) => e.mat === mat);
      if (!entry) return;
      entry.photo = { normal, rough, scale: set.normal ?? 1 };
      entry.normalTex = normal;
      entry.roughTex = rough;
      pending.delete(entry);
      if (detailMaps) enableDetail(entry);
    })
    .catch((e) => console.warn(`Fototextur ${set.name} nicht geladen – prozedurale Textur bleibt`, e));
}
