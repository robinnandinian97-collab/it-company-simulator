import { Group, MeshStandardMaterial } from 'three';
import type { WorldContext } from '../WorldContext';
import { box } from '../helpers';
import { boxProp, createCharacter, cupProp, disposeCharacter, type Character } from '../characters/build';
import { SEAT, type UpperAction } from '../characters/poses';
import { hashString, npcLook, seededRandom, type Expression, type NpcRole } from '@/data/characters';
import { gameStore } from '@/state/gameStore';
import { graphicsProfile } from '../graphicsProfile';
import type { Collider } from '@/physics/CollisionWorld';

/**
 * Stadtleben vor dem Firmengebäude: Passanten auf dem Gehweg hinter der Vorplatzhecke und entlang des
 * Firmenparkplatzes (eine Spur, z ≈ −3,15; je Richtung leicht versetzt). Sie gehen hin und her, bleiben stehen
 * zum Telefonieren oder Handy-Schauen, unterhalten sich, wenn sie sich begegnen, und weichen dem Spieler aus
 * (warten). Feste Figuren: Obdachloser mit Kaffeebecher an der Hecke, Polizist auf Streife, Joggerin, Lieferant
 * mit Paket. Die Anzahl richtet sich nach der Sichtweite (`graphicsProfile().npc.pedestrians`); animiert und
 * gezeichnet wird nur, wenn der Spieler im Eingangsbereich ist.
 */

const LANE_Z = -3.15;
const MIN_X = 2.8;
const MAX_X = 22.6;
/** Ab hier (Parkplatz) kann der Spieler die Passanten erreichen → Kollider */
const REACHABLE_X = 6.8;

/** Reihenfolge, in der Rollen mit steigender Anzahl hinzukommen */
const ROLES: NpcRole[] = ['passant', 'passantin', 'obdachloser', 'geschaeftsmann', 'polizist', 'jogger', 'lieferant', 'rentnerin', 'jugendlicher', 'streetwear', 'bauarbeiter', 'angestellte'];

type State = 'gehen' | 'stehen' | 'telefon' | 'handy' | 'gespraech' | 'sitzen';

interface Walker {
  role: NpcRole;
  ch: Character;
  x: number;
  dir: 1 | -1;
  speed: number;
  state: State;
  timer: number;
  /** Abklingzeit für Gespräche und Pausen */
  cooldown: number;
  partner: Walker | null;
  talkFirst: boolean;
  collider: Collider;
  rnd: () => number;
}

