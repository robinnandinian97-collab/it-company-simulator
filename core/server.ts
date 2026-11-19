import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { gameStore } from '@/state/gameStore';
import { bus, type GameEvents } from '@/core/events';
import { startSimulation } from '@/core/simulation';
import { acceptUpgrade, type WsConnection } from './ws';
import { StateTracker } from './sync';
import { loadSave, writeConnectionInfo, writeSave, type PlayerPose } from './storage';

/**
 * SPIELKERN (Phase 2 – Gerüst)
 *
 * Führt den bestehenden Store und alle Spielsysteme unverändert aus und ist die einzige Datenquelle.
 * Godot und die Vite-Oberfläche verbinden sich als Clients über WebSocket (nur 127.0.0.1, mit Token).
 *
 * Nachrichten (JSON, Protokoll 1) – siehe ARCHITEKTUR_GODOT.md, Abschnitt 3:
 *   → hello {role, protocol, token}     ← welcome {protocol, rev, state, clock}
 *   ← patch {rev, changes}              ← event {name, data}
 *   → call {id, fn, args}               ← result {id, ok, value | error}
 *   → clock {running}                   → pose {position, rotation, vehicleId}
 */
export const PROTOCOL = 1;
const PORT = Number(process.env.ITCS_PORT ?? 47811);
const HOST = '127.0.0.1';
const TOKEN = process.env.ITCS_TOKEN ?? randomBytes(16).toString('hex');
const AUTOSAVE_SECONDS = 120;

// ---------------------------------------------------------------- Spielstand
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
const broadcast = (msg: unknown) => {
  const text = JSON.stringify(msg);
  for (const c of clients) if (c.role) c.conn.send(text);
};

/** Freigabeliste aufrufbarer Funktionen (Phase 2: bewusst klein; vollständiges Register folgt in Phase 3) */
const API: Record<string, (...args: never[]) => unknown> = {
  'core.ping': () => 'pong',
  'core.save': () => (persist('Befehl'), true),
  'company.addTransaction': (amount: number, label: string) => {
    if (typeof amount !== 'number' || !Number.isFinite(amount) || Math.abs(amount) > 1_000_000) throw new Error('Ungültiger Betrag');
    gameStore.getState().addTransaction(amount, String(label ?? 'Buchung'), amount >= 0 ? 'income' : 'misc');
    return gameStore.getState().company.money;
  },
};

// Zustandsänderungen gebündelt als Patch verteilen (max. 20×/s)
const tracker = new StateTracker();
tracker.reset(gameStore.getState().snapshot());
let patchTimer: ReturnType<typeof setTimeout> | null = null;
gameStore.subscribe(() => {
  if (patchTimer) return;
  patchTimer = setTimeout(() => {
    patchTimer = null;
    const changes = tracker.diff(gameStore.getState().snapshot());
    if (Object.keys(changes).length) broadcast({ type: 'patch', rev: tracker.rev, changes, clock: clockInfo() });
  }, 50);
});
// Spielereignisse (Meldungen, Sounds …) an alle Clients
for (const name of ['notify', 'sound', 'room:changed'] as (keyof GameEvents)[]) bus.on(name, (data) => broadcast({ type: 'event', name, data }));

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
      const fn = API[String(msg.fn)];
      if (!fn) return send(c, { type: 'result', id, ok: false, error: `Unbekannte oder nicht freigegebene Funktion: ${String(msg.fn)}` });
      try {
        const value = fn(...((Array.isArray(msg.args) ? msg.args : []) as never[]));
        return send(c, { type: 'result', id, ok: true, value: value ?? null });
      } catch (err) {
        return send(c, { type: 'result', id, ok: false, error: (err as Error).message });
      }
    }
    case 'clock':
      c.clockRunning = msg.running === true;
      return;
    case 'pose':
      player = { world: 'godot', position: msg.position as [number, number, number], rotation: Number(msg.rotation ?? 0), vehicleId: (msg.vehicleId as string) ?? null };
      return;
  }
}

// ---------------------------------------------------------------- Spieluhr
// Wie im Browser-Spiel: 1 Spielminute je Sekunde (× Zeitraffer). Sie läuft, solange ein Godot-Client aktiv spielt.
let minuteAcc = 0;
let playAcc = 0;
let autosaveAcc = 0;
const running = () => [...clients].some((c) => c.role === 'godot' && c.clockRunning);
function clockInfo() {
  const s = gameStore.getState();
  return { day: s.time.day, minute: s.time.minute, running: running(), timeScale: s.settings.timeScale ?? 1 };
}
setInterval(() => {
  const dt = 0.1;
  if (running()) {
    minuteAcc += dt * (gameStore.getState().settings.timeScale ?? 1);
    if (minuteAcc >= 1) {
      const whole = Math.floor(minuteAcc);
      minuteAcc -= whole;
      gameStore.getState().advanceMinutes(whole);
    }
    playAcc += dt;
    if (playAcc >= 1) {
      playAcc -= 1;
      gameStore.getState().addPlayTime(1);
    }
  }
  autosaveAcc += dt;
  if (autosaveAcc >= AUTOSAVE_SECONDS) {
    autosaveAcc = 0;
    persist('automatisch');
  }
}, 100);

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
});

const shutdown = () => {
  persist('Beenden');
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
