import { gameStore } from '@/state/gameStore';
import { clear, h, keepScroll } from '../dom';
import { itemIcon } from '../inventory/itemIcons';
import { INV_ITEMS, RARITY_COLOR } from '@/data/inventoryItems';
import { rateFor } from '@/systems/underground/model';
import { analysisSeconds, analyzeCarrier, CARRIERS, claimCarrierWallet, contentOf, takeCarrierHint } from '@/systems/residential/dataCarrier';
import type { OsApp } from './apps';

/**
 * NexOS-App „Datenträger-Analyse“ (Erweiterung W7): gefundene USB-Sticks, Festplatten, Speicherkarten, Smartphones,
 * Tablets, Laptops und PCs aus dem Inventar anschließen und untersuchen. Rein fiktiv.
 */

const RESULT_COLOR: Record<string, string> = { wallet: '#ffb53b', hinweis: '#66d0ff', fotos: '#9aa6b5', dokumente: '#9aa6b5', privat: '#9aa6b5', uninteressant: '#6f7d90', leer: '#6f7d90', defekt: '#ff8a80' };
/** laufende Analysen: uid → Start (ms) */
const running = new Map<string, number>();

export const dataApp: OsApp = {
  id: 'datenanalyse',
  title: 'Datenträger-Analyse',
  icon: 'server',
  width: 820,
  height: 520,
  badge: () => gameStore.getState().playerInv.items.filter((e) => CARRIERS.includes(e.def) && !e.data?.analyzed).length,
  render(root) {
    let selected: string | null = null;
    let msg: { ok: boolean; text: string } | null = null;
    const box = h('div', { style: 'display:grid;grid-template-columns:260px 1fr;height:100%;overflow:hidden' });
    root.append(box);
    const draw = () =>
      keepScroll(box, () => {
        clear(box);
        const s = gameStore.getState();
        const list = s.playerInv.items.filter((e) => CARRIERS.includes(e.def));
        if (selected && !list.some((e) => e.uid === selected)) selected = null;
        selected ??= list[0]?.uid ?? null;
        // ---------------------------------------------------------------- Liste
        const side = h(
          'div',
          { style: 'border-right:1px solid var(--border);overflow:auto;padding:10px;display:flex;flex-direction:column;gap:6px' },
          h('div', { style: 'font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--accent-2)' }, 'Angeschlossene Datenträger'),
          ...list.map((e) => {
            const def = INV_ITEMS[e.def];
            const state = running.has(e.uid) ? 'wird analysiert …' : e.data?.analyzed ? contentOf(e.uid)?.title ?? 'analysiert' : 'nicht untersucht';
            return h(
              'button',
              {
                style: `display:flex;align-items:center;gap:10px;text-align:left;padding:7px 8px;border-radius:8px;border:1px solid ${selected === e.uid ? 'var(--accent)' : 'var(--border)'};background:${selected === e.uid ? 'var(--accent-soft)' : 'var(--panel-2)'};color:var(--text);cursor:pointer;font:inherit`,
                onclick: () => {
                  selected = e.uid;
                  msg = null;
                  draw();
                },
              },
              itemIcon(def.icon, 34),
              h('div', { style: 'min-width:0' }, h('div', { style: 'font-weight:600;font-size:13px' }, def.name, e.stolen ? h('span', { style: 'margin-left:6px;font-size:10px;color:#ff8a80' }, '● Fund') : null), h('div', { style: `font-size:11px;color:${e.data?.analyzed ? RESULT_COLOR[String(e.data.res)] ?? 'var(--muted)' : 'var(--muted)'}` }, state)),
            );
          }),
          list.length ? null : h('p', { style: 'color:var(--muted);font-size:13px;line-height:1.5' }, 'Keine Datenträger im Inventar. USB-Sticks, Festplatten, Speicherkarten, Smartphones, Tablets, Laptops und PCs findest du z. B. bei Einbrüchen in der Wohnsiedlung.'),
        );
        // ---------------------------------------------------------------- Details
        const main = h('div', { style: 'overflow:auto;padding:16px 18px;display:flex;flex-direction:column;gap:12px' });
        const e = list.find((x) => x.uid === selected);
        if (!e) main.append(h('p', { style: 'color:var(--muted)' }, 'Wähle links einen Datenträger.'));
        else {
          const def = INV_ITEMS[e.def];
          main.append(
            h('div', { style: 'display:flex;gap:14px;align-items:center' }, h('div', { style: `width:84px;height:84px;border-radius:12px;display:grid;place-items:center;border:1px solid ${RARITY_COLOR[def.rarity]}55;background:#0d131b` }, itemIcon(def.icon, 70)), h('div', {}, h('h3', { style: 'margin:0' }, def.name), h('div', { style: 'color:var(--muted);font-size:12px;margin-top:3px' }, `${e.cond !== undefined ? `Zustand ${e.cond} % · ` : ''}${e.stolen ? 'aus einem Einbruch' : 'eigener Datenträger'}`))),
          );
          if (msg) main.append(h('div', { style: `padding:8px 10px;border-radius:8px;font-size:13px;background:${msg.ok ? 'rgba(48,209,88,.1)' : 'rgba(255,90,82,.12)'}` }, msg.text));
          const start = running.get(e.uid);
          if (!e.data?.analyzed) {
            const secs = analysisSeconds(e.def);
            if (start !== undefined) {
              const p = Math.min(1, (performance.now() - start) / (secs * 1000));
              main.append(
                h('div', { style: 'font-size:13px' }, 'Analyse läuft – Dateisystem einlesen, Dateien prüfen …'),
                h('div', { style: 'height:8px;border-radius:4px;background:var(--panel-3);overflow:hidden' }, h('div', { style: `height:100%;width:${(p * 100).toFixed(0)}%;background:linear-gradient(90deg,var(--accent),#66d0ff)` })),
              );
            } else
              main.append(
                h('p', { style: 'color:var(--muted);font-size:13px;margin:0' }, `Was darauf ist, zeigt erst die Analyse (≈ ${secs} s).`),
                h('div', {}, h('button', { class: 'btn primary', onclick: () => {
                  running.set(e.uid, performance.now());
                  const uid = e.uid;
                  setTimeout(() => {
                    running.delete(uid);
                    const r = analyzeCarrier(uid);
                    msg = r.ok ? null : { ok: false, text: r.text };
                    draw();
                  }, secs * 1000);
                  draw();
                } }, 'Analysieren')),
              );
          } else {
            const c = contentOf(e.uid)!;
            const rate = rateFor(s.time.day);
            main.append(
              h('div', { style: `padding:12px 14px;border-radius:10px;border:1px solid ${RESULT_COLOR[c.result]}66;background:var(--panel-2)` }, h('div', { style: `font-weight:700;color:${RESULT_COLOR[c.result]}` }, c.title), h('div', { style: 'margin-top:4px;font-size:13px;line-height:1.5' }, c.text)),
            );
            if (c.files.length) main.append(h('div', { style: 'font-family:var(--mono);font-size:12px;background:#0b1016;border-radius:8px;padding:10px 12px;line-height:1.7;color:#a9b5c4' }, ...c.files.map((f) => h('div', {}, `📄 ${f}`))));
            if (c.result === 'wallet') {
              const claimed = !!e.data.claimed;
              main.append(
                h('div', { style: 'display:flex;align-items:center;gap:12px;flex-wrap:wrap' },
                  h('div', { style: 'font-family:var(--mono);font-size:18px;color:#ffd27a' }, `${c.nxc.toLocaleString('de-DE')} NXC`),
                  h('div', { style: 'color:var(--muted);font-size:12px' }, `≈ ${(c.nxc * rate).toLocaleString('de-DE', { maximumFractionDigits: 0 })} € zum Tageskurs`),
                  h('button', { class: 'btn primary', disabled: claimed, onclick: () => {
                    const err = claimCarrierWallet(e.uid);
                    msg = err ? { ok: false, text: err } : { ok: true, text: 'Guthaben übertragen. Der Datenträger ist jetzt leer – verkaufen kannst du ihn weiterhin.' };
                    draw();
                  } }, claimed ? 'Bereits übertragen' : 'Ins eigene Wallet übertragen'),
                ),
              );
            }
            if (c.result === 'hinweis' && c.hintUnit) {
              const noted = s.homes.keys[c.hintUnit] !== undefined;
              main.append(h('div', {}, h('button', { class: 'btn primary', disabled: noted, onclick: () => {
                const err = takeCarrierHint(e.uid);
                msg = err ? { ok: false, text: err } : { ok: true, text: 'Ins Notizbuch übernommen. An der Haustür dieser Wohnung kannst du nachts mit dem Ersatzschlüssel öffnen.' };
                draw();
              } }, noted ? 'Bereits notiert' : 'Hinweis ins Notizbuch übernehmen')));
            }
          }
          main.append(h('p', { style: 'color:var(--dim);font-size:11px;margin-top:auto' }, 'Rein fiktive Spielmechanik: keine echten Daten, Wallets oder Verfahren. Verkaufen kannst du den Datenträger im Inventar (Hehler).'));
        }
        box.append(side, main);
      });
    draw();
    const timer = window.setInterval(() => running.size && draw(), 250);
    const unsub = gameStore.subscribe((s, p) => {
      if (s.playerInv !== p.playerInv || s.homes !== p.homes) draw();
    });
    return () => {
      window.clearInterval(timer);
      unsub();
    };
  },
};
