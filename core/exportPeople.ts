import { CUSTOMERS } from '@/data/customers';
import { CUSTOMER_PLOTS } from '@/data/city';
import { BASE_SEATS, EXPANSIONS } from '@/data/expansion';
import { EYE_COLORS, SKIN_TONES, figureForName, hashString, lookKey, npcLook, seededRandom, type CharacterLook, type NpcRole } from '@/data/characters';
import { buildWalkGraph, COMPANY_FRONT, WALK_LINE, AGENT_R } from '@/world/crowd';
import { pedestrianObstacles, STREET_FURNITURE } from '@/world/streetFurniture';

/**
 * G8: Daten der Menschen für Godot (godot/data/people.json) – Regel „Daten nur aus TypeScript“.
 *
 * Godot baut die Figuren selbst (Menschenmodell `mannequin.glb`, Kopf-Baukasten, Gesichter im Shader); hier stehen
 * nur die Daten, die das Hauptspiel aus seinen Tabellen und Zufallsgeneratoren ableitet:
 *  - Paletten (Hauttöne, Augenfarben),
 *  - Passanten: Gehweg-Graph (wie `buildWalkGraph`), Hindernisse (`pedestrianObstacles`), Bereich vor der Firma,
 *    Rollenmischung und das Aussehen je Platz – exakt wie `pedestrians.ts` es erzeugt (Seed je Rolle und Nummer,
 *    doppelte Looks ersetzt), dazu das Wunschtempo,
 *  - feste Figuren auf Bänken (Bank wie im Hauptspiel ausgewählt),
 *  - Kunden an den Kundenhäusern (Aussehen wie `plots.ts`),
 *  - Sitzplätze des Personals (Stammbüro + Mitarbeiterbüro im Anbau) und Wegpunkte der Besucher am Empfang.
 * Dynamische Figuren (Personal, Besucher) bekommen ihr Aussehen zur Laufzeit vom Kern (`core.looks`).
 */

/** Rollenmischung der Passanten (Reihenfolge wie pedestrians.ts) */
const ROLES: NpcRole[] = [
  'passantin', 'passant', 'geschaeftsmann', 'student', 'rentnerin', 'einkauf', 'angestellte', 'jogger', 'tourist', 'polizist',
  'lieferant', 'handwerker', 'streetwear', 'kurier', 'jugendlicher', 'passant', 'einkauf', 'rentner', 'passantin', 'student',
  'geschaeftsmann', 'kundin', 'kunde', 'bauarbeiter', 'tourist', 'angestellte', 'einkauf', 'passant',
];
/** Passanten je Sichtweite (graphicsProfile().npc.pedestrians); „ultra“ = maximal */
const COUNTS = { low: 8, medium: 12, high: 16, ultra: 22 };
const MAX_WALKERS = 32;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Wunschtempo wie pedestrians.ts (erster Zufallswert des Figuren-Seeds) */
function desiredSpeed(role: NpcRole, seed: number): number {
  const r = seededRandom(seed)();
  if (role === 'jogger') return r3(2.7 + r * 0.4);
  if (role === 'rentnerin' || role === 'rentner') return r3(0.75 + r * 0.15);
  if (role === 'polizist') return 0.9;
  if (role === 'kurier' || role === 'lieferant') return 1.4;
  if (role === 'tourist') return 0.95;
  return r3(1.05 + r * 0.4);
}

function walkers(): { role: NpcRole; seed: number; desired: number; look: CharacterLook }[] {
  const used = new Set<string>();
  const out: { role: NpcRole; seed: number; desired: number; look: CharacterLook }[] = [];
  for (let i = 0; i < MAX_WALKERS; i++) {
    const role = ROLES[i % ROLES.length];
    let seed = hashString(`city-${role}-${i}`);
    let look = npcLook(role, seed);
    for (let k = 0; k < 6 && used.has(lookKey(look)); k++) {
      seed = hashString(`city-${role}-${i}-${k}`);
      look = npcLook(role, seed);
    }
    used.add(lookKey(look));
    out.push({ role, seed, desired: desiredSpeed(role, seed), look });
  }
  return out;
}

