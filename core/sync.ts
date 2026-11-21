import type { PersistedState } from '@/state/gameStore';

/**
 * Snapshot/Patch: Der Store aktualisiert Teilbereiche unveränderlich (neue Objekte). Ein Vergleich der obersten
 * Schlüssel per Referenz zeigt daher zuverlässig, welche Bereiche sich geändert haben. Gesendet werden nur diese.
 */
export class StateTracker {
  private last: Partial<Record<keyof PersistedState, unknown>> = {};
  rev = 0;

  /** Geänderte Teilbereiche seit dem letzten Aufruf (leer = nichts zu senden) */
  diff(state: PersistedState): Partial<PersistedState> {
    const changed: Partial<PersistedState> = {};
    for (const key of Object.keys(state) as (keyof PersistedState)[]) {
      if (this.last[key] !== state[key]) {
        (changed as Record<string, unknown>)[key] = state[key];
        this.last[key] = state[key];
      }
    }
    if (Object.keys(changed).length) this.rev++;
    return changed;
  }

  /** Ausgangspunkt setzen (nach Laden), ohne Patch zu erzeugen */
  reset(state: PersistedState): void {
    this.last = { ...state };
  }
}
