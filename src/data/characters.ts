/**
 * Figurenbaukasten – Daten (rein, ohne Three.js, testbar).
 *
 * Ein `CharacterLook` beschreibt das Aussehen einer Figur vollständig: Statur, Körperform, Alter, Hautton,
 * Gesicht, Frisur/Bart, Kleidung je Teil und Accessoires. Daraus baut `world/characters/build.ts` das Modell.
 * Rollen-Voreinstellungen (`npcLook`) erzeugen reproduzierbare Varianten aus einem Seed; der Spieler-Avatar
 * wird im Spielstand gespeichert (`PersistedState.avatar`, geprüft über `normalizeLook`).
 */

export type Figure = 'm' | 'w';
export type BodyShape = 'schlank' | 'normal' | 'kraeftig' | 'rundlich';
export type Age = 'jung' | 'erwachsen' | 'alt';
export type HairStyle =
  | 'kurz'
  | 'scheitel'
  | 'locken'
  | 'undercut'
  | 'glatze'
  | 'dutt'
  | 'pferdeschwanz'
  | 'bob'
  | 'lang'
  | 'stoppeln'
  | 'halbglatze'
  | 'tolle'
  | 'igel'
  | 'irokese'
  | 'afro'
  | 'dreads'
  | 'pixie'
  | 'pony'
  | 'wellen'
  | 'zoepfe'
  | 'flechtzopf'
  | 'doppeldutt';
export type BeardStyle =
  | 'keiner'
  | 'stoppel'
  | 'schnurrbart'
  | 'kinnbart'
  | 'vollbart'
  | 'walross'
  | 'zwirbel'
  | 'hufeisen'
  | 'henriquatre'
  | 'unterlippe'
  | 'koteletten'
  | 'kinnriemen'
  | 'ziegenbart'
  | 'langbart'
  | 'flechtbart';
export type TopKind =
  | 'hoodie'
  | 'tshirt'
  | 'polo'
  | 'hemd'
  | 'bluse'
  | 'anzug'
  | 'arbeitsjacke'
  | 'warnweste'
  | 'mantel'
  | 'uniform'
  | 'strickjacke'
  | 'collegejacke'
  | 'trainingsjacke'
  | 'bauchfrei'
  | 'weste'
  | 'kleid';
export type BottomKind = 'jeans' | 'chino' | 'cargo' | 'anzughose' | 'jogginghose' | 'rock' | 'shorts';
export type ShoeKind = 'sneaker' | 'schuh' | 'stiefel';
export type GlassesKind =
  | 'keine'
  | 'rund'
  | 'eckig'
  | 'sonne'
  | 'nickel'
  | 'horn'
  | 'katzenauge'
  | 'randlos'
  | 'browline'
  | 'lesebrille'
  | 'schutzbrille'
  | 'pilot'
  | 'rundsonne'
  | 'sport'
  | 'herz';
export type HeadwearKind = 'keine' | 'cap' | 'muetze' | 'hut' | 'helm' | 'polizei' | 'kapuze' | 'bommelmuetze' | 'schiebermuetze' | 'stirnband';
export type AudioKind = 'keins' | 'headset' | 'kopfhoerer';
export type ExtraKind = 'keins' | 'kette' | 'werkzeugtasche' | 'umhaengetasche' | 'aktentasche' | 'rucksack' | 'handtasche' | 'einkaufstasche' | 'kamera';
/** Am Hals: Schal oder Fliege (der Anzug hat sonst eine Krawatte in der Zweitfarbe) */
export type NeckKind = 'keins' | 'schal' | 'fliege';
/** Kopfform (Grundform des Schädels; Haare, Mützen, Gesicht und Augen folgen ihr) */
export type HeadShape = 'oval' | 'rund' | 'eckig' | 'lang' | 'birne' | 'herz';
export type Expression = 'neutral' | 'gluecklich' | 'wuetend' | 'muede' | 'ueberrascht';

export interface CharacterLook {
  figure: Figure;
  body: BodyShape;
  age: Age;
  /** Größenfaktor 0,92–1,06 (1 ≈ 1,82 m) */
  height: number;
  /** Index in SKIN_TONES */
  skin: number;
  /** Kopfform */
  headShape: HeadShape;
  /** Gesichtsvariante 0–5 (Augenform, Brauen, Mund, Sommersprossen …) */
  face: number;
  /** Index in EYE_COLORS */
  eyes: number;
  hair: HairStyle;
  hairColor: string;
  beard: BeardStyle;
  top: TopKind;
  topColor: string;
  /** Zweitfarbe: Hemd unter der Jacke, Ärmel der Collegejacke, Krawatte, Shirt unter der Weste */
  top2: string;
  /** Firmenlogo (Monitor-Symbol) auf der Brust */
  logo: boolean;
  bottom: BottomKind;
  bottomColor: string;
  shoes: ShoeKind;
  shoeColor: string;
  glasses: GlassesKind;
  headwear: HeadwearKind;
  headwearColor: string;
  audio: AudioKind;
  extra: ExtraKind;
  neck: NeckKind;
  /** Farbe von Schal bzw. Fliege */
  neckColor: string;
}

// ---------------------------------------------------------------- Paletten

export const SKIN_TONES = ['#f6d7c3', '#efc3a4', '#e2ad86', '#c98f66', '#a9714c', '#8a5638', '#6b3f28', '#4e2d1d'];
export const HAIR_COLORS = ['#1c1714', '#3b2618', '#5c3a22', '#8a5a33', '#b98a52', '#dcbc80', '#8f8f8f', '#dcdcdc', '#8a3324', '#3a4f8a'];
export const EYE_COLORS = ['#4a2e1a', '#2e5f8f', '#3f6e3c', '#6a6a6a'];
/** Stofffarben (Auswahl im Anpassungsmenü) */
export const CLOTH_COLORS = [
  '#1f2228', // Schwarz (Firmenkleidung)
  '#3a3f47', // Anthrazit
  '#8a9097', // Grau
  '#eceff2', // Weiß
  '#cbb89a', // Beige
  '#24324f', // Marine
  '#2f5fa8', // Blau
  '#7fb2e0', // Hellblau
  '#3f7a4a', // Grün
  '#6b7040', // Oliv
  '#b23a32', // Rot
  '#e07a2c', // Orange
  '#e8c440', // Gelb
  '#6c4a8c', // Lila
  '#6b4a32', // Braun
  '#3d5a80', // Denim
];
export const COMPANY_BLACK = '#1f2228';
export const LOGO_BLUE = '#3b8cff';

// ---------------------------------------------------------------- Auswahllisten und Beschriftungen

