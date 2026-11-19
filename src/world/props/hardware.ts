import type { Group } from 'three';
import type { Materials } from '../materials';
import { box, boxOn, cyl, group } from '../helpers';
import { fanRotor, grilleMaterial } from './parts';

/** Einzelne PC-Komponenten und Werkzeuge für die Werkstatt. */

/** Mainboard flach liegend (ATX 30,5 x 24,4 cm) */
export function mainboard(m: Materials): Group {
  const g = group('mainboard');
  box(0.305, 0.004, 0.244, m.pcb, 0, 0.002, 0, g);
  // CPU-Sockel mit Spannrahmen und Hebel
  box(0.055, 0.004, 0.055, m.plasticBlack, -0.02, 0.006, -0.03, g);
  box(0.045, 0.003, 0.045, m.metalLight, -0.02, 0.009, -0.03, g);
  box(0.003, 0.003, 0.05, m.metalLight, 0.012, 0.009, -0.03, g, { cast: false });
  // RAM-Slots mit Haltelaschen
  for (let i = 0; i < 4; i++) {
    box(0.006, 0.008, 0.135, i % 2 ? m.plasticGrey : m.plasticBlack, 0.06 + i * 0.012, 0.008, -0.03, g);
    for (const sz of [-1, 1]) box(0.007, 0.01, 0.006, m.plasticWhite, 0.06 + i * 0.012, 0.009, -0.03 + sz * 0.07, g, { cast: false });
  }
  // PCIe-Slots (oberster verstärkt)
  for (let i = 0; i < 3; i++) box(0.09, 0.009, 0.008, i === 0 ? m.metalLight : m.plasticBlack, -0.06, 0.008, 0.06 + i * 0.03, g);
  // M.2-Steckplatz mit Kühlblech
  box(0.08, 0.006, 0.024, m.metalDark, 0.0, 0.007, 0.045, g, { cast: false });
  // VRM-Kühlkörper mit Lamellen, I/O-Abdeckung, Chipsatz-Kühler
  box(0.02, 0.025, 0.09, m.metalDark, -0.08, 0.016, -0.06, g);
  for (let i = 0; i < 4; i++) box(0.022, 0.004, 0.09, m.metalLight, -0.08, 0.03, -0.06, g, { cast: false }).position.x = -0.087 + i * 0.005;
  box(0.05, 0.03, 0.15, m.metalDark, -0.13, 0.019, -0.03, g);
  box(0.03, 0.012, 0.03, m.metalDark, 0.03, 0.01, 0.07, g);
  box(0.016, 0.0015, 0.016, m.rgbGlow, 0.03, 0.017, 0.07, g, { cast: false });
  // 24-Pin-Stromanschluss, Kondensatoren, CMOS-Batterie
  box(0.008, 0.012, 0.05, m.plasticWhite, 0.145, 0.009, -0.03, g);
  for (let i = 0; i < 6; i++) cyl(0.0035, 0.0035, 0.01, m.metalDark, -0.05 + i * 0.008, 0.009, -0.065, g, { seg: 8, cast: false });
  cyl(0.01, 0.01, 0.003, m.metalLight, 0.0, 0.006, 0.1, g, { seg: 16, cast: false });
  return g;
}

/** Grafikkarte flach liegend: Kühlerverkleidung, zwei Lüfter, Backplate, Goldkontakte, Slotblech */
export function gpu(m: Materials): Group {
  const g = group('gpu');
  box(0.27, 0.004, 0.115, m.pcbDark, 0, 0.002, 0, g);
  box(0.26, 0.026, 0.11, m.aluminum, 0.004, 0.017, 0, g); // Kühlrippen
  box(0.272, 0.016, 0.117, m.plasticBlack, 0.0, 0.037, 0, g); // Verkleidung
  box(0.004, 0.006, 0.11, m.rgbGlow, 0.13, 0.04, 0, g, { cast: false });
  for (const x of [-0.065, 0.065]) {
    cyl(0.047, 0.047, 0.004, m.plasticBlack, x, 0.046, 0, g, { seg: 28 });
    const blades = fanRotor(0.04, m.plasticGrey, 0);
    blades.rotation.x = -Math.PI / 2;
    blades.position.set(x, 0.048, 0);
    g.add(blades);
    cyl(0.013, 0.013, 0.004, m.plasticGrey, x, 0.05, 0, g, { seg: 14 });
  }
  box(0.27, 0.002, 0.115, m.metalDark, 0, -0.001, 0, g, { cast: false }); // Backplate
  box(0.08, 0.004, 0.012, m.gold, 0.0, 0.002, -0.062, g, { cast: false });
  box(0.004, 0.05, 0.12, m.metalLight, -0.137, 0.025, 0, g);
  for (let i = 0; i < 3; i++) box(0.005, 0.012, 0.018, m.plasticBlack, -0.14, 0.03, -0.035 + i * 0.03, g, { cast: false });
  box(0.024, 0.012, 0.008, m.plasticBlack, 0.1, 0.047, -0.052, g, { cast: false }); // Stromanschluss
  return g;
}

