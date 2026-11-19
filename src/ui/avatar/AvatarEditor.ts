import {
  ACESFilmicToneMapping,
  CircleGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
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
  PLAYER_HEADWEAR,
  PLAYER_TOPS,
  SHOES,
  SKIN_TONES,
  lockedReason,
  normalizeLook,
  npcLook,
  unlockLevel,
  type CharacterLook,
  type Expression,
} from '@/data/characters';
import { createCharacter, disposeCharacter, type Character } from '@/world/characters/build';
import type { BaseMotion, UpperAction } from '@/world/characters/poses';
import { notify } from '@/core/events';
import { clear, h } from '../dom';
import './avatar.css';

/**
 * Charakteranpassung (Pausemenü → „Charakter anpassen“): Optionen links, 3D-Vorschau rechts (eigener kleiner
 * Renderer, drehbar mit der Maus, Animationen und Ausdrücke zum Ausprobieren). Gespeichert wird über
 * `gameStore.setAvatar()` – gesperrte Business-Kleidung (Unternehmensstufe) wird angezeigt, aber nicht übernommen.
 */

const PREVIEW_MOTIONS: { label: string; motion: BaseMotion; action: UpperAction | null }[] = [
  { label: 'Stehen', motion: 'stehen', action: null },
  { label: 'Gehen', motion: 'gehen', action: null },
  { label: 'Rennen', motion: 'rennen', action: null },
  { label: 'Sitzen', motion: 'sitzen', action: 'tippen' },
  { label: 'Telefonieren', motion: 'stehen', action: 'telefonieren' },
  { label: 'Tragen', motion: 'gehen', action: 'tragen' },
  { label: 'Winken', motion: 'stehen', action: 'winken' },
  { label: 'Daumen hoch', motion: 'stehen', action: 'daumenHoch' },
  { label: 'Feiern', motion: 'stehen', action: 'jubeln' },
  { label: 'Nachdenken', motion: 'stehen', action: 'nachdenken' },
];

