import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, GRAPHICS_PRESETS, graphicsPatch, matchPreset, normalizeSettings, recommendedPreset, type Settings } from '@/state/settings';
import { graphicsProfile } from '@/world/graphicsProfile';

const PRESETS = ['niedrig', 'mittel', 'hoch', 'ultra'] as const;
const withPreset = (p: (typeof PRESETS)[number]): Settings => ({ ...DEFAULT_SETTINGS, quality: p, ...GRAPHICS_PRESETS[p] });

test('Standardwerte entsprechen der Voreinstellung „Hoch“', () => {
  assert.equal(DEFAULT_SETTINGS.quality, 'hoch');
  assert.equal(matchPreset(DEFAULT_SETTINGS), 'hoch');
});

test('ältere Einstellungen (quality + shadows) werden übernommen', () => {
  const low = normalizeSettings({ quality: 'niedrig', shadows: true } as never);
  assert.equal(low.quality, 'niedrig');
  assert.equal(low.shadowQuality, 'niedrig');
  assert.equal(low.effects, 'aus');
  assert.equal('shadows' in low, false);
  // Schatten waren ausgeschaltet → bleibt aus, Voreinstellung wird zu „eigene“
  const noShadow = normalizeSettings({ quality: 'hoch', shadows: false } as never);
  assert.equal(noShadow.shadowQuality, 'aus');
  assert.equal(noShadow.quality, 'eigene');
  // andere Werte bleiben erhalten
  assert.equal(normalizeSettings({ fov: 90, volume: 0.2 }).fov, 90);
});

test('ungültige Werte fallen auf sichere Werte zurück', () => {
  const s = normalizeSettings({ shadowQuality: 'extrem', renderScale: 7, effects: 42 } as never);
  assert.equal(s.shadowQuality, 'hoch');
  assert.equal(s.renderScale, 1);
  assert.equal(s.effects, 'hoch');
  assert.equal(normalizeSettings({ renderScale: 0.1 }).renderScale, 0.5);
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
});

test('Voreinstellung setzt alle Einzeloptionen, Einzeloption → „eigene“', () => {
  const s = { ...DEFAULT_SETTINGS };
  const p = graphicsPatch(s, { quality: 'niedrig' });
  assert.deepEqual({ ...s, ...p }, { ...s, quality: 'niedrig', ...GRAPHICS_PRESETS.niedrig });
  const custom = graphicsPatch({ ...s, ...p }, { shadowQuality: 'ultra' });
  assert.equal(custom.quality, 'eigene');
  // zurück auf den Wert der Voreinstellung → wird wieder erkannt
  const back = graphicsPatch({ ...s, ...p, ...custom }, { shadowQuality: 'niedrig' });
  assert.equal(back.quality, 'niedrig');
  // andere Einstellungen bleiben unberührt
  assert.deepEqual(graphicsPatch(s, { fov: 80 }), { fov: 80 });
});

test('Grafikprofil: höhere Voreinstellungen kosten messbar mehr', () => {
  const prof = PRESETS.map((p) => graphicsProfile(withPreset(p)));
  for (let i = 1; i < prof.length; i++) {
    const a = prof[i - 1];
    const b = prof[i];
    assert.ok(b.shadow.mapSize >= a.shadow.mapSize, 'Schattenkarte');
    assert.ok(b.texture.scale >= a.texture.scale, 'Texturauflösung');
    assert.ok(b.view.far >= a.view.far, 'Sichtweite');
    assert.ok(b.renderScale >= a.renderScale, 'Auflösung');
  }
  assert.equal(prof[0].lighting.pointLights, false);
  assert.equal(prof[0].effects.composer, false);
  assert.equal(prof[1].effects.ao, false);
  assert.equal(prof[2].effects.ao, true);
  assert.equal(prof[3].effects.aoScale, 1);
  // Schatten aus schaltet die Schattenkarte ab
  assert.equal(graphicsProfile({ ...DEFAULT_SETTINGS, shadowQuality: 'aus' }).shadow.enabled, false);
});

test('Empfohlene Voreinstellung nach Grafikkarte', () => {
  assert.equal(recommendedPreset('Google SwiftShader'), 'niedrig');
  assert.equal(recommendedPreset('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)'), 'mittel');
  assert.equal(recommendedPreset('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)'), 'hoch');
  assert.equal(recommendedPreset('Adreno (TM) 650'), 'niedrig');
  assert.equal(recommendedPreset('ANGLE (NVIDIA GeForce GTX 1060)', { mobile: true }), 'niedrig');
});