/** RAM-Riegel (DIMM) mit Heatspreader, Chips und Goldkontakten */
export function ramStick(m: Materials): Group {
  const g = group('ram');
  box(0.133, 0.031, 0.002, m.pcbDark, 0, 0.0155, 0, g);
  for (let i = 0; i < 8; i++) box(0.011, 0.009, 0.0025, m.plasticBlack, -0.056 + i * 0.016, 0.016, 0, g, { cast: false });
  box(0.128, 0.026, 0.006, m.metalDark, 0, 0.018, 0, g);
  box(0.128, 0.003, 0.0065, m.rgbGlow, 0, 0.0305, 0, g, { cast: false });
  box(0.12, 0.004, 0.0026, m.gold, 0, 0.002, 0, g, { cast: false });
  box(0.003, 0.005, 0.0027, m.pcbDark, -0.012, 0.0025, 0, g, { cast: false }); // Kerbe
  return g;
}

/** M.2-SSD (2280) */
export function m2Ssd(m: Materials): Group {
  const g = group('m2');
  box(0.08, 0.0015, 0.022, m.pcbDark, 0, 0.00075, 0, g);
  box(0.02, 0.0015, 0.016, m.plasticBlack, -0.02, 0.0022, 0, g, { cast: false });
  box(0.016, 0.0015, 0.016, m.plasticBlack, 0.005, 0.0022, 0, g, { cast: false });
  box(0.014, 0.0015, 0.012, m.plasticBlack, 0.027, 0.0022, 0, g, { cast: false });
  box(0.005, 0.0016, 0.02, m.gold, 0.0375, 0.0008, 0, g, { cast: false });
  return g;
}

/** 2,5"-SATA-SSD */
export function sataSsd(m: Materials): Group {
  const g = group('sataSsd');
  box(0.1, 0.007, 0.07, m.aluminum, 0, 0.0035, 0, g);
  box(0.06, 0.0005, 0.04, m.plasticBlack, 0.005, 0.0072, 0, g, { cast: false });
  box(0.004, 0.005, 0.03, m.plasticBlack, -0.051, 0.0035, 0.01, g, { cast: false });
  return g;
}

/** Netzteil (ATX) mit Lüftergitter oben und modularen Anschlüssen hinten */
export function psuUnit(m: Materials): Group {
  const g = group('psu');
  box(0.15, 0.086, 0.14, m.metalDark, 0, 0.043, 0, g);
  cyl(0.06, 0.06, 0.002, grilleMaterial(), 0, 0.0865, 0, g, { seg: 28, cast: false });
  for (let i = 0; i < 6; i++) box(0.012, 0.016, 0.003, m.plasticBlack, -0.05 + i * 0.02, 0.03, 0.0705, g, { cast: false });
  box(0.04, 0.03, 0.004, m.plasticBlack, 0.045, 0.06, -0.0705, g, { cast: false });
  box(0.012, 0.012, 0.004, m.redTool, -0.045, 0.06, -0.0705, g, { cast: false });
  return g;
}

