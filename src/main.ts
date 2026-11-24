import './ui/styles.css';
import './ui/inventory/inventory.css';
import { Game } from './core/Game';

function showFatal(message: string): void {
  const el = document.createElement('div');
  el.style.cssText =
    'position:fixed;inset:0;display:grid;place-items:center;background:#0b0f14;color:#e6edf5;font:15px "Segoe UI",sans-serif;padding:24px;text-align:center;z-index:999';
  el.innerHTML = `<div><h2 style="font-weight:600">Das Spiel konnte nicht gestartet werden</h2><p style="color:#8a97a8;max-width:520px">${message}</p></div>`;
  document.body.append(el);
}

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

const root = document.getElementById('app');
if (!root) {
  showFatal('Element #app fehlt in index.html.');
} else if (!webglAvailable()) {
  showFatal('Dein Browser unterstützt kein WebGL. Bitte verwende einen aktuellen Browser (Chrome, Edge, Firefox) mit aktivierter Hardwarebeschleunigung.');
} else {
  try {
    const game = new Game(root);
    game.start().catch((err: unknown) => {
      console.error(err);
      showFatal(err instanceof Error ? err.message : String(err));
    });
  } catch (err) {
    console.error(err);
    showFatal(err instanceof Error ? err.message : String(err));
  }
}