export const FIGURES: Figure[] = ['m', 'w'];
export const BODY_SHAPES: BodyShape[] = ['schlank', 'normal', 'kraeftig', 'rundlich'];
export const AGES: Age[] = ['jung', 'erwachsen', 'alt'];
export const HAIR_STYLES: HairStyle[] = ['kurz', 'scheitel', 'locken', 'undercut', 'glatze', 'dutt', 'pferdeschwanz', 'bob', 'lang', 'stoppeln', 'halbglatze', 'tolle', 'igel', 'irokese', 'afro', 'dreads', 'pixie', 'pony', 'wellen', 'zoepfe', 'flechtzopf', 'doppeldutt'];
export const BEARDS: BeardStyle[] = ['keiner', 'stoppel', 'schnurrbart', 'kinnbart', 'vollbart', 'walross', 'zwirbel', 'hufeisen', 'henriquatre', 'unterlippe', 'koteletten', 'kinnriemen', 'ziegenbart', 'langbart', 'flechtbart'];
export const TOPS: TopKind[] = ['hoodie', 'tshirt', 'polo', 'hemd', 'bluse', 'anzug', 'arbeitsjacke', 'warnweste', 'mantel', 'uniform', 'strickjacke', 'collegejacke', 'trainingsjacke', 'bauchfrei', 'weste', 'kleid'];
export const BOTTOMS: BottomKind[] = ['jeans', 'chino', 'cargo', 'anzughose', 'jogginghose', 'rock', 'shorts'];
export const SHOES: ShoeKind[] = ['sneaker', 'schuh', 'stiefel'];
export const GLASSES: GlassesKind[] = ['keine', 'rund', 'eckig', 'sonne', 'nickel', 'horn', 'katzenauge', 'randlos', 'browline', 'lesebrille', 'schutzbrille', 'pilot', 'rundsonne', 'sport', 'herz'];
/** Getönte Gläser (Augen nicht sichtbar) */
export const SUNGLASSES: GlassesKind[] = ['sonne', 'pilot', 'rundsonne', 'sport', 'herz'];
export const HEADWEAR: HeadwearKind[] = ['keine', 'cap', 'muetze', 'bommelmuetze', 'schiebermuetze', 'stirnband', 'hut', 'helm', 'polizei', 'kapuze'];
export const AUDIO: AudioKind[] = ['keins', 'headset', 'kopfhoerer'];
export const EXTRAS: ExtraKind[] = ['keins', 'kette', 'werkzeugtasche', 'umhaengetasche', 'aktentasche', 'rucksack', 'handtasche', 'einkaufstasche', 'kamera'];
export const NECKS: NeckKind[] = ['keins', 'schal', 'fliege'];
/** Schal- und Fliegenfarben der Figuren */
export const NECK_COLORS = ['#b23a32', '#24324f', '#3f7a4a', '#cbb89a', '#8a9097', '#e8c440', '#6c4a8c', '#eceff2'];
export const HEAD_SHAPES: HeadShape[] = ['oval', 'rund', 'eckig', 'lang', 'birne', 'herz'];
export const EXPRESSIONS: Expression[] = ['neutral', 'gluecklich', 'wuetend', 'muede', 'ueberrascht'];
export const FACE_COUNT = 6;

export const LABELS = {
  figure: { m: 'Maskulin', w: 'Feminin' } as Record<Figure, string>,
  body: { schlank: 'Schlank', normal: 'Normal', kraeftig: 'Kräftig', rundlich: 'Rundlich' } as Record<BodyShape, string>,
  age: { jung: 'Jung', erwachsen: 'Erwachsen', alt: 'Älter' } as Record<Age, string>,
  hair: { kurz: 'Kurz', scheitel: 'Seitenscheitel', locken: 'Locken', undercut: 'Undercut', glatze: 'Glatze', dutt: 'Dutt', pferdeschwanz: 'Pferdeschwanz', bob: 'Bob', lang: 'Lang', stoppeln: 'Stoppelschnitt', halbglatze: 'Halbglatze', tolle: 'Tolle', igel: 'Igelfrisur', irokese: 'Irokese', afro: 'Afro', dreads: 'Dreadlocks', pixie: 'Pixie', pony: 'Bob mit Pony', wellen: 'Lange Wellen', zoepfe: 'Zwei Zöpfe', flechtzopf: 'Flechtzopf', doppeldutt: 'Doppeldutt' } as Record<HairStyle, string>,
  beard: { keiner: 'Kein Bart', stoppel: 'Dreitagebart', schnurrbart: 'Schnurrbart', kinnbart: 'Kinnbart', vollbart: 'Vollbart', walross: 'Walrossbart', zwirbel: 'Zwirbelbart', hufeisen: 'Hufeisenbart', henriquatre: 'Henriquatre', unterlippe: 'Unterlippenbart', koteletten: 'Koteletten', kinnriemen: 'Kinnriemen', ziegenbart: 'Ziegenbart', langbart: 'Langer Vollbart', flechtbart: 'Geflochtener Bart' } as Record<BeardStyle, string>,
  top: {
    hoodie: 'Hoodie',
    tshirt: 'T-Shirt',
    polo: 'Poloshirt',
    hemd: 'Hemd',
    bluse: 'Bluse',
    anzug: 'Anzug',
    arbeitsjacke: 'Arbeitsjacke',
    warnweste: 'Warnweste',
    mantel: 'Mantel',
    uniform: 'Uniform',
    strickjacke: 'Strickjacke',
    collegejacke: 'Collegejacke',
    trainingsjacke: 'Trainingsjacke',
    bauchfrei: 'Bauchfreies Top',
    weste: 'Steppweste',
    kleid: 'Kleid',
  } as Record<TopKind, string>,
  bottom: { jeans: 'Jeans', chino: 'Chino', cargo: 'Cargohose', anzughose: 'Anzughose', jogginghose: 'Jogginghose', rock: 'Rock', shorts: 'Shorts' } as Record<BottomKind, string>,
  shoes: { sneaker: 'Sneaker', schuh: 'Lederschuhe', stiefel: 'Stiefel' } as Record<ShoeKind, string>,
  glasses: { keine: 'Keine', rund: 'Runde Brille', eckig: 'Eckige Brille', sonne: 'Sonnenbrille', nickel: 'Nickelbrille', horn: 'Hornbrille', katzenauge: 'Katzenaugenbrille', randlos: 'Randlose Brille', browline: 'Browline-Brille', lesebrille: 'Lesebrille', schutzbrille: 'Schutzbrille', pilot: 'Pilotenbrille', rundsonne: 'Runde Sonnenbrille', sport: 'Sportbrille', herz: 'Herzbrille' } as Record<GlassesKind, string>,
  headwear: { keine: 'Keine', cap: 'Cap', muetze: 'Mütze', hut: 'Hut', helm: 'Schutzhelm', polizei: 'Dienstmütze', kapuze: 'Kapuze', bommelmuetze: 'Bommelmütze', schiebermuetze: 'Schiebermütze', stirnband: 'Stirnband' } as Record<HeadwearKind, string>,
  audio: { keins: 'Keine', headset: 'Headset', kopfhoerer: 'Kopfhörer' } as Record<AudioKind, string>,
  extra: { keins: 'Nichts', kette: 'Kette', werkzeugtasche: 'Werkzeugtasche', umhaengetasche: 'Umhängetasche', aktentasche: 'Aktentasche', rucksack: 'Rucksack', handtasche: 'Handtasche', einkaufstasche: 'Einkaufstasche', kamera: 'Kamera' } as Record<ExtraKind, string>,
  neck: { keins: 'Nichts', schal: 'Schal', fliege: 'Fliege' } as Record<NeckKind, string>,
  headShape: { oval: 'Oval', rund: 'Rund', eckig: 'Kantig', lang: 'Länglich', birne: 'Breiter Kiefer', herz: 'Spitzes Kinn' } as Record<HeadShape, string>,
  expression: { neutral: 'Neutral', gluecklich: 'Glücklich', wuetend: 'Wütend', muede: 'Müde', ueberrascht: 'Überrascht' } as Record<Expression, string>,
};

