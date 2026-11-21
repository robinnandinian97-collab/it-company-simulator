import { EventBus } from './EventBus';
import type { InfoPanelData } from '@/types/ui';

export type NotifyKind = 'info' | 'success' | 'warning' | 'error';

export type SoundName =
  | 'click'
  | 'pickup'
  | 'place'
  | 'drop'
  | 'door'
  | 'drawer'
  | 'beepOk'
  | 'beepDeny'
  | 'print'
  | 'coffee'
  | 'notify'
  | 'success'
  | 'doorbell'
  | 'startup'
  | 'step'
  | 'store'
  | 'alarm'
  | 'cash'
  | 'typing'
  | 'error'
  | 'levelup';

export type GameEvents = {
  notify: { text: string; title?: string; kind?: NotifyKind };
  sound: { name: SoundName; volume?: number };
  'ui:open-computer': { computerId: string };
  'ui:open-info': InfoPanelData;
  'ui:open-pcbuild': Record<string, never>;
  'ui:open-netlab': Record<string, never>;
  'ui:open-server': { mode?: 'exercise' | 'own' | 'project' };
  'room:changed': { roomId: string; name: string };
  /** Geheimer Keller: Oberfläche öffnen (optional mit Bereich) */
  'ui:open-underground': { tab?: string };
  /** Außendienst (Hybrid-Spiel, Phase 8): Gerätediagnose bzw. Abschlussbericht eines vor Ort gestarteten Auftrags */
  'ui:open-onsite': { ticketId: string; what: 'device' | 'report' };
  /** Spieler versetzen (Kellertreppe) */
  'player:teleport': { x: number; z: number; yaw: number };
};

/** Globaler Bus für spielweite Ereignisse. */
export const bus = new EventBus<GameEvents>();

export const sound = (name: SoundName, volume?: number): void => bus.emit('sound', { name, volume });

export const notify =(text: string, kind: NotifyKind = 'info', title?: string): void =>
  bus.emit('notify', { text, kind, title });
