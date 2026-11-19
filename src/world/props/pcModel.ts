import { Group } from 'three';
import type { Materials } from '../materials';
import { box, cyl, group } from '../helpers';
import { caseFan, fanRotor } from './parts';
import { part, type PcBuild, type SlotId } from '@/systems/pcbuild/rules';

/**
 * 3D-Modell eines PCs im Aufbau. Wird aus dem Bau-Zustand erzeugt – jedes
 * eingebaute Teil erscheint an seinem realen Platz.
 * Ursprung = Unterseite Mitte, offene Seite (ohne Seitenteil) = lokal +X, Front = +Z.
 */
export function buildPcModel(m: Materials, b: PcBuild | null): Group {
  const g = group('pcBuild');
  const pc = b ? part(b, 'case') : undefined;
  if (!b || !pc) return g;

  const small = pc.id === 'case-mini';
  const w = small ? 0.2 : 0.21;
  const h = small ? 0.38 : 0.46;
  const d = small ? 0.38 : 0.45;

  // Gehäuse (ohne rechtes Seitenteil)
  box(0.005, h, d, m.metalDark, -w / 2, h / 2, 0, g);
  box(w, 0.005, d, m.metalDark, 0, 0.0025, 0, g);
  box(w, 0.005, d, m.metalDark, 0, h - 0.0025, 0, g);
  box(w, h, 0.012, m.plasticBlack, 0, h / 2, d / 2, g);
  box(w, h, 0.005, m.metalDark, 0, h / 2, -d / 2, g);
  box(0.012, 0.012, 0.004, m.ledBlue, 0.04, h - 0.03, d / 2 + 0.007, g, { cast: false });
  // Gummifüße
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.03, 0.01, 0.03, m.rubber, sx * 0.07, -0.005, sz * (d / 2 - 0.05), g, { cast: false });

  const mb = part(b, 'mainboard');
  const boardX = -w / 2 + 0.012;
  const top = h - 0.035;
  const rear = -d / 2 + 0.03;
  if (mb) {
    const bh = mb.formFactor === 'ATX' ? 0.305 : 0.244;
    const bz = 0.244;
    box(0.004, bh, bz, m.pcb, boardX, top - bh / 2, rear + bz / 2, g);
    // I/O-Blende hinten
    box(0.04, 0.16, 0.004, m.metalLight, boardX + 0.02, top - 0.09, -d / 2 + 0.004, g);
    // CPU-Sockel
    box(0.006, 0.05, 0.05, m.metalLight, boardX + 0.004, top - 0.075, rear + 0.085, g);
    // RAM-Slots
    for (let i = 0; i < (mb.ramSlots ?? 4); i++) box(0.008, 0.135, 0.006, i % 2 ? m.plasticGrey : m.plasticBlack, boardX + 0.005, top - 0.075, rear + 0.14 + i * 0.012, g);
    // PCIe-Slot
    box(0.008, 0.009, 0.09, m.plasticBlack, boardX + 0.005, top - 0.18, rear + 0.06, g);
    // VRM-Kühlkörper
    box(0.025, 0.09, 0.02, m.metalDark, boardX + 0.014, top - 0.07, rear + 0.035, g);
  }

  const cpu = part(b, 'cpu');
  if (cpu) box(0.004, 0.04, 0.04, m.aluminum, boardX + 0.009, top - 0.075, rear + 0.085, g);
  if (b.parts.paste && !b.parts.cooler) box(0.002, 0.016, 0.016, m.plasticGrey, boardX + 0.012, top - 0.075, rear + 0.085, g, { cast: false });

  const cooler = part(b, 'cooler');
  if (cooler) {
    if (cooler.id === 'cooler-tower') {
      // Lamellenpaket, Heatpipes, 120-mm-Lüfter (dreht)
      for (let i = 0; i < 12; i++) box(0.12, 0.125, 0.0015, m.aluminum, boardX + 0.075, top - 0.075, rear + 0.069 + i * 0.003, g, { cast: i % 4 === 0 });
      for (let i = 0; i < 4; i++) box(0.11, 0.006, 0.006, m.copper, boardX + 0.07, top - 0.13 + i * 0.035, rear + 0.065, g, { cast: false });
      const fan = caseFan(m, 0.12, { rgb: true, spin: 10, depth: 0.022 });
      fan.position.set(boardX + 0.075, top - 0.075, rear + 0.117);
      g.add(fan);
    } else {
      cyl(0.045, 0.045, 0.03, m.aluminum, boardX + 0.025, top - 0.075, rear + 0.085, g, { rz: Math.PI / 2, seg: 24 });
      cyl(0.043, 0.043, 0.006, m.plasticBlack, boardX + 0.042, top - 0.075, rear + 0.085, g, { rz: Math.PI / 2, seg: 24 });
      const blades = fanRotor(0.04, m.plasticBlack, 11);
      const holder = group('fanHolder');
      holder.rotation.y = Math.PI / 2;
      holder.position.set(boardX + 0.05, top - 0.075, rear + 0.085);
      holder.add(blades);
      g.add(holder);
    }
  }

  // RAM-Module
  for (let i = 0; i < 4; i++) {
    if (!b.parts[`ram${i}` as SlotId]) continue;
    box(0.031, 0.133, 0.005, m.metalDark, boardX + 0.02, top - 0.075, rear + 0.14 + i * 0.012, g);
    box(0.004, 0.128, 0.0055, m.rgbGlow, boardX + 0.037, top - 0.075, rear + 0.14 + i * 0.012, g, { cast: false });
  }

  // M.2-SSDs
  for (let i = 0; i < 2; i++) {
    if (!b.parts[`m2${i}` as SlotId]) continue;
    box(0.004, 0.022, 0.08, m.pcbDark, boardX + 0.006, top - 0.14 - i * 0.07, rear + 0.11, g);
    box(0.003, 0.016, 0.03, m.plasticBlack, boardX + 0.009, top - 0.14 - i * 0.07, rear + 0.1, g, { cast: false });
  }

  // Grafikkarte
  const gpu = part(b, 'gpu');
  if (gpu) {
    const len = (gpu.length ?? 240) / 1000;
    box(0.11, 0.042, len, m.plasticBlack, boardX + 0.062, top - 0.205, rear - 0.01 + len / 2, g);
    box(0.112, 0.004, len - 0.02, m.metalDark, boardX + 0.062, top - 0.183, rear - 0.01 + len / 2, g, { cast: false });
    box(0.003, 0.008, len * 0.6, m.rgbGlow, boardX + 0.118, top - 0.195, rear - 0.01 + len / 2, g, { cast: false });
    const fans = len > 0.28 ? 3 : 2;
    for (let i = 0; i < fans; i++) {
      const fz = rear + 0.04 + (i * (len - 0.08)) / Math.max(1, fans - 1);
      cyl(0.037, 0.037, 0.003, m.plasticGrey, boardX + 0.062, top - 0.2265, fz, g, { seg: 20, cast: false });
      const holder = group('fanHolder');
      holder.rotation.x = Math.PI / 2;
      holder.position.set(boardX + 0.062, top - 0.229, fz);
      holder.add(fanRotor(0.033, m.plasticBlack, 8 + i));
      g.add(holder);
    }
    box(0.004, 0.06, 0.012, m.metalLight, boardX + 0.04, top - 0.2, -d / 2 + 0.01, g);
  }

  // Netzteil
  if (part(b, 'psu')) {
    box(w - 0.03, 0.085, 0.15, m.plasticBlack, 0.005, 0.05, -d / 2 + 0.085, g);
    box(0.004, 0.06, 0.06, m.metalDark, w / 2 - 0.016, 0.05, -d / 2 + 0.085, g, { cast: false });
    // Kabelbündel zum Mainboard
    if (mb) box(0.03, 0.12, 0.02, m.plasticBlack, boardX + 0.03, 0.15, rear + 0.24, g);
  }

  // Festplatten im Laufwerkskäfig
  if (b.parts.sata0 || b.parts.sata1) box(0.105, 0.075, 0.155, m.steelGrey, 0.04, 0.095, d / 2 - 0.1, g);
  for (let i = 0; i < 2; i++) {
    if (!b.parts[`sata${i}` as SlotId]) continue;
    box(0.1, 0.026, 0.147, m.aluminum, 0.04, 0.075 + i * 0.035, d / 2 - 0.1, g);
  }

  // Gehäuselüfter (Front)
  for (let i = 0; i < 3; i++) {
    if (!b.parts[`fan${i}` as SlotId]) continue;
    const fan = caseFan(m, 0.12, { rgb: true, spin: 7 + i * 0.5 });
    fan.position.set(0, h - 0.11 - i * 0.125, d / 2 - 0.026);
    g.add(fan);
  }
  return g;
}
