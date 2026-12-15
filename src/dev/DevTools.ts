import { gameStore, type GameMode } from '@/state/gameStore';
import { bus, notify } from '@/core/events';
import { releaseLock } from '@/core/pointerLock';
import { SPAWN } from '@/world/layout';
import { CELLAR_ENTRY } from '@/data/underground';
import { CUSTOMERS } from '@/data/customers';
import { HARDWARE } from '@/data/hardware';
import { VEHICLES } from '@/data/fleet';
import type { NpcRole } from '@/data/characters';
import type { PlayerController } from '@/player/PlayerController';
import type { World } from '@/world/World';
import type { HybridClient } from '@/net/client';
// Systemmodul: Aufrufe laufen im Client-Modus über den Spielkern (dort nur im DEV-Kern freigegeben)
import * as cheats from '@/systems/dev/cheats';
import { GODMODE_FLAG } from '@/systems/dev/cheats';
import { installGodmodeGuard } from '@/systems/dev/godmode';

/**
 * ENTWICKLERWERKZEUGE (nur DEV-Version – ITCS_DEV.exe bzw. Vite-Entwicklungsserver)
 *
 * Geladen von src/core/Game.ts ausschließlich in `if (__ITCS_DEV__) import('@/dev/DevTools')`. Im Release-Build ist
 * __ITCS_DEV__ = false; Rollup entfernt den Zweig, dieses Modul und alles, was nur von hier importiert wird
 * (scripts/release-windows.mjs prüft das Ergebnis auf die Kennung ITCS-DEVTOOLS).
 *
 *  F10        Entwicklerkonsole mit Entwickler-Menü (Schnellknöpfe) – „hilfe“ listet alle Befehle
 *  F9         Debug-Anzeige (Position, Raum, Modus, Kern, Fehler, FPS)
 *  Fehlerprotokoll: console.error/warn, unbehandelte Fehler und Promises werden gesammelt („log“) und – wenn das
 *             Spielfenster vom DEV-Launcher geöffnet wurde (#devlog=PORT&devkey=…) – an dessen Protokoll gesendet.
 */
export const DEVTOOLS_MARKER = 'ITCS-DEVTOOLS';

export interface DevHooks {
  player: PlayerController;
  world: World;
  hybrid: () => HybridClient | null;
  mode: () => GameMode;
  save: () => Promise<void>;
  /** Tastenbehandlung des Spiels sperren, solange die Konsole offen ist */
  blockKeys: (fn: (e: KeyboardEvent) => boolean) => void;
}

type Out = 'info' | 'ok' | 'err' | 'cmd' | 'dim';
interface Command {
  usage: string;
  help: string;
  run: (args: string[]) => string | void | Promise<string | void>;
}

const ROLES: NpcRole[] = ['passant', 'passantin', 'geschaeftsmann', 'student', 'rentnerin', 'rentner', 'jogger', 'tourist', 'polizist', 'lieferant', 'handwerker', 'kurier', 'kunde', 'kundin', 'bauarbeiter'] as NpcRole[];

