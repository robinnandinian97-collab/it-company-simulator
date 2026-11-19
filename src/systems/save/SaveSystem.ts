import type { PersistedState } from '@/state/gameStore';
import type { Settings } from '@/state/settings';

/**
 * Speichersystem auf Basis von IndexedDB.
 * Store "saves": Spielstände (Schlüssel = Slot-Name)
 * Store "meta":  spielübergreifende Daten wie Einstellungen
 */
const DB_NAME = 'it-company-simulator';
const DB_VERSION = 1;
const SAVE_VERSION = 1;

export const MAIN_SLOT = 'slot-1';

export interface PlayerSnapshot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface SaveGame {
  version: number;
  savedAt: number;
  state: PersistedState;
  player: PlayerSnapshot;
}

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

type StoreName = 'saves' | 'meta';

export class SaveSystem {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        if (!('indexedDB' in window)) {
          reject(new Error('IndexedDB wird von diesem Browser nicht unterstützt.'));
          return;
        }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('saves')) db.createObjectStore('saves');
          if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('Datenbank ist blockiert (anderer Tab geöffnet?).'));
      });
      this.dbPromise.catch(() => {
        this.dbPromise = null;
      });
    }
    return this.dbPromise;
  }

  private async run<T>(
    store: StoreName,
    mode: IDBTransactionMode,
    fn: (s: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await this.open();
    const transaction = db.transaction(store, mode);
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    const result = await promisify(fn(transaction.objectStore(store)));
    await done;
    return result;
  }

  async save(slot: string, state: PersistedState, player: PlayerSnapshot): Promise<void> {
    const data: SaveGame = { version: SAVE_VERSION, savedAt: Date.now(), state, player };
    await this.run('saves', 'readwrite', (s) => s.put(data, slot));
  }

  async load(slot: string): Promise<SaveGame | null> {
    const data = (await this.run('saves', 'readonly', (s) => s.get(slot))) as SaveGame | undefined;
    if (!data) return null;
    if (typeof data.version !== 'number' || !data.state || !data.player) {
      console.warn('[SaveSystem] Ungültiger Spielstand wird ignoriert.');
      return null;
    }
    return data;
  }

  async delete(slot: string): Promise<void> {
    await this.run('saves', 'readwrite', (s) => s.delete(slot));
  }

  async saveSettings(settings: Settings): Promise<void> {
    await this.run('meta', 'readwrite', (s) => s.put(settings, 'settings'));
  }

  async loadSettings(): Promise<Settings | null> {
    const data = (await this.run('meta', 'readonly', (s) => s.get('settings'))) as Settings | undefined;
    return data ?? null;
  }
}

// ------------------------------------------------------------------ Export / Import (Datei)
/** Dateiname für einen exportierten Spielstand, z. B. itcs-spielstand-tag-12-2026-11-19.json */
export function exportFileName(save: SaveGame): string {
  const date = new Date(save.savedAt).toISOString().slice(0, 10);
  return `itcs-spielstand-tag-${save.state.time.day}-${date}.json`;
}

/** Spielstand als JSON-Datei herunterladen (Sicherung / Übernahme in den Spielkern bzw. auf einen anderen PC) */
export function downloadSave(save: SaveGame): void {
  const blob = new Blob([JSON.stringify(save)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exportFileName(save);
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exportierte Datei prüfen und als SaveGame (Version 1) liefern. Akzeptiert auch Version 2 (Datei des Spielkerns):
 * Deren Spielerposition gehört zur Godot-Welt, der Spieler startet dann am Eingang (`fallbackPlayer`).
 */
export function parseSaveFile(text: string, fallbackPlayer: PlayerSnapshot): SaveGame {
  let data: Partial<SaveGame> & { player?: unknown };
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new Error('Die Datei ist keine gültige Spielstand-Datei (kein JSON).');
  }
  if (data.version !== 1 && data.version !== 2) throw new Error(`Unbekannte Spielstand-Version: ${String(data?.version)}`);
  const st = data.state;
  if (!st || typeof st !== 'object' || !st.company || typeof st.company.money !== 'number' || !st.time || typeof st.time.day !== 'number') {
    throw new Error('Der Spielstand ist unvollständig (Firma oder Zeit fehlen).');
  }
  const p = data.player as Partial<PlayerSnapshot> | null | undefined;
  const player = data.version === 1 && p && typeof p.x === 'number' && typeof p.z === 'number' ? (p as PlayerSnapshot) : fallbackPlayer;
  return { version: SAVE_VERSION, savedAt: typeof data.savedAt === 'number' ? data.savedAt : Date.now(), state: st, player };
}

/** Datei-Auswahldialog öffnen und den Inhalt als Text liefern (null = abgebrochen) */
export function pickTextFile(accept = '.json,application/json'): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      file.text().then(resolve, () => resolve(null));
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}
