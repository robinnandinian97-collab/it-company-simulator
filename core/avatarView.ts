import { gameStore } from '@/state/gameStore';
import {
  AGES,
  AUDIO,
  BEARDS,
  BODY_SHAPES,
  BOTTOMS,
  CLOTH_COLORS,
  DEFAULT_AVATAR,
  EXPRESSIONS,
  EYE_COLORS,
  EXTRAS,
  FACE_COUNT,
  FIGURES,
  GLASSES,
  HAIR_COLORS,
  HAIR_STYLES,
  LABELS,
  NECKS,
  HEAD_SHAPES,
  PLAYER_HEADWEAR,
  PLAYER_TOPS,
  SHOES,
  SKIN_TONES,
  lockedReason,
  normalizeLook,
  npcLook,
  unlockLevel,
  type CharacterLook,
} from '@/data/characters';

/**
 * G5e · Charakter-Editor für Godot (Port von src/ui/avatar/AvatarEditor.ts): Optionen, Sperren nach
 * Unternehmensstufe, Statur-Regel, Zufall und Standard kommen aus dem Kern; Godot zeigt die Vorschau mit seinen
 * Menschen (G8) und speichert über `store.setAvatar` (prüft wie im Hauptspiel).
 */

type Look = CharacterLook;
type Row =
  | { kind: 'cycle'; key: keyof Look; label: string; value: string; name: string; locked: boolean; need: number }
  | { kind: 'swatch'; key: keyof Look; label: string; colors: string[]; value: string }
  | { kind: 'index'; key: keyof Look; label: string; colors: string[]; value: number }
  | { kind: 'chips'; key: keyof Look; label: string; count: number; value: number }
  | { kind: 'range'; key: keyof Look; label: string; min: number; max: number; step: number; value: number; text: string }
  | { kind: 'toggle'; key: keyof Look; label: string; value: boolean };

const CYCLE: Partial<Record<keyof Look, { list: readonly string[]; labels: Record<string, string> }>> = {
  figure: { list: FIGURES, labels: LABELS.figure },
  body: { list: BODY_SHAPES, labels: LABELS.body },
  age: { list: AGES, labels: LABELS.age },
  hair: { list: HAIR_STYLES, labels: LABELS.hair },
  beard: { list: BEARDS, labels: LABELS.beard },
  top: { list: PLAYER_TOPS, labels: LABELS.top },
  bottom: { list: BOTTOMS, labels: LABELS.bottom },
  shoes: { list: SHOES, labels: LABELS.shoes },
  glasses: { list: GLASSES, labels: LABELS.glasses },
  headwear: { list: PLAYER_HEADWEAR, labels: LABELS.headwear },
  audio: { list: AUDIO, labels: LABELS.audio },
  extra: { list: EXTRAS, labels: LABELS.extra },
  neck: { list: NECKS, labels: LABELS.neck },
  headShape: { list: HEAD_SHAPES, labels: LABELS.headShape },
};