/** Offenes PC-Gehäuse auf der Werkbank (Seitenteil entfernt, offene Seite +X) */
export function openCase(m: Materials): Group {
  const g = group('openCase');
  const w = 0.22;
  const h = 0.48;
  const d = 0.46;
  box(0.005, h, d, m.metalDark, -w / 2, h / 2, 0, g);
  box(w, 0.005, d, m.metalDark, 0, 0.0025, 0, g);
  box(w, 0.005, d, m.metalDark, 0, h - 0.0025, 0, g);
  box(w, h, 0.01, m.plasticBlack, 0, h / 2, d / 2, g);
  box(w, h, 0.005, m.metalDark, 0, h / 2, -d / 2, g);
  // Mainboard an der Innenseite
  box(0.004, 0.3, 0.24, m.pcb, -w / 2 + 0.01, h - 0.18, -0.06, g);
  // CPU-Kühler (Tower)
  box(0.09, 0.12, 0.05, m.aluminum, -w / 2 + 0.06, h - 0.13, -0.06, g);
  cyl(0.045, 0.045, 0.02, m.plasticBlack, -w / 2 + 0.06, h - 0.13, -0.025, g, { rx: Math.PI / 2, seg: 18 });
  // RAM
  for (let i = 0; i < 2; i++) box(0.03, 0.13, 0.006, m.metalDark, -w / 2 + 0.025, h - 0.13, 0.04 + i * 0.012, g);
  // Netzteil unten
  box(w - 0.02, 0.085, 0.15, m.plasticBlack, 0, 0.05, -d / 2 + 0.085, g);
  // Laufwerkskäfig
  box(0.1, 0.12, 0.12, m.steelGrey, 0.02, 0.08, d / 2 - 0.08, g);
  // Kabel
  box(0.01, 0.2, 0.03, m.plasticBlack, 0.0, 0.2, -0.05, g);
  return g;
}

export function toolbox(m: Materials): Group {
  const g = group('toolbox');
  box(0.45, 0.18, 0.22, m.redTool, 0, 0.09, 0, g);
  box(0.46, 0.02, 0.23, m.plasticBlack, 0, 0.18, 0, g);
  box(0.22, 0.02, 0.025, m.plasticBlack, 0, 0.23, 0, g);
  for (const sx of [-1, 1]) box(0.02, 0.05, 0.025, m.plasticBlack, sx * 0.1, 0.205, 0, g);
  for (const sx of [-1, 1]) box(0.04, 0.03, 0.01, m.metalLight, sx * 0.15, 0.15, 0.115, g);
  return g;
}

export function multimeter(m: Materials): Group {
  const g = group('multimeter');
  box(0.09, 0.035, 0.18, m.yellowTool, 0, 0.0175, 0, g);
  box(0.065, 0.004, 0.05, m.screenOff, 0, 0.036, -0.045, g);
  cyl(0.022, 0.022, 0.008, m.plasticBlack, 0, 0.038, 0.02, g, { seg: 16 });
  box(0.004, 0.004, 0.3, m.cableRed, 0.03, 0.002, 0.24, g, { cast: false });
  box(0.004, 0.004, 0.28, m.plasticBlack, 0.02, 0.002, 0.23, g, { cast: false });
  return g;
}

export function screwdriverSet(m: Materials): Group {
  const g = group('screwdrivers');
  boxOn(0.2, 0.02, 0.08, m.plasticBlack, 0, 0, 0, g);
  for (let i = 0; i < 5; i++) {
    cyl(0.009, 0.009, 0.09, i % 2 ? m.redTool : m.yellowTool, -0.08 + i * 0.04, 0.03, 0, g, { rz: Math.PI / 2, seg: 8 });
  }
  return g;
}

/** Hardware-Karton (z. B. CPU-Box) */
export function productBox(m: Materials, w = 0.12, h = 0.08, d = 0.12): Group {
  const g = group('productBox');
  boxOn(w, h, d, m.plasticBlack, 0, 0, 0, g);
  boxOn(w * 0.7, 0.002, d * 0.5, m.blueAccent, 0, h, 0, g, { cast: false });
  return g;
}

/** Wärmeleitpaste-Spritze */
export function thermalPaste(m: Materials): Group {
  const g = group('paste');
  cyl(0.007, 0.007, 0.07, m.metalLight, 0, 0.007, 0, g, { rz: Math.PI / 2, seg: 10 });
  return g;
}