export function avatarEditorView(onClose: () => void): HTMLDivElement {
  const level = gameStore.getState().company.level;
  let look: CharacterLook = normalizeLook(gameStore.getState().avatar);
  let motion = PREVIEW_MOTIONS[0];
  let expression: Expression = 'gluecklich';

  // ---------------------------------------------------------------- Vorschau
  const canvas = h('canvas', { class: 'av-canvas', 'aria-label': 'Vorschau des Charakters' }) as HTMLCanvasElement;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new Scene();
  scene.background = new Color(0x141b24);
  scene.add(new HemisphereLight(0xdfe8ff, 0x2a2420, 1.6));
  const sun = new DirectionalLight(0xffffff, 2.4);
  sun.position.set(1.5, 3, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -1.2;
  sun.shadow.camera.right = 1.2;
  sun.shadow.camera.top = 2.2;
  sun.shadow.camera.bottom = -0.2;
  scene.add(sun);
  const rim = new DirectionalLight(0x8fb8ff, 1.2);
  rim.position.set(-2, 2, -2);
  scene.add(rim);
  const floor = new Mesh(new CircleGeometry(0.9, 40), new MeshStandardMaterial({ color: 0x1f2a38, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const camera = new PerspectiveCamera(28, 3 / 4, 0.1, 20);
  camera.position.set(0, 1.12, 4.3);
  camera.lookAt(0, 0.92, 0);

  let ch: Character | null = null;
  let yaw = -0.35;
  const rebuild = () => {
    if (ch) disposeCharacter(ch);
    ch = createCharacter(look, 7);
    ch.root.position.set(0, 0, 0);
    scene.add(ch.root);
    applyMotion();
  };
  const applyMotion = () => {
    if (!ch) return;
    ch.anim.set(motion.motion, motion.action, { seat: 0.5 });
    ch.anim.expression = expression;
  };

  // Drehen mit der Maus
  let drag: number | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = e.clientX;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag === null) return;
    yaw += (e.clientX - drag) * 0.012;
    drag = e.clientX;
  });
  canvas.addEventListener('pointerup', () => (drag = null));

  let last = performance.now();
  let raf = 0;
  const frame = (now: number) => {
    // Fenster geschlossen (z. B. Pausemenü über Escape verlassen) → aufräumen
    if (!root.isConnected) {
      dispose();
      return;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const w = canvas.clientWidth;
    const hgt = canvas.clientHeight;
    if (w && hgt && (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(hgt * renderer.getPixelRatio()))) {
      renderer.setSize(w, hgt, false);
      camera.aspect = w / hgt;
      camera.updateProjectionMatrix();
    }
    if (ch) {
      if (drag === null) yaw += dt * 0.25;
      ch.root.rotation.y = yaw;
      ch.anim.update(dt);
    }
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    if (ch) disposeCharacter(ch);
    floor.geometry.dispose();
    (floor.material as MeshStandardMaterial).dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };

  // ---------------------------------------------------------------- Optionen
  const options = h('div', { class: 'av-options' });
  const status = h('div', { class: 'av-status' });
  const saveBtn = h('button', { class: 'btn primary', onclick: () => save() }, 'Speichern') as HTMLButtonElement;

  const set = <K extends keyof CharacterLook>(key: K, value: CharacterLook[K]) => {
    look = { ...look, [key]: value };
    // passende Voreinstellungen beim Wechsel der Statur
    if (key === 'figure' && value === 'w' && look.beard !== 'keiner') look.beard = 'keiner';
    rebuild();
    render();
  };

  const cycler = <K extends keyof CharacterLook>(label: string, key: K, list: readonly CharacterLook[K][], name: (v: CharacterLook[K]) => string) => {
    const idx = Math.max(0, list.indexOf(look[key]));
    const value = look[key];
    const need = unlockLevel(key, value);
    const locked = need > level;
    const step = (d: number) => set(key, list[(idx + d + list.length) % list.length]);
    return h(
      'div',
      { class: 'av-row' },
      h('span', { class: 'av-label' }, label),
      h(
        'div',
        { class: 'av-cycler' },
        h('button', { class: 'av-arrow', 'aria-label': `${label}: vorherige Option`, onclick: () => step(-1) }, '‹'),
        h('span', { class: `av-value ${locked ? 'locked' : ''}`, title: locked ? `Ab Unternehmensstufe ${need}` : '' }, name(value), locked ? h('small', {}, ` · ab Stufe ${need}`) : null),
        h('button', { class: 'av-arrow', 'aria-label': `${label}: nächste Option`, onclick: () => step(1) }, '›'),
      ),
    );
  };

  const swatches = (label: string, key: 'hairColor' | 'topColor' | 'top2' | 'bottomColor' | 'shoeColor' | 'headwearColor', colors: string[]) =>
    h(
      'div',
      { class: 'av-row' },
      h('span', { class: 'av-label' }, label),
      h(
        'div',
        { class: 'av-swatches' },
        ...colors.map((c) =>
          h('button', {
            class: `av-swatch ${look[key].toLowerCase() === c.toLowerCase() ? 'on' : ''}`,
            style: `background:${c}`,
            'aria-label': `${label} ${c}`,
            onclick: () => set(key, c),
          }),
        ),
      ),
    );

  const indexSwatches = (label: string, key: 'skin' | 'eyes', colors: string[]) =>
    h(
      'div',
      { class: 'av-row' },
      h('span', { class: 'av-label' }, label),
      h('div', { class: 'av-swatches' }, ...colors.map((c, i) => h('button', { class: `av-swatch ${look[key] === i ? 'on' : ''}`, style: `background:${c}`, 'aria-label': `${label} ${i + 1}`, onclick: () => set(key, i) }))),
    );

  const heightRow = () => {
    const input = h('input', { type: 'range', min: 0.92, max: 1.06, step: 0.01, value: look.height, 'aria-label': 'Größe' }) as HTMLInputElement;
    input.addEventListener('change', () => set('height', Number(input.value)));
    return h('div', { class: 'av-row' }, h('span', { class: 'av-label' }, 'Größe'), h('div', { class: 'av-cycler' }, input, h('span', { class: 'av-small' }, `${Math.round(182 * look.height)} cm`)));
  };

  const section = (title: string, ...rows: HTMLElement[]) => h('section', { class: 'av-section' }, h('h3', {}, title), ...rows);

  const render = () => {
    const scroll = options.scrollTop;
    clear(options);
    const faces = Array.from({ length: FACE_COUNT }, (_, i) => i);
    options.append(
      section(
        'Körper & Gesicht',
        cycler('Statur', 'figure', FIGURES, (v) => LABELS.figure[v]),
        cycler('Körperform', 'body', BODY_SHAPES, (v) => LABELS.body[v]),
        cycler('Alter', 'age', AGES, (v) => LABELS.age[v]),
        heightRow(),
        indexSwatches('Hautton', 'skin', SKIN_TONES),
        h(
          'div',
          { class: 'av-row' },
          h('span', { class: 'av-label' }, 'Gesicht'),
          h('div', { class: 'av-chips' }, ...faces.map((i) => h('button', { class: `av-chip ${look.face === i ? 'on' : ''}`, onclick: () => set('face', i) }, String(i + 1)))),
        ),
        indexSwatches('Augenfarbe', 'eyes', EYE_COLORS),
      ),
      section('Frisur & Bart', cycler('Frisur', 'hair', HAIR_STYLES, (v) => LABELS.hair[v]), swatches('Haarfarbe', 'hairColor', HAIR_COLORS), cycler('Bart', 'beard', BEARDS, (v) => LABELS.beard[v])),
      section(
        'Kleidung',
        cycler('Oberteil', 'top', PLAYER_TOPS, (v) => LABELS.top[v]),
        swatches('Farbe', 'topColor', CLOTH_COLORS),
        swatches('Zweitfarbe', 'top2', CLOTH_COLORS),
        h(
          'div',
          { class: 'av-row' },
          h('span', { class: 'av-label' }, 'Firmenlogo'),
          h('button', { class: `toggle ${look.logo ? 'on' : ''}`, role: 'switch', 'aria-checked': String(look.logo), 'aria-label': 'Firmenlogo', onclick: () => set('logo', !look.logo) }),
        ),
        cycler('Hose', 'bottom', BOTTOMS, (v) => LABELS.bottom[v]),
        swatches('Hosenfarbe', 'bottomColor', CLOTH_COLORS),
        cycler('Schuhe', 'shoes', SHOES, (v) => LABELS.shoes[v]),
        swatches('Schuhfarbe', 'shoeColor', CLOTH_COLORS),
      ),
      section(
        'Accessoires',
        cycler('Brille', 'glasses', GLASSES, (v) => LABELS.glasses[v]),
        cycler('Kopfbedeckung', 'headwear', PLAYER_HEADWEAR, (v) => LABELS.headwear[v]),
        swatches('Farbe', 'headwearColor', CLOTH_COLORS),
        cycler('Kopfhörer', 'audio', AUDIO, (v) => LABELS.audio[v]),
        cycler('Extra', 'extra', EXTRAS, (v) => LABELS.extra[v]),
      ),
    );
    options.scrollTop = scroll;
    const reason = lockedReason(look, level);
    status.textContent = reason ?? 'Business-Kleidung wird mit steigender Unternehmensstufe freigeschaltet.';
    status.classList.toggle('warn', !!reason);
    saveBtn.disabled = !!reason;
  };

  const save = () => {
    const err = gameStore.getState().setAvatar(look);
    if (err) {
      notify(err, 'warning', 'Charakter');
      return;
    }
    notify('Dein Charakter wurde gespeichert.', 'success', 'Charakter');
    dispose();
    onClose();
  };
  const cancel = () => {
    dispose();
    onClose();
  };

  // Vorschau-Steuerung: Bewegungen und Ausdrücke
  const motionBar = h('div', { class: 'av-chips' });
  const exprBar = h('div', { class: 'av-chips' });
  const renderBars = () => {
    clear(motionBar);
    clear(exprBar);
    motionBar.append(...PREVIEW_MOTIONS.map((m) => h('button', { class: `av-chip ${m === motion ? 'on' : ''}`, onclick: () => ((motion = m), applyMotion(), renderBars()) }, m.label)));
    exprBar.append(...EXPRESSIONS.map((e) => h('button', { class: `av-chip ${e === expression ? 'on' : ''}`, onclick: () => ((expression = e), applyMotion(), renderBars()) }, LABELS.expression[e])));
  };

  const randomize = () => {
    const roles = ['ceo', 'it', 'passant', 'passantin', 'kunde', 'kundin', 'jugendlicher', 'streetwear', 'azubi'] as const;
    const r = roles[Math.floor(Math.random() * roles.length)];
    look = normalizeLook({ ...npcLook(r, Math.floor(Math.random() * 1e9)), logo: Math.random() < 0.5 });
    if (lockedReason(look, level)) look = { ...look, top: 'hoodie', extra: 'keins', headwear: look.headwear === 'hut' ? 'keine' : look.headwear };
    rebuild();
    render();
  };

  const root = h(
    'div',
    { class: 'menu-panel av-panel' },
    h('div', { class: 'av-head' }, h('div', {}, h('h2', {}, 'Charakter anpassen'), h('div', { class: 'sub' }, 'Dein Aussehen als Chef/in von Nexus IT Systems.'))),
    h(
      'div',
      { class: 'av-body' },
      options,
      h(
        'div',
        { class: 'av-preview' },
        canvas,
        h('div', { class: 'av-hint' }, 'Ziehen zum Drehen'),
        h('h3', {}, 'Animation'),
        motionBar,
        h('h3', {}, 'Ausdruck'),
        exprBar,
      ),
    ),
    status,
    h(
      'div',
      { class: 'av-actions' },
      h('button', { class: 'btn', onclick: randomize }, 'Zufällig'),
      h('button', { class: 'btn', onclick: () => ((look = { ...DEFAULT_AVATAR }), rebuild(), render()) }, 'Standard'),
      h('span', { style: 'flex:1' }),
      h('button', { class: 'btn', onclick: cancel }, 'Abbrechen'),
      saveBtn,
    ),
  ) as HTMLDivElement;

  rebuild();
  render();
  renderBars();
  raf = requestAnimationFrame(frame);
  return root;
}
