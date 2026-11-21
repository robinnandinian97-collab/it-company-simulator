import { Group, type SkinnedMesh } from 'three';
import type { WorldContext } from '../WorldContext';
import type { Collider } from '@/physics/CollisionWorld';
import { hashString, lookKey, npcLook, seededRandom, type Expression, type NpcRole } from '@/data/characters';
import { gameStore } from '@/state/gameStore';
import { graphicsProfile } from '../graphicsProfile';
import { boxProp, createCharacter, cupProp, disposeCharacter } from '../characters/build';
import { createHuman, humansReady, loadHumans } from '../characters/human';
import type { CharacterLook } from '@/data/characters';

/** Figur: geriggter Mensch (human.ts) oder – bis das Modell geladen ist – Baukasten-Figur */
interface Figure {
  root: Group;
  seed: number;
  anim: { speed: number; expression: Expression; talking: boolean; lookYaw: number; set(m: 'stehen' | 'gehen' | 'rennen' | 'sitzen', a?: UpperAction | null, o?: { seat?: number }): void; update(dt: number): void };
  skins: SkinnedMesh[];
  carry(on: boolean): void;
  cup(on: boolean): void;
  dispose(): void;
}
function makeFigure(look: CharacterLook, seed: number): Figure {
  const h = humansReady() ? createHuman(look, seed) : null;
  if (h) return { root: h.root, seed, anim: h.anim, skins: h.skins, carry: h.carryBox, cup: h.holdCup, dispose: h.dispose };
  const ch = createCharacter(look, seed);
  return {
    root: ch.root,
    seed,
    anim: ch.anim,
    skins: ch.root.children.filter((c) => (c as SkinnedMesh).isSkinnedMesh) as SkinnedMesh[],
    carry: (on) => on && boxProp(ch),
    cup: (on) => on && cupProp(ch),
    dispose: () => disposeCharacter(ch),
  };
}
import { SEAT, type UpperAction } from '../characters/poses';
import { pavementHeight } from '@/data/city';
import { isOutdoorAt } from '../outdoor';
import { CrowdSim, COMPANY_FRONT, type Agent } from '../crowd';
import { pedestrianObstacles, STREET_FURNITURE } from '../streetFurniture';
import { roomAt } from '../layout';
import type { TrafficHandle } from './traffic';

/**
 * PASSANTEN (Außenwelt A5, Grafik-Update „NPCs“).
 *
 * Eine gemeinsame, abwechslungsreiche Bevölkerung auf den Gehwegen der ganzen Stadt (früher: zusätzlich eine
 * gedrängte Spur über den Firmenparkplatz direkt vor dem Eingang). Navigation, Ausweichen, Zebrastreifen und
 * Festsitz-Erkennung macht `crowd.ts`; hier entstehen Figuren und Verhalten:
 *  - jede Figur mit eigenem Aussehen (keine Klone), Rollen von Geschäftsleuten über Studierende, Touristen,
 *    Handwerker, Kuriere, Rentner bis zur Polizeistreife und Joggenden,
 *  - Pausen nur an ruhigen Stellen (nie vor Eingängen, Einfahrten, Ecken oder vor dem Firmengelände): telefonieren,
 *    aufs Handy oder die Uhr schauen, sich umsehen, Schaufenster betrachten; Gespräche, wenn sich zwei begegnen,
 *  - feste Figuren auf Bänken (Obdachloser mit Kaffeebecher, Senior), nicht vor der Firma,
 *  - Kollider für die Spielfigur, Schatten nur in der Nähe, Neuverteilung um die Spielfigur (außer Sicht).
 * Anzahl nach Sichtweite (`graphicsProfile().npc.pedestrians`).
 */
export interface PedestriansHandle {
  readonly count: number;
  readonly sim: CrowdSim;
  /** Verkehr anbinden: Fahrzeuge für die Zebrastreifen, Passanten als Hindernisse für den Verkehr */
  attachTraffic(t: TrafficHandle): void;
  /**
   * Zusätzliche Passanten nahe (x, z) erzeugen (Entwicklerkonsole der DEV-Version). Sie bleiben bis zur nächsten
   * Änderung der Passantenzahl (Grafikeinstellung) bestehen. Rückgabe: Anzahl tatsächlich erzeugter Figuren.
   */
  spawnExtra(n: number, x: number, z: number, role?: NpcRole): number;
}