/** Kurze Ärmel (Unterarm zeigt Haut) */
export const SHORT_SLEEVES: TopKind[] = ['tshirt', 'polo', 'bauchfrei', 'kleid'];

// ---------------------------------------------------------------- Spieler-Avatar

/** Spieler/CEO: Hoodie mit Firmenlogo, Jeans, Sneaker (Konzept „Spieler / CEO“) */
export const DEFAULT_AVATAR: CharacterLook = {
  figure: 'm',
  body: 'normal',
  age: 'erwachsen',
  height: 1,
  skin: 2,
  headShape: 'oval',
  face: 0,
  eyes: 0,
  hair: 'locken',
  hairColor: '#1c1714',
  beard: 'stoppel',
  top: 'hoodie',
  topColor: COMPANY_BLACK,
  top2: COMPANY_BLACK,
  logo: true,
  bottom: 'jeans',
  bottomColor: '#3d5a80',
  shoes: 'sneaker',
  shoeColor: '#eceff2',
  glasses: 'keine',
  headwear: 'keine',
  headwearColor: COMPANY_BLACK,
  audio: 'keins',
  extra: 'keins',
  neck: 'keins',
  neckColor: '#b23a32',
};

/** Für den Spieler wählbare Oberteile (Uniform bleibt der Polizei vorbehalten) */
export const PLAYER_TOPS: TopKind[] = TOPS.filter((t) => t !== 'uniform');
export const PLAYER_HEADWEAR: HeadwearKind[] = HEADWEAR.filter((h) => h !== 'polizei');

/** Freischaltung über die Unternehmensstufe (Business-Kleidung) */
export const UNLOCKS: { field: 'top' | 'extra' | 'headwear'; value: string; level: number }[] = [
  { field: 'top', value: 'hemd', level: 3 },
  { field: 'top', value: 'bluse', level: 3 },
  { field: 'top', value: 'anzug', level: 5 },
  { field: 'top', value: 'mantel', level: 4 },
  { field: 'extra', value: 'aktentasche', level: 5 },
  { field: 'headwear', value: 'hut', level: 4 },
];

/** Benötigte Unternehmensstufe für eine Option (1 = sofort verfügbar) */
export function unlockLevel(field: keyof CharacterLook, value: unknown): number {
  return UNLOCKS.find((u) => u.field === field && u.value === value)?.level ?? 1;
}

/** Grund, warum ein Avatar (noch) nicht gewählt werden kann, sonst null */
export function lockedReason(look: CharacterLook, level: number): string | null {
  for (const u of UNLOCKS) {
    if (look[u.field] === u.value && level < u.level) {
      const label = u.field === 'top' ? LABELS.top[u.value as TopKind] : u.field === 'extra' ? LABELS.extra[u.value as ExtraKind] : LABELS.headwear[u.value as HeadwearKind];
      return `${label} wird ab Unternehmensstufe ${u.level} freigeschaltet.`;
    }
  }
  if (look.top === 'uniform') return 'Die Uniform ist der Polizei vorbehalten.';
  if (look.headwear === 'polizei') return 'Die Dienstmütze ist der Polizei vorbehalten.';
  return null;
}

// ---------------------------------------------------------------- Prüfen / Laden

const HEX = /^#[0-9a-f]{6}$/i;
const pickEnum = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : fallback);
const pickHex = (v: unknown, fallback: string): string => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : fallback);
const pickInt = (v: unknown, max: number, fallback: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < max ? v : fallback);

/**
 * Aussehen prüfen und vervollständigen (ältere Spielstände ohne Avatar, unbekannte Werte aus Dateien).
 * Fehlende oder ungültige Felder werden aus `fallback` übernommen.
 */
export function normalizeLook(raw: unknown, fallback: CharacterLook = DEFAULT_AVATAR): CharacterLook {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof CharacterLook, unknown>>;
  const h = typeof r.height === 'number' && Number.isFinite(r.height) ? Math.min(1.06, Math.max(0.92, r.height)) : fallback.height;
  return {
    figure: pickEnum(r.figure, FIGURES, fallback.figure),
    body: pickEnum(r.body, BODY_SHAPES, fallback.body),
    age: pickEnum(r.age, AGES, fallback.age),
    height: Math.round(h * 100) / 100,
    skin: pickInt(r.skin, SKIN_TONES.length, fallback.skin),
    headShape: pickEnum(r.headShape, HEAD_SHAPES, fallback.headShape),
    face: pickInt(r.face, FACE_COUNT, fallback.face),
    eyes: pickInt(r.eyes, EYE_COLORS.length, fallback.eyes),
    hair: pickEnum(r.hair, HAIR_STYLES, fallback.hair),
    hairColor: pickHex(r.hairColor, fallback.hairColor),
    beard: pickEnum(r.beard, BEARDS, fallback.beard),
    top: pickEnum(r.top, TOPS, fallback.top),
    topColor: pickHex(r.topColor, fallback.topColor),
    top2: pickHex(r.top2, fallback.top2),
    logo: typeof r.logo === 'boolean' ? r.logo : fallback.logo,
    bottom: pickEnum(r.bottom, BOTTOMS, fallback.bottom),
    bottomColor: pickHex(r.bottomColor, fallback.bottomColor),
    shoes: pickEnum(r.shoes, SHOES, fallback.shoes),
    shoeColor: pickHex(r.shoeColor, fallback.shoeColor),
    glasses: pickEnum(r.glasses, GLASSES, fallback.glasses),
    headwear: pickEnum(r.headwear, HEADWEAR, fallback.headwear),
    headwearColor: pickHex(r.headwearColor, fallback.headwearColor),
    audio: pickEnum(r.audio, AUDIO, fallback.audio),
    extra: pickEnum(r.extra, EXTRAS, fallback.extra),
    neck: pickEnum(r.neck, NECKS, fallback.neck),
    neckColor: pickHex(r.neckColor, fallback.neckColor),
  };
}

