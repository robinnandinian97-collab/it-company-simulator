import type { PersistedState } from '@/state/gameStore';
import { applyKeys, setForwarder, wrapStoreActions, type ForwardedCall } from './hybrid';

/**
 * CLIENT-MODUS der Vite-Oberfläche: verbindet sich mit dem Spielkern (core/server.ts) und macht den lokalen
 * gameStore zum Spiegel des Kerns. Systemaufrufe laufen lokal als Vorhersage und werden an den Kern weitergeleitet
 * (siehe src/net/hybrid.ts); der Kern ist verbindlich.
 *
 * Aktivierung über die Adresse: http://localhost:5173/?core=47811#token=…  (der Kern gibt den Link beim Start aus)
 *
 * Abgleich: Der Kern sendet nach jedem Aufruf zuerst den Patch, dann das Ergebnis. Solange eigene Aufrufe offen sind,
 * werden eingehende Patches gesammelt und erst angewendet, wenn alle Ergebnisse da sind – so überschreibt ein älterer
 * Stand nie die eigene Vorhersage. Fehlt danach ein vorhergesagter Teilbereich im Patch (Kern hat anders entschieden),
 * wird der vollständige Zustand neu angefordert.
 */
export const PROTOCOL = 1;

export interface CoreConnection {
  port: number;
  token: string;
}

export interface Clock {
  day: number;
  minute: number;
  running: boolean;
  timeScale: number;
}

type Msg = { type: string; [k: string]: unknown };
type Status = 'connecting' | 'online' | 'offline';

