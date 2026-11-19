import { gameStore } from '@/state/gameStore';

/**
 * Spieluhr des Kerns – wie im Browser-Spiel 1 Spielminute je Sekunde (× Zeitraffer aus den Einstellungen).
 * Sie läuft nur, solange `isRunning()` wahr ist (ein Client meldet „es wird gespielt“). Menüs der Oberfläche halten
 * die Uhr wie bisher nicht an. Zusätzlich zählt sie die Spielzeit und löst das Autosave aus.
 */
export interface ClockInfo {
  day: number;
  minute: number;
  running: boolean;
  timeScale: number;
}

export function startClock(opts: { isRunning: () => boolean; autosaveSeconds: number; onAutosave: () => void; tickMs?: number }): () => void {
  const tick = opts.tickMs ?? 100;
  let minuteAcc = 0;
  let playAcc = 0;
  let autosaveAcc = 0;
  const timer = setInterval(() => {
    const dt = tick / 1000;
    if (opts.isRunning()) {
      minuteAcc += dt * (gameStore.getState().settings.timeScale ?? 1);
      if (minuteAcc >= 1) {
        const whole = Math.floor(minuteAcc);
        minuteAcc -= whole;
        gameStore.getState().advanceMinutes(whole);
      }
      playAcc += dt;
      if (playAcc >= 1) {
        playAcc -= 1;
        gameStore.getState().addPlayTime(1);
      }
    }
    autosaveAcc += dt;
    if (autosaveAcc >= opts.autosaveSeconds) {
      autosaveAcc = 0;
      opts.onAutosave();
    }
  }, tick);
  return () => clearInterval(timer);
}

export function clockInfo(running: boolean): ClockInfo {
  const s = gameStore.getState();
  return { day: s.time.day, minute: s.time.minute, running, timeScale: s.settings.timeScale ?? 1 };
}
