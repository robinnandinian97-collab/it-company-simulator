import { gameStore } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import type { UgTarget, UndergroundState } from '@/types/domain';
import { HEAT, TARGET_LABELS } from '@/data/underground';
import { addHeat, level, maxSecurity, rigBonus, rigPower, round2, seeded, timeFactor } from './model';
import { bookLedger, isClosed, logEvent, startInvestigation } from './risk';

/**
 * Fiktives Hacking-Minispiel – ein reines Puzzlespiel. Es gibt keine echten Exploits, Zugangsdaten,
 * Netzwerkzugriffe oder Wallet-Anbindungen: Ziele, Sicherheitsstufen und „Firewalls“ sind Spielwerte,
 * die Stufen sind abstrakte Rätsel (Ressourcen, Muster, Logik, Reaktion).
 *
 * Ablauf: planHack() erzeugt die Stufen passend zum Ziel und zur Kellerausstattung. Die Oberfläche spielt sie
 * nacheinander; währenddessen steigt die Spur (trace). Erreicht sie 100 %, ist der Zugriff entdeckt.
 * Zum Schluss wertet resolveHack() das Ergebnis aus (Belohnung, Ermittlungsdruck, Protokoll).
 */

// ---------------------------------------------------------------- Ziele
export function generateTargets(day: number, u: UndergroundState, count = 5): UgTarget[] {
  const rnd = seeded(day * 6151 + u.boughtDay * 3 + 99);
  const labels = [...TARGET_LABELS];
  const out: UgTarget[] = [];
  for (let i = 0; i < count; i++) {
    const li = Math.floor(rnd() * labels.length);
    const label = labels.splice(li, 1)[0] ?? `Wallet ${i + 1}`;
    // Sicherheitsstufen 1–5 (mindestens eines passend zum Rechner)
    const security = i === 0 ? Math.max(1, Math.min(maxSecurity(u), 1 + Math.floor(rnd() * maxSecurity(u)))) : 1 + Math.floor(rnd() * 5);
    const vary = () => Math.max(1, Math.min(5, security + Math.floor(rnd() * 3) - 1));
    const hex = (n: number) => Array.from({ length: n }, () => '0123456789ABCDEF'[Math.floor(rnd() * 16)]).join('');
    out.push({
      id: `ugt-${day}-${i}`,
      label,
      address: `NX-${hex(4)}…${hex(4)}`,
      balance: round2((40 + rnd() * 120) * Math.pow(security, 1.6)),
      security,
      firewall: vary(),
      encryption: vary(),
      detection: Math.round(10 + security * 8 + rnd() * 10),
      status: 'offen',
    });
  }
  return out;
}

/** Warum ein Ziel nicht angegriffen werden kann – oder null */
export function hackBlocked(u: UndergroundState, day: number, t: UgTarget | undefined): string | null {
  if (!u.owned) return 'Kein Keller vorhanden.';
  if (isClosed(u, day)) return 'Der Keller ist versiegelt.';
  if (!t) return 'Ziel nicht gefunden.';
  if (t.status === 'geleert') return 'Dieses Wallet ist leer.';
  if (t.status === 'gesperrt') return 'Das Ziel hat dich bemerkt und ist gesperrt.';
  if (t.security > maxSecurity(u)) return `Dein Kellerrechner schafft höchstens Sicherheitsstufe ${maxSecurity(u)}.`;
  return null;
}

// ---------------------------------------------------------------- Rätselstufen
export interface FirewallNode {
  id: number;
  label: string;
  strength: number;
  broken: boolean;
}
export interface FirewallStage {
  kind: 'firewall';
  nodes: FirewallNode[];
  /** verfügbare Rechenzyklen */
  budget: number;
  bypassChance: number;
}
export interface SequenceStage {
  kind: 'sequence';
  shown: number[];
  options: number[];
  answer: number;
  /** Hinweis (ab Monitore 3 / Analyse 3) */
  hint: string;
}
export interface CipherStage {
  kind: 'cipher';
  length: number;
  symbols: string[];
  code: number[];
  attempts: number;
  guesses: { guess: number[]; exact: number; near: number }[];
}
export interface TimingStage {
  kind: 'timing';
  hits: number;
  /** Breite des Zielfensters (Anteil 0–1) */
  window: number;
  /** Umläufe je Sekunde */
  speed: number;
  done: number;
}
export type HackStage = FirewallStage | SequenceStage | CipherStage | TimingStage;

export interface HackPlan {
  targetId: string;
  stages: HackStage[];
  /** Spur zu Beginn (%) */
  traceStart: number;
  /** Anstieg der Spur je Sekunde (%) */
  traceRate: number;
  /** Strafen für Fehler (% Spur) */
  penalty: { wrong: number; miss: number; brute: number; bypassFail: number };
}