/** Bänke mit festen Figuren (nicht vor der Firma) – Auswahl wie pedestrians.ts */
function sitters(): unknown[] {
  const out: { role: NpcRole; look: CharacterLook; x: number; z: number; yaw: number; action: string | null; expression: string; cup: boolean }[] = [];
  const benchNear = (x: number, z: number) =>
    STREET_FURNITURE.filter((f) => f.kind === 'bench' && !(f.x > COMPANY_FRONT.minX - 15 && f.x < COMPANY_FRONT.maxX + 15 && f.z > COMPANY_FRONT.minZ - 15 && f.z < COMPANY_FRONT.maxZ + 15)).sort(
      (a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z),
    )[0];
  for (const [role, x, z, action, expression] of [
    ['obdachloser', -40, -8, 'kaffee', 'muede'],
    ['rentner', 130, -140, null, 'neutral'],
    ['einkauf', 150, -146, 'handy', 'neutral'],
  ] as const) {
    const b = benchNear(x, z);
    if (!b || out.some((s) => Math.hypot(s.x - b.x, s.z - b.z) < 1)) continue;
    const seed = hashString(`sitter-${role}`);
    const sx = b.x + Math.sin(b.rotY) * 0.12;
    const sz = b.z + Math.cos(b.rotY) * 0.12;
    out.push({ role, look: npcLook(role, seed), x: r3(sx), z: r3(sz), yaw: r3(b.rotY + Math.PI), action, expression, cup: role === 'obdachloser' });
  }
  return out;
}

/** Kunden an den Kundenhäusern (Aussehen wie plots.ts) */
function customers(): Record<string, CharacterLook> {
  const out: Record<string, CharacterLook> = {};
  for (const p of CUSTOMER_PLOTS) {
    const c = CUSTOMERS.find((x) => x.id === p.customerId);
    const name = c?.contact ?? '';
    const fig = figureForName(name);
    out[p.customerId] = npcLook(fig === 'w' ? 'angestellte' : 'geschaeftsmann', hashString(p.customerId), { figure: fig });
  }
  return out;
}

/** Sitzplätze des Personals: [x, z, Blickrichtung] wie office.ts (Stuhl vor dem Tisch, leicht gedreht) */
function staffSeats(): number[][] {
  const base: [number, number, number][] = [
    [7.0, 13.2, 0],
    [8.65, 13.2, 0],
    [7.0, 12.4, Math.PI],
    [8.65, 12.4, Math.PI],
  ];
  const extra = (EXPANSIONS.find((x) => x.id === 'staff-office')?.slots ?? []).map((s) => [s.x, s.z, s.rot] as [number, number, number]);
  return [...base, ...extra].map(([x, z, rot]) => {
    const cz = rot === 0 ? z + 0.75 : z - 0.75;
    return [r3(x + 0.05), r3(cz), r3(rot + (x > 8 && x < 20 ? -0.1 : 0.15))];
  });
}

/** Wegpunkte der Besucher am Empfang (visitors.ts) */
const RECEPTION = {
  nodes: {
    street: { x: 9.3, z: -2.1, yaw: Math.PI / 2 },
    gate: { x: 6.6, z: -2.05, yaw: Math.PI / 2 },
    doorOut: { x: 4.5, z: -0.8, yaw: Math.PI },
    doorIn: { x: 4.5, z: 0.9, yaw: Math.PI },
    counter: { x: 6.15, z: 4.2, yaw: -Math.PI / 2 },
    waiting: { x: 2.55, z: 2.35, yaw: Math.PI / 4 },
    sofaFront: { x: 1.3, z: 2.85, yaw: -Math.PI / 2 },
    sofa: { x: 0.7, z: 2.85, yaw: -Math.PI / 2 },
  },
  edges: [
    ['street', 'gate'],
    ['gate', 'doorOut'],
    ['doorOut', 'doorIn'],
    ['doorIn', 'counter'],
    ['doorIn', 'waiting'],
    ['counter', 'waiting'],
    ['waiting', 'sofaFront'],
    ['sofaFront', 'sofa'],
  ],
  door: { x: 4.5, z: 0 },
  speed: 1.15,
};

export function peopleJson(version: number): string {
  const nodes = buildWalkGraph().map((n) => ({ x: r3(n.x), z: r3(n.z), e: n.edges.map((e) => [e.to, r3(e.len), e.crossing ? 1 : 0]) }));
  const obstacles = pedestrianObstacles().map((r) => [r3(r.minX), r3(r.minZ), r3(r.maxX), r3(r.maxZ)]);
  const data = {
    version,
    palettes: { skin: SKIN_TONES, eyes: EYE_COLORS },
    crowd: {
      walkLine: WALK_LINE,
      agentR: AGENT_R,
      far: 95,
      counts: COUNTS,
      companyFront: COMPANY_FRONT,
      nodes,
      obstacles,
      walkers: walkers(),
      sitters: sitters(),
    },
    customers: customers(),
    staff: { seats: staffSeats(), baseSeats: BASE_SEATS },
    reception: RECEPTION,
  };
  return JSON.stringify(data) + '\n';
}