/** Rollenmischung (Reihenfolge bestimmt, was bei wenigen Figuren zuerst kommt) */
const ROLES: NpcRole[] = [
  'passantin', 'passant', 'geschaeftsmann', 'student', 'rentnerin', 'einkauf', 'angestellte', 'jogger', 'tourist', 'polizist',
  'lieferant', 'handwerker', 'streetwear', 'kurier', 'jugendlicher', 'passant', 'einkauf', 'rentner', 'passantin', 'student',
  'geschaeftsmann', 'kundin', 'kunde', 'bauarbeiter', 'tourist', 'angestellte', 'einkauf', 'passant',
];
const FAR = 95;

type Activity = { action: UpperAction | null; look?: 'shop' | 'around'; expression?: Expression; talking?: boolean };

interface Walker {
  role: NpcRole;
  ch: Figure;
  agent: Agent;
  collider: Collider;
  rnd: () => number;
  /** Zeit bis zur nächsten möglichen Pause */
  pauseIn: number;
  activity: Activity | null;
  partner: Walker | null;
  talkFirst: boolean;
  chatCooldown: number;
  /** Animation in der Ferne seltener rechnen (gesammelte Zeit, Bildzähler) */
  animAcc: number;
  animTick: number;
}

interface Sitter {
  ch: Figure;
  x: number;
  z: number;
  yaw: number;
  action: UpperAction | null;
  expression: Expression;
}

const quietRoles = new Set<NpcRole>(['jogger', 'polizist', 'lieferant', 'kurier']);

