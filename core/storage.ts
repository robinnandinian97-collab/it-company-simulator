import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PersistedState } from '@/state/gameStore';

/**
 * Spielstand als Datei – geschrieben ausschließlich vom Spielkern.
 * Ort: %APPDATA%\ITCompanySimulator (Release) bzw. %APPDATA%\ITCompanySimulator-DEV (Entwicklerkern, eigene
 * Test-Spielstände) – überschreibbar mit ITCS_DATA_DIR (Launcher, Supervisor, Tests).
 * Format: SaveGame Version 2 – `state` ist das bekannte PersistedState-Format, `player` beschreibt die Godot-Welt.
 */
export const SAVE_VERSION = 2;
export const SLOT = 'slot-1';
const BACKUPS = 5;

export interface PlayerPose {
  world: 'godot' | 'web';
  position: [number, number, number];
  rotation: number;
  /** Blick nach oben/unten (nur Three.js-Welt) */
  pitch?: number;
  vehicleId: string | null;
}

/** Spielerposition der Web-Version (Version 1, Three.js-Welt) als Pose des Kerns */
function webPose(p: unknown): PlayerPose | null {
  const s = p as { x?: unknown; y?: unknown; z?: unknown; yaw?: unknown; pitch?: unknown } | null;
  if (!s || typeof s.x !== 'number' || typeof s.z !== 'number' || !Number.isFinite(s.x) || !Number.isFinite(s.z)) return null;
  const y = typeof s.y === 'number' && Number.isFinite(s.y) ? s.y : 0;
  return { world: 'web', position: [s.x, y, s.z], rotation: typeof s.yaw === 'number' ? s.yaw : 0, pitch: typeof s.pitch === 'number' ? s.pitch : 0, vehicleId: null };
}

export interface SaveFile {
  version: number;
  savedAt: number;
  state: PersistedState;
  player: PlayerPose | null;
}

/** Standardordner je Build-Variante: DEV und RELEASE teilen sich nie versehentlich Spielstände */
export const DEFAULT_DATA_FOLDER = __ITCS_DEV__ ? 'ITCompanySimulator-DEV' : 'ITCompanySimulator';

export function dataDir(): string {
  const base = process.env.ITCS_DATA_DIR ?? join(process.env.APPDATA ?? process.env.HOME ?? '.', DEFAULT_DATA_FOLDER);
  mkdirSync(join(base, 'saves'), { recursive: true });
  return base;
}

const savePath = (slot = SLOT) => join(dataDir(), 'saves', `${slot}.json`);

export function loadSave(slot = SLOT): SaveFile | null {
  const p = savePath(slot);
  if (!existsSync(p)) return null;
  const data = JSON.parse(readFileSync(p, 'utf8')) as SaveFile;
  if (typeof data.version !== 'number' || !data.state) throw new Error(`Spielstand ${p} ist beschädigt.`);
  return data;
}

/** Atomar speichern: temporäre Datei + Umbenennen; vorher Sicherung rotieren (bak1 = neueste) */
export function writeSave(state: PersistedState, player: PlayerPose | null, slot = SLOT): string {
  const p = savePath(slot);
  if (existsSync(p)) {
    for (let i = BACKUPS - 1; i >= 1; i--) {
      const from = `${p}.bak${i}`;
      if (existsSync(from)) renameSync(from, `${p}.bak${i + 1}`);
    }
    copyFileSync(p, `${p}.bak1`);
  }
  const data: SaveFile = { version: SAVE_VERSION, savedAt: Date.now(), state, player };
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, JSON.stringify(data));
  renameSync(tmp, p);
  return p;
}

/**
 * Spielstand in Version 2 überführen. Akzeptiert:
 *  - Version 1 (Export der Web-Version: `{version: 1, savedAt, state, player: {x, y, z, yaw, pitch}}`) – seit
 *    Außenwelt A7 ist die Three.js-Welt die einzige Spielwelt; die Position wird als Pose `world: 'web'` übernommen,
 *  - Version 2 (Datei des Kerns).
 * Wirft bei unbrauchbaren Daten.
 */
export function convertSave(raw: unknown): SaveFile {
  if (!raw || typeof raw !== 'object') throw new Error('Keine Spielstand-Daten');
  const d = raw as Partial<SaveFile> & { player?: unknown };
  if (d.version !== 1 && d.version !== 2) throw new Error(`Unbekannte Spielstand-Version: ${String(d.version)}`);
  const st = d.state as Partial<PersistedState> | undefined;
  if (!st || typeof st !== 'object' || !st.company || typeof st.company.money !== 'number' || !st.time || typeof st.time.day !== 'number') {
    throw new Error('Spielstand unvollständig (Firma/Zeit fehlen)');
  }
  const savedAt = typeof d.savedAt === 'number' ? d.savedAt : Date.now();
  if (d.version === 1) return { version: SAVE_VERSION, savedAt, state: st as PersistedState, player: webPose(d.player) };
  const pl = d.player as Partial<PlayerPose> & { x?: unknown } | null | undefined;
  const player = pl && Array.isArray(pl.position) ? (pl as PlayerPose) : webPose(pl);
  return { version: SAVE_VERSION, savedAt, state: st as PersistedState, player };
}

/**
 * Übernahme per Datei: liegt in saves/import/ eine exportierte Spielstand-Datei (*.json), wird die neueste beim
 * Start übernommen (der bisherige Stand bleibt als Sicherung .bak1 erhalten) und nach saves/import/erledigt/ verschoben.
 */
export function importFromFolder(): { file: string; save: SaveFile } | null {
  const dir = join(dataDir(), 'saves', 'import');
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    return null;
  }
  const files = readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.json'))
    .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  if (!files.length) return null;
  const file = join(dir, files[0].f);
  const save = convertSave(JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')));
  writeSave(save.state, save.player);
  const done = join(dir, 'erledigt');
  mkdirSync(done, { recursive: true });
  renameSync(file, join(done, `${Date.now()}-${files[0].f}`));
  return { file, save };
}

/** Verbindungsdaten für Clients (Port, Token) – Godot liest diese Datei */
export function writeConnectionInfo(info: { port: number; token: string; pid: number }): string {
  const p = join(dataDir(), 'core.json');
  writeFileSync(p, JSON.stringify(info, null, 2));
  return p;
}
