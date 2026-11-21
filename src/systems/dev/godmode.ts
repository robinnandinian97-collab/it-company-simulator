import { gameStore } from '@/state/gameStore';
import { hybridActive } from '@/net/hybrid';
import { GODMODE_FLAG } from './cheats';

/**
 * Godmode-Wächter (nur DEV): Solange das Flag „dev-godmode“ gesetzt ist, werden Verluste an Kapital und Reputation
 * sofort zurückgenommen (Buchungen bleiben in der Liste sichtbar). Das Spiel hat keine Lebenspunkte – „unverwundbar“
 * heißt hier: keine wirtschaftlichen Verluste.
 *
 * Läuft nur dort, wo der Spielzustand verbindlich ist: im Entwicklerkern (core/devapi.ts) bzw. in der Oberfläche
 * ohne Kern. Im Client-Modus der Oberfläche greift der Kern – lokal würde die Korrektur nur doppelt rechnen.
 */
let installed = false;

export function installGodmodeGuard(): void {
  if (installed) return;
  installed = true;
  gameStore.subscribe((s, prev) => {
    if (hybridActive() || !s.progress.flags.includes(GODMODE_FLAG)) return;
    const money = s.company.money < prev.company.money ? prev.company.money : s.company.money;
    const reputation = s.company.reputation < prev.company.reputation ? prev.company.reputation : s.company.reputation;
    if (money !== s.company.money || reputation !== s.company.reputation) gameStore.setState((x) => ({ company: { ...x.company, money, reputation } }));
  });
}