const NODE_LABELS = ['Paketfilter', 'Proxy-Wand', 'Wächterprozess', 'Ratenbegrenzung', 'Honigtopf-Weiche', 'Signaturprüfung', 'Quorum-Knoten'];
const SYMBOLS = ['◆', '●', '▲', '■', '★', '✚', '⬢'];

export function firewallStage(level: number, power: number, rnd: () => number): FirewallStage {
  const n = Math.min(6, 2 + level);
  const nodes: FirewallNode[] = Array.from({ length: n }, (_, i) => ({ id: i, label: NODE_LABELS[(i + Math.floor(rnd() * 7)) % NODE_LABELS.length], strength: 1 + Math.floor(rnd() * (level + 2)), broken: false }));
  const total = nodes.reduce((a, x) => a + x.strength, 0);
  return { kind: 'firewall', nodes, budget: Math.round(total * 0.7 + power * 0.8), bypassChance: 0.55 };
}

/** Musterfolge: nächste Zahl finden (Anzeige hexadezimal) */
export function sequenceStage(level: number, rnd: () => number, withHint: boolean): SequenceStage {
  const a = 1 + Math.floor(rnd() * 9);
  const k = 2 + Math.floor(rnd() * 7);
  const k2 = 1 + Math.floor(rnd() * 5);
  const rules: { make: (i: number, prev: number[]) => number; hint: string }[] = [
    { make: (i) => a + k * i, hint: `Jeder Schritt addiert dieselbe Zahl.` },
    { make: (i) => a * Math.pow(2, i), hint: 'Jeder Wert verdoppelt sich.' },
    { make: (i, p) => (i < 2 ? a + i * k2 : p[i - 1] + p[i - 2]), hint: 'Jeder Wert ist die Summe der beiden vorherigen.' },
    { make: (i) => (i + 1) * (i + 1) + a, hint: 'Quadratzahlen plus eine feste Zahl.' },
    { make: (i, p) => (i === 0 ? a : p[i - 1] + (i % 2 ? k : k2)), hint: 'Die Schrittweite wechselt zwischen zwei Werten.' },
  ];
  const rule = rules[Math.min(rules.length - 1, Math.floor(rnd() * Math.min(rules.length, level + 1)))];
  const seq: number[] = [];
  for (let i = 0; i < 6; i++) seq.push(rule.make(i, seq));
  const answer = seq[5];
  const opts = new Set<number>([answer]);
  const deltas = [1, -1, 2, k, -k, k2 + 1, 3];
  let j = 0;
  while (opts.size < 4 && j < 40) opts.add(Math.max(0, answer + deltas[(j++ + Math.floor(rnd() * deltas.length)) % deltas.length] * (1 + Math.floor(rnd() * 2))));
  for (let f = 1; opts.size < 4; f++) opts.add(answer + 10 * f);
  const options = [...opts].sort(() => rnd() - 0.5);
  return { kind: 'sequence', shown: seq.slice(0, 5), options, answer, hint: withHint ? rule.hint : '' };
}

export function cipherStage(level: number, extraAttempts: number, rnd: () => number): CipherStage {
  const length = 3 + (level >= 3 ? 1 : 0) + (level >= 5 ? 1 : 0);
  const symbols = SYMBOLS.slice(0, level >= 4 ? 7 : 6);
  const code = Array.from({ length }, () => Math.floor(rnd() * symbols.length));
  return { kind: 'cipher', length, symbols, code, attempts: Math.max(4, 10 - level) + extraAttempts, guesses: [] };
}

/** Auswertung eines Codeversuchs: exakt = richtiges Symbol an richtiger Stelle, nah = richtiges Symbol an falscher Stelle */
export function cipherFeedback(code: number[], guess: number[]): { exact: number; near: number } {
  let exact = 0;
  const restCode: Record<number, number> = {};
  const restGuess: Record<number, number> = {};
  code.forEach((c, i) => {
    if (guess[i] === c) exact++;
    else {
      restCode[c] = (restCode[c] ?? 0) + 1;
      restGuess[guess[i]] = (restGuess[guess[i]] ?? 0) + 1;
    }
  });
  let near = 0;
  for (const [sym, n] of Object.entries(restGuess)) near += Math.min(n, restCode[Number(sym)] ?? 0);
  return { exact, near };
}

export function timingStage(firewall: number, security: number, tf: number): TimingStage {
  return { kind: 'timing', hits: 2 + Math.floor(firewall / 2), window: Math.max(0.07, (0.24 - 0.03 * firewall) * tf), speed: 0.45 + 0.12 * security, done: 0 };
}