const CSS = `
.itcs-dev-badge{position:fixed;right:8px;bottom:8px;z-index:9998;font:600 11px/1 system-ui,sans-serif;letter-spacing:.08em;color:#111;background:#ffb020;padding:4px 7px;border-radius:4px;pointer-events:none;opacity:.85}
.itcs-dev-con{position:fixed;left:0;right:0;top:0;height:46vh;min-height:300px;z-index:9999;display:none;grid-template-columns:1fr 290px;background:rgba(10,14,20,.94);color:#d6e2ee;font:13px/1.45 Consolas,'Cascadia Mono',monospace;border-bottom:2px solid #ffb020;box-shadow:0 8px 30px rgba(0,0,0,.5)}
.itcs-dev-con.open{display:grid}
.itcs-dev-main{display:flex;flex-direction:column;min-width:0;min-height:0}
.itcs-dev-out{flex:1;overflow:auto;padding:8px 12px;white-space:pre-wrap;word-break:break-word}
.itcs-dev-out .ok{color:#7ee787}.itcs-dev-out .err{color:#ff7b72}.itcs-dev-out .cmd{color:#ffb020}.itcs-dev-out .dim{color:#7d8b99}
.itcs-dev-in{display:flex;border-top:1px solid #2a3542}
.itcs-dev-in span{padding:8px 0 8px 12px;color:#ffb020}
.itcs-dev-in input{flex:1;background:transparent;border:0;outline:0;color:#fff;font:inherit;padding:8px}
.itcs-dev-menu{border-left:1px solid #2a3542;overflow:auto;padding:8px;display:flex;flex-direction:column;gap:6px}
.itcs-dev-menu h4{margin:6px 0 0;font:600 11px system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#7d8b99}
.itcs-dev-menu .row{display:flex;flex-wrap:wrap;gap:4px}
.itcs-dev-menu button{font:12px system-ui,sans-serif;background:#1c2631;color:#d6e2ee;border:1px solid #33414f;border-radius:4px;padding:4px 7px;cursor:pointer}
.itcs-dev-menu button:hover{background:#2a3848;border-color:#ffb020}
.itcs-dev-menu button.on{background:#4a3a10;border-color:#ffb020;color:#ffd27a}
.itcs-dev-dbg{position:fixed;left:8px;top:8px;z-index:9997;display:none;font:12px/1.4 Consolas,monospace;color:#e8f0f8;background:rgba(0,0,0,.62);padding:6px 9px;border-radius:5px;pointer-events:none;white-space:pre}
.itcs-dev-dbg.open{display:block}
.itcs-dev-chat{position:fixed;left:12px;bottom:56px;width:min(620px,calc(100vw - 24px));z-index:9998;display:flex;flex-direction:column;gap:6px;pointer-events:none;font:14px/1.4 Consolas,'Cascadia Mono',monospace}
.itcs-dev-chat-log{display:flex;flex-direction:column;gap:2px;max-height:38vh;overflow:hidden}
.itcs-dev-chat.open .itcs-dev-chat-log{overflow:auto;pointer-events:auto}
.itcs-dev-chat-log div{align-self:flex-start;max-width:100%;padding:2px 8px;border-radius:3px;background:rgba(0,0,0,.55);color:#e8f0f8;white-space:pre-wrap;word-break:break-word;transition:opacity .6s}
.itcs-dev-chat-log div.old{opacity:0}
.itcs-dev-chat.open .itcs-dev-chat-log div.old{opacity:1}
.itcs-dev-chat-log .ok{color:#7ee787}.itcs-dev-chat-log .err{color:#ff7b72}.itcs-dev-chat-log .cmd{color:#ffd27a}.itcs-dev-chat-log .dim{color:#9aa8b6}
.itcs-dev-chat-in{display:none;background:rgba(0,0,0,.7);border:1px solid #ffb020;border-radius:4px;pointer-events:auto}
.itcs-dev-chat.open .itcs-dev-chat-in{display:flex}
.itcs-dev-chat-in input{flex:1;background:transparent;border:0;outline:0;color:#fff;font:inherit;padding:7px 10px}
`;

