import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameStore, type PersistedState } from '@/state/gameStore';
import type { UgItem, UgOffer } from '@/types/domain';
import { BASEMENT, FEES, STORAGE_CAPACITY } from '@/data/underground';
import {
  basementBlocked,
  buyBasement,
  buyUgUpgrade,
  deposit,
  launderDiscoveryChance,
  operateBlocked,
  placeOrder,
  processUnderground,
  sellItem,
  takeFromFirm,
  transferToFirm,
  undergroundMonthly,
  unpackParcel,
  withdraw,
} from '@/systems/underground/underground';
import { capacity, generateOffers, itemValue, rateFor, rigPower, maxSecurity } from '@/systems/underground/model';
import { disassemble, examine, fitProblem, installPart, launderItem, launderQuote, removePart } from '@/systems/underground/bench';
import { cipherFeedback, generateTargets, hackBlocked, planHack, resolveHack } from '@/systems/underground/hacking';
import { dailyRisk, performRaid } from '@/systems/underground/risk';
import { dailyPower } from '@/systems/economy/economy';
import { closeMonth, monthlyFixedRows } from '@/systems/economy/finance';

const st = () => gameStore.getState();
const u = () => st().underground;

function fresh(level = 10, money = 200000): void {
  st().newGame();
  st().setMode('playing');
  gameStore.setState((s) => ({ company: { ...s.company, level, money, reputation: 60 } }));
}
function owned(walletNxc = 0): void {
  fresh();
  assert.equal(buyBasement(), null);
  if (walletNxc) st().updateUnderground((x) => void (x.wallet = walletNxc));
}
let n = 0;
function item(p: Partial<UgItem>): UgItem {
  n++;
  return { id: `t-${n}`, kind: 'component', name: 'Testteil', condition: 80, examined: false, quality: 'B', rarity: 'gewoehnlich', stolen: false, base: 0, paid: 0, day: 1, defects: [], ...p };
}
function addStock(...items: UgItem[]): void {
  st().updateUnderground((x) => void x.stock.push(...items));
}
const desktop = (): UgItem => item({ kind: 'desktop', name: 'Test-PC', parts: { case: 'case-midi', mainboard: 'mb-b760', cpu: 'cpu-i3-13100', cooler: 'cooler-box', ram: 'ram-ddr4-8', ssd: 'ssd-500', psu: 'psu-450' } });

test('Keller: Freischaltung ab Stufe 10, Kaufpreis wird gebucht', () => {
  fresh(9);
  assert.match(basementBlocked(st())!, /stufe 10/i);
  fresh(10, 1000);
  assert.match(basementBlocked(st())!, /fehlen/);
  fresh();
  const before = st().company.money;
  assert.equal(buyBasement(), null);
  assert.equal(st().company.money, before - BASEMENT.price);
  assert.ok(st().company.transactions.some((t) => t.category === 'underground' && t.amount === -BASEMENT.price));
  assert.equal(u().ledger[0].kind, 'kauf-keller');
  assert.ok(u().offers.length > 0 && u().targets.length > 0, 'Sortiment und Ziele beim Kauf erzeugt');
  assert.match(basementBlocked(st())!, /bereits/);
});

test('Wallet: Tausch mit Kurs und Gebühr, Protokoll und Firmenbuchung', () => {
  owned();
  const rate = rateFor(st().time.day);
  const money = st().company.money;
  assert.equal(deposit(1000), null);
  assert.equal(st().company.money, money - 1000);
  assert.ok(Math.abs(u().wallet - (1000 * (1 - FEES.deposit)) / rate) < 0.01);
  assert.equal(u().ledger[0].kind, 'einzahlung');
  assert.equal(u().ledger[0].eur, -1000);
  const w = u().wallet;
  assert.match(withdraw(w + 1)!, /Nicht genug/);
  assert.equal(withdraw(w), null);
  assert.equal(u().wallet, 0);
  assert.ok(st().company.transactions[0].amount > 0 && st().company.transactions[0].category === 'underground');
  // große Auszahlung erhöht den Ermittlungsdruck
  st().updateUnderground((x) => void (x.wallet = 500));
  const heat = u().risk.heat;
  withdraw(500);
  assert.ok(u().risk.heat > heat);
});