/** Zugriff planen: Anzahl und Schwierigkeit der Stufen hängen vom Ziel ab, Hilfen von der Kellerausstattung */
export function planHack(t: UgTarget, u: UndergroundState, rnd: () => number = Math.random): HackPlan {
  const bonus = rigBonus(u);
  const tf = timeFactor(u);
  const hint = level(u, 'monitors') >= 3 || level(u, 'analysis') >= 3;
  const stages: HackStage[] = [firewallStage(t.firewall, rigPower(u), rnd)];
  const middle = 1 + Math.floor(t.security / 2);
  // Mittlere Stufen wechseln sich ab (zufällige Startart)
  const pool: ('sequence' | 'timing')[] = ['sequence', 'timing'];
  const offset = Math.floor(rnd() * 2);
  for (let i = 0; i < middle; i++) {
    const kind = pool[(i + offset) % 2];
    stages.push(kind === 'sequence' ? sequenceStage(t.security, rnd, hint) : timingStage(t.firewall, t.security, tf));
  }
  stages.push(cipherStage(t.encryption, bonus.attempts, rnd));
  const secLvl = level(u, 'security');
  return {
    targetId: t.id,
    stages,
    traceStart: Math.round(t.detection * 0.4 * (1 - 0.08 * secLvl)),
    traceRate: round2(((0.45 + 0.22 * t.security) * (1 - bonus.trace) * (1 - 0.08 * secLvl)) / tf),
    penalty: { wrong: 12 + t.security * 2, miss: 8 + t.firewall * 2, brute: 2, bypassFail: 9 + t.firewall },
  };
}

// ---------------------------------------------------------------- Auswertung
export type HackOutcome = 'success' | 'detected' | 'aborted';

/** Ergebnis eines Zugriffs anwenden. Rückgabe: Beute in NXC (0 bei Misserfolg) */
export function resolveHack(targetId: string, outcome: HackOutcome, trace: number): number {
  const s = gameStore.getState();
  const t = s.underground.targets.find((x) => x.id === targetId);
  if (!t || t.status !== 'offen') return 0;
  let loot = 0;
  let investigate = false;
  s.updateUnderground((u) => {
    const x = u.targets.find((y) => y.id === targetId)!;
    if (outcome === 'success') {
      const share = Math.min(0.85, 0.4 + 0.08 * (level(u, 'rig') - 1) + (trace < 50 ? 0.1 : 0));
      loot = round2(x.balance * share);
      x.balance = round2(x.balance - loot);
      x.status = 'geleert';
      bookLedger(u, 'zugriff', `Zugriff auf „${x.label}“ (Sicherheitsstufe ${x.security}) – ${Math.round(share * 100)} % erbeutet`, loot, 0);
      u.totals.hacked = round2(u.totals.hacked + loot);
      addHeat(u, HEAT.hackBase + HEAT.hackPerSecurity * x.security + Math.max(0, trace - 50) / 10);
      logEvent(u, 'info', 'Zugriff erfolgreich', `${loot.toLocaleString('de-DE')} NXC aus „${x.label}“ übertragen (Spur am Ende ${Math.round(trace)} %).`);
    } else if (outcome === 'detected') {
      x.status = 'gesperrt';
      addHeat(u, HEAT.hackDetectedBase + HEAT.hackDetectedPerSecurity * x.security);
      logEvent(u, 'warnung', 'Zugriff entdeckt', `„${x.label}“ hat den Zugriff bemerkt und Alarm geschlagen. Der Ermittlungsdruck steigt deutlich.`);
      if (u.risk.heat >= 60 && !u.risk.investigation) investigate = true;
    } else {
      x.detection = Math.min(95, x.detection + 10);
      addHeat(u, HEAT.hackAbort);
      logEvent(u, 'info', 'Zugriff abgebrochen', `Rechtzeitig getrennt. „${x.label}“ ist jetzt wachsamer.`);
    }
  });
  if (investigate) {
    s.updateUnderground((u) => startInvestigation(u, s.time.day, seeded(s.time.day * 31 + 7)));
    notify('Nach dem Alarm wird ermittelt. Halte dich in den nächsten Tagen zurück.', 'warning', 'Ermittlungen');
  }
  if (outcome === 'success') {
    sound('cash');
    s.setFlag('ug-hack-success');
    notify(`${loot.toLocaleString('de-DE')} NXC ins Wallet übertragen.`, 'success', 'Zugriff erfolgreich');
  } else if (outcome === 'detected') {
    sound('alarm');
    notify('Der Zugriff wurde entdeckt – Alarmstatus erhöht.', 'error', 'Entdeckt');
  }
  return loot;
}