/** Eindeutiger Schlüssel eines Aussehens (Vergleich, Caches) */
export const lookKey = (l: CharacterLook): string => JSON.stringify(normalizeLook(l));

// ---------------------------------------------------------------- Zufall (reproduzierbar)

export function hashString(s: string): number {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619) >>> 0;
  return x >>> 0;
}

/** Kleiner Zufallsgenerator (mulberry32) */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rnd: () => number, list: readonly T[]): T => list[Math.floor(rnd() * list.length) % list.length];
const chance = (rnd: () => number, p: number): boolean => rnd() < p;

// ---------------------------------------------------------------- Rollen

export type NpcRole =
  | 'ceo'
  | 'it'
  | 'support'
  | 'techniker'
  | 'azubi'
  | 'kunde'
  | 'kundin'
  | 'geschaeftsmann'
  | 'angestellte'
  | 'vip'
  | 'wuetend'
  | 'rentnerin'
  | 'rentner'
  | 'passant'
  | 'passantin'
  | 'streetwear'
  | 'jugendlicher'
  | 'bauarbeiter'
  | 'lieferant'
  | 'lagerarbeiter'
  | 'polizist'
  | 'obdachloser'
  | 'jogger'
  | 'student'
  | 'tourist'
  | 'handwerker'
  | 'kurier'
  | 'einkauf';

export const ROLE_LABEL: Record<NpcRole, string> = {
  ceo: 'Spieler / CEO',
  it: 'IT-Mitarbeiter',
  support: 'Support-Mitarbeiter',
  techniker: 'Techniker',
  azubi: 'Auszubildende/r',
  kunde: 'Kunde',
  kundin: 'Kundin',
  geschaeftsmann: 'Geschäftsmann',
  angestellte: 'Angestellte',
  vip: 'VIP-Kunde',
  wuetend: 'Wütender Kunde',
  rentnerin: 'Rentnerin',
  rentner: 'Rentner',
  passant: 'Passant',
  passantin: 'Passantin',
  streetwear: 'Passant (Streetwear)',
  jugendlicher: 'Jugendlicher',
  bauarbeiter: 'Bauarbeiter',
  lieferant: 'Lieferant',
  lagerarbeiter: 'Lagerarbeiter',
  polizist: 'Polizist',
  obdachloser: 'Obdachloser',
  jogger: 'Joggerin / Jogger',
  student: 'Studentin / Student',
  tourist: 'Tourist/in',
  handwerker: 'Handwerker/in',
  kurier: 'Kurier/in',
  einkauf: 'Kundin / Kunde beim Einkaufen',
};

/** Rollen mit überwiegend femininer Statur (sonst gemischt bzw. maskulin) */
const ROLE_FIGURE: Partial<Record<NpcRole, Figure | 'mix'>> = {
  kundin: 'w',
  angestellte: 'w',
  rentnerin: 'w',
  passantin: 'w',
  kunde: 'm',
  geschaeftsmann: 'm',
  rentner: 'm',
  passant: 'm',
  it: 'mix',
  support: 'mix',
  techniker: 'mix',
  azubi: 'mix',
  vip: 'mix',
  wuetend: 'mix',
  jogger: 'mix',
  polizist: 'mix',
  student: 'mix',
  tourist: 'mix',
  kurier: 'mix',
  einkauf: 'mix',
  handwerker: 'm',
};

/** Grundaussehen (Körper, Gesicht, Haare) passend zu Statur und Alter */
function baseLook(rnd: () => number, figure: Figure, age: Age): CharacterLook {
  const old = age === 'alt';
  const hairColor = old ? pick(rnd, ['#8f8f8f', '#dcdcdc', '#b5b5b5']) : pick(rnd, HAIR_COLORS.slice(0, 6).concat(chance(rnd, 0.08) ? ['#8a3324'] : []));
  const hair: HairStyle = figure === 'w' ? pick(rnd, ['dutt', 'pferdeschwanz', 'bob', 'lang', 'lang', 'locken'] as HairStyle[]) : pick(rnd, (old ? ['kurz', 'glatze', 'scheitel'] : ['kurz', 'scheitel', 'locken', 'undercut', 'undercut', 'kurz', 'glatze']) as HairStyle[]);
  const beard: BeardStyle = figure === 'w' ? 'keiner' : pick(rnd, (old ? ['keiner', 'schnurrbart', 'vollbart'] : ['keiner', 'keiner', 'stoppel', 'stoppel', 'vollbart', 'kinnbart']) as BeardStyle[]);
  return {
    ...DEFAULT_AVATAR,
    figure,
    age,
    body: pick(rnd, (old ? ['normal', 'rundlich', 'schlank'] : ['schlank', 'normal', 'normal', 'kraeftig', 'rundlich']) as BodyShape[]),
    height: Math.max(0.92, Math.round(((figure === 'w' ? 0.93 + rnd() * 0.07 : 0.97 + rnd() * 0.08) - (old ? 0.02 : 0)) * 100) / 100),
    skin: Math.floor(rnd() * SKIN_TONES.length),
    face: Math.floor(rnd() * FACE_COUNT),
    eyes: Math.floor(rnd() * EYE_COLORS.length),
    hair,
    hairColor,
    beard,
    logo: false,
    glasses: chance(rnd, old ? 0.6 : 0.18) ? pick(rnd, ['rund', 'eckig'] as GlassesKind[]) : 'keine',
  };
}

/**
 * Brillen aus C9, passend zu Statur, Alter und Rolle: [Auswahl, Wahrscheinlichkeit]. Sehbrillen werden zu Sehbrillen,
 * Sonnenbrillen zu Sonnenbrillen; ohne Brille kommt nur selten eine dazu (Arbeitsschutz, Sport, Sonne).
 */
