import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Material,
} from 'three';
import type { WorldContext } from '../WorldContext';
import { canvasTexture, registerDetail, seeded, surfaceTexture, wallPlaster, woodVeneer } from '../textures';
import { foliageMaterial } from '../vegetation';
import { skyAt } from '../atmosphere';
import { gameStore } from '@/state/gameStore';
import { notify } from '@/core/events';
import { formatClock } from '@/core/format';
import { RES_HOUSES, RES_WINDOWS, toWorld, type ResHouse, type ResUnit } from '@/data/residential';
import { ACTIVITY_LABEL, PROFILE_LABEL, hash01, profileOf, roomLit, tvOn, unitStateAt } from '@/systems/residential/schedule';
import type { InfoRow } from '@/types/ui';
import { openInfo } from './interact';
import { residentialBatch, type ResKey } from './residentialGeometry';
import { buildHouseInterior, INTERIOR_MATS, type BuiltInterior, type RoomLight } from './residentialInterior';
import { isTaken } from '@/systems/residential/burglary';

/**
 * Wohnsiedlung „Rosenhang“ in der Spielwelt (Erweiterung W3): Häuser mit Satteldach bzw. Flachdach, Sockel,
 * Fensterrahmen, Haus- und Terrassentüren, Vordächer mit Leuchten, Garagen, Gartenhäuser, Terrassen, Zufahrten,
 * Stellplätze, Zäune, Hecken, Gartenmauern, Mülltonnen, Briefkästen, Grünhöfe mit Spielplatz und Bänken.
 *
 * Statische Teile: GeoBatch je Material und 100-m-Kachel. Fensterscheiben und Lichtflecken vor den Fenstern sind
 * Instanzen mit eigener Farbe – Licht an/aus je Raum aus dem Tagesablauf der Bewohner (systems/residential/schedule),
 * Fernseher flackern bläulich. Klingelschild an jeder Haustür (E lesen, F klingeln).
 */
export interface ResidentialHandle {
  /** Anzahl beleuchteter Fenster (Test/Debug) */
  litWindows(): number;
  /** Häuser mit geladenem Innenraum (Test/Debug) */
  interiorsLoaded(): string[];
  /** Licht eines Raums erzwingen (Bewohner wacht auf) bzw. Zwang aufheben (null) – Schlüssel Wohnung + Raumart */
  setRoomLight(unit: string, kind: string, on: boolean | null): void;
  /** Innenraum sofort laden (Einbruch) */
  ensureInterior(houseId: string): void;
  /** Innenraum neu aufbauen (Gerät mitgenommen) */
  rebuildInterior(houseId: string): void;
  /** Klingelschild nur, wenn die Bedingung gilt (nachts mit Keller ersetzt „Einbruch planen“ es an der Haustür) */
  setPlateGate(fn: () => boolean): void;
  /** Klingelschild eines Hauses öffnen (Test) */
  openDoorPlate(houseId: string): void;
  /** Haustür (Weltposition) eines Hauses */
  doorFront(houseId: string): { x: number; z: number; yaw: number } | null;
}

type K = ResKey;

const st = () => gameStore.getState();
const abs = () => {
  const s = st();
  return (s.time.day - 1) * 1440 + s.time.minute;
};

// ------------------------------------------------------------------ Texturen
const roofTex = () =>
  surfaceTexture(256, 256, (c, w, h) => {
    c.fillStyle = '#d8d8d8';
    c.fillRect(0, 0, w, h);
    const rnd = seeded(77);
    const rows = 8;
    const cols = 6;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols + 1; x++) {
        const ox = (y % 2) * (w / cols / 2);
        const v = 190 + Math.round(rnd() * 50);
        c.fillStyle = `rgb(${v},${v},${v})`;
        c.beginPath();
        c.roundRect(x * (w / cols) - ox + 2, y * (h / rows) + 2, w / cols - 4, h / rows - 3, [0, 0, 10, 10]);
        c.fill();
        c.fillStyle = 'rgba(0,0,0,0.25)';
        c.fillRect(x * (w / cols) - ox + 2, (y + 1) * (h / rows) - 4, w / cols - 4, 3);
      }
    }
  });