export function buildPedestrians(ctx: WorldContext): PedestriansHandle {
  const holder = new Group();
  holder.name = 'person';
  holder.userData.noBatch = true;
  ctx.scene.add(holder);
  const rand = seededRandom(20261120);
  const sim = new CrowdSim(pedestrianObstacles(), rand);
  let walkers: Walker[] = [];
  const pool: Collider[] = [];
  let count = -1;
  let placedFor = { x: Number.NaN, z: Number.NaN };
  let clock = 0;
  let traffic: TrafficHandle | null = null;
  let carsCache: { x: number; z: number; dx: number; dz: number }[] = [];
  let carsAt = -1;
  /** Zähler für zusätzliche Figuren (eigene Kollider-Plätze ab 1000, eigenes Aussehen) */
  let extra = 0;

  const spawnWalker = (role: NpcRole, i: number, px: number, pz: number, used: Set<string>): Walker | null => {
    // eigenes Aussehen je Figur – doppelte Looks werden mit neuem Seed ersetzt
    let seed = hashString(`city-${role}-${i}`);
    let look = npcLook(role, seed);
    for (let k = 0; k < 6 && used.has(lookKey(look)); k++) {
      seed = hashString(`city-${role}-${i}-${k}`);
      look = npcLook(role, seed);
    }
    used.add(lookKey(look));
    const rnd = seededRandom(seed);
    const desired = role === 'jogger' ? 2.7 + rnd() * 0.4 : role === 'rentnerin' || role === 'rentner' ? 0.75 + rnd() * 0.15 : role === 'polizist' ? 0.9 : role === 'kurier' || role === 'lieferant' ? 1.4 : role === 'tourist' ? 0.95 : 1.05 + rnd() * 0.4;
    const agent = sim.spawn(px, pz, { desired, roamer: role === 'jogger', minD: 6, maxD: 75 });
    if (!agent) return null;
    const ch = makeFigure(look, seed);
    holder.add(ch.root);
    ch.root.position.set(agent.x, pavementHeight(agent.x, agent.z), agent.z);
    if (role === 'lieferant' || role === 'kurier') ch.carry(true);
    const w: Walker = {
      role,
      ch,
      agent,
      // Kollider werden wiederverwendet (CollisionWorld kennt kein Entfernen)
      collider: (pool[i] ??= ctx.collision.add(0, 0, 0, 0, 'pedestrian')),
      rnd,
      pauseIn: 6 + rnd() * 20,
      activity: null,
      partner: null,
      talkFirst: false,
      chatCooldown: 10 + rnd() * 10,
      animAcc: 0,
      animTick: 0,
    };
    return w;
  };

  const rebuild = (n: number, px: number, pz: number) => {
    for (const w of walkers) {
      w.ch.dispose();
      w.collider.enabled = false;
      sim.remove(w.agent);
    }
    walkers = [];
    const used = new Set<string>();
    for (let i = 0; i < n; i++) {
      const w = spawnWalker(ROLES[i % ROLES.length], i, px, pz, used);
      if (w) walkers.push(w);
    }
    count = n;
  };

  // ---------------------------------------------------------------- feste Figuren auf Bänken (nicht vor der Firma)
  const sitters: Sitter[] = [];
  const benchNear = (x: number, z: number) =>
    STREET_FURNITURE.filter((f) => f.kind === 'bench' && !(f.x > COMPANY_FRONT.minX - 15 && f.x < COMPANY_FRONT.maxX + 15 && f.z > COMPANY_FRONT.minZ - 15 && f.z < COMPANY_FRONT.maxZ + 15)).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
  const placeSitters = (first: boolean) => {
  for (const s of sitters.splice(0)) s.ch.dispose();
  for (const [role, x, z, action, expr] of [
    ['obdachloser', -40, -8, 'kaffee', 'muede'],
    ['rentner', 130, -140, null, 'neutral'],
    ['einkauf', 150, -146, 'handy', 'neutral'],
  ] as const) {
    const b = benchNear(x, z);
    if (!b || sitters.some((s) => Math.hypot(s.x - b.x, s.z - b.z) < 1)) continue;
    const seed = hashString(`sitter-${role}`);
    const ch = makeFigure(npcLook(role, seed), seed);
    if (role === 'obdachloser') ch.cup(true);
    holder.add(ch.root);
    // Sitzfläche liegt lokal bei +0,1 (zum Gehweg); Blick zum Gehweg (lokal +Z der Bank) → Figur blickt nach −Z
    const sx = b.x + Math.sin(b.rotY) * 0.12;
    const sz = b.z + Math.cos(b.rotY) * 0.12;
    sitters.push({ ch, x: sx, z: sz, yaw: b.rotY + Math.PI, action, expression: expr });
    ch.root.position.set(sx, pavementHeight(sx, sz), sz);
    ch.root.rotation.y = b.rotY + Math.PI;
    if (first) ctx.collision.addStatic(sx - 0.25, sx + 0.25, sz - 0.25, sz + 0.25, 'pedestrian');
  }
  };
  placeSitters(true);
  // Geriggtes Menschenmodell laden; sobald es da ist, alle Figuren neu erzeugen (bis dahin Baukasten-Figuren)
  loadHumans()
    .then(() => {
      count = -1;
      placeSitters(false);
    })
    .catch(() => undefined);

  // ---------------------------------------------------------------- Verkehr
  const cars = () => {
    if (!traffic) return [];
    if (carsAt !== clock) {
      carsCache = traffic.sim.cars.map((c) => ({ x: c.pos.x, z: c.pos.z, dx: c.dir.x, dz: c.dir.z }));
      carsAt = clock;
    }
    return carsCache;
  };

  // ---------------------------------------------------------------- Verhalten je Bild
  const chatty = (w: Walker) => !quietRoles.has(w.role) && w.role !== 'obdachloser';

  const startPause = (w: Walker) => {
    const a = w.agent;
    if (!sim.quietSpot(a)) return;
    const r = w.rnd();
    let act: Activity;
    if (w.role === 'polizist') act = { action: 'umschauen', look: 'around' };
    else if (r < 0.25) act = { action: 'telefonieren', talking: true };
    else if (r < 0.45) act = { action: 'handy' };
    else if (r < 0.6) act = { action: null, look: 'shop' };
    else if (r < 0.72) act = { action: 'uhr' };
    else if (r < 0.85) act = { action: 'umschauen', look: 'around' };
    else act = { action: w.role === 'streetwear' || w.role === 'jugendlicher' ? 'taschen' : 'verschraenkt' };
    w.activity = act;
    a.state = 'idle';
    a.timer = act.action === 'telefonieren' ? 8 + w.rnd() * 6 : 3 + w.rnd() * 5;
  };

  const updateWalker = (w: Walker, dt: number, p: { x: number; z: number }) => {
    const a = w.agent;
    const g = w.ch.root;
    const anim = w.ch.anim;
    // Pausen
    w.chatCooldown = Math.max(0, w.chatCooldown - dt);
    if (a.state === 'walk') {
      if (w.activity && !w.partner) w.activity = null;
      w.pauseIn -= dt;
      if (w.pauseIn <= 0 && w.role !== 'jogger' && w.role !== 'lieferant' && w.role !== 'kurier') {
        w.pauseIn = 18 + w.rnd() * 30;
        startPause(w);
      }
    }
    if (a.state !== 'idle' && w.partner) {
      // Gespräch beendet (Partner ging weiter)
      w.partner = null;
      w.activity = null;
    }
    // Lage und Blick
    // Gehweg 10 cm höher als die Fahrbahn: weich auf die Bordsteinkante steigen
    const gy = pavementHeight(a.x, a.z);
    g.position.set(a.x, Math.abs(g.position.y - gy) > 0.3 ? gy : g.position.y + (gy - g.position.y) * Math.min(1, dt * 12), a.z);
    let yaw = a.yaw;
    let look = 0;
    let motion: 'stehen' | 'gehen' | 'rennen' = a.speed > 0.18 ? (w.role === 'jogger' && a.speed > 1.9 ? 'rennen' : 'gehen') : 'stehen';
    let action: UpperAction | null = null;
    let expression: Expression = 'neutral';
    let talking = false;
    if (a.state === 'idle' && w.activity) {
      action = w.activity.action;
      talking = !!w.activity.talking;
      if (w.activity.look === 'shop') {
        // zum Gebäude (weg von der Fahrbahn) drehen: rechts der Gehrichtung liegt die Fahrbahn? – Blick zur Häuserseite
        yaw = a.yaw + (Math.sin(clock * 0.1 + w.ch.seed) > 0 ? Math.PI / 2 : -Math.PI / 2) * 0.9;
      }
      if (w.partner) {
        const q = w.partner.agent;
        yaw = Math.atan2(-(q.x - a.x), -(q.z - a.z));
        const turn = Math.floor(clock / 2.6) % 2 === 0;
        talking = turn === w.talkFirst;
        action = talking ? 'sprechen' : null;
        expression = (Math.floor(clock / 5) + (w.talkFirst ? 0 : 1)) % 3 === 0 ? 'gluecklich' : 'neutral';
      }
    } else if (w.role === 'lieferant' || w.role === 'kurier') action = 'tragen';
    // am Zebrastreifen: nach links und rechts schauen
    if (a.state === 'wait' && !action) action = 'umschauen';
    if (w.role === 'jogger' && motion === 'rennen') expression = 'gluecklich';
    // Spielfigur in der Nähe: hinschauen, beim Warten kurz überrascht
    const dxp = p.x - a.x;
    const dzp = p.z - a.z;
    const dp = Math.hypot(dxp, dzp);
    if (dp < 4) look = Math.atan2(-dxp, -dzp) - g.rotation.y;
    if (a.yielding) {
      motion = 'stehen';
      expression = w.role === 'jogger' ? 'ueberrascht' : expression;
    }
    let d = yaw - g.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    g.rotation.y += d * Math.min(1, dt * (a.state === 'walk' ? 8 : 4));
    anim.speed = Math.max(a.speed, 0.4);
    anim.set(motion, action);
    anim.expression = expression;
    anim.talking = talking;
    anim.lookYaw = Math.atan2(Math.sin(look), Math.cos(look));
    // Skelett-Animation: nah jedes Bild, ab 25 m jedes zweite, ab 45 m jedes dritte (gleiche Gesamtzeit)
    w.animAcc += dt;
    w.animTick++;
    if (w.animTick % (dp > 45 ? 3 : dp > 25 ? 2 : 1) === 0) {
      anim.update(w.animAcc);
      w.animAcc = 0;
    }
    const c = w.collider;
    c.minX = a.x - 0.22;
    c.maxX = a.x + 0.22;
    c.minZ = a.z - 0.22;
    c.maxZ = a.z + 0.22;
    c.enabled = true;
    // Schatten nur in der Nähe (Leistung)
    for (const sm of w.ch.skins) sm.castShadow = dp < 32;
  };

  /** Begegnungen: zwei gesprächige Passanten in Gegenrichtung bleiben manchmal für ein Gespräch stehen */
  const meetings = () => {
    for (let i = 0; i < walkers.length; i++)
      for (let j = i + 1; j < walkers.length; j++) {
        const a = walkers[i];
        const b = walkers[j];
        if (a.agent.state !== 'walk' || b.agent.state !== 'walk' || a.chatCooldown > 0 || b.chatCooldown > 0 || !chatty(a) || !chatty(b)) continue;
        const d = Math.hypot(a.agent.x - b.agent.x, a.agent.z - b.agent.z);
        if (d > 1.6 || d < 0.6) continue;
        if (a.agent.vx * b.agent.vx + a.agent.vz * b.agent.vz > -0.3) continue; // nur Entgegenkommende
        if (!sim.quietSpot(a.agent) || !sim.quietSpot(b.agent)) continue;
        a.chatCooldown = b.chatCooldown = 40 + a.rnd() * 30;
        if (a.rnd() > 0.45) continue;
        const t = 7 + a.rnd() * 6;
        for (const [w, o, first] of [[a, b, true], [b, a, false]] as const) {
          w.partner = o;
          w.talkFirst = first;
          w.activity = { action: 'sprechen', talking: true };
          w.agent.state = 'idle';
          w.agent.timer = t;
        }
      }
  };

  // ---------------------------------------------------------------- Aktualisierung
  ctx.updaters.push((dt, _el, p) => {
    clock += dt;
    const outside = isOutdoorAt(p.x, p.z);
    // vom Firmengebäude aus sieht man die Straße durch die Fenster – im Keller/Kundeninnenraum nicht
    const inCompany = !outside && roomAt(p.x, p.z) !== null && roomAt(p.x, p.z)?.id !== 'basement';
    holder.visible = outside || inCompany;
    const want = graphicsProfile(gameStore.getState().settings).npc.pedestrians;
    if (want !== count) rebuild(want, p.x, p.z);
    if (!holder.visible) {
      for (const w of walkers) w.collider.enabled = false;
      return;
    }
    // nach einem Sprung (Teleport, Fahrt) alle in die Nähe holen
    if (Number.isNaN(placedFor.x) || Math.hypot(p.x - placedFor.x, p.z - placedFor.z) > 150) for (const w of walkers) sim.relocate(w.agent, p.x, p.z, 8, 70);
    placedFor = { x: p.x, z: p.z };
    // zu weit weg → außer Sicht neu verteilen
    for (const w of walkers) if (Math.hypot(w.agent.x - p.x, w.agent.z - p.z) > FAR) sim.relocate(w.agent, p.x, p.z, 45, 85);
    const step = Math.min(dt, 0.1);
    sim.step(step, { player: outside ? p : null, cars: cars() });
    meetings();
    for (const w of walkers) updateWalker(w, step, p);
    for (const s of sitters) {
      const anim = s.ch.anim;
      const dxp = p.x - s.x;
      const dzp = p.z - s.z;
      anim.set('sitzen', s.action, { seat: SEAT.bench });
      anim.expression = Math.hypot(dxp, dzp) < 4 ? 'neutral' : s.expression;
      anim.lookYaw = Math.hypot(dxp, dzp) < 5 ? Math.atan2(-dxp, -dzp) - s.yaw : 0;
      anim.update(step);
    }
  });

  return {
    get count() {
      return walkers.length;
    },
    sim,
    spawnExtra: (n, x, z, role) => {
      const used = new Set<string>();
      let made = 0;
      for (let k = 0; k < n; k++) {
        const i = 1000 + extra++;
        const w = spawnWalker(role ?? ROLES[i % ROLES.length], i, x, z, used);
        if (!w) continue;
        sim.relocate(w.agent, x, z, 1.5, 10);
        walkers.push(w);
        made++;
      }
      return made;
    },
    attachTraffic: (t) => {
      traffic = t;
      t.extraObstacles = () => sim.crossingObstacles();
    },
  };
}