function newGlassesPool(role: NpcRole, l: CharacterLook): [GlassesKind[], number] {
  if (role === 'ceo' || role === 'vip' || role === 'obdachloser') return [[], 0];
  const w = l.figure === 'w';
  const young = l.age === 'jung';
  if (l.glasses === 'sonne') {
    if (role === 'polizist') return [['pilot'], 0.6];
    return [['pilot', 'rundsonne', 'sport', ...(w && young ? (['herz', 'herz'] as GlassesKind[]) : [])], 0.65];
  }
  if (l.glasses !== 'keine') {
    if (l.age === 'alt') return [['lesebrille', 'lesebrille', 'nickel', 'horn', w ? 'katzenauge' : 'browline'], 0.6];
    if (role === 'geschaeftsmann' || role === 'angestellte') return [['randlos', 'horn', w ? 'katzenauge' : 'browline'], 0.6];
    return [['nickel', 'horn', 'horn', 'randlos', 'browline', ...(w ? (['katzenauge', 'katzenauge'] as GlassesKind[]) : [])], 0.6];
  }
  if (role === 'bauarbeiter' || role === 'handwerker') return [['schutzbrille'], 0.35];
  if (role === 'jogger') return [['sport'], 0.35];
  if (role === 'streetwear') return [['pilot', 'rundsonne', 'sport'], 0.3];
  if (role === 'passant' || role === 'passantin' || role === 'student') return [w && young ? ['herz', 'rundsonne', 'pilot'] : ['rundsonne', 'pilot'], 0.08];
  return [[], 0];
}

/** Bärte aus C8, passend zu Alter und Rolle (leer = Bart der Rolle bleibt) */
function newBeardPool(role: NpcRole, figure: Figure, age: Age): BeardStyle[] {
  if (figure === 'w' || role === 'ceo' || role === 'vip' || role === 'obdachloser' || role === 'jugendlicher') return [];
  if (role === 'polizist') return ['walross', 'hufeisen'];
  if (role === 'geschaeftsmann') return ['henriquatre', 'zwirbel', 'walross'];
  if (role === 'streetwear') return ['langbart', 'flechtbart', 'henriquatre', 'kinnriemen'];
  if (age === 'alt') return ['walross', 'zwirbel', 'koteletten', 'langbart'];
  if (age === 'jung') return ['unterlippe', 'kinnriemen', 'henriquatre', 'ziegenbart'];
  return ['walross', 'zwirbel', 'hufeisen', 'henriquatre', 'unterlippe', 'koteletten', 'kinnriemen', 'ziegenbart', 'langbart', 'flechtbart'];
}

/** Frisuren aus C7, passend zu Statur, Alter und Rolle (leer = Frisur der Rolle bleibt) */
function newHairPool(role: NpcRole, figure: Figure, age: Age): HairStyle[] {
  if (role === 'ceo' || role === 'vip' || role === 'obdachloser') return [];
  const w = figure === 'w';
  if (age === 'alt') return w ? ['pixie', 'wellen'] : ['halbglatze', 'halbglatze', 'stoppeln'];
  if (role === 'geschaeftsmann' || role === 'angestellte' || role === 'polizist') return w ? ['pixie', 'wellen', 'flechtzopf'] : ['stoppeln', 'tolle', 'halbglatze'];
  if (role === 'jogger') return w ? ['flechtzopf', 'zoepfe'] : ['stoppeln', 'igel', 'dreads'];
  if (w) return ['pixie', 'pony', 'wellen', 'flechtzopf', 'afro', 'dreads', ...(age === 'jung' ? (['zoepfe', 'doppeldutt'] as HairStyle[]) : [])];
  return ['stoppeln', 'tolle', 'igel', 'afro', 'dreads', age === 'jung' ? 'irokese' : 'halbglatze'];
}

/**
 * Aussehen für eine Rolle – reproduzierbar aus dem Seed. Kleidung folgt dem Konzept:
 * IT (Polo, Brille, Headset), Support (Headset, Firmenkleidung), Techniker (Arbeitskleidung, Werkzeugtasche),
 * Kunden in verschiedenen Altersgruppen und Outfits, Stadtbewohner (Polizei, Geschäftsleute, Obdachlose …).
 */