/** Verbindungsdaten aus der Adresse lesen (?core=PORT, Token im Fragment #token=… – gelangt nicht in Server-Logs) */
export function coreFromLocation(loc: Location = location): CoreConnection | null {
  const port = new URLSearchParams(loc.search).get('core');
  if (port === null) return null;
  const token = new URLSearchParams(loc.hash.replace(/^#/, '')).get('token') ?? '';
  return { port: Number(port) || 47811, token };
}

export class HybridClient {
  status: Status = 'connecting';
  clock: Clock | null = null;
  player: unknown = null;
  /** Anzahl der Korrekturen (Vorhersage wich vom Kern ab) – für Tests und Anzeige */
  corrections = 0;
  forwarded = 0;
  onStatus: (s: Status, text: string) => void = () => {};
  onEvent: (name: string, data: unknown) => void = () => {};

  private ws: WebSocket | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (r: { ok: boolean; value?: unknown; error?: string }) => void; changed: string[] }>();
  private buffer: Record<string, unknown> = {};
  private covered = new Set<string>();
  private predicted = new Set<string>();
  private welcomed: ((ok: boolean) => void) | null = null;
  private clockReported: boolean | null = null;
  private poseReported: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null;

  constructor(private readonly conn: CoreConnection) {}

  /** Verbinden, Zustand übernehmen und Weiterleitung aktivieren. Liefert false, wenn der Kern nicht erreichbar ist. */
  connect(timeoutMs = 5000): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish(false), timeoutMs);
      const finish = (ok: boolean) => {
        clearTimeout(timer);
        this.welcomed = null;
        resolve(ok);
      };
      this.welcomed = finish;
      const ws = new WebSocket(`ws://127.0.0.1:${this.conn.port}/ws`);
      this.ws = ws;
      ws.addEventListener('open', () => this.send({ type: 'hello', role: 'ui', protocol: PROTOCOL, token: this.conn.token }));
      ws.addEventListener('message', (e) => this.onMessage(JSON.parse(String(e.data)) as Msg));
      ws.addEventListener('close', () => {
        this.setStatus('offline', 'Verbindung zum Spielkern getrennt');
        setForwarder(null);
        for (const p of this.pending.values()) p.resolve({ ok: false, error: 'Verbindung getrennt' });
        this.pending.clear();
        this.welcomed?.(false);
      });
      ws.addEventListener('error', () => this.welcomed?.(false));
    });
  }

  close(): void {
    setForwarder(null);
    this.ws?.close();
  }

  /** Direkter Kernaufruf (z. B. core.save) – ohne lokale Vorhersage */
  request(fn: string, args: unknown[] = []): Promise<{ ok: boolean; value?: unknown; error?: string }> {
    return this.sendCall({ fn, args, rand: [], now: Date.now(), changed: [] });
  }

  /** Meldet dem Kern, ob gerade gespielt wird (Spieluhr) – nur bei Änderung */
  reportClock(running: boolean): void {
    if (this.status !== 'online' || this.clockReported === running) return;
    this.clockReported = running;
    this.send({ type: 'clock', running });
  }

  /**
   * Spielerposition der Three.js-Welt an den Kern melden (Außenwelt A7: die einzige Spielwelt). Der Kern speichert sie
   * mit dem Spielstand – auch beim Schließen des Fensters. Nur bei Änderung (> 5 cm bzw. > 0,01 rad).
   */
  reportPose(p: { x: number; y: number; z: number; yaw: number; pitch: number }, force = false): void {
    if (this.status !== 'online') return;
    const last = this.poseReported;
    if (!force && last && Math.abs(last.x - p.x) < 0.05 && Math.abs(last.y - p.y) < 0.05 && Math.abs(last.z - p.z) < 0.05 && Math.abs(last.yaw - p.yaw) < 0.01 && Math.abs(last.pitch - p.pitch) < 0.01) return;
    this.poseReported = { ...p };
    // lokal mitführen: „Fortsetzen“ aus dem Hauptmenü nutzt die zuletzt gemeldete Position
    this.player = { world: 'web', position: [p.x, p.y, p.z], rotation: p.yaw, pitch: p.pitch, vehicleId: null };
    this.send({ type: 'pose', ...(this.player as object) });
  }

  /** Wartet, bis alle offenen Aufrufe beantwortet sind (für Tests) */
  async settled(): Promise<void> {
    while (this.pending.size) await new Promise((r) => setTimeout(r, 10));
  }

  // ---------------------------------------------------------------- intern
  private send(m: Msg): void {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m));
  }

  private setStatus(s: Status, text: string): void {
    this.status = s;
    this.onStatus(s, text);
  }

  private sendCall(call: ForwardedCall): Promise<{ ok: boolean; value?: unknown; error?: string }> {
    const id = this.nextId++;
    for (const k of call.changed) this.predicted.add(k);
    return new Promise((resolve) => {
      this.pending.set(id, { resolve, changed: call.changed });
      this.send({ type: 'call', id, fn: call.fn, args: call.args, rand: call.rand, now: call.now });
    });
  }

  private onMessage(m: Msg): void {
    switch (m.type) {
      case 'welcome':
      case 'snapshot':
        this.buffer = {};
        this.covered.clear();
        this.predicted.clear();
        applyKeys(m.state as PersistedState);
        this.clock = m.clock as Clock;
        // nach einem Spielstand-Import gilt dessen Position
        if (m.type === 'snapshot' && m.player !== undefined) {
          this.player = m.player;
          this.poseReported = null;
        }
        if (m.type === 'welcome') {
          this.player = m.player ?? null;
          wrapStoreActions();
          setForwarder((call) => {
            this.forwarded++;
            void this.sendCall(call).then((r) => {
              if (!r.ok) {
                console.warn(`[Hybrid] Kern lehnt ${call.fn} ab: ${r.error}`);
                this.resync();
              }
            });
          });
          this.setStatus('online', 'Mit Spielkern verbunden');
          this.welcomed?.(true);
        }
        return;
      case 'patch': {
        this.clock = (m.clock as Clock) ?? this.clock;
        const changes = m.changes as Record<string, unknown>;
        if (this.pending.size) {
          Object.assign(this.buffer, changes);
          for (const k of Object.keys(changes)) this.covered.add(k);
        } else applyKeys(changes as Partial<PersistedState>);
        return;
      }
      case 'result': {
        const p = this.pending.get(m.id as number);
        if (!p) return;
        this.pending.delete(m.id as number);
        p.resolve({ ok: m.ok === true, value: m.value, error: m.error as string | undefined });
        if (!this.pending.size) this.flush();
        return;
      }
      case 'clock':
        this.clock = m.clock as Clock;
        return;
      case 'event':
        this.onEvent(String(m.name), m.data);
        return;
      case 'error':
        console.warn('[Hybrid] Kern meldet:', m.error);
        this.setStatus('offline', String(m.error));
        this.welcomed?.(false);
        return;
    }
  }

  /** Gesammelte Patches anwenden; nicht bestätigte Vorhersagen → vollständigen Zustand anfordern */
  private flush(): void {
    const missing = [...this.predicted].filter((k) => !this.covered.has(k));
    if (Object.keys(this.buffer).length) applyKeys(this.buffer as Partial<PersistedState>);
    this.buffer = {};
    this.covered.clear();
    this.predicted.clear();
    if (missing.length) {
      console.info(`[Hybrid] Vorhersage nicht bestätigt (${missing.join(', ')}) – Abgleich mit dem Kern`);
      this.resync();
    }
  }

  private resync(): void {
    this.corrections++;
    this.send({ type: 'resync' });
  }
}