/** Editor-Ansicht für ein Aussehen (ohne Argument: gespeichertes Aussehen) */
export function avatarEditor(raw?: unknown) {
  const s = gameStore.getState();
  const level = s.company.level;
  const look = normalizeLook(raw ?? s.avatar);
  const cycle = (label: string, key: keyof Look): Row => {
    const c = CYCLE[key]!;
    const value = String(look[key]);
    const need = unlockLevel(key, value);
    return { kind: 'cycle', key, label, value, name: c.labels[value] ?? value, locked: need > level, need };
  };
  const sections: { title: string; rows: Row[] }[] = [
    {
      title: 'Körper & Gesicht',
      rows: [
        cycle('Statur', 'figure'),
        cycle('Körperform', 'body'),
        cycle('Alter', 'age'),
        { kind: 'range', key: 'height', label: 'Größe', min: 0.92, max: 1.06, step: 0.01, value: look.height, text: `${Math.round(182 * look.height)} cm` },
        { kind: 'index', key: 'skin', label: 'Hautton', colors: SKIN_TONES, value: look.skin },
        cycle('Kopfform', 'headShape'),
        { kind: 'chips', key: 'face', label: 'Gesicht', count: FACE_COUNT, value: look.face },
        { kind: 'index', key: 'eyes', label: 'Augenfarbe', colors: EYE_COLORS, value: look.eyes },
      ],
    },
    { title: 'Frisur & Bart', rows: [cycle('Frisur', 'hair'), { kind: 'swatch', key: 'hairColor', label: 'Haarfarbe', colors: HAIR_COLORS, value: look.hairColor }, cycle('Bart', 'beard')] },
    {
      title: 'Kleidung',
      rows: [
        cycle('Oberteil', 'top'),
        { kind: 'swatch', key: 'topColor', label: 'Farbe', colors: CLOTH_COLORS, value: look.topColor },
        { kind: 'swatch', key: 'top2', label: 'Zweitfarbe', colors: CLOTH_COLORS, value: look.top2 },
        { kind: 'toggle', key: 'logo', label: 'Firmenlogo', value: look.logo },
        cycle('Hose', 'bottom'),
        { kind: 'swatch', key: 'bottomColor', label: 'Hosenfarbe', colors: CLOTH_COLORS, value: look.bottomColor },
        cycle('Schuhe', 'shoes'),
        { kind: 'swatch', key: 'shoeColor', label: 'Schuhfarbe', colors: CLOTH_COLORS, value: look.shoeColor },
      ],
    },
    {
      title: 'Accessoires',
      rows: [cycle('Brille', 'glasses'), cycle('Kopfbedeckung', 'headwear'), { kind: 'swatch', key: 'headwearColor', label: 'Farbe', colors: CLOTH_COLORS, value: look.headwearColor }, cycle('Kopfhörer', 'audio'), cycle('Extra', 'extra'), cycle('Am Hals', 'neck'), { kind: 'swatch', key: 'neckColor', label: 'Farbe', colors: CLOTH_COLORS, value: look.neckColor }],
    },
  ];
  const reason = lockedReason(look, level);
  return {
    look,
    level,
    sections,
    status: reason ?? 'Business-Kleidung wird mit steigender Unternehmensstufe freigeschaltet.',
    canSave: !reason,
    expressions: EXPRESSIONS.map((e) => ({ id: e, label: LABELS.expression[e] })),
    // Vorschau-Bewegungen wie PREVIEW_MOTIONS im Hauptspiel
    motions: [
      { label: 'Stehen', motion: 'stehen', action: '' },
      { label: 'Gehen', motion: 'gehen', action: '' },
      { label: 'Rennen', motion: 'rennen', action: '' },
      { label: 'Sitzen', motion: 'sitzen', action: 'tippen' },
      { label: 'Telefonieren', motion: 'stehen', action: 'telefonieren' },
      { label: 'Tragen', motion: 'gehen', action: 'tragen' },
      { label: 'Winken', motion: 'stehen', action: 'winken' },
      { label: 'Daumen hoch', motion: 'stehen', action: 'daumenHoch' },
      { label: 'Feiern', motion: 'stehen', action: 'jubeln' },
      { label: 'Nachdenken', motion: 'stehen', action: 'nachdenken' },
    ],
  };
}

/** Ein Feld setzen (Statur „w“ setzt den Bart zurück, wie im Hauptspiel) */
export function avatarSet(raw: unknown, key: unknown, value: unknown) {
  const look = normalizeLook(raw ?? gameStore.getState().avatar);
  const k = String(key) as keyof Look;
  const next = normalizeLook({ ...look, [k]: value }, look);
  if (k === 'figure' && next.figure === 'w' && next.beard !== 'keiner') next.beard = 'keiner';
  return avatarEditor(next);
}

/** Auswahlfeld eine Option weiter (dir ±1) */
export function avatarStep(raw: unknown, key: unknown, dir: unknown) {
  const look = normalizeLook(raw ?? gameStore.getState().avatar);
  const k = String(key) as keyof Look;
  const c = CYCLE[k];
  if (!c) return avatarEditor(look);
  const idx = Math.max(0, c.list.indexOf(String(look[k])));
  const d = Number(dir) < 0 ? -1 : 1;
  return avatarSet(look, k, c.list[(idx + d + c.list.length) % c.list.length]);
}

/** Zufälliges Aussehen (wie „Zufällig“ im Hauptspiel, gesperrte Teile ersetzt) */
export function avatarRandom() {
  const level = gameStore.getState().company.level;
  const roles = ['ceo', 'it', 'passant', 'passantin', 'kunde', 'kundin', 'jugendlicher', 'streetwear', 'azubi'] as const;
  const r = roles[Math.floor(Math.random() * roles.length)];
  let look = normalizeLook({ ...npcLook(r, Math.floor(Math.random() * 1e9)), logo: Math.random() < 0.5 });
  if (lockedReason(look, level)) look = { ...look, top: 'hoodie', extra: 'keins', headwear: look.headwear === 'hut' ? 'keine' : look.headwear };
  return avatarEditor(look);
}

/** Standard-Aussehen */
export function avatarDefault() {
  return avatarEditor({ ...DEFAULT_AVATAR });
}
