import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore } from '@/state/gameStore';
import { RES_HOUSES, RES_UNITS } from '@/data/residential';
import { analyzeCarrier, CARRIER_ODDS, carrierContent, CARRIERS, claimCarrierWallet, contentOf, takeCarrierHint, walletAmount } from '@/systems/residential/dataCarrier';
import { homeBreakIn, homeEntryOptions, homeLeave } from '@/systems/residential/burglary';
import { buyBasement } from '@/systems/underground/underground';
import { giveItem } from '@/systems/inventory/inventory';
import { seeded } from '@/systems/underground/model';
import { INV_ITEMS } from '@/data/inventoryItems';

const st = () => gameStore.getState();

function findSeed(def: string, result: string): number {
  for (let s = 1; s < 200000; s++) if (carrierContent(def, s).result === result) return s;
  throw new Error(`kein Seed für ${result}`);
}

test('Inhalte: Wahrscheinlichkeiten je Art summieren sich zu 1, Wallets selten, Inhalt reproduzierbar', () => {
  for (const def of CARRIERS) {
    assert.ok(INV_ITEMS[def]?.use === 'analyse', `${def} ist untersuchbar`);
    const sum = Object.values(CARRIER_ODDS[def]).reduce((a, b) => a + (b ?? 0), 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `${def}: ${sum}`);
  }
  const n = 4000;
  const counts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const c = carrierContent('usb-stick', i * 7919 + 13);
    counts[c.result] = (counts[c.result] ?? 0) + 1;
  }
  assert.ok(counts.wallet / n > 0.02 && counts.wallet / n < 0.08, `Wallet-Anteil ${counts.wallet / n}`);
  assert.ok((counts.leer ?? 0) + (counts.defekt ?? 0) + (counts.uninteressant ?? 0) > n * 0.3, 'viele Nieten');
  assert.deepEqual(carrierContent('laptop', 4242), carrierContent('laptop', 4242));
  // Wallet-Werte: meist klein, selten groß
  const rnd = seeded(5);
  const vals = Array.from({ length: 3000 }, () => walletAmount(rnd));
  const small = vals.filter((v) => v < 5).length / vals.length;
  const big = vals.filter((v) => v >= 40).length / vals.length;
  assert.ok(small > 0.6 && small < 0.8, `klein ${small}`);
  assert.ok(big > 0.02 && big < 0.09, `groß ${big}`);
  assert.ok(Math.max(...vals) <= 260 && Math.min(...vals) >= 0.4);
});

test('Analyse am Fund: Ergebnis wird vermerkt; Wallet einmalig ins Keller-Wallet, nur mit Keller', () => {
  st().newGame();
  gameStore.setState((s) => ({ company: { ...s.company, level: 10, money: 300000 } }));
  const seed = findSeed('usb-stick', 'wallet');
  assert.equal(giveItem('usb-stick', 1, { stolen: true, data: { seed } }), null);
  const uid = st().playerInv.items.find((e) => e.def === 'usb-stick')!.uid;
  assert.equal(claimCarrierWallet(uid), 'Erst analysieren.');
  const r = analyzeCarrier(uid);
  assert.ok(r.ok && r.content!.result === 'wallet' && r.content!.nxc > 0);
  const e = st().playerInv.items.find((x) => x.uid === uid)!;
  assert.equal(e.data?.analyzed, true);
  assert.equal(e.data?.res, 'wallet');
  assert.deepEqual(contentOf(uid), r.content);
  assert.match(claimCarrierWallet(uid) ?? '', /Keller/);
  assert.equal(buyBasement(), null);
  const before = st().underground.wallet;
  assert.equal(claimCarrierWallet(uid), null);
  assert.ok(Math.abs(st().underground.wallet - (before + r.content!.nxc)) < 0.01, 'genau einmal gutgeschrieben');
  assert.match(claimCarrierWallet(uid) ?? '', /schon übertragen/);
  // kein Wallet auf einem Foto-Stick
  giveItem('sd-karte', 1, { data: { seed: findSeed('sd-karte', 'fotos') } });
  const sd = st().playerInv.items.find((x) => x.def === 'sd-karte')!.uid;
  analyzeCarrier(sd);
  assert.match(claimCarrierWallet(sd) ?? '', /kein Wallet/);
});

test('Hinweis auf Ersatzschlüssel: Zugang „Ersatzschlüssel“ an der Wohnung, sicher und leise – bis zum nächsten Einbruch dort', () => {
  st().newGame();
  gameStore.setState((s) => ({ company: { ...s.company, level: 10, money: 300000 }, time: { day: 5, minute: 23 * 60 } }));
  assert.equal(buyBasement(), null);
  const seed = findSeed('externe-festplatte', 'hinweis');
  giveItem('externe-festplatte', 1, { stolen: true, data: { seed } });
  const uid = st().playerInv.items.find((e) => e.def === 'externe-festplatte')!.uid;
  const c = analyzeCarrier(uid).content!;
  assert.ok(c.hintUnit && RES_UNITS.some((u) => u.id === c.hintUnit));
  const h = RES_HOUSES.find((x) => x.id === RES_UNITS.find((u) => u.id === c.hintUnit)!.house)!;
  assert.ok(c.text.includes(`${h.street} ${h.number}`));
  assert.ok(!homeEntryOptions(c.hintUnit!).some((o) => o.id === 'schluessel'));
  assert.equal(takeCarrierHint(uid), null);
  assert.match(takeCarrierHint(uid) ?? '', /schon notiert/);
  assert.ok(st().homes.notes.some((n) => n.unit === c.hintUnit && n.text.includes('Ersatzschlüssel')));
  const key = homeEntryOptions(c.hintUnit!).find((o) => o.id === 'schluessel')!;
  assert.ok(key.available && key.chance === 1 && key.noise < 0.1);
  // ohne Dietrich, garantiert offen
  const r = homeBreakIn(c.hintUnit!, 'schluessel', 0);
  assert.ok(r.ok, r.text);
  homeLeave();
  // nach dem Einbruch: Schlösser getauscht, Schlüssel wertlos
  assert.ok(!homeEntryOptions(c.hintUnit!).some((o) => o.id === 'schluessel'));
});
