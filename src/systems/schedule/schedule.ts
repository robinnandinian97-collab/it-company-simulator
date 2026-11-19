import { gameStore } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { createTicket } from '@/systems/tickets/tickets';

/**
 * Zeitgesteuerte Ereignisse im Spielverlauf. Jedes Ereignis wird genau einmal
 * ausgelöst (über ein Flag im Spielstand) – auch wenn der Zeitpunkt beim Laden
 * eines Spielstands bereits überschritten ist.
 */
interface ScheduledEvent {
  flag: string;
  day: number;
  minute: number;
  run(): void;
}

const EVENTS: ScheduledEvent[] = [
  {
    flag: 'delivery-arrived',
    day: 1,
    minute: 9 * 60 + 30,
    run: () => {
      sound('doorbell');
      notify('Büro-Express hat ein Paket für die Werkstatt am Empfang abgestellt.', 'info', 'Lieferung eingetroffen');
    },
  },
  {
    flag: 'ticket-bakery',
    day: 1,
    minute: 10 * 60 + 30,
    run: () => {
      createTicket('repair-ram', 'baeckerei-schmitz');
    },
  },
  {
    flag: 'ticket-kanzlei',
    day: 1,
    minute: 13 * 60,
    run: () => {
      createTicket('dns-wrong', 'kanzlei-becker');
    },
  },
];

let running = false;

export function checkSchedule(): void {
  // Wiedereintritt verhindern: setFlag/run lösen selbst Store-Änderungen aus
  if (running) return;
  const s0 = gameStore.getState();
  if (s0.mode === 'boot' || s0.mode === 'menu') return;
  running = true;
  try {
    for (const e of EVENTS) {
      const s = gameStore.getState(); // immer den aktuellen Zustand prüfen
      if (s.progress.flags.includes(e.flag)) continue;
      const due = s.time.day > e.day || (s.time.day === e.day && s.time.minute >= e.minute);
      if (!due) continue;
      s.setFlag(e.flag);
      e.run();
    }
  } finally {
    running = false;
  }
}
