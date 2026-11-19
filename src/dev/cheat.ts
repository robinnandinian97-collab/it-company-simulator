import { gameStore } from '@/state/gameStore';
import { notify } from '@/core/events';
import { UPGRADES } from '@/data/economy';
import { EXPANSIONS, type ExpansionId } from '@/data/expansion';
import { HARDWARE } from '@/data/hardware';
import { TOOLS } from '@/data/fleet';
import { UG_UPGRADES } from '@/data/underground';
import type { UgUpgradeId } from '@/types/domain';
import { buyFurniture, installFurniture, leaseRoom } from '@/systems/company/expansion';
import { buyVehicle, loadItem } from '@/systems/field/fieldservice';
import { buyBasement } from '@/systems/underground/underground';

/**
 * Nur Entwicklungsmodus: Cheats zum Testen später freigeschalteter Inhalte (über die URL).
 *  ?cheat      → Stufe 10 und 9.999.999 €
 *  ?cheat=max  → zusätzlich alles auf Maximum: Reputation 100, alle Ausbauten, alle Räume angemietet und voll
 *                eingerichtet, zwei Fahrzeuge mit Werkzeug, volles Lager, Keller gekauft und voll ausgebaut.
 * Es werden die normalen Spielfunktionen verwendet (Anmieten, Aufstellen, Fahrzeugkauf …), damit der Spielstand
 * genau so aussieht, als wäre alles im Spiel erworben worden. Mit F5 speichern.
 */
const MONEY = 9_999_999;

export function applyCheat(mode: 'basic' | 'max'): void {
  const s = gameStore.getState();
  const max = mode === 'max';
  gameStore.setState((x) => ({
    company: { ...x.company, level: Math.max(max ? 12 : 10, x.company.level), money: Math.max(x.company.money, 99_999_999), reputation: max ? 100 : x.company.reputation },
  }));
  if (max && !s.progress.flags.includes('cheat-max')) {
    // Firmenausbauten
    for (const u of UPGRADES) if (!gameStore.getState().upgrades.includes(u.id)) gameStore.getState().buyUpgrade(u.id);
    // Anbau, alle Räume und alle Stellplätze eingerichtet
    const order: ExpansionId[] = ['annex', ...EXPANSIONS.map((e) => e.id).filter((id) => id !== 'annex')];
    for (const id of order) leaseRoom(id);
    for (const def of EXPANSIONS) {
      if (!def.slots || !def.slotType) continue;
      def.slots.forEach((_, i) => {
        const slot = `${def.id}:${i}`;
        if (gameStore.getState().expansion.furniture.some((f) => f.slot === slot)) return;
        if (buyFurniture(def.slotType!)) return;
        const f = gameStore.getState().expansion.furniture.at(-1)!;
        installFurniture(f.id, slot);
      });
    }
    // Lager: von jedem Großhandelsartikel 5 Stück
    for (const hw of Object.values(HARDWARE)) if (hw.shop) gameStore.getState().addInventory(hw.id, Math.max(0, 5 - (gameStore.getState().inventory[hw.id] ?? 0)));
    // Fuhrpark: zwei Fahrzeuge mit allen Werkzeugen
    for (const type of ['it-transporter', 'transporter'] as const) if (gameStore.getState().fleet.vehicles.length < 2) buyVehicle(type);
    for (const v of gameStore.getState().fleet.vehicles) for (const tool of TOOLS) if (!(v.inventory[tool] ?? 0)) {
      gameStore.getState().addInventory(tool, 1);
      loadItem(v.id, tool);
    }
    // Keller: gekauft und voll ausgebaut
    if (!gameStore.getState().underground.owned) buyBasement();
    gameStore.getState().updateUnderground((u) => {
      for (const [id, def] of Object.entries(UG_UPGRADES) as [UgUpgradeId, (typeof UG_UPGRADES)[UgUpgradeId]][]) u.upgrades[id] = def.start + def.prices.length;
      u.wallet = Math.max(u.wallet, 10000);
    });
    gameStore.getState().setFlag('cheat-max');
  }
  // Kapital zum Schluss auf den Zielwert (Käufe oben laufen über die normale Buchhaltung)
  gameStore.setState((x) => ({ company: { ...x.company, money: MONEY } }));
  notify(max ? 'Alles auf Maximum: Stufe 12, Reputation 100, 9.999.999 €, alle Ausbauten, Räume, Fahrzeuge und der voll ausgebaute Keller. Mit F5 speichern.' : 'Stufe 10 und 9.999.999 € gesetzt. Mit F5 speichern.', 'success', 'Cheat-Modus');
}
