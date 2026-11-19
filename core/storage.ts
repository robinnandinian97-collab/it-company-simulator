import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PersistedState } from '@/state/gameStore';

/**
 * Spielstand als Datei – geschrieben ausschließlich vom Spielkern.
 * Ort: %APPDATA%\ITCompanySimulator (überschreibbar mit ITCS_DATA_DIR, z. B. für Tests).
 * Format: SaveGame Version 2 – `state` ist das bekannte PersistedState-Format, `player` beschreibt die Godot-Welt.
 */
export const SAVE_VERSION = 2;
export const SLOT = 'slot-1';
const BACKUPS = 5;

export interface PlayerPose {
  world: 'godot' | 'web';
  position: [number, number, number];
  rotation: number;
  vehicleId: string | null;
}

export interface SaveFile {
  version: number;
  savedAt: number;
  state: PersistedState;
  player: PlayerPose | null;
}

export function dataDir(): string {
  const base = process.env.ITCS_DATA_DIR ?? join(process.env.APPDATA ?? process.env.HOME ?? '.', 'ITCompanySimulator');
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

/** Verbindungsdaten für Clients (Port, Token) – Godot liest diese Datei */
export function writeConnectionInfo(info: { port: number; token: string; pid: number }): string {
  const p = join(dataDir(), 'core.json');
  writeFileSync(p, JSON.stringify(info, null, 2));
  return p;
}
