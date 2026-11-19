import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
// api.ts zuerst: installiert die Beobachter-Hüllen (src/net/hybrid.ts), bevor die Simulationskette sich anmeldet
import { apiNames, execute, registerCore } from './api';
import { gameStore } from '@/state/gameStore';
import { bus, type GameEvents } from '@/core/events';
import { startSimulation } from '@/core/simulation';
import { acceptUpgrade, type WsConnection } from './ws';
import { StateTracker } from './sync';
import { clockInfo as makeClockInfo, startClock } from './clock';
import { convertSave, importFromFolder, loadSave, writeConnectionInfo, writeSave, type PlayerPose, type SaveFile } from './storage';

/**
 * SPIELKERN
 *
 * Führt den bestehenden Store und alle Spielsysteme unverändert aus und ist die einzige Datenquelle.
 * Godot und die Vite-Oberfläche verbinden sich als Clients über WebSocket (nur 127.0.0.1, mit Token).
 *
 * Nachrichten (JSON, Protokoll 1) – siehe ARCHITEKTUR_GODOT.md, Abschnitt 3:
 *   → hello {role, protocol, token}     ← welcome {protocol, rev, state, clock, player}
 *   ← patch {rev, changes, clock}       ← event {name, data}
 *   → call {id, fn, args, rand?, now?}  ← result {id, ok, value | error}   (nach einem Aufruf: erst patch, dann result)
 *   → clock {running}                   → pose {position, rotation, vehicleId}
 *   → resync                            ← snapshot {rev, state, clock, player}   (auch nach einem Spielstand-Import)
 * Schemas: shared/schemas/protocol.schema.json, Funktionsregister: core/api.ts
 */
export const PROTOCOL = 1;
const PORT = Number(process.env.ITCS_PORT ?? 47811);
const HOST = '127.0.0.1';
const TOKEN = process.env.ITCS_TOKEN ?? randomBytes(16).toString('hex');
const AUTOSAVE_SECONDS = 120;

// ---------------------------------------------------------------- Spielstand
try {
  const imported = importFromFolder();
  if (imported) console.log(`[Kern] Spielstand übernommen aus ${imported.file}`);
} catch (err) {
  console.error(`[Kern] Import fehlgeschlagen: ${(err as Error).message}`);
}
const save = loadSave();
if (save) {
  gameStore.getState().hydrate(save.state);
  console.log(`[Kern] Spielstand geladen (Version ${save.version}, gespeichert ${new Date(save.savedAt).toLocaleString('de-DE')})`);
} else {
  gameStore.getState().newGame();
  console.log('[Kern] Kein Spielstand vorhanden – neues Spiel angelegt.');
}
let player: PlayerPose | null = save?.player ?? null;
gameStore.getState().setMode('playing');
startSimulation();

const persist = (reason: string) => {
  const p = writeSave(gameStore.getState().snapshot(), player);
  console.log(`[Kern] Gespeichert (${reason}): ${p}`);
};

// ---------------------------------------------------------------- Clients
interface Client {
  conn: WsConnection;
  role: 'godot' | 'ui' | 'test' | null;
  clockRunning: boolean;
}
const clients = new Set<Client>();
const send = (c: Client, msg: unknown) => c.conn.send(JSON.stringify(msg));
const broadcast = (msg: unknown, except: Client | null = null) => {
  const text = JSON.stringify(msg);
  for (const c of clients) if (c.role && c !== except) c.conn.send(text);
};
/** Client, dessen Aufruf gerade ausgeführt wird: Er hat die dabei entstehenden Meldungen schon selbst angezeigt */
let callingClient: Client | null = null;

// Kernfunktionen ergänzen; alle übrigen Funktionen stammen aus dem Register (core/api.ts)
registerCore('save', () => (persist('Befehl'), true));
/** Spielstand übernehmen (Version 1 aus der Web-Version oder Version 2) – Oberfläche im Client-Modus */
registerCore('importSave', (data: unknown) => {
  const d = convertSave(data);
  importSave(d);
  return { day: d.state.time.day, money: d.state.company.money };
});
console.log(`[Kern] ${apiNames().length} Funktionen freigegeben`);

// Zustandsänderungen gebündelt als Patch verteilen (max. 20×/s)
const tracker = new StateTracker();
tracker.reset(gameStore.getState().snapshot());
let patchTimer: ReturnType<typeof setTimeout> | null = null;
function flushPatch(): void {
  if (patchTimer) clearTimeout(patchTimer);
  patchTimer = null;
  const changes = tracker.diff(gameStore.getState().snapshot());
  if (Object.keys(changes).length) broadcast({ type: 'patch', rev: tracker.rev, changes, clock: clockInfo() });
}
gameStore.subscribe(() => {
  if (!patchTimer) patchTimer = setTimeout(flushPatch, 50);
});
/** Vollständigen Zustand senden (Neuabgleich, nach Import) */
const snapshotMsg = () => ({ type: 'snapshot', rev: tracker.rev, state: gameStore.getState().snapshot(), clock: clockInfo(), player });

/** Spielstand übernehmen (POST /save/import): ersetzt den laufenden Stand, der alte bleibt als Sicherung erhalten */
function importSave(data: SaveFile): void {
  persist('vor Import');
  gameStore.getState().hydrate(data.state);
  gameStore.getState().setMode('playing');
  player = data.player;
  persist('Import');
  if (patchTimer) clearTimeout(patchTimer);
  patchTimer = null;
  tracker.reset(gameStore.getState().snapshot());
  broadcast(snapshotMsg());
}
// Spielereignisse (Meldungen, Sounds …) an alle Clients
for (const name of ['notify', 'sound', 'room:changed'] as (keyof GameEvents)[]) bus.on(name, (data) => broadcast({ type: 'event', name, data }, callingClient));