test('Marktplatz: Tagesangebote reproduzierbar, Bestellung → Paket → Lager', () => {
  owned(500);
  const a = generateOffers(5, u());
  const b = generateOffers(5, u());
  assert.deepEqual(a.map((o) => [o.item.name, o.price]), b.map((o) => [o.item.name, o.price]));
  assert.ok(a.every((o) => o.price > 0 && o.stock >= 1));
  // deterministisches Angebot einspielen (nicht gestohlen, kein Betrug)
  const offer: UgOffer = { id: 'test-offer', item: item({ componentId: 'ssd-1tb', name: 'SSD 1 TB' }), price: 12, stock: 3, seller: 'Test', rating: 5, shownCondition: 80, deliveryDays: 1, scam: false };
  st().updateUnderground((x) => void x.offers.push(offer));
  assert.match(placeOrder('test-offer', 4)!, /Nur noch 3/);
  assert.equal(placeOrder('test-offer', 2), null);
  assert.equal(u().wallet, 500 - 24);
  assert.equal(u().offers.find((o) => o.id === 'test-offer')!.stock, 1);
  assert.equal(u().ledger[0].kind, 'kauf');
  const order = u().orders[0];
  assert.equal(order.status, 'unterwegs');
  // Lieferung fällig machen
  st().updateUnderground((x) => void (x.orders[0].eta = 0));
  processUnderground();
  assert.equal(u().orders[0].status, 'zugestellt');
  assert.equal(u().parcels.length, 1);
  assert.equal(u().parcels[0].items.length, 2);
  // Auspacken (Lagerplatz prüfen)
  st().updateUnderground((x) => void x.stock.push(...Array.from({ length: capacity(x) - 1 }, () => item({}))));
  assert.match(unpackParcel(u().parcels[0].id)!, /zu wenig Platz/);
  st().updateUnderground((x) => void (x.stock = []));
  assert.equal(unpackParcel(u().parcels[0].id), null);
  assert.equal(u().stock.length, 2);
  assert.equal(u().parcels.length, 0);
});

test('Verkauf und Firmenlager: gestohlene Ware nur auf dem Marktplatz', () => {
  owned();
  const legit = item({ componentId: 'gpu-4060', name: 'GPU' });
  const hot = item({ componentId: 'gpu-4060', name: 'GPU heiß', stolen: true });
  addStock(legit, hot);
  assert.match(transferToFirm(hot.id)!, /Gestohlene/);
  assert.match(sellItem(hot.id, 'firm')!, /gestohlen/);
  const inv = st().inventory['gpu-4060'] ?? 0;
  assert.equal(transferToFirm(legit.id), null);
  assert.equal(st().inventory['gpu-4060'], inv + 1);
  const heat = u().risk.heat;
  assert.equal(sellItem(hot.id, 'market'), null);
  assert.ok(u().wallet > 0);
  assert.ok(u().risk.heat > heat, 'Verkauf heißer Ware erhöht den Druck');
  // aus dem Firmenlager zurückholen
  assert.equal(takeFromFirm('gpu-4060'), null);
  assert.equal(u().stock.at(-1)!.componentId, 'gpu-4060');
  // legaler Firmenverkauf bucht Umsatz
  const rev = st().stats.revenue ?? 0;
  assert.equal(sellItem(u().stock.at(-1)!.id, 'firm'), null);
  assert.ok((st().stats.revenue ?? 0) > rev);
});

test('Herkunft verschleiern: Voraussetzungen, Erfolg, Fehlschlag, Entdeckung beim Firmenverkauf', () => {
  owned(5000);
  const setTier = (tier: number) => st().updateNight((x) => void (x.business.tier = tier));
  const hot = item({ componentId: 'gpu-4060', name: 'GPU heiß', stolen: true });
  addStock(hot);
  assert.match(launderItem(hot.id).text, /untersuchen/i);
  examine(hot.id);
  setTier(1);
  assert.match(launderQuote(hot.id).blocked ?? '', /Aufbereitungslinie/);
  setTier(2);
  const q = launderQuote(hot.id);
  assert.equal(q.blocked, null);
  assert.ok(q.nxc >= 20 && q.chance > 0.4 && q.chance <= 0.95);

  // Erfolg: nicht mehr gestohlen, Kosten gebucht, mehr Druck, Firmenverkauf möglich
  const wallet = u().wallet;
  const heat = u().risk.heat;
  const ok = launderItem(hot.id, () => 0);
  assert.ok(ok.ok, ok.text);
  const done = u().stock.find((x) => x.id === hot.id)!;
  assert.equal(done.stolen, false);
  assert.equal(done.laundered, true);
  assert.equal(u().wallet, wallet - q.nxc);
  assert.ok(u().risk.heat > heat);
  assert.equal(u().ledger[0].kind, 'tarnung');
  assert.match(launderQuote(hot.id).blocked ?? '', /bereits/);
  assert.ok(launderDiscoveryChance(0) > 0 && launderDiscoveryChance(100) <= 0.5);
  const money = st().company.money;
  assert.equal(sellItem(hot.id, 'firm', () => 0.99), null, 'Verkauf ohne Entdeckung');
  assert.ok(st().company.money > money);

  // Fehlschlag: bleibt heiß, Zustand sinkt, Manipulationsspuren → kein zweiter Versuch
  const hot2 = item({ componentId: 'gpu-4060', name: 'GPU heiß 2', stolen: true, examined: true, condition: 80 });
  addStock(hot2);
  const bad = launderItem(hot2.id, () => 0.999);
  assert.equal(bad.ok, false);
  const failed = u().stock.find((x) => x.id === hot2.id)!;
  assert.equal(failed.stolen, true);
  assert.equal(failed.tampered, true);
  assert.equal(failed.condition, 70);
  assert.match(launderQuote(hot2.id).blocked ?? '', /Manipulationsspuren/);

  // Entdeckung beim Firmenverkauf: beschlagnahmt, kein Erlös, Strafe, Reputation sinkt
  const hot3 = item({ componentId: 'gpu-4060', name: 'GPU heiß 3', stolen: true, examined: true });
  addStock(hot3);
  assert.ok(launderItem(hot3.id, () => 0).ok);
  const rep = st().company.reputation;
  const before = st().company.money;
  assert.match(sellItem(hot3.id, 'firm', () => 0)!, /Aufgeflogen/);
  assert.ok(!u().stock.some((x) => x.id === hot3.id), 'Gerät beschlagnahmt');
  assert.ok(st().company.money < before, 'Strafe statt Erlös');
  assert.ok(st().company.reputation < rep);
});

