import { bus } from '@/core/events';
import { gameStore } from '@/state/gameStore';
import { HARDWARE } from '@/data/hardware';
import { formatMoney } from '@/core/format';
import type { InfoPanelData } from '@/types/ui';

/** Hilfsfunktionen für Interaktionen in den Raum-Buildern. */

export const openInfo = (data: InfoPanelData): void => bus.emit('ui:open-info', data);

/** Info-Panel für eine Hardware-Komponente aus dem Katalog öffnen. */
export function inspectHardware(id: string, learn?: InfoPanelData['learn'], extra?: Partial<InfoPanelData>): void {
  const hw = HARDWARE[id];
  if (!hw) {
    console.warn(`[Interact] Unbekannte Hardware-ID: ${id}`);
    return;
  }
  gameStore.getState().trackInspect(`hw:${id}`);
  openInfo({
    title: hw.name,
    subtitle: `${hw.manufacturer} · Listenpreis ${formatMoney(hw.price)}`,
    tag: 'Hardware',
    sections: [
      { heading: 'Technische Daten', rows: Object.entries(hw.specs).map(([label, value]) => ({ label, value })) },
      ...(hw.watts > 0 ? [{ heading: 'Energie', rows: [{ label: 'Leistungsaufnahme (typ.)', value: `${hw.watts} W` }] }] : []),
      ...(extra?.sections ?? []),
    ],
    learn,
    actions: extra?.actions,
  });
}