export function installDevTools(hooks: DevHooks): void {
  const { player, world } = hooks;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  document.title = `[DEV] ${document.title}`;

  const badge = el('div', 'itcs-dev-badge', 'DEV · Enter Chat · F10 Konsole · F9 Debug');
  badge.dataset.marker = DEVTOOLS_MARKER;
  const con = el('div', 'itcs-dev-con');
  const main = el('div', 'itcs-dev-main');
  const out = el('div', 'itcs-dev-out');
  const inRow = el('div', 'itcs-dev-in');
  const input = document.createElement('input');
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.placeholder = 'Befehl … (hilfe, Tab ergänzt, ↑/↓ Verlauf, Esc/F10 schließt)';
  inRow.append(el('span', '', '>'), input);
  main.append(out, inRow);
  const menu = el('div', 'itcs-dev-menu');
  con.append(main, menu);
  const dbg = el('div', 'itcs-dev-dbg');
  // Chat-Fenster (Enter): Befehle wie in der Konsole, Ausgabe als kurz sichtbare Chatzeilen
  const chat = el('div', 'itcs-dev-chat');
  const chatLog = el('div', 'itcs-dev-chat-log');
  const chatRow = el('div', 'itcs-dev-chat-in');
  const chatInput = document.createElement('input');
  chatInput.spellcheck = false;
  chatInput.autocomplete = 'off';
  chatInput.placeholder = 'Befehl, z. B. cheat max oder /hilfe – Enter sendet, Esc schließt';
  chatRow.append(chatInput);
  chat.append(chatLog, chatRow);
  document.body.append(badge, con, dbg, chat);

  // ---------------------------------------------------------------- Fehlerprotokoll
  const errors: { t: string; level: string; text: string }[] = [];
  const params = new URLSearchParams(location.hash.replace(/^#/, ''));
  const logPort = Number(params.get('devlog')) || 0;
  const logKey = params.get('devkey') ?? '';
  let sendQueue: string[] = [];
  let sendTimer = 0;
  const flushLog = () => {
    sendTimer = 0;
    if (!logPort || !sendQueue.length) return;
    const body = sendQueue.join('\n');
    sendQueue = [];
    // text/plain ohne eigene Header = „einfache“ Anfrage (kein CORS-Vorabcheck); Antwort wird nicht gebraucht
    void fetch(`http://127.0.0.1:${logPort}/log?key=${encodeURIComponent(logKey)}`, { method: 'POST', body, mode: 'no-cors', keepalive: true }).catch(() => undefined);
  };
  const record = (level: string, args: unknown[]) => {
    const text = args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack ?? ''}` : typeof a === 'string' ? a : safeJson(a))).join(' ');
    const t = new Date().toLocaleTimeString('de-DE');
    errors.push({ t, level, text });
    if (errors.length > 300) errors.shift();
    sendQueue.push(`${new Date().toISOString()} ${level} ${text}`);
    if (!sendTimer) sendTimer = window.setTimeout(flushLog, 500);
  };
  for (const level of ['error', 'warn'] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      record(level === 'error' ? 'E' : 'W', args);
      orig(...args);
    };
  }
  window.addEventListener('error', (e) => record('E', [`Unbehandelter Fehler: ${e.message} (${e.filename}:${e.lineno})`]));
  window.addEventListener('unhandledrejection', (e) => record('E', ['Unbehandeltes Promise:', e.reason]));
  if (logPort) record('I', [`Spielfenster (DEV) geöffnet: ${location.origin}, Kern ${hooks.hybrid() ? 'verbunden' : 'nicht verbunden'}`]);

  // ---------------------------------------------------------------- Ausgabe
  const print = (text: string, kind: Out = 'info') => {
    const line = el('div', kind, text);
    out.append(line);
    while (out.childElementCount > 500) out.firstElementChild?.remove();
    out.scrollTop = out.scrollHeight;
    const chatLine = el('div', kind, text);
    chatLog.append(chatLine);
    while (chatLog.childElementCount > 60) chatLog.firstElementChild?.remove();
    chatLog.scrollTop = chatLog.scrollHeight;
    window.setTimeout(() => chatLine.classList.add('old'), 10000);
  };

  // ---------------------------------------------------------------- Zustände (nicht gespeichert)
  let debugOn = false;
  const godOn = () => gameStore.getState().progress.flags.includes(GODMODE_FLAG);
  installGodmodeGuard(); // wirkt nur ohne Kern; im Client-Modus wacht der DEV-Kern

  const onOff = (arg: string | undefined, current: boolean) => (arg === undefined ? !current : /^(an|on|1|ja|true)$/i.test(arg));
  const teleport = (x: number, z: number, yaw = player.yaw) => {
    if (world.field?.driving) throw new Error('Erst aussteigen (im Fahrzeug kein Teleport)');
    bus.emit('player:teleport', { x, z, yaw });
    return `Teleport nach ${x.toFixed(1)} / ${z.toFixed(1)}`;
  };
  const TARGETS: Record<string, () => { x: number; z: number; yaw: number }> = {
    buero: () => SPAWN,
    parkplatz: () => ({ x: 15, z: -2, yaw: 0 }),
    strasse: () => ({ x: 15, z: -9, yaw: 0 }),
    keller: () => CELLAR_ENTRY,
  };
  for (const c of CUSTOMERS) {
    TARGETS[`kunde:${c.id}`] = () => {
      const p = world.plots?.doorFront(c.id);
      if (!p) throw new Error(`Haustür von ${c.name} nicht gefunden`);
      return p;
    };
  }
  const run = async (fn: () => unknown) => String((await fn()) ?? '');

  // ---------------------------------------------------------------- Befehle
  const commands: Record<string, Command> = {
    hilfe: { usage: 'hilfe [befehl]', help: 'Befehle anzeigen', run: ([c]) => {
      if (c && commands[c]) return `${commands[c].usage}\n  ${commands[c].help}`;
      return Object.entries(commands).filter(([k]) => !k.startsWith('__')).map(([, v]) => `${v.usage.padEnd(34)} ${v.help}`).join('\n');
    } },
    geld: { usage: 'geld <betrag> | geld +/-<betrag>', help: 'Kapital setzen bzw. ändern', run: ([a]) => {
      if (!a) return `Kapital: ${gameStore.getState().company.money.toLocaleString('de-DE')} €`;
      return /^[+-]/.test(a) ? cheats.addMoney(a) : cheats.setMoney(a);
    } },
    stufe: { usage: 'stufe <1–50>', help: 'Unternehmensstufe setzen', run: ([a]) => cheats.setLevel(a) },
    xp: { usage: 'xp <menge>', help: 'Erfahrungspunkte hinzufügen', run: ([a]) => cheats.addXp(a) },
    ruf: { usage: 'ruf <0–100>', help: 'Reputation setzen', run: ([a]) => cheats.setReputation(a) },
    item: { usage: 'item <id|alle> [anzahl]', help: 'Gegenstände ins Lager legen', run: ([id, n]) => cheats.spawnItem(id, n ?? 1) },
    items: { usage: 'items [filter]', help: 'Gegenstands-IDs auflisten', run: ([f]) => cheats.itemIds().filter((i) => !f || i.includes(f) || (HARDWARE[i]?.name ?? '').toLowerCase().includes(f.toLowerCase())).map((i) => `${i.padEnd(28)} ${HARDWARE[i]?.name ?? 'Werkzeug'}`).join('\n') },
    inv: { usage: 'inv <id|liste|alle> [anzahl]', help: 'Gegenstand ins Spielerinventar legen (I)', run: async ([id, n]) => {
      const { INV_ITEMS } = await import('@/data/inventoryItems');
      const { giveItem } = await import('@/systems/inventory/inventory');
      if (!id || id === 'liste') return Object.values(INV_ITEMS).map((d) => `${d.id.padEnd(20)} ${d.name}`).join('\n');
      const ids = id === 'alle' ? Object.keys(INV_ITEMS).filter((k) => k !== 'bargeld') : [id];
      const out: string[] = [];
      for (const k of ids) {
        const err = giveItem(k, Math.max(1, Number(n) || (k === 'bargeld' ? 100 : 1)));
        out.push(err ? `${k}: ${err}` : `${k}: ok`);
      }
      return out.join('\n');
    } },
    fahrzeug: { usage: `fahrzeug <${Object.keys(VEHICLES).join('|')}>`, help: 'Firmenfahrzeug spawnen (Firmenparkplatz)', run: ([t]) => cheats.spawnVehicle(t ?? 'transporter') },
    'fahrzeug-weg': { usage: 'fahrzeug-weg <id>', help: 'Firmenfahrzeug entfernen', run: ([id]) => cheats.removeVehicle(id) },
    fahrzeuge: { usage: 'fahrzeuge', help: 'Fuhrpark auflisten', run: () => gameStore.getState().fleet.vehicles.map((v) => `${v.id.padEnd(8)} ${v.type.padEnd(15)} ${v.plate.padEnd(10)} ${v.at}`).join('\n') || '(keine Fahrzeuge)' },
    npc: { usage: 'npc [anzahl] [rolle]', help: `Passanten neben dir erzeugen (draußen sichtbar; Rollen: ${ROLES.join(', ')})`, run: ([n, role]) => {
      const count = Math.max(1, Math.min(30, Number(n) || 1));
      if (role && !ROLES.includes(role as NpcRole)) throw new Error(`Unbekannte Rolle „${role}“`);
      if (!world.pedestrians) throw new Error('Passanten sind noch nicht geladen');
      const made = world.pedestrians.spawnExtra(count, player.position.x, player.position.z, role as NpcRole | undefined);
      return `${made} Passant(en) erzeugt (gesamt ${world.pedestrians.count})`;
    } },
    tp: { usage: 'tp <ziel> | tp <x> <z>', help: 'Teleport (Ziele: „ziele“)', run: ([a, b]) => {
      if (a !== undefined && b !== undefined && Number.isFinite(Number(a)) && Number.isFinite(Number(b))) return teleport(Number(a), Number(b));
      const target = TARGETS[a ?? ''];
      if (!target) throw new Error(`Unbekanntes Ziel „${a ?? ''}“ – siehe „ziele“`);
      const p = target();
      return teleport(p.x, p.z, p.yaw);
    } },
    ziele: { usage: 'ziele', help: 'Teleport-Ziele auflisten', run: () => Object.keys(TARGETS).join('\n') },
    pos: { usage: 'pos', help: 'eigene Position', run: () => `x ${player.position.x.toFixed(2)}  y ${player.position.y.toFixed(2)}  z ${player.position.z.toFixed(2)}  Blick ${(player.yaw * 57.3).toFixed(0)}°  (${gameStore.getState().currentRoom})` },
    god: { usage: 'god [an|aus]', help: 'Godmode: Kapital und Reputation sinken nicht', run: ([a]) => cheats.setGodmode(onOff(a, godOn()) ? 'an' : 'aus') },
    noclip: { usage: 'noclip [an|aus]', help: 'Durch Wände, fliegen (Leertaste/Strg)', run: ([a]) => {
      player.noclip = onOff(a, player.noclip);
      return `Noclip ${player.noclip ? 'an' : 'aus'}`;
    } },
    tempo: { usage: 'tempo <faktor>', help: 'Laufgeschwindigkeit (1 = normal)', run: ([a]) => {
      const f = Number(a);
      if (!(f > 0 && f <= 20)) throw new Error('Faktor 0,1–20');
      player.speedMultiplier = f;
      return `Tempo ×${f}`;
    } },
    'export-innenraum': { usage: 'export-innenraum', help: 'Firmen-Einrichtung als glTF nach Godot exportieren (nur Entwicklungsserver mit ?nobatch)', run: async () => {
      if (!import.meta.env.DEV) throw new Error('Nur im Entwicklungsserver (npm run dev)');
      if (!new URLSearchParams(location.search).has('nobatch')) throw new Error('Bitte mit ?nobatch starten (sonst sind Böden mit der Einrichtung verschmolzen)');
      const { exportInterior, saveToGodot } = await import('./exportInterior');
      const r = await exportInterior(world);
      await saveToGodot('firmengebaeude.glb', r.glb);
      await saveToGodot('firmengebaeude.json', JSON.stringify(r.meta, null, 1) + '\n');
      return `Exportiert: ${r.stats.roots} Objekte, ${r.stats.meshes} Meshes, ${r.stats.lights} Lichter, ${r.stats.colliders} Kollisionsflächen, ${r.stats.interactables} Bedienpunkte, ${(r.glb.byteLength / 1048576).toFixed(1)} MB`;
    } },
    'export-keller': { usage: 'export-keller', help: 'Keller als glTF nach Godot exportieren (nur Entwicklungsserver)', run: async () => {
      if (!import.meta.env.DEV) throw new Error('Nur im Entwicklungsserver (npm run dev)');
      const { exportKeller } = await import('./exportKeller');
      const { saveToGodot } = await import('./exportInterior');
      const r = await exportKeller(world);
      await saveToGodot('keller.glb', r.glb);
      await saveToGodot('keller.json', JSON.stringify(r.meta, null, 1) + '\n');
      return `Keller exportiert: ${r.stats.meshes} Meshes, ${r.stats.slots} Einbauplätze, ${r.stats.lights} Lichter, ${r.stats.colliders} Kollisionsflächen, ${r.stats.interactables} Bedienpunkte, ${(r.glb.byteLength / 1048576).toFixed(1)} MB`;
    } },
    'export-orte': { usage: 'export-orte', help: 'Kundengebäude (Innenräume) als glTF nach Godot exportieren (nur Entwicklungsserver)', run: async () => {
      if (!import.meta.env.DEV) throw new Error('Nur im Entwicklungsserver (npm run dev)');
      const { exportSites } = await import('./exportSites');
      const { saveToGodot } = await import('./exportInterior');
      const r = await exportSites(world);
      await saveToGodot('kundenorte.glb', r.glb);
      await saveToGodot('kundenorte.json', JSON.stringify(r.meta, null, 1) + '\n');
      return `Kundengebäude exportiert: ${r.stats.sites} Typen, ${r.stats.meshes} Meshes, ${r.stats.lights} Lichter, ${r.stats.colliders} Kollisionsflächen, ${r.stats.interactables} Bedienpunkte`;
    } },
    'export-anbau': { usage: 'export-anbau', help: 'Anbau-Ausstattung (Räume, Stellplätze, Einrichtung, Kisten) als glTF nach Godot exportieren (nur Entwicklungsserver, ?nobatch)', run: async () => {
      if (!import.meta.env.DEV) throw new Error('Nur im Entwicklungsserver (npm run dev)');
      const { exportAnnex } = await import('./exportAnnex');
      const { saveToGodot } = await import('./exportInterior');
      const r = await exportAnnex(world);
      await saveToGodot('anbau.glb', r.glb);
      await saveToGodot('anbau.json', JSON.stringify(r.meta, null, 1) + '\n');
      return `Anbau exportiert: ${r.stats.nodes} Knoten, ${r.stats.meshes} Meshes, ${r.stats.lights} Lichter, ${r.stats.colliders} Kollisionsflächen, ${r.stats.slots} Stellplätze, ${(r.glb.byteLength / 1048576).toFixed(1)} MB`;
    } },
    zeit: { usage: 'zeit <HH:MM> [tag]', help: 'Spielzeit setzen', run: ([hm, day]) => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(hm ?? '');
      if (!m) throw new Error('Format HH:MM');
      return cheats.setTime(Number(m[1]) * 60 + Number(m[2]), day === undefined ? undefined : Number(day));
    } },
    fps: { usage: 'fps [an|aus]', help: 'FPS-Anzeige', run: ([a]) => {
      const on = onOff(a, gameStore.getState().settings.showFps);
      gameStore.getState().updateSettings({ showFps: on });
      return `FPS-Anzeige ${on ? 'an' : 'aus'}`;
    } },
    debug: { usage: 'debug [an|aus]', help: 'Debug-Anzeige (auch F9)', run: ([a]) => {
      debugOn = onOff(a, debugOn);
      dbg.classList.toggle('open', debugOn);
      return `Debug-Anzeige ${debugOn ? 'an' : 'aus'}`;
    } },
    log: { usage: 'log [anzahl|leeren]', help: 'Fehlerprotokoll dieser Sitzung', run: ([a]) => {
      if (a === 'leeren') {
        errors.length = 0;
        return 'Fehlerprotokoll geleert';
      }
      const n = Number(a) || 30;
      return errors.slice(-n).map((e) => `${e.t} ${e.level} ${e.text}`).join('\n') || '(keine Fehler/Warnungen)';
    } },
    cheat: { usage: 'cheat [max]', help: 'Stufe 10 + 9.999.999 € (max: alles freischalten)', run: async ([a]) => {
      const m = await import('@/dev/cheat');
      m.applyCheat(a === 'max' ? 'max' : 'basic');
      return 'Cheat angewendet';
    } },
    speichern: { usage: 'speichern', help: 'Spielstand speichern (wie F5)', run: async () => {
      await hooks.save();
      return 'gespeichert';
    } },
    status: { usage: 'status', help: 'Version, Kern, Modus', run: () => {
      const h = hooks.hybrid();
      return [`Variante: ${__ITCS_FLAVOR__}`, `Modus: ${hooks.mode()}`, `Kern: ${h ? `${h.status} (weitergeleitet ${h.forwarded}, Korrekturen ${h.corrections})` : 'ohne Kern (Browser-Spielstand)'}`, `Protokoll an DEV-Launcher: ${logPort ? `Port ${logPort}` : 'nein'}`, `Godmode ${godOn() ? 'an' : 'aus'}, Noclip ${player.noclip ? 'an' : 'aus'}`].join('\n');
    } },
    leeren: { usage: 'leeren', help: 'Ausgabe leeren', run: () => {
      out.textContent = '';
    } },
  };
  const alias: Record<string, string> = { help: 'hilfe', money: 'geld', level: 'stufe', rep: 'ruf', give: 'item', vehicle: 'fahrzeug', teleport: 'tp', godmode: 'god', time: 'zeit', save: 'speichern', clear: 'leeren', cls: 'leeren', speed: 'tempo' };

  const history: string[] = [];
  let histPos = -1;
  const exec = async (line: string) => {
    const text = line.trim();
    if (!text) return;
    history.push(text);
    histPos = -1;
    print(`> ${text}`, 'cmd');
    const [name, ...args] = text.replace(/^\//, '').split(/\s+/);
    const cmd = commands[alias[name.toLowerCase()] ?? name.toLowerCase()];
    if (!cmd) return print(`Unbekannter Befehl „${name}“ – „hilfe“ zeigt alle Befehle`, 'err');
    try {
      const r = await run(() => cmd.run(args));
      if (r) print(r, 'ok');
      refreshMenu();
    } catch (err) {
      print((err as Error).message ?? String(err), 'err');
    }
  };

  // ---------------------------------------------------------------- Entwickler-Menü (Schnellknöpfe)
  const toggles: { btn: HTMLButtonElement; on: () => boolean }[] = [];
  const section = (title: string, items: [string, string, (() => boolean)?][]) => {
    menu.append(el('h4', '', title));
    const row = el('div', 'row');
    for (const [label, command, on] of items) {
      const b = document.createElement('button');
      b.textContent = label;
      b.title = command;
      b.addEventListener('click', () => void exec(command));
      row.append(b);
      if (on) toggles.push({ btn: b, on });
    }
    menu.append(row);
  };
  section('Wirtschaft', [['+100.000 €', 'geld +100000'], ['1 Mio €', 'geld 1000000'], ['+1.000 XP', 'xp 1000'], ['Stufe +1', '__stufe+1'], ['Ruf 100', 'ruf 100'], ['Alles max', 'cheat max']]);
  section('Spieler', [['Godmode', 'god', godOn], ['Noclip', 'noclip', () => player.noclip], ['Tempo ×3', 'tempo 3'], ['Tempo ×1', 'tempo 1'], ['Position', 'pos']]);
  section('Teleport', [['Büro', 'tp buero'], ['Parkplatz', 'tp parkplatz'], ['Straße', 'tp strasse'], ['Keller', 'tp keller'], ...CUSTOMERS.slice(0, 4).map((c) => [c.name.split(' ')[0], `tp kunde:${c.id}`] as [string, string])]);
  section('Spawnen', [['Servicewagen', 'fahrzeug servicewagen'], ['IT-Transporter', 'fahrzeug it-transporter'], ['5 Passanten', 'npc 5'], ['Polizist', 'npc 1 polizist'], ['Lager füllen', 'item alle 5']]);
  section('Zeit', [['08:00', 'zeit 08:00'], ['12:00', 'zeit 12:00'], ['18:00', 'zeit 18:00'], ['22:00', 'zeit 22:00']]);
  section('Anzeige', [['FPS', 'fps', () => gameStore.getState().settings.showFps], ['Debug (F9)', 'debug', () => debugOn], ['Fehlerlog', 'log'], ['Status', 'status'], ['Speichern', 'speichern']]);
  // Sonderfall: Stufe +1 aus dem aktuellen Wert
  commands['__stufe+1'] = { usage: '', help: '', run: () => cheats.setLevel(gameStore.getState().company.level + 1) };
  function refreshMenu() {
    for (const t of toggles) t.btn.classList.toggle('on', t.on());
  }

  // ---------------------------------------------------------------- Öffnen/Schließen, Tasten
  const isOpen = () => con.classList.contains('open');
  const toggle = (open = !isOpen()) => {
    con.classList.toggle('open', open);
    if (open) {
      releaseLock();
      refreshMenu();
      window.setTimeout(() => input.focus(), 0);
    } else input.blur();
  };
  const isChatOpen = () => chat.classList.contains('open');
  // Der Chat lässt die Maus gefangen (sonst öffnet das Spiel beim Verlust des Pointer-Locks das Pausenmenü).
  // Esc beendet den Pointer-Lock wie immer → Pausenmenü; der Chat schließt sich dabei mit.
  const toggleChat = (open = !isChatOpen()) => {
    chat.classList.toggle('open', open);
    if (open) {
      chatInput.focus();
    } else {
      chatInput.value = '';
      chatInput.blur();
    }
  };
  const typingInField = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  hooks.blockKeys((e) => (isOpen() || isChatOpen()) && e.code !== 'F5');
  window.addEventListener(
    'keydown',
    (e) => {
      // Enter öffnet den Chat – nur im freien Spiel, nicht in Menüs/Fenstern und nicht beim Tippen in ein Feld
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.repeat && !isOpen() && !isChatOpen() && hooks.mode() === 'playing' && !typingInField(e.target)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleChat(true);
        return;
      }
      if (isChatOpen() && e.code === 'Escape') {
        toggleChat(false);
        return;
      }
      if (e.code === 'F10') {
        if (isChatOpen()) toggleChat(false);
        e.preventDefault();
        e.stopImmediatePropagation();
        toggle();
        return;
      }
      if (e.code === 'F9') {
        e.preventDefault();
        void exec('debug');
        return;
      }
      if (!isOpen()) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggle(false);
      }
    },
    true,
  );
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement && isChatOpen()) toggleChat(false);
  });
  // Solange der Chat offen ist, dreht die Maus die Kamera nicht
  for (const type of ['mousemove', 'wheel'] as const) {
    window.addEventListener(type, (e) => {
      if (isChatOpen()) e.stopPropagation();
    }, { capture: true, passive: true });
  }
  chatInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = chatInput.value;
      toggleChat(false);
      void exec(v);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (!history.length) return;
      histPos = histPos < 0 ? history.length : histPos;
      histPos = Math.max(0, Math.min(history.length, histPos + (e.key === 'ArrowUp' ? -1 : 1)));
      chatInput.value = history[histPos] ?? '';
    }
  });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      const v = input.value;
      input.value = '';
      void exec(v);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (!history.length) return;
      histPos = histPos < 0 ? history.length : histPos;
      histPos = Math.max(0, Math.min(history.length, histPos + (e.key === 'ArrowUp' ? -1 : 1)));
      input.value = history[histPos] ?? '';
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const [head, ...rest] = input.value.split(' ');
      if (!rest.length) {
        const m = Object.keys(commands).filter((c) => !c.startsWith('__') && c.startsWith(head));
        if (m.length === 1) input.value = m[0] + ' ';
        else if (m.length) print(m.join('  '), 'dim');
      } else if (head === 'tp' || head === 'item') {
        const pool = head === 'tp' ? Object.keys(TARGETS) : cheats.itemIds();
        const m = pool.filter((c) => c.startsWith(rest[0]));
        if (m.length === 1) input.value = `${head} ${m[0]} `;
        else if (m.length) print(m.slice(0, 40).join('  '), 'dim');
      }
    }
  });

  // ---------------------------------------------------------------- Debug-Anzeige
  let frames = 0;
  let fpsT = performance.now();
  let fps = 0;
  const tick = () => {
    frames++;
    const now = performance.now();
    if (now - fpsT >= 500) {
      fps = Math.round((frames * 1000) / (now - fpsT));
      frames = 0;
      fpsT = now;
      if (debugOn) {
        const s = gameStore.getState();
        const h = hooks.hybrid();
        const st = world.stats;
        const p = player.position;
        dbg.textContent = [
          `ITCS ${__ITCS_FLAVOR__.toUpperCase()}  ${fps} FPS  ${st.calls} Draw Calls  ${(st.triangles / 1000).toFixed(0)}k Dreiecke`,
          `Pos ${p.x.toFixed(1)} / ${p.y.toFixed(1)} / ${p.z.toFixed(1)}  Blick ${((player.yaw * 180) / Math.PI).toFixed(0)}°`,
          `Ort ${s.currentRoom || '–'}  Modus ${hooks.mode()}${world.field?.driving ? '  (fährt)' : ''}`,
          `Tag ${s.time.day} ${String(Math.floor(s.time.minute / 60)).padStart(2, '0')}:${String(s.time.minute % 60).padStart(2, '0')}  Stufe ${s.company.level}  ${s.company.money.toLocaleString('de-DE')} €`,
          `Kern ${h ? `${h.status}  →${h.forwarded}  Korr. ${h.corrections}` : 'aus'}  Passanten ${world.pedestrians?.count ?? 0}`,
          `God ${godOn() ? 'AN' : 'aus'}  Noclip ${player.noclip ? 'AN' : 'aus'}  Tempo ×${player.speedMultiplier}  Fehler ${errors.filter((e) => e.level === 'E').length}`,
        ].join('\n');
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  print(`IT Company Simulator – Entwicklerkonsole (${__ITCS_FLAVOR__}). „hilfe“ zeigt alle Befehle.`, 'dim');
  if (hooks.hybrid()) print('Cheats laufen über den Spielkern (nur im DEV-Kern freigegeben).', 'dim');
  notify('Entwicklerversion: Enter öffnet den Befehls-Chat, F10 die Entwicklerkonsole, F9 die Debug-Anzeige.', 'info', 'DEV');
  (window as unknown as { __dev: unknown }).__dev = { exec, commands, errors, toggle, toggleChat };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}