export function npcLook(role: NpcRole, seed: number, opts: { figure?: Figure; shirt?: string } = {}): CharacterLook {
  const rnd = seededRandom(seed ^ 0x9e3779b9);
  const fig = ROLE_FIGURE[role];
  const figure: Figure = opts.figure ?? (fig === 'w' || fig === 'm' ? fig : rnd() < 0.45 ? 'w' : 'm');
  const age: Age =
    role === 'rentnerin' || role === 'rentner'
      ? 'alt'
      : role === 'jugendlicher' || role === 'azubi' || role === 'streetwear' || role === 'passantin' || role === 'student'
        ? 'jung'
        : role === 'kunde' || role === 'kundin' || role === 'einkauf' || role === 'tourist' || role === 'passant'
          ? pick(rnd, ['jung', 'erwachsen', 'erwachsen', 'alt'] as Age[])
          : 'erwachsen';
  const l = baseLook(rnd, figure, age);
  const casual = pick(rnd, ['#2f5fa8', '#3f7a4a', '#b23a32', '#8a9097', '#e07a2c', '#6c4a8c', '#cbb89a', '#24324f']);
  const jeans = pick(rnd, ['#3d5a80', '#2b3f5c', '#5b7aa3', '#2a2d33']);
  const set = (p: Partial<CharacterLook>): CharacterLook => ({ ...l, ...p });
  // Zusätze (Schal, Weste, Kleid …) werden erst nach den übrigen Zufallswerten gezogen, damit bestehende Figuren gleich bleiben
  const scarf = (p: number): Partial<CharacterLook> => (chance(rnd, p) ? { neck: 'schal', neckColor: pick(rnd, NECK_COLORS) } : {});
  const maybe = (p: number, v: Partial<CharacterLook>): Partial<CharacterLook> => (chance(rnd, p) ? v : {});
  // Kopfform zuletzt ziehen (nach allen Rollenwerten), damit bestehende Figuren gleich bleiben
  const out = ((): CharacterLook => {
  switch (role) {
    case 'ceo':
      return set({ top: 'hoodie', topColor: COMPANY_BLACK, logo: true, bottom: 'jeans', bottomColor: jeans, shoes: 'sneaker', shoeColor: '#eceff2' });
    case 'it':
      return set({
        top: 'polo',
        topColor: opts.shirt ?? casual,
        logo: true,
        bottom: pick(rnd, ['chino', 'jeans', 'cargo'] as BottomKind[]),
        bottomColor: pick(rnd, ['#2a2d33', '#3a3f47', jeans, '#cbb89a']),
        shoes: 'sneaker',
        shoeColor: pick(rnd, ['#eceff2', '#2a2d33']),
        glasses: chance(rnd, 0.7) ? pick(rnd, ['eckig', 'rund'] as GlassesKind[]) : 'keine',
        audio: chance(rnd, 0.6) ? 'headset' : 'keins',
      });
    case 'support':
      return set({ top: 'polo', topColor: COMPANY_BLACK, logo: true, bottom: 'cargo', bottomColor: '#2a2d33', shoes: 'sneaker', shoeColor: '#eceff2', audio: 'headset', glasses: chance(rnd, 0.4) ? 'eckig' : l.glasses });
    case 'techniker':
      return set({
        top: 'arbeitsjacke',
        topColor: pick(rnd, [COMPANY_BLACK, '#24324f', '#3a3f47']),
        top2: '#3a3f47',
        logo: true,
        bottom: 'cargo',
        bottomColor: '#2a2d33',
        shoes: 'stiefel',
        shoeColor: '#2a2420',
        headwear: chance(rnd, 0.6) ? 'cap' : 'keine',
        headwearColor: COMPANY_BLACK,
        extra: 'werkzeugtasche',
      });
    case 'azubi':
      return set({ top: 'hoodie', topColor: opts.shirt ?? casual, logo: true, bottom: 'jeans', bottomColor: jeans, shoes: 'sneaker', shoeColor: '#eceff2', audio: chance(rnd, 0.3) ? 'kopfhoerer' : 'keins' });
    case 'kunde':
    case 'kundin':
      return set({
        top: pick(rnd, (figure === 'w' ? ['bluse', 'strickjacke', 'tshirt', 'mantel'] : ['hemd', 'tshirt', 'hoodie', 'mantel', 'polo']) as TopKind[]),
        topColor: casual,
        top2: pick(rnd, ['#eceff2', '#cbb89a', '#8a9097']),
        bottom: figure === 'w' && chance(rnd, 0.3) ? 'rock' : pick(rnd, ['jeans', 'chino'] as BottomKind[]),
        bottomColor: pick(rnd, [jeans, '#3a3f47', '#cbb89a', '#24324f']),
        shoes: pick(rnd, ['sneaker', 'schuh'] as ShoeKind[]),
        shoeColor: pick(rnd, ['#eceff2', '#2a2420', '#6b4a32']),
        extra: figure === 'w' && chance(rnd, 0.5) ? 'handtasche' : chance(rnd, 0.2) ? 'umhaengetasche' : 'keins',
        ...maybe(0.15, figure === 'w' ? { top: 'kleid' } : { top: 'weste' }),
        ...scarf(0.12),
      });
    case 'geschaeftsmann':
      return set({ top: 'anzug', topColor: pick(rnd, ['#1f2228', '#24324f', '#3a3f47']), top2: pick(rnd, ['#6c4a8c', '#2f5fa8', '#b23a32', '#24324f']), bottom: 'anzughose', bottomColor: '#22252b', shoes: 'schuh', shoeColor: '#1a1614', extra: chance(rnd, 0.6) ? 'aktentasche' : 'keins', hair: figure === 'w' ? l.hair : pick(rnd, ['scheitel', 'kurz'] as HairStyle[]), ...maybe(0.12, { neck: 'fliege', neckColor: pick(rnd, ['#b23a32', '#24324f', '#1a1c20']) }) });
    case 'angestellte':
      return set({ top: pick(rnd, ['mantel', 'bluse', 'strickjacke'] as TopKind[]), topColor: pick(rnd, ['#cbb89a', '#24324f', '#8a9097', '#eceff2']), top2: '#eceff2', bottom: pick(rnd, ['chino', 'rock', 'anzughose'] as BottomKind[]), bottomColor: '#22252b', shoes: 'schuh', shoeColor: '#1a1614', extra: 'handtasche', glasses: chance(rnd, 0.5) ? 'rund' : 'keine', ...scarf(0.3) });
    case 'vip':
      return set({ top: 'anzug', topColor: '#1a1c20', top2: '#1a1c20', bottom: 'anzughose', bottomColor: '#1a1c20', shoes: 'schuh', shoeColor: '#111111', glasses: 'sonne', extra: 'kette', hair: figure === 'w' ? 'dutt' : 'scheitel', ...maybe(0.5, { neck: 'fliege', neckColor: '#1a1c20' }) });
    case 'wuetend':
      return set({ top: 'trainingsjacke', topColor: COMPANY_BLACK, top2: '#eceff2', bottom: 'jogginghose', bottomColor: COMPANY_BLACK, shoes: 'sneaker', shoeColor: '#eceff2' });
    case 'rentnerin':
      return set({ top: 'strickjacke', topColor: pick(rnd, ['#6c4a8c', '#8a5a7a', '#5a7a8a']), top2: '#eceff2', bottom: 'rock', bottomColor: '#3a3f47', shoes: 'schuh', shoeColor: '#3a2a20', extra: 'handtasche', hair: pick(rnd, ['bob', 'dutt'] as HairStyle[]), glasses: 'rund', ...scarf(0.4) });
    case 'rentner':
      return set({ top: pick(rnd, ['mantel', 'strickjacke'] as TopKind[]), topColor: pick(rnd, ['#6b4a32', '#8a9097', '#6b7040']), top2: '#eceff2', bottom: 'chino', bottomColor: '#5a5048', shoes: 'schuh', shoeColor: '#3a2a20', headwear: chance(rnd, 0.5) ? 'hut' : 'keine', headwearColor: '#5a5048', ...maybe(0.5, { headwear: 'schiebermuetze', headwearColor: pick(rnd, ['#5a5048', '#6b7040', '#3a3f47']) }), ...scarf(0.3) });
    case 'passant':
      return set({
        top: pick(rnd, ['hoodie', 'tshirt', 'polo', 'hemd', 'mantel', 'strickjacke'] as TopKind[]),
        topColor: pick(rnd, ['#8a9097', '#3a3f47', '#6b4a32', '#24324f', casual]),
        top2: pick(rnd, ['#eceff2', '#cbb89a', '#8a9097']),
        bottom: pick(rnd, ['jeans', 'jeans', 'chino', 'cargo'] as BottomKind[]),
        bottomColor: pick(rnd, [jeans, '#3a3f47', '#cbb89a']),
        shoes: pick(rnd, ['sneaker', 'sneaker', 'schuh'] as ShoeKind[]),
        shoeColor: pick(rnd, ['#eceff2', '#2a2420', '#3a3f47']),
        audio: chance(rnd, 0.2) ? 'kopfhoerer' : 'keins',
        extra: chance(rnd, 0.2) ? 'rucksack' : chance(rnd, 0.15) ? 'einkaufstasche' : 'keins',
        ...maybe(0.18, { top: 'weste' }),
        ...maybe(0.1, { headwear: 'schiebermuetze', headwearColor: pick(rnd, ['#5a5048', '#3a3f47', '#6b4a32']) }),
        ...scarf(0.12),
      });
    case 'passantin':
      return set({
        top: pick(rnd, ['bauchfrei', 'tshirt', 'bluse', 'mantel', 'strickjacke'] as TopKind[]),
        topColor: pick(rnd, [COMPANY_BLACK, '#eceff2', '#cbb89a', '#8a2a4a', casual]),
        top2: pick(rnd, ['#eceff2', '#cbb89a']),
        bottom: chance(rnd, 0.3) ? 'rock' : 'jeans',
        bottomColor: pick(rnd, ['#7fa3c8', jeans, '#22252b']),
        shoes: pick(rnd, ['sneaker', 'schuh', 'stiefel'] as ShoeKind[]),
        shoeColor: pick(rnd, ['#eceff2', '#1a1614', '#6b4a32']),
        hair: pick(rnd, ['lang', 'pferdeschwanz', 'bob', 'locken', 'dutt'] as HairStyle[]),
        extra: chance(rnd, 0.45) ? 'handtasche' : chance(rnd, 0.2) ? 'einkaufstasche' : 'keins',
        ...maybe(0.22, { top: 'kleid' }),
        ...scarf(0.15),
      });
    case 'streetwear':
      return set({ top: pick(rnd, ['tshirt', 'hoodie'] as TopKind[]), topColor: COMPANY_BLACK, logo: chance(rnd, 0.3), bottom: 'cargo', bottomColor: '#2a2d33', shoes: 'sneaker', shoeColor: '#eceff2', headwear: 'cap', headwearColor: pick(rnd, [COMPANY_BLACK, '#b23a32', '#3a3f47']), beard: figure === 'm' ? 'vollbart' : 'keiner', ...maybe(0.3, { bottom: 'shorts' }) });
    case 'jugendlicher':
      return set({ top: 'collegejacke', topColor: pick(rnd, ['#3f7a4a', '#24324f', '#b23a32']), top2: '#eceff2', bottom: 'jeans', bottomColor: '#2a2d33', shoes: 'sneaker', shoeColor: '#eceff2', headwear: chance(rnd, 0.5) ? 'cap' : 'keine', headwearColor: '#2f5fa8', beard: 'keiner', extra: chance(rnd, 0.4) ? 'rucksack' : 'keins' });
    case 'bauarbeiter':
      return set({ top: 'warnweste', topColor: '#ff7a1a', top2: '#3a3f47', bottom: 'cargo', bottomColor: '#2a2d33', shoes: 'stiefel', shoeColor: '#2a2420', headwear: 'helm', headwearColor: '#f2c230' });
    case 'lieferant':
      return set({ top: 'polo', topColor: '#b23a32', bottom: 'jeans', bottomColor: jeans, shoes: 'sneaker', shoeColor: '#eceff2', headwear: 'cap', headwearColor: '#b23a32' });
    case 'lagerarbeiter':
      return set({ top: 'polo', topColor: COMPANY_BLACK, logo: true, bottom: 'cargo', bottomColor: '#2a2d33', shoes: 'stiefel', shoeColor: '#2a2420' });
    case 'polizist':
      return set({ top: 'uniform', topColor: '#1b2333', top2: '#7fa3d8', bottom: 'cargo', bottomColor: '#1b2333', shoes: 'stiefel', shoeColor: '#111111', headwear: 'polizei', headwearColor: '#1b2333', glasses: chance(rnd, 0.5) ? 'sonne' : 'keine', beard: figure === 'm' && chance(rnd, 0.3) ? 'stoppel' : 'keiner' });
    case 'obdachloser':
      return set({ figure: 'm', top: 'mantel', topColor: '#4a4436', top2: '#5c3a2a', bottom: 'cargo', bottomColor: '#4a4a3a', shoes: 'stiefel', shoeColor: '#2a2420', headwear: 'muetze', headwearColor: '#3a3a36', beard: 'vollbart', hair: 'kurz', body: 'schlank', neck: 'schal', neckColor: '#5c4a3a' });
    case 'jogger':
      return set({ top: 'trainingsjacke', topColor: pick(rnd, ['#2f5fa8', '#e07a2c', COMPANY_BLACK]), top2: '#eceff2', bottom: 'jogginghose', bottomColor: '#2a2d33', shoes: 'sneaker', shoeColor: '#eceff2', audio: 'kopfhoerer', glasses: 'keine', body: 'schlank', hair: figure === 'w' ? 'pferdeschwanz' : l.hair, ...maybe(0.5, { headwear: 'stirnband', headwearColor: pick(rnd, ['#eceff2', '#b23a32', '#2f5fa8']) }), ...maybe(0.5, { bottom: 'shorts' }) });
    case 'student':
      return set({
        top: pick(rnd, ['hoodie', 'collegejacke', 'tshirt', 'strickjacke'] as TopKind[]),
        topColor: pick(rnd, ['#6c4a8c', '#3f7a4a', '#8a9097', '#b23a32', '#24324f', '#cbb89a']),
        top2: pick(rnd, ['#eceff2', '#2a2d33']),
        bottom: figure === 'w' && chance(rnd, 0.25) ? 'rock' : pick(rnd, ['jeans', 'cargo'] as BottomKind[]),
        bottomColor: pick(rnd, [jeans, '#2a2d33', '#6b7040']),
        shoes: 'sneaker',
        shoeColor: pick(rnd, ['#eceff2', '#2a2d33', '#b23a32']),
        extra: chance(rnd, 0.75) ? 'rucksack' : 'umhaengetasche',
        audio: chance(rnd, 0.3) ? 'kopfhoerer' : 'keins',
        headwear: chance(rnd, 0.15) ? 'muetze' : 'keine',
        headwearColor: pick(rnd, ['#3a3f47', '#b23a32', '#2f5fa8']),
        ...maybe(0.15, { headwear: 'bommelmuetze' }),
        ...scarf(0.2),
      });
    case 'tourist':
      return set({
        top: pick(rnd, ['tshirt', 'polo', 'hemd'] as TopKind[]),
        topColor: pick(rnd, ['#eceff2', '#7fb2e0', '#e8c440', '#e07a2c', '#3f7a4a']),
        bottom: pick(rnd, ['cargo', 'chino'] as BottomKind[]),
        bottomColor: pick(rnd, ['#cbb89a', '#6b7040', '#8a9097']),
        shoes: 'sneaker',
        shoeColor: pick(rnd, ['#eceff2', '#6b4a32']),
        headwear: chance(rnd, 0.6) ? pick(rnd, ['cap', 'hut'] as HeadwearKind[]) : 'keine',
        headwearColor: pick(rnd, ['#eceff2', '#cbb89a', '#24324f']),
        glasses: chance(rnd, 0.5) ? 'sonne' : l.glasses,
        extra: chance(rnd, 0.6) ? 'rucksack' : 'umhaengetasche',
        ...maybe(0.45, { extra: 'kamera' }),
        ...maybe(0.4, { bottom: 'shorts' }),
      });
    case 'handwerker':
      return set({
        top: 'arbeitsjacke',
        topColor: pick(rnd, ['#6b7040', '#24324f', '#b23a32', '#3a3f47']),
        top2: '#3a3f47',
        bottom: 'cargo',
        bottomColor: pick(rnd, ['#2a2d33', '#6b7040']),
        shoes: 'stiefel',
        shoeColor: '#2a2420',
        headwear: chance(rnd, 0.4) ? 'muetze' : 'keine',
        headwearColor: '#3a3f47',
        extra: 'werkzeugtasche',
      });
    case 'kurier':
      return set({
        top: pick(rnd, ['polo', 'trainingsjacke'] as TopKind[]),
        topColor: pick(rnd, ['#e8c440', '#2f5fa8', '#6b4a32']),
        top2: '#2a2d33',
        bottom: 'cargo',
        bottomColor: '#2a2d33',
        shoes: 'sneaker',
        shoeColor: '#2a2d33',
        headwear: 'cap',
        headwearColor: pick(rnd, ['#2a2d33', '#e8c440']),
        ...maybe(0.3, { bottom: 'shorts' }),
      });
    case 'einkauf':
      return set({
        top: pick(rnd, (figure === 'w' ? ['mantel', 'bluse', 'strickjacke', 'tshirt'] : ['mantel', 'hemd', 'polo', 'strickjacke']) as TopKind[]),
        topColor: pick(rnd, ['#cbb89a', '#24324f', '#6b4a32', '#8a9097', '#3d5a80', casual]),
        top2: pick(rnd, ['#eceff2', '#cbb89a']),
        bottom: figure === 'w' && chance(rnd, 0.35) ? 'rock' : pick(rnd, ['jeans', 'chino'] as BottomKind[]),
        bottomColor: pick(rnd, [jeans, '#3a3f47', '#22252b', '#cbb89a']),
        shoes: pick(rnd, ['schuh', 'sneaker', 'stiefel'] as ShoeKind[]),
        shoeColor: pick(rnd, ['#1a1614', '#6b4a32', '#eceff2']),
        extra: chance(rnd, 0.7) ? 'einkaufstasche' : figure === 'w' ? 'handtasche' : 'keins',
        headwear: age === 'alt' && chance(rnd, 0.4) ? 'hut' : 'keine',
        headwearColor: '#5a5048',
        ...maybe(0.2, figure === 'w' ? { top: 'kleid' } : { top: 'weste', top2: pick(rnd, ['#eceff2', '#8a9097', '#3d5a80']) }),
        ...scarf(0.2),
      });
  }
  })();
  const headShape = pick(rnd, HEAD_SHAPES);
  // Knapp die Hälfte trägt eine der neueren Frisuren; auch das erst nach allen übrigen Werten
  const pool = newHairPool(role, out.figure, out.age);
  const hair = pool.length > 0 && chance(rnd, 0.45) ? pick(rnd, pool) : out.hair;
  // Wer schon einen Bart hat, bekommt oft einen neueren; glatt Rasierte bleiben es meist
  const beards = newBeardPool(role, out.figure, out.age);
  const beard = beards.length > 0 && chance(rnd, out.beard === 'keiner' ? 0.12 : 0.5) ? pick(rnd, beards) : out.beard;
  const [glassesPool, glassesChance] = newGlassesPool(role, out);
  const glasses = glassesPool.length > 0 && chance(rnd, glassesChance) ? pick(rnd, glassesPool) : out.glasses;
  return { ...out, headShape, hair, beard, glasses };
}

