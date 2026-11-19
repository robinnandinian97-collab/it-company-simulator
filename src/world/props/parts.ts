import { BoxGeometry, type BufferGeometry, Group, Mesh, MeshStandardMaterial, TorusGeometry, type Material, type Texture } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Materials } from '../materials';
import { box, cyl, group } from '../helpers';
import { addSpinner } from '../animation';
import { canvasTexture } from '../textures';

/**
 * Wiederverwendbare Hardware-Bauteile (Lüfter, Lochblech, Anschlüsse). Lüfterflügel sind je Lüfter
 * EIN zusammengefasstes Mesh (ein Draw Call) und drehen über animation.ts.
 * Ausrichtung: Luftstrom entlang lokal ±Z, Mittelpunkt im Ursprung.
 */

const rotorCache = new Map<string, BufferGeometry>();
function rotorGeometry(r: number, blades: number): BufferGeometry {
  const key = `${r.toFixed(3)}|${blades}`;
  let g = rotorCache.get(key);
  if (!g) {
    const parts: BufferGeometry[] = [];
    for (let i = 0; i < blades; i++) {
      const b = new BoxGeometry(r * 0.36, r * 0.78, r * 0.05);
      b.translate(0, r * 0.52, 0);
      b.rotateY(0.45); // Anstellwinkel
      b.rotateZ((i / blades) * Math.PI * 2);
      parts.push(b.toNonIndexed());
      b.dispose();
    }
    g = mergeGeometries(parts)!;
    for (const p of parts) p.dispose();
    rotorCache.set(key, g);
  }
  return g;
}

/** Flügelsatz (ein Mesh); speed > 0 → dreht (vom Batching ausgenommen), 0 → stehend (batchbar) */
export function fanRotor(r: number, mat: Material, speed = 6, blades = 7): Mesh {
  const rotor = new Mesh(rotorGeometry(r, blades), mat);
  rotor.castShadow = false;
  rotor.receiveShadow = false;
  if (speed > 0) addSpinner(rotor, speed, 'z');
  return rotor;
}

const ringCache = new Map<string, TorusGeometry>();
const ringGeo = (r: number, t: number) => {
  const key = `${r}|${t}`;
  let g = ringCache.get(key);
  if (!g) ringCache.set(key, (g = new TorusGeometry(r, t, 6, 28)));
  return g;
};

/**
 * Gehäuselüfter (quadratischer Rahmen, Nabe, Flügel, optional RGB-Ring).
 * size = Kantenlänge (0.12 = 120 mm).
 */
export function caseFan(m: Materials, size = 0.12, opts: { rgb?: boolean; spin?: number; depth?: number } = {}): Group {
  const g = group('caseFan');
  const d = opts.depth ?? 0.025;
  const s = size;
  const t = s * 0.07;
  // Rahmen aus vier Leisten
  box(s, t, d, m.plasticBlack, 0, s / 2 - t / 2, 0, g, { cast: false });
  box(s, t, d, m.plasticBlack, 0, -s / 2 + t / 2, 0, g, { cast: false });
  box(t, s - 2 * t, d, m.plasticBlack, s / 2 - t / 2, 0, 0, g, { cast: false });
  box(t, s - 2 * t, d, m.plasticBlack, -s / 2 + t / 2, 0, 0, g, { cast: false });
  if (opts.rgb) {
    const ring = new Mesh(ringGeo(s * 0.44, s * 0.018), m.rgbGlow);
    ring.position.z = d * 0.3;
    g.add(ring);
  }
  const hub = cyl(s * 0.16, s * 0.16, d * 0.9, opts.rgb ? m.plasticGrey : m.plasticBlack, 0, 0, 0, g, { rx: Math.PI / 2, seg: 16, cast: false });
  hub.receiveShadow = false;
  const rotor = fanRotor(s * 0.46, opts.rgb ? fanBladeLight : m.plasticBlack, opts.spin ?? 7);
  g.add(rotor);
  return g;
}

/** halbtransparent wirkende, helle Flügel für RGB-Lüfter (ohne echte Transparenz → bleibt batchbar/billig) */
const fanBladeLight = new MeshStandardMaterial({ color: 0xb8c4d8, roughness: 0.35, emissive: 0x2a3a66, emissiveIntensity: 0.6 });

/** Lochblech-/Mesh-Front (dunkel, feine Rautenlöcher) */
let meshTex: Texture | null = null;
export function meshFrontMaterial(): MeshStandardMaterial {
  meshTex ??= canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#26292e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#07080a';
    for (let y = 0; y < h; y += 8)
      for (let x = (y / 8) % 2 ? 4 : 0; x < w; x += 8) {
        ctx.beginPath();
        ctx.moveTo(x + 4, y + 1);
        ctx.lineTo(x + 7, y + 4);
        ctx.lineTo(x + 4, y + 7);
        ctx.lineTo(x + 1, y + 4);
        ctx.fill();
      }
  });
  return meshMat ??= new MeshStandardMaterial({ map: meshTex, roughness: 0.6, metalness: 0.4 });
}
let meshMat: MeshStandardMaterial | null = null;

/** Lüftungsgitter (helle Geräte, z. B. Drucker, USV) */
let grilleMat: MeshStandardMaterial | null = null;
export function grilleMaterial(): MeshStandardMaterial {
  grilleMat ??= new MeshStandardMaterial({
    map: canvasTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#2a2d33';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0a0b0d';
      for (let y = 4; y < h; y += 10) ctx.fillRect(4, y, w - 8, 5);
    }),
    roughness: 0.6,
    metalness: 0.3,
  });
  return grilleMat;
}

/** USB-A-Buchse (Vorderseite +Z), blau = USB 3 */
export function usbPort(m: Materials, parent: Group, x: number, y: number, z: number, usb3 = true): void {
  box(0.013, 0.006, 0.004, m.metalLight, x, y, z, parent, { cast: false });
  box(0.011, 0.002, 0.0045, usb3 ? m.blueAccent : m.plasticBlack, x, y - 0.0008, z, parent, { cast: false });
}