test('Arbeitsbank: untersuchen, zerlegen, Kompatibilität beim Einbau', () => {
  owned();
  const pc = desktop();
  addStock(pc);
  const t0 = st().time.minute;
  assert.equal(examine(pc.id).ok, true);
  assert.ok(u().stock[0].examined);
  assert.ok(st().time.minute > t0, 'Arbeit kostet Spielzeit');
  assert.equal(removePart(pc.id, 'mainboard').ok, false, 'Mainboard erst nach CPU/RAM');
  assert.equal(removePart(pc.id, 'case').ok, false, 'Gehäuse zuletzt');
  const value = itemValue(u().stock[0]);
  assert.equal(removePart(pc.id, 'ssd').ok, true);
  assert.ok(itemValue(u().stock.find((x) => x.id === pc.id)!) < value, 'unvollständiger PC ist weniger wert');
  // AM5-CPU passt nicht auf LGA1700
  assert.match(fitProblem(u().stock.find((x) => x.id === pc.id)!, 'cpu', 'cpu-r5-7600')!, /Sockel/);
  assert.match(fitProblem(u().stock.find((x) => x.id === pc.id)!, 'ram', 'ram-ddr5-16')!, /Speichertyp/);
  const ssd = u().stock.find((x) => x.componentId === 'ssd-500')!;
  assert.equal(installPart(pc.id, 'ssd', ssd.id).ok, true);
  const amd = item({ componentId: 'cpu-r5-7600', name: 'R5' });
  addStock(amd);
  assert.equal(installPart(pc.id, 'cpu', amd.id).ok, false);
  // komplett zerlegen: 7 Bauteile, PC verschwindet
  st().updateUnderground((x) => void (x.stock = x.stock.filter((y) => y.id === pc.id)));
  assert.equal(disassemble(pc.id).ok, true);
  assert.equal(u().stock.length, 7);
  assert.ok(u().stock.every((x) => x.kind === 'component'));
});