function handleMessage(c: Client, text: string): void {
  let msg: { type?: string; [k: string]: unknown };
  try {
    msg = JSON.parse(text);
  } catch {
    return send(c, { type: 'error', error: 'Ungültiges JSON' });
  }
  if (!c.role) {
    if (msg.type !== 'hello' || msg.token !== TOKEN) {
      send(c, { type: 'error', error: 'Anmeldung fehlgeschlagen (Token)' });
      return c.conn.close(4001, 'token');
    }
    if (msg.protocol !== PROTOCOL) {
      send(c, { type: 'error', error: `Protokollversion ${String(msg.protocol)} wird nicht unterstützt (Kern: ${PROTOCOL})` });
      return c.conn.close(4002, 'protocol');
    }
    c.role = msg.role === 'godot' || msg.role === 'ui' ? msg.role : 'test';
    console.log(`[Kern] Client angemeldet: ${c.role}`);
    return send(c, { type: 'welcome', protocol: PROTOCOL, rev: tracker.rev, state: gameStore.getState().snapshot(), clock: clockInfo(), player });
  }
  switch (msg.type) {
    case 'call': {
      const id = msg.id;
      let result: { type: 'result'; id: unknown; ok: boolean; value?: unknown; error?: string };
      callingClient = c.role === 'ui' ? c : null;
      try {
        result = { type: 'result', id, ok: true, value: execute({ fn: String(msg.fn), args: msg.args as unknown[], rand: msg.rand, now: msg.now }) };
      } catch (err) {
        result = { type: 'result', id, ok: false, error: (err as Error).message };
      } finally {
        callingClient = null;
      }
      // Änderungen sofort verteilen – der Aufrufer erhält den Patch vor dem Ergebnis (Abgleich im Client-Modus)
      flushPatch();
      return send(c, result);
    }
    case 'resync':
      return send(c, snapshotMsg());
    case 'clock':
      c.clockRunning = msg.running === true;
      return;
    case 'pose':
      player = { world: 'godot', position: msg.position as [number, number, number], rotation: Number(msg.rotation ?? 0), vehicleId: (msg.vehicleId as string) ?? null };
      return;
  }
}

// ---------------------------------------------------------------- Spieluhr
// Läuft, solange ein Client (Godot oder die Oberfläche im Client-Modus) meldet, dass gespielt wird.
const running = () => [...clients].some((c) => c.role !== null && c.clockRunning);
const clockInfo = () => makeClockInfo(running());
startClock({ isRunning: running, autosaveSeconds: AUTOSAVE_SECONDS, onAutosave: () => persist('automatisch') });

// ---------------------------------------------------------------- HTTP + WebSocket
const authorized = (req: IncomingMessage) => {
  const url = new URL(req.url ?? '/', `http://${HOST}`);
  return url.searchParams.get('token') === TOKEN || req.headers.authorization === `Bearer ${TOKEN}`;
};
const json = (res: ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${HOST}`);
  if (url.pathname === '/health') return json(res, 200, { ok: true, protocol: PROTOCOL, clients: clients.size, clock: clockInfo() });
  if (url.pathname === '/save/export') {
    if (!authorized(req)) return json(res, 401, { error: 'Token fehlt' });
    return json(res, 200, { version: 2, savedAt: Date.now(), state: gameStore.getState().snapshot(), player });
  }
  if (url.pathname === '/save/import' && req.method === 'POST') {
    if (!authorized(req)) return json(res, 401, { error: 'Token fehlt' });
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (d: Buffer) => {
      size += d.length;
      if (size > 50 * 1024 * 1024) req.destroy();
      else chunks.push(d);
    });
    req.on('end', () => {
      try {
        const data = convertSave(JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')));
        importSave(data);
        console.log(`[Kern] Spielstand importiert (Tag ${data.state.time.day}, Kapital ${data.state.company.money})`);
        json(res, 200, { ok: true, day: data.state.time.day, money: data.state.company.money });
      } catch (err) {
        json(res, 400, { ok: false, error: (err as Error).message });
      }
    });
    return;
  }
  json(res, 404, { error: 'Nicht gefunden' });
});
server.on('upgrade', (req, socket) => {
  if (new URL(req.url ?? '/', `http://${HOST}`).pathname !== '/ws') return socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
  const client: Client = { conn: null as unknown as WsConnection, role: null, clockRunning: false };
  const conn = acceptUpgrade(req, socket, {
    onMessage: (_c, text) => handleMessage(client, text),
    onClose: () => {
      clients.delete(client);
      if (client.role) console.log(`[Kern] Client getrennt: ${client.role}`);
    },
  });
  if (!conn) return;
  client.conn = conn;
  clients.add(client);
});
server.on('error', (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE' ? `[Kern] Port ${PORT} ist belegt – läuft der Kern schon?` : err);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  const info = writeConnectionInfo({ port: PORT, token: TOKEN, pid: process.pid });
  console.log(`[Kern] Bereit auf ws://${HOST}:${PORT}/ws · Verbindungsdaten: ${info}`);
  console.log(`[Kern] Oberfläche im Client-Modus (npm run dev): http://localhost:5173/?core=${PORT}#token=${TOKEN}`);
});

const shutdown = () => {
  persist('Beenden');
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