export function buildStreet(ctx: WorldContext): void {
  // Gehweg hinter der Vorplatzhecke (zwischen Hecke und Ausblick-Kulisse); am Parkplatz liegt Asphalt
  const paving = new MeshStandardMaterial({ color: 0x9a9ca0, roughness: 0.95 });
  box(4.7, 0.05, 0.86, paving, 4.5, -0.025, -3.3, ctx.scene, { cast: false });

  const holder = new Group();
  holder.name = 'person';
  ctx.scene.add(holder);
  let walkers: Walker[] = [];
  const pool: Collider[] = [];
  let count = -1;
  let clock = 0;

  const make = (role: NpcRole, i: number): Walker => {
    const seed = hashString(`street-${role}-${i}`);
    const rnd = seededRandom(seed);
    const ch = createCharacter(npcLook(role, seed), seed);
    holder.add(ch.root);
    const fixed = role === 'obdachloser';
    const w: Walker = {
      role,
      ch,
      x: fixed ? 3.0 : MIN_X + 1 + rnd() * (MAX_X - MIN_X - 2),
      dir: rnd() < 0.5 ? 1 : -1,
      speed: role === 'jogger' ? 3.1 : role === 'polizist' ? 0.85 : role === 'rentnerin' ? 0.75 : 1.05 + rnd() * 0.35,
      state: fixed ? 'sitzen' : 'gehen',
      timer: 2 + rnd() * 6,
      cooldown: 3 + rnd() * 8,
      partner: null,
      talkFirst: false,
      // Kollider werden wiederverwendet (CollisionWorld kennt kein Entfernen)
      collider: (pool[i] ??= ctx.collision.add(0, 0, 0, 0, 'pedestrian')),
      rnd,
    };
    w.collider.enabled = false;
    if (role === 'lieferant') boxProp(ch);
    if (fixed) cupProp(ch);
    return w;
  };

  const rebuild = (n: number): void => {
    for (const w of walkers) {
      disposeCharacter(w.ch);
      w.collider.enabled = false;
    }
    walkers = ROLES.slice(0, n).map(make);
    count = n;
  };

  ctx.updaters.push((dt, _elapsed, playerPos) => {
    const want = graphicsProfile(gameStore.getState().settings).npc.pedestrians;
    if (want !== count) rebuild(want);
    // nur im Eingangsbereich (Empfang, Vorplatz, Parkplatz) sichtbar und animiert
    const nearby = playerPos.z < 8.5 && playerPos.x > -2 && playerPos.x < 26;
    holder.visible = nearby;
    if (!nearby) {
      for (const w of walkers) w.collider.enabled = false;
      return;
    }
    clock += dt;
    for (const w of walkers) step(w, dt, playerPos.x, playerPos.z);
    // Begegnungen: zwei Spaziergänger in Gegenrichtung bleiben manchmal für ein Gespräch stehen
    for (let i = 0; i < walkers.length; i++)
      for (let j = i + 1; j < walkers.length; j++) {
        const a = walkers[i];
        const b = walkers[j];
        if (a.state !== 'gehen' || b.state !== 'gehen' || a.dir === b.dir || a.cooldown > 0 || b.cooldown > 0) continue;
        if (!chatty(a) || !chatty(b) || Math.abs(a.x - b.x) > 0.7) continue;
        if (a.rnd() < 0.55) {
          a.state = b.state = 'gespraech';
          a.timer = b.timer = 6 + a.rnd() * 5;
          a.partner = b;
          b.partner = a;
          a.talkFirst = true;
          b.talkFirst = false;
        } else a.cooldown = b.cooldown = 6;
      }
  });

  const chatty = (w: Walker): boolean => !['jogger', 'polizist', 'lieferant', 'obdachloser'].includes(w.role);

  function step(w: Walker, dt: number, px: number, pz: number): void {
    const anim = w.ch.anim;
    w.timer -= dt;
    w.cooldown = Math.max(0, w.cooldown - dt);
    const g = w.ch.root;
    const laneZ = LANE_Z - w.dir * 0.12;
    let motion: 'stehen' | 'gehen' | 'rennen' | 'sitzen' = 'stehen';
    let action: UpperAction | null = null;
    let expression: Expression = 'neutral';
    let talking = false;
    let yaw = w.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
    let look = 0;
    const dxp = px - w.x;
    const dzp = pz - g.position.z;
    const playerDist = Math.hypot(dxp, dzp);

    switch (w.state) {
      case 'sitzen':
        // Obdachloser am Westende: sitzt an der Hecke, trinkt Kaffee, schaut müde
        motion = 'sitzen';
        action = 'kaffee';
        expression = playerDist < 4 ? 'neutral' : 'muede';
        yaw = Math.PI; // Blick nach Norden (zum Gebäude)
        g.position.set(w.x, 0, -3.35);
        if (playerDist < 5) look = Math.atan2(-dxp, -dzp) - yaw;
        break;
      case 'gespraech': {
        const p = w.partner;
        motion = 'stehen';
        action = 'sprechen';
        // abwechselnd sprechen und zuhören
        const turn = Math.floor(clock / 2.4) % 2 === 0;
        talking = turn === w.talkFirst;
        if (!talking) action = null;
        expression = (Math.floor(clock / 5) + (w.talkFirst ? 0 : 1)) % 3 === 0 ? 'gluecklich' : 'neutral';
        if (p) yaw = Math.atan2(-(p.x - w.x), -((LANE_Z - p.dir * 0.12) - laneZ) + 0.0001);
        if (w.timer <= 0) {
          w.state = 'gehen';
          w.cooldown = 15 + w.rnd() * 10;
          w.partner = null;
          if (p && p.state === 'gespraech') {
            p.state = 'gehen';
            p.cooldown = 15;
            p.partner = null;
          }
        }
        break;
      }
      case 'telefon':
      case 'handy':
        motion = 'stehen';
        action = w.state === 'telefon' ? 'telefonieren' : 'handy';
        talking = w.state === 'telefon';
        expression = w.state === 'telefon' && w.rnd() < 0.002 ? 'ueberrascht' : anim.expression === 'ueberrascht' ? 'ueberrascht' : 'neutral';
        yaw = w.dir > 0 ? -Math.PI / 2 + 0.6 : Math.PI / 2 - 0.6;
        if (w.timer <= 0) {
          w.state = 'gehen';
          w.timer = 6 + w.rnd() * 10;
          w.cooldown = 4;
        }
        break;
      case 'stehen':
        motion = 'stehen';
        if (w.role === 'polizist') look = Math.sin(clock * 0.7 + w.ch.seed) * 0.9;
        if (w.timer <= 0) {
          w.state = 'gehen';
          w.timer = 6 + w.rnd() * 10;
        }
        break;
      case 'gehen': {
        // Spieler im Weg → stehen bleiben und schauen
        const blocked = dxp * w.dir > 0 && dxp * w.dir < 1.3 && Math.abs(dzp) < 0.7;
        if (blocked) {
          motion = 'stehen';
          look = Math.atan2(-dxp, -dzp) - yaw;
          expression = w.role === 'jogger' ? 'ueberrascht' : 'neutral';
          break;
        }
        const run = w.role === 'jogger';
        w.x += w.dir * w.speed * dt;
        if (w.x > MAX_X || w.x < MIN_X) {
          w.dir = w.x > MAX_X ? -1 : 1;
          w.x = Math.max(MIN_X, Math.min(MAX_X, w.x));
          if (!run) {
            w.state = 'stehen';
            w.timer = 0.8 + w.rnd() * 1.5;
          }
        }
        motion = run ? 'rennen' : 'gehen';
        action = w.role === 'lieferant' ? 'tragen' : null;
        expression = run ? 'gluecklich' : 'neutral';
        if (playerDist < 3.5) look = Math.atan2(-dxp, -dzp) - yaw;
        // gelegentliche Pausen
        if (w.timer <= 0 && !run && w.role !== 'lieferant') {
          const r = w.rnd();
          if (w.role === 'polizist') {
            w.state = 'stehen';
            w.timer = 4 + w.rnd() * 4;
          } else if (r < 0.35) {
            w.state = 'telefon';
            w.timer = 7 + w.rnd() * 6;
          } else if (r < 0.6) {
            w.state = 'handy';
            w.timer = 4 + w.rnd() * 4;
          } else w.timer = 5 + w.rnd() * 8;
        }
        break;
      }
    }
    if (w.state !== 'sitzen') {
      g.position.x = w.x;
      g.position.z += (laneZ - g.position.z) * Math.min(1, dt * 3);
    }
    let d = yaw - g.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    g.rotation.y += d * Math.min(1, dt * 7);
    anim.speed = w.speed;
    anim.set(motion, action, { seat: motion === 'sitzen' ? 0.2 : SEAT.office });
    anim.expression = expression;
    anim.talking = talking;
    anim.lookYaw = Math.atan2(Math.sin(look), Math.cos(look));
    anim.update(dt);
    // Kollision nur auf dem Parkplatz (dort kann der Spieler hin)
    w.collider.enabled = g.position.x > REACHABLE_X;
    w.collider.minX = g.position.x - 0.22;
    w.collider.maxX = g.position.x + 0.22;
    w.collider.minZ = g.position.z - 0.22;
    w.collider.maxZ = g.position.z + 0.22;
  }
}