const picketTex = () =>
  canvasTexture(128, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = '#f4f2ec';
    // 4 Latten je Meter mit Spitze, zwei Querriegel
    for (let i = 0; i < 4; i++) {
      const x = i * (w / 4) + 6;
      const lw = w / 4 - 14;
      c.beginPath();
      c.moveTo(x, h);
      c.lineTo(x, 10);
      c.lineTo(x + lw / 2, 2);
      c.lineTo(x + lw, 10);
      c.lineTo(x + lw, h);
      c.fill();
    }
    c.fillRect(0, h * 0.3, w, 5);
    c.fillRect(0, h * 0.75, w, 5);
    c.fillStyle = 'rgba(0,0,0,0.12)';
    c.fillRect(0, h * 0.3 + 5, w, 2);
  });
const paverTex = () =>
  surfaceTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#b8b2a6';
    c.fillRect(0, 0, w, h);
    const rnd = seeded(5);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 2; x++) {
        const v = 160 + Math.round(rnd() * 40);
        c.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
        c.fillRect(x * 64 + (y % 2) * 32 + 2, y * 32 + 2, 60, 28);
      }
  });
const glowTex = () =>
  canvasTexture(64, 64, (c, w, h) => {
    const g = c.createRadialGradient(w / 2, h * 0.2, 2, w / 2, h * 0.4, w * 0.55);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }, false);