test('Hacking: Codefeedback, Stufenplan, Sicherheitsgrenze und Auswertung', () => {
  assert.deepEqual(cipherFeedback([0, 1, 2, 3], [0, 1, 2, 3]), { exact: 4, near: 0 });
  assert.deepEqual(cipherFeedback([0, 1, 2, 3], [3, 2, 1, 0]), { exact: 0, near: 4 });
  assert.deepEqual(cipherFeedback([0, 0, 1, 1], [0, 1, 0, 2]), { exact: 1, near: 2 });
  owned();
  const targets = generateTargets(3, u());
  assert.equal(targets.length, 5);
  assert.ok(targets[0].security <= maxSecurity(u()), 'mindestens ein Ziel ist angreifbar');
  const t = { ...targets[0], security: 5, firewall: 5, encryption: 5 };
  st().updateUnderground((x) => void (x.targets = [t, { ...targets[1], id: 'easy', security: 1, status: 'offen' as const }]));
  assert.match(hackBlocked(u(), st().time.day, u().targets[0])!, /höchstens/);
  const plan = planHack(u().targets[1], u(), () => 0.3);
  assert.equal(plan.stages[0].kind, 'firewall');
  assert.equal(plan.stages.at(-1)!.kind, 'cipher');
  assert.ok(plan.traceRate > 0);
  const fw = plan.stages[0];
  if (fw.kind === 'firewall') assert.ok(fw.budget >= fw.nodes.reduce((a, x) => a + x.strength, 0) * 0.7, 'Barrieren sind mit dem Budget lösbar');
  const heat = u().risk.heat;
  const balance = u().targets[1].balance;
  const loot = resolveHack('easy', 'success', 20);
  assert.ok(loot > 0 && loot < balance);
  assert.equal(u().wallet, loot);
  assert.equal(u().targets[1].status, 'geleert');
  assert.ok(u().risk.heat > heat);
  assert.equal(u().ledger[0].kind, 'zugriff');
  assert.equal(resolveHack('easy', 'success', 20), 0, 'kein zweites Mal');
  // Entdeckung sperrt das Ziel und erhöht den Druck stärker
  st().updateUnderground((x) => void (x.targets[0] = { ...x.targets[0], id: 'det', security: 2, status: 'offen' }));
  const h2 = u().risk.heat;
  resolveHack('det', 'detected', 100);
  assert.equal(u().targets[0].status, 'gesperrt');
  assert.ok(u().risk.heat - h2 >= 12);
  // Ausbau erhöht Rechenleistung und Sicherheitsstufe
  const p = rigPower(u());
  assert.equal(buyUgUpgrade('rig'), null);
  assert.ok(rigPower(u()) > p);
  assert.equal(maxSecurity(u()), 3);
});

test('Risiko: Razzia beschlagnahmt heiße Ware, Strafe, Schließung, Reputation', () => {
  owned(100);
  addStock(item({ stolen: true, componentId: 'gpu-4070', name: 'heiß' }), item({ componentId: 'ssd-1tb', name: 'sauber' }));
  st().updateUnderground((x) => void (x.risk.heat = 80));
  const money = st().company.money;
  const rep = st().company.reputation;
  const r = performRaid(() => 0.5);
  assert.equal(r.seized, 1);
  assert.equal(u().stock.length, 1);
  assert.equal(u().stock[0].name, 'sauber');
  assert.ok(r.fine > 1500);
  assert.equal(st().company.money, money - r.fine);
  assert.ok(st().company.reputation < rep);
  assert.ok(u().wallet < 100);
  assert.equal(u().risk.raids, 1);
  assert.match(operateBlocked(st())!, /versiegelt/);
  assert.match(deposit(100)!, /versiegelt/);
  assert.ok(u().ledger.some((e) => e.kind === 'strafe') && u().ledger.some((e) => e.kind === 'beschlagnahme'));
  // Druck sinkt täglich
  st().updateUnderground((x) => void ((x.risk.heat = 20), (x.risk.closedUntil = 0)));
  dailyRisk(st().time.day + 1, false);
  assert.ok(u().risk.heat < 20);
  // anhaltend hoher Druck führt früher oder später zu Ermittlungen bzw. einer Razzia
  let hit = false;
  for (let d = 2; d < 60 && !hit; d++) {
    st().updateUnderground((x) => void (x.risk.heat = 90));
    dailyRisk(d, false);
    hit = !!u().risk.investigation || u().risk.raids > 1;
  }
  assert.ok(hit);
});

test('Wirtschaft: Keller-Kosten in Strom, Fixkosten und Monatsabschluss; Ausbau erhöht Kosten', () => {
  fresh();
  const power = dailyPower(st()).total;
  assert.deepEqual(undergroundMonthly(st()), []);
  buyBasement();
  assert.ok(dailyPower(st()).total > power);
  const base = undergroundMonthly(st())[0].amount;
  assert.ok(monthlyFixedRows(st()).some((r) => r.label.startsWith('Keller')));
  buyUgUpgrade('storage');
  assert.ok(undergroundMonthly(st())[0].amount > base);
  assert.equal(capacity(u()), STORAGE_CAPACITY[2]);
  closeMonth(30);
  assert.ok(st().company.transactions.some((t) => t.category === 'underground' && t.label.startsWith('Keller: Wartung')));
});

test('Speichern/Laden: Kellerzustand bleibt erhalten, alte Spielstände bekommen Standardwerte', () => {
  owned(42);
  addStock(desktop());
  const snap = st().snapshot();
  st().newGame();
  assert.equal(u().owned, false);
  st().hydrate(snap);
  assert.equal(u().owned, true);
  assert.equal(u().wallet, 42);
  assert.equal(u().stock.length, 1);
  // Spielstand vor Phase 14
  const old = structuredClone(snap) as Partial<PersistedState>;
  delete old.underground;
  st().hydrate(old as PersistedState);
  assert.equal(u().owned, false);
  assert.equal(u().upgrades.rig, 1);
  assert.equal(u().lastDay, st().time.day);
});
