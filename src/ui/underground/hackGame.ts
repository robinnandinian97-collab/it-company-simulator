import { clear, h } from '../dom';
import { sound } from '@/core/events';
import type { UgTarget } from '@/types/domain';
import {
  cipherFeedback,
  resolveHack,
  sequenceStage,
  type CipherStage,
  type FirewallStage,
  type HackOutcome,
  type HackPlan,
  type SequenceStage,
  type TimingStage,
} from '@/systems/underground/hacking';

/**
 * Oberfläche des fiktiven Zugriffsprogramms: spielt die Stufen eines HackPlan nacheinander ab.
 * Die Spur (trace) steigt mit der Zeit und bei Fehlern; bei 100 % gilt der Zugriff als entdeckt.
 * Rückgabe: Aufräumfunktion (bricht einen laufenden Zugriff ab).
 */
const STAGE_NAME: Record<string, string> = { firewall: 'Sicherheitsbarrieren', sequence: 'Mustererkennung', cipher: 'Verschlüsselung', timing: 'Zeitfenster' };

export function mountHackGame(root: HTMLElement, target: UgTarget, plan: HackPlan, opts: { hints: boolean }, onDone: () => void): () => void {
  let trace = plan.traceStart;
  let idx = 0;
  let running = true;
  let result: { outcome: HackOutcome; loot: number } | null = null;
  const stages = plan.stages;

  const traceBar = h('i', {});
  const traceText = h('span', {}, '');
  const stageList = h('div', { class: 'hk-stages' });
  const panel = h('div', { class: 'hk-panel' });
  const abortBtn = h('button', { class: 'ug-btn danger', onclick: () => finish('aborted') }, 'Verbindung trennen');
  root.append(
    h(
      'div',
      { class: 'hk' },
      h(
        'div',
        { class: 'hk-top' },
        h('div', { class: 'ug-name' }, h('b', {}, target.label), h('small', { class: 'ug-mono' }, `${target.address} · Sicherheitsstufe ${target.security}`)),
        h('div', { class: 'hk-trace' }, h('div', { class: 't' }, h('span', {}, 'SPUR'), traceText), h('div', { class: 'bar' }, traceBar)),
        abortBtn,
      ),
      stageList,
      panel,
      h('div', { class: 'ug-muted' }, 'Fiktives Puzzlespiel: Alle Barrieren, Codes und Wallets existieren nur im Spiel.'),
    ),
  );

  const addTrace = (v: number) => {
    trace = Math.min(100, trace + v);
    updateTrace();
    if (trace >= 100) finish('detected');
  };
  const updateTrace = () => {
    traceBar.style.width = `${trace}%`;
    traceBar.style.backgroundPosition = `${-trace * 3}px 0`;
    traceText.textContent = `${Math.floor(trace)} %${trace > 75 ? ' · KRITISCH' : ''}`;
  };
  const tick = window.setInterval(() => {
    if (!running) return;
    addTrace(plan.traceRate * 0.1);
  }, 100);

  function renderStages(): void {
    clear(stageList);
    stages.forEach((s, i) => stageList.append(h('span', { class: i < idx ? 'done' : i === idx && running ? 'cur' : '' }, `${i + 1}. ${STAGE_NAME[s.kind]}`)));
  }

  function next(): void {
    sound('beepOk');
    idx++;
    if (idx >= stages.length) finish('success');
    else render();
  }

  function finish(outcome: HackOutcome): void {
    if (!running) return;
    running = false;
    window.clearInterval(tick);
    stopTiming();
    const loot = resolveHack(target.id, outcome, trace);
    result = { outcome, loot };
    abortBtn.setAttribute('disabled', '');
    render();
  }

  // ---------------------------------------------------------------- Stufen
  let raf = 0;
  let keyHandler: ((e: KeyboardEvent) => void) | null = null;
  function stopTiming(): void {
    cancelAnimationFrame(raf);
    if (keyHandler) document.removeEventListener('keydown', keyHandler, true);
    keyHandler = null;
  }

  function render(): void {
    renderStages();
    updateTrace();
    stopTiming();
    clear(panel);
    if (result) {
      const ok = result.outcome === 'success';
      panel.append(
        h(
          'div',
          { class: 'hk-result' },
          h('b', {}, ok ? `Übertragen: ${result.loot.toLocaleString('de-DE')} NXC` : result.outcome === 'detected' ? 'Zugriff entdeckt' : 'Verbindung getrennt'),
          h('p', { class: 'ug-muted' }, ok ? 'Das Guthaben liegt in deinem Wallet. Der Ermittlungsdruck ist gestiegen.' : result.outcome === 'detected' ? 'Das Ziel ist gesperrt und der Alarmstatus deutlich erhöht.' : 'Rechtzeitig abgebrochen – das Ziel ist jetzt wachsamer.'),
          h('button', { class: 'ug-btn primary', onclick: () => onDone() }, 'Zurück zur Zielliste'),
        ),
      );
      return;
    }
    const st = stages[idx];
    if (st.kind === 'firewall') renderFirewall(st);
    else if (st.kind === 'sequence') renderSequence(st);
    else if (st.kind === 'cipher') renderCipher(st);
    else renderTiming(st);
  }

  function renderFirewall(st: FirewallStage): void {
    const open = st.nodes.filter((n) => !n.broken);
    const minCost = open.length ? Math.min(...open.map((n) => Math.ceil(n.strength / 2))) : 0;
    if (open.length && st.budget < minCost) {
      panel.append(h('p', {}, 'Keine Rechenzyklen mehr – die Barrieren melden den Zugriff.'));
      window.setTimeout(() => finish('detected'), 600);
      return;
    }
    const act = (fn: () => void) => () => {
      fn();
      if (!st.nodes.some((n) => !n.broken)) next();
      else render();
    };
    panel.append(
      h('h3', {}, 'Sicherheitsbarrieren überwinden'),
      h('p', { class: 'ug-muted' }, `Teile die Rechenzyklen klug ein: Durchbrechen kostet die volle Stärke und hinterlässt Spuren, Umgehen kostet die Hälfte, gelingt aber nur zu ${Math.round(st.bypassChance * 100)} %.`),
      h('div', { class: 'ug-row' }, h('span', { class: 'ug-tag' }, `Rechenzyklen: ${st.budget}`), h('button', { class: 'ug-btn', disabled: st.budget < 2 || trace < 8, onclick: act(() => { st.budget -= 2; trace = Math.max(0, trace - 8); }) }, 'Spur verwischen (−2 Zyklen, −8 %)')),
      h(
        'div',
        { class: 'hk-nodes' },
        ...st.nodes.map((n) =>
          h(
            'div',
            { class: `hk-node ${n.broken ? 'broken' : ''}` },
            h('b', {}, n.label),
            h('span', { class: 's' }, n.broken ? 'überwunden' : `Stärke ${n.strength}`),
            n.broken
              ? null
              : h(
                  'div',
                  { class: 'ug-row' },
                  h('button', { class: 'ug-btn', disabled: st.budget < n.strength, onclick: act(() => { st.budget -= n.strength; n.broken = true; addTrace(plan.penalty.brute * n.strength); }) }, `Durchbrechen (−${n.strength})`),
                  h(
                    'button',
                    { class: 'ug-btn', disabled: st.budget < Math.ceil(n.strength / 2), onclick: act(() => {
                      st.budget -= Math.ceil(n.strength / 2);
                      if (Math.random() < st.bypassChance) n.broken = true;
                      else {
                        sound('beepDeny');
                        addTrace(plan.penalty.bypassFail);
                      }
                    }) },
                    `Umgehen (−${Math.ceil(n.strength / 2)})`,
                  ),
                ),
          ),
        ),
      ),
    );
  }

  function renderSequence(st: SequenceStage): void {
    const hex = (n: number) => `0x${n.toString(16).toUpperCase()}`;
    panel.append(
      h('h3', {}, 'Muster im Datenstrom erkennen'),
      h('p', { class: 'ug-muted' }, 'Welcher Wert folgt? (hexadezimal) Ein falscher Wert erhöht die Spur und erzeugt ein neues Muster.'),
      h('div', { class: 'hk-seq' }, ...st.shown.map((n) => h('span', {}, hex(n))), h('span', { class: 'q' }, '?')),
      opts.hints && st.hint ? h('p', { class: 'ug-muted' }, `Analyse-Hinweis: ${st.hint}`) : '',
      h(
        'div',
        { class: 'hk-opts' },
        ...st.options.map((o) =>
          h('button', { onclick: () => {
            if (o === st.answer) return next();
            sound('beepDeny');
            addTrace(plan.penalty.wrong);
            if (!running) return;
            stages[idx] = sequenceStage(target.security, Math.random, opts.hints);
            render();
          } }, hex(o)),
        ),
      ),
    );
  }

  function renderCipher(st: CipherStage): void {
    const current: (number | null)[] = Array(st.length).fill(null);
    const slots = h('div', { class: 'hk-code' });
    const check = h('button', { class: 'ug-btn primary', disabled: true }, 'Code prüfen');
    const drawSlots = () => {
      clear(slots);
      current.forEach((v, i) =>
        slots.append(h('button', { class: v === null ? 'empty' : '', title: 'Feld leeren', onclick: () => { current[i] = null; drawSlots(); } }, v === null ? '·' : st.symbols[v])),
      );
      if (current.every((v) => v !== null)) check.removeAttribute('disabled');
      else check.setAttribute('disabled', '');
    };
    check.addEventListener('click', () => {
      const guess = current as number[];
      const fb = cipherFeedback(st.code, guess);
      st.guesses.push({ guess: [...guess], ...fb });
      if (fb.exact === st.length) return next();
      st.attempts -= 1;
      sound('beepDeny');
      addTrace(3);
      if (!running) return;
      if (st.attempts <= 0) return finish('detected');
      render();
    });
    drawSlots();
    panel.append(
      h('h3', {}, 'Verschlüsselung knacken'),
      h('p', { class: 'ug-muted' }, `Finde den Code aus ${st.length} Symbolen (Wiederholungen möglich). ● = richtiges Symbol an richtiger Stelle, ○ = richtiges Symbol an falscher Stelle. Verbleibende Versuche: ${st.attempts}.`),
      opts.hints ? h('p', { class: 'ug-muted' }, `Analyse-Hinweis: Das erste Symbol ist ${st.symbols[st.code[0]]}.`) : '',
      slots,
      h('div', { class: 'hk-palette' }, ...st.symbols.map((sym, i) => h('button', { onclick: () => { const free = current.indexOf(null); if (free >= 0) { current[free] = i; drawSlots(); } } }, sym))),
      h('div', { class: 'ug-row', style: 'margin-top:12px' }, check),
      h('div', { class: 'hk-guesses' }, ...st.guesses.map((g) => h('div', {}, g.guess.map((x) => st.symbols[x]).join(' '), h('span', {}, `${'●'.repeat(g.exact)}${'○'.repeat(g.near)}${!g.exact && !g.near ? '—' : ''}`)))),
    );
  }

  function renderTiming(st: TimingStage): void {
    const track = h('div', { class: 'hk-timing' });
    const win = h('div', { class: 'win' });
    const cur = h('div', { class: 'cur' });
    track.append(win, cur);
    let winPos = 0.15 + Math.random() * (0.7 - st.window);
    const place = () => {
      win.style.left = `${winPos * 100}%`;
      win.style.width = `${st.window * 100}%`;
    };
    place();
    const info = h('p', { class: 'ug-muted' }, '');
    const setInfo = () => (info.textContent = `Treffer ${st.done} / ${st.hits}. Drücke im grünen Fenster (Leertaste oder Knopf). Daneben erhöht die Spur.`);
    setInfo();
    const t0 = performance.now();
    let pos = 0;
    const loop = (now: number) => {
      const cyc = ((now - t0) / 1000) * st.speed;
      const ph = cyc % 2;
      pos = ph < 1 ? ph : 2 - ph;
      cur.style.left = `calc(${pos * 100}% - 2px)`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const hit = () => {
      if (!running) return;
      if (pos >= winPos && pos <= winPos + st.window) {
        st.done++;
        sound('beepOk');
        if (st.done >= st.hits) return next();
        winPos = 0.05 + Math.random() * (0.9 - st.window);
        place();
        setInfo();
      } else {
        sound('beepDeny');
        addTrace(plan.penalty.miss);
      }
    };
    keyHandler = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        hit();
      }
    };
    document.addEventListener('keydown', keyHandler, true);
    panel.append(h('h3', {}, 'Zeitfenster abpassen'), info, track, h('button', { class: 'ug-btn primary', onclick: hit }, 'Jetzt übertragen'));
  }

  render();
  return () => {
    // Fenster geschlossen, während der Zugriff lief: wie ein Abbruch behandeln
    if (running) finish('aborted');
    window.clearInterval(tick);
    stopTiming();
  };
}