export function buildResidential(ctx: WorldContext): ResidentialHandle {
  const root = new Group();
  root.name = 'residential';
  root.userData.noBatch = true;
  ctx.scene.add(root);
  const b = residentialBatch();

  // ---------------------------------------------------------------- Materialien
  const std = (o: ConstructorParameters<typeof MeshStandardMaterial>[0]) => new MeshStandardMaterial({ vertexColors: true, ...o });
  const lampMat = new MeshStandardMaterial({ color: 0xfff3dc, emissive: new Color(0xffd59a), emissiveIntensity: 0, roughness: 0.4 });
  const mats: Record<K, Material> = {
    plaster: registerDetail(std({ map: wallPlaster(238, 236, 232), roughness: 0.92 }), { normal: 0.5 }),
    roof: registerDetail(std({ map: roofTex(), roughness: 0.78 }), { normal: 1 }),
    trim: std({ roughness: 0.55 }),
    wood: registerDetail(std({ map: woodVeneer(), roughness: 0.7 }), { normal: 0.5 }),
    stone: registerDetail(std({ roughness: 0.9 }), { normal: 0.6 }),
    paving: std({ map: paverTex(), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    metal: std({ roughness: 0.45, metalness: 0.35 }),
    dark: std({ color: 0x1c2229, roughness: 0.15, metalness: 0.5 }),
    foliage: foliageMaterial(),
    picket: new MeshStandardMaterial({ map: picketTex(), alphaTest: 0.5, roughness: 0.7, side: DoubleSide }),
    sand: std({ roughness: 1 }),
    lamp: lampMat,
  };
  const noShadow = new Set<K>(['paving', 'lamp', 'sand']);
  const built = b.build(mats, root, (k) => !noShadow.has(k), 'residential');
  // Hauswände blockieren Interaktions-Strahlen (z. B. Klingelschild nicht durch die Wand anvisieren)
  root.traverse((o) => {
    if ((o as Mesh).isMesh && (o as Mesh).material === mats.plaster) ctx.addOccluder(o);
  });
  /** erzwungenes Raumlicht: „Wohnung:Raumart“ → an/aus */
  const lightOverride = new Map<string, boolean>();
  const litRoom = (u: ResUnit, kind: string, a: number, dark: boolean) => {
    const o = lightOverride.get(`${u.id}:${kind}`);
    return o ?? roomLit(u, kind as Parameters<typeof roomLit>[1], a, dark);
  };

  // ---------------------------------------------------------------- Fensterscheiben (Instanzen mit Lichtfarbe)
  const glassMat = new MeshBasicMaterial({ color: 0xffffff });
  const glass = new InstancedMesh(new PlaneGeometry(1, 1), glassMat, RES_WINDOWS.length);
  glass.name = 'animated';
  const pools = new InstancedMesh(
    new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: glowTex(), transparent: true, blending: AdditiveBlending, depthWrite: false, color: 0xffffff }),
    RES_WINDOWS.length,
  );
  pools.name = 'animated';
  const m4 = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const poolIdx: number[] = [];
  RES_WINDOWS.forEach((w, i) => {
    q.setFromAxisAngle(up, Math.atan2(w.nx, w.nz));
    m4.compose(new Vector3(w.x + w.nx * 0.01, w.y, w.z + w.nz * 0.01), q, new Vector3(w.w, w.h, 1));
    glass.setMatrixAt(i, m4);
    glass.setColorAt(i, new Color(0.2, 0.24, 0.28));
    // Lichtfleck vor Erdgeschossfenstern (auf Rasen/Weg)
    if (w.floor === 0) {
      m4.compose(new Vector3(w.x + w.nx * 1.3, 0.07, w.z + w.nz * 1.3), q, new Vector3(w.w * 1.8, 1, 2.4));
      pools.setMatrixAt(poolIdx.length, m4);
      pools.setColorAt(poolIdx.length, new Color(0, 0, 0));
      poolIdx.push(i);
    }
  });
  pools.count = poolIdx.length;
  glass.computeBoundingSphere();
  pools.computeBoundingSphere();
  root.add(glass, pools);

  // Zufallswerte je Fenster: Vorhang, Lichtfarbe
  const unitById = new Map<string, ResUnit>();
  for (const h of RES_HOUSES) for (const u of h.units) unitById.set(u.id, u);
  const winVar = RES_WINDOWS.map((_w, i) => ({ curtain: hash01(i, 17) < 0.35, warm: 0.85 + hash01(i, 23) * 0.3, tint: hash01(i, 29) }));
  const lit = new Uint8Array(RES_WINDOWS.length);
  const tvWin = new Uint8Array(RES_WINDOWS.length);
  const col = new Color();
  let lastMinute = -1;
  let litCount = 0;
  let flickT = 0;
  const DAY_GLASS = new Color(0.13, 0.17, 0.22);
  const NIGHT_GLASS = new Color(0.025, 0.03, 0.045);

  const refreshLights = () => {
    const s = st();
    const a = abs();
    const sky = skyAt(s.time.minute);
    const night = sky.night;
    const dark = night > 0.35 || s.time.minute < 7 * 60 || s.time.minute > 19 * 60 + 30;
    litCount = 0;
    RES_WINDOWS.forEach((w, i) => {
      let on = false;
      let tv = false;
      if (w.unit) {
        const u = unitById.get(w.unit)!;
        on = litRoom(u, w.room, a, dark);
        tv = on && w.room === 'wohnen' && tvOn(u, a);
      } else {
        // Treppenhaus: abends gelegentlich Zeitschaltlicht
        on = dark && s.time.minute > 17 * 60 && hash01(Math.floor(a / 4), i) < 0.22;
      }
      lit[i] = on ? 1 : 0;
      tvWin[i] = tv ? 1 : 0;
      if (on) litCount++;
      const v = winVar[i];
      if (on && !tv) {
        const k = (v.curtain ? 0.55 : 1) * v.warm * (0.4 + 0.5 * night);
        col.setRGB(1.0 * k, (0.74 + v.tint * 0.1) * k, (0.42 + v.tint * 0.12) * k);
      } else if (!on) {
        col.copy(DAY_GLASS).lerp(NIGHT_GLASS, night);
        col.multiplyScalar(0.85 + v.tint * 0.3);
      }
      if (!tv) glass.setColorAt(i, col);
    });
    poolIdx.forEach((wi, pi) => {
      const on = lit[wi] && !tvWin[wi];
      const k = on ? 0.32 * night : 0;
      pools.setColorAt(pi, col.setRGB(1 * k, 0.75 * k, 0.45 * k));
    });
    glass.instanceColor!.needsUpdate = true;
    pools.instanceColor!.needsUpdate = true;
    lampMat.emissiveIntensity = night > 0.3 ? 1.6 * night : 0;
  };

  // ---------------------------------------------------------------- Innenräume (W4): nach Entfernung laden
  const LOAD_R = 38;
  const DROP_R = 55;
  const MAX_LOADED = 8;
  const winIdxByHouse = new Map<string, number[]>();
  RES_WINDOWS.forEach((w, i) => winIdxByHouse.set(w.house, [...(winIdxByHouse.get(w.house) ?? []), i]));
  const glassMatrix = RES_WINDOWS.map((_, i) => {
    const m = new Matrix4();
    glass.getMatrixAt(i, m);
    return m;
  });
  const ZERO = new Matrix4().makeScale(0, 0, 0);
  const loaded = new Map<string, BuiltInterior>();
  let scanT = 0;
  const isDark = () => {
    const s = st();
    return skyAt(s.time.minute).night > 0.35 || s.time.minute < 7 * 60 || s.time.minute > 19 * 60 + 30;
  };
  const setGlass = (houseId: string, show: boolean) => {
    for (const i of winIdxByHouse.get(houseId) ?? []) glass.setMatrixAt(i, show ? glassMatrix[i] : ZERO);
    glass.instanceMatrix.needsUpdate = true;
  };
  /** Licht je Raum und Bildschirme nach Tagesablauf setzen */
  const applyInterior = (bi: BuiltInterior) => {
    const a = abs();
    const dark = isDark();
    for (const r of bi.rooms) {
      let mode: RoomLight;
      if (r.room.unit) {
        const u = unitById.get(r.room.unit)!;
        const on = litRoom(u, r.room.kind, a, dark);
        mode = on ? (r.room.kind === 'wohnen' && tvOn(u, a) ? 'tv' : 'lit') : dark ? 'dark' : 'day';
      } else {
        const on = (winIdxByHouse.get(bi.house) ?? []).some((i) => RES_WINDOWS[i].room === 'treppe' && RES_WINDOWS[i].floor === r.room.floor && lit[i]);
        mode = on ? 'lit' : dark ? 'dark' : 'day';
      }
      r.mesh.material = INTERIOR_MATS[mode];
    }
    for (const sc of bi.screens) {
      const u = sc.room.unit ? unitById.get(sc.room.unit) : undefined;
      const act = u ? unitStateAt(u, a).activity : null;
      const on = sc.kind === 'tv' ? act === 'tv' : act === 'pc';
      sc.mesh.userData.on = on;
      sc.mat.color.set(on ? (sc.kind === 'tv' ? 0x8fb4ff : 0xd2e4ff) : 0x050608);
    }
  };
  const unload = (id: string) => {
    const bi = loaded.get(id);
    if (!bi) return;
    bi.dispose();
    loaded.delete(id);
    setGlass(id, true);
  };
  const scanInteriors = (x: number, z: number) => {
    const near = RES_HOUSES.map((h) => {
      const r = h.rect;
      return { h, d: Math.hypot(Math.max(r.minX - x, 0, x - r.maxX), Math.max(r.minZ - z, 0, z - r.maxZ)) };
    }).sort((p, q) => p.d - q.d);
    for (const n of near) if (n.d > DROP_R && loaded.has(n.h.id)) unload(n.h.id);
    // höchstens ein Haus je Durchlauf aufbauen (verteilt die Rechenzeit)
    const next = near.find((n) => n.d <= LOAD_R && !loaded.has(n.h.id));
    if (!next) return;
    if (loaded.size >= MAX_LOADED) {
      const farthest = [...loaded.keys()].map((id) => near.find((n) => n.h.id === id)!).sort((p, q) => q.d - p.d)[0];
      if (!farthest || farthest.d <= next.d) return;
      unload(farthest.h.id);
    }
    const bi = buildHouseInterior(next.h, (id) => isTaken(id));
    root.add(bi.group);
    setGlass(next.h.id, false);
    applyInterior(bi);
    loaded.set(next.h.id, bi);
  };

  ctx.updaters.push((dt, _el, pos) => {
    // Siedlung nur in der Nähe aktualisieren (Stadtrand-Nord)
    if (pos.z < 60 || pos.z > 300 || pos.x < 30 || pos.x > 470) {
      for (const id of [...loaded.keys()]) unload(id);
      return;
    }
    const s = st();
    const minute = (s.time.day - 1) * 1440 + s.time.minute;
    if (minute !== lastMinute) {
      lastMinute = minute;
      refreshLights();
      for (const bi of loaded.values()) applyInterior(bi);
    }
    scanT -= dt;
    if (scanT <= 0) {
      scanT = 0.35;
      scanInteriors(pos.x, pos.z);
    }
    // Fernseher flackern (bläulich, unregelmäßig)
    flickT -= dt;
    if (flickT <= 0) {
      flickT = 0.08 + Math.random() * 0.25;
      const night = skyAt(s.time.minute).night;
      let any = false;
      for (let i = 0; i < tvWin.length; i++) {
        if (!tvWin[i]) continue;
        const k = (0.35 + Math.random() * 0.75) * (0.5 + 0.8 * night);
        glass.setColorAt(i, col.setRGB(0.45 * k, 0.6 * k, 1.0 * k));
        any = true;
      }
      if (any) glass.instanceColor!.needsUpdate = true;
      // Innenräume: Fernsehlicht und laufende Fernseher flackern mit
      const k = 0.55 + Math.random() * 0.6;
      INTERIOR_MATS.tv.color.setRGB(0.26 * k, 0.33 * k, 0.55 * k);
      for (const bi of loaded.values()) for (const sc of bi.screens) if (sc.kind === 'tv' && sc.mesh.userData.on) sc.mat.color.setRGB(0.5 * k, 0.65 * k, 1.0 * k);
    }
  });
  refreshLights();

  // ---------------------------------------------------------------- Klingelschilder
  const HIT = new MeshBasicMaterial({ visible: false });
  const plateGeo = new BoxGeometry(0.5, 0.6, 0.3);
  const plateFor = new Map<string, () => void>();
  let plateGate: () => boolean = () => true;
  for (const h of RES_HOUSES) {
    const p = toWorld(h.frame, h.doorU, h.body.v0 - 0.25);
    const hit = new Mesh(plateGeo, HIT);
    const wide = h.type === 'mfh' ? 1.5 : 1.05;
    // Trefferfeld über Tür und Klingeltableau (man zielt auf die Haustür)
    const mid = toWorld(h.frame, h.doorU - 0.2, h.body.v0 - 0.2);
    hit.position.set(mid.x, h.plinth + 1.15, mid.z);
    hit.rotation.y = h.frame.rotY;
    hit.scale.set((wide + 0.9) / 0.5, 2.3 / 0.6, 0.4 / 0.3);
    root.add(hit);
    hit.updateMatrixWorld();
    void p;
    const show = () => openPlate(h);
    plateFor.set(h.id, show);
    ctx.interaction.register({
      id: `res-door:${h.id}`,
      object: hit,
      range: 2.4,
      name: `${h.street} ${h.number}`,
      prompt: 'Klingelschild lesen',
      enabled: () => plateGate(),
      secondary: { prompt: 'Klingeln', run: () => ring(h) },
      whileHolding: () => 'blocked',
      onInteract: show,
    });
  }

  function litIn(h: ResHouse, unit: ResUnit | null): number {
    let n = 0;
    RES_WINDOWS.forEach((w, i) => {
      if (w.house === h.id && (!unit || w.unit === unit.id) && lit[i]) n++;
    });
    return n;
  }

  function openPlate(h: ResHouse): void {
    const typeLabel = h.type === 'efh' ? 'Einfamilienhaus' : h.type === 'reihenhaus' ? 'Reihenhaus' : `Mehrfamilienhaus · ${h.units.length} Wohnungen`;
    const rows: InfoRow[] = h.units.map((u) => ({ label: u.label, value: u.name, status: 'muted' as const }));
    const seen = litIn(h, null);
    openInfo({
      title: `${h.street} ${h.number}`,
      subtitle: typeLabel,
      tag: 'Wohnsiedlung',
      sections: [
        { heading: h.units.length > 1 ? 'Klingelschilder' : 'Klingelschild', rows },
        {
          heading: 'Was du von hier aus siehst',
          text: `${seen ? `${seen} Fenster sind beleuchtet.` : 'Alle Fenster sind dunkel.'} Es ist ${formatClock(st().time.minute)}.`,
        },
      ],
    });
  }

  function ring(h: ResHouse): void {
    const a = abs();
    // Erste Einheit mit jemandem zu Hause (MFH: zufällige Wohnung)
    const units = h.type === 'mfh' ? [h.units[Math.floor(hash01(a, h.number) * h.units.length)]] : h.units;
    for (const u of units) {
      const s = unitStateAt(u, a);
      if (!s.home) continue;
      const late = st().time.minute >= 22 * 60 || st().time.minute < 6 * 60;
      if (s.asleep) {
        notify(late ? `Bei ${u.name} bleibt es still – alle schlafen. Kurz darauf geht im Flur das Licht an und wieder aus.` : `Bei ${u.name} öffnet niemand.`, 'info', `${h.street} ${h.number}`);
        return;
      }
      const p = profileOf(u);
      notify(
        late
          ? `„Wer klingelt denn um diese Uhrzeit?“ – ${u.name} (${PROFILE_LABEL[p.kind]}) ${ACTIVITY_LABEL[s.activity]} und ist nicht begeistert.`
          : `„Ja bitte?“ – ${u.name} (${PROFILE_LABEL[p.kind]}) ${ACTIVITY_LABEL[s.activity]}. „Nein danke, wir kaufen nichts.“`,
        'info',
        `${h.street} ${h.number}`,
      );
      return;
    }
    notify('Es öffnet niemand – anscheinend ist keiner zu Hause.', 'info', `${h.street} ${h.number}`);
  }

  root.userData.stats = built;
  return {
    litWindows: () => litCount,
    interiorsLoaded: () => [...loaded.keys()],
    openDoorPlate: (id) => plateFor.get(id)?.(),
    setPlateGate: (fn) => {
      plateGate = fn;
    },
    setRoomLight: (unit, kind, on) => {
      if (on === null) lightOverride.delete(`${unit}:${kind}`);
      else lightOverride.set(`${unit}:${kind}`, on);
      refreshLights();
      for (const bi of loaded.values()) applyInterior(bi);
    },
    ensureInterior: (id) => {
      if (loaded.has(id)) return;
      const h = RES_HOUSES.find((x) => x.id === id);
      if (!h) return;
      const bi = buildHouseInterior(h, (x) => isTaken(x));
      root.add(bi.group);
      setGlass(id, false);
      applyInterior(bi);
      loaded.set(id, bi);
    },
    rebuildInterior: (id) => {
      const h = RES_HOUSES.find((x) => x.id === id);
      if (!h) return;
      unload(id);
      const bi = buildHouseInterior(h, (x) => isTaken(x));
      root.add(bi.group);
      setGlass(id, false);
      applyInterior(bi);
      loaded.set(id, bi);
    },
    doorFront: (id) => {
      const h = RES_HOUSES.find((x) => x.id === id);
      if (!h) return null;
      const p = toWorld(h.frame, h.doorU, h.body.v0 - 2.2);
      // Blick zum Haus (Vorwärts = (−sin yaw, −cos yaw) = I)
      return { x: p.x, z: p.z, yaw: Math.atan2(-h.frame.ix, -h.frame.iz) };
    },
  };
}

