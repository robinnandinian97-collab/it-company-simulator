import type { PersistedState } from '@/state/gameStore';

/**
 * Snapshot/Patch: Gesendet werden nur Teilbereiche, deren **Inhalt** sich seit dem letzten Patch geändert hat.
 *
 * G11: Vorher wurde per Referenz verglichen – `snapshot()` erzeugt aber stets eine tiefe Kopie, daher trug jeder
 * Patch den ganzen Spielstand (≈ 1×/s, Kern und Godot mussten ihn jedes Mal serialisieren bzw. einlesen). Jetzt wird
 * je Teilbereich der JSON-Text verglichen; das erkennt auch Änderungen, die ein System direkt an einem Objekt vornimmt.
 */
export class StateTracker {
  private last: Partial<Record<keyof PersistedState, string>> = {};
  rev = 0;

  /** Geänderte Teilbereiche seit dem letzten Aufruf (leer = nichts zu senden) */
  diff(state: PersistedState): Partial<PersistedState> {
    const changed: Partial<PersistedState> = {};
    for (const key of Object.keys(state) as (keyof PersistedState)[]) {
      const json = JSON.stringify(state[key]);
      if (this.last[key] !== json) {
        (changed as Record<string, unknown>)[key] = state[key];
        this.last[key] = json;
      }
    }
    if (Object.keys(changed).length) this.rev++;
    return changed;
  }

  /** Ausgangspunkt setzen (nach Laden), ohne Patch zu erzeugen */
  reset(state: PersistedState): void {
    this.last = {};
    for (const key of Object.keys(state) as (keyof PersistedState)[]) this.last[key] = JSON.stringify(state[key]);
  }
}