// ---------------------------------------------------------------- Zuordnung zu Spielobjekten

/** Feminine Vornamen der Spieldaten (Bewerber, Ansprechpartner) – bestimmt die Statur der Figur */
export const FEMININE_NAMES = new Set(['Lena', 'Aylin', 'Mia', 'Sara', 'Hannah', 'Lea', 'Nina', 'Laura', 'Zeynep', 'Emma', 'Sofia', 'Marie', 'Julia', 'Maria', 'Elif', 'Petra', 'Sabine']);

/** Statur aus einem Namen („Dr. Elif Yilmaz“ → w) */
export function figureForName(name: string): Figure {
  const first = name.replace(/^(Dr\.|Prof\.|Frau|Herr)\s+/g, '').trim().split(/\s+/)[0] ?? '';
  return FEMININE_NAMES.has(first) ? 'w' : 'm';
}

/** Rolle der Figur eines Mitarbeiters (Personalrolle → Konzeptrolle) */
export function employeeRole(roleId: string): NpcRole {
  if (roleId === 'support') return 'support';
  if (roleId === 'hardware') return 'techniker';
  if (roleId === 'azubi') return 'azubi';
  return 'it';
}

/** Aussehen eines Mitarbeiters (Hemdfarbe aus den Personaldaten für IT und Azubis) */
export function employeeLook(e: { id: string; name: string; roleId: string; shirt: string }): CharacterLook {
  return npcLook(employeeRole(e.roleId), hashString(e.id), { figure: figureForName(e.name), shirt: e.shirt });
}

/** Rolle eines Besuchers aus Anliegen und Besonderheit */
export function visitorRole(v: { id: string; concern: string; special?: string }, contact: string): NpcRole {
  if (v.special === 'grossauftrag') return 'vip';
  if (v.special === 'eilfall') return 'wuetend';
  const w = figureForName(contact) === 'w';
  const r = hashString(v.id) % 10;
  if (v.concern === 'reparatur' || v.concern === 'abholung') return r < 2 ? (w ? 'rentnerin' : 'rentner') : r < 3 && !w ? 'jugendlicher' : w ? 'kundin' : 'kunde';
  return r < 5 ? (w ? 'angestellte' : 'geschaeftsmann') : w ? 'kundin' : 'kunde';
}

/** Stimmung eines Mitarbeiters aus der Zufriedenheit */
export function moraleExpression(morale: number): Expression {
  if (morale >= 75) return 'gluecklich';
  if (morale < 25) return 'wuetend';
  if (morale < 40) return 'muede';
  return 'neutral';
}
