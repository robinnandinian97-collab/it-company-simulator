import type { GameState } from '@/state/gameStore';
import { formatClock, formatMoney } from '@/core/format';
import { h } from '../dom';
import type { UgItem } from '@/types/domain';
import type { LootItem } from '@/types/night';
import { BUSINESS_TIERS, LOOT } from '@/data/night';
import { rateFor } from '@/systems/underground/model';
import { expandBlocked, expandBusiness, storeStash } from '@/systems/night/business';
import { abandonMission, acceptBlocked, acceptMission, difficultyLabel, objectiveText } from '@/systems/night/missions';
import { accountsWatched, coverFactor, riskFactor, starText, wantedSummary } from '@/systems/night/wanted';
import { DOOR_LABEL, WINDOW_LABEL, buildingLootValue } from '@/systems/night/buildings';
import { SECURITY_LABEL } from '@/systems/night/security';
import { lootValue } from '@/systems/night/loot';

/**
 * Bereich „Nacht & Beute“ im Schattenmarkt: Fahndung und Einschränkungen, Beute im Firmenwagen (einlagern),
 * Nachtaufträge, Ausbau des illegalen Geschäftszweigs, Gebäude-Dossiers (Wissen aus Tagesaufträgen und Erkundung)
 * und Protokoll. Alle Aktionen über src/systems/night.
 */
export interface NightViewCtx {
  run(fn: () => string | null, okText?: string): void;
  tags(it: UgItem): HTMLElement;
  section(title: string, sub: string, ...children: (Node | null)[]): HTMLElement;
}

const nxc = (v: number): string => `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} NXC`;

export function renderNightView(s: GameState, c: NightViewCtx): HTMLElement {
  const n = s.night;
  const w = n.wanted;
  const sum = wantedSummary(n, s.company.reputation);
  const kpi = (l: string, v: string, cls = '') => h('div', { class: 'ug-kpi' }, h('div', { class: 'l' }, l), h('div', { class: `v ${cls}` }, v));
  const limits: string[] = [];
  if (w.nightBanUntil >= s.time.day) limits.push(`Observation bis Tag ${w.nightBanUntil} (keine Einbrüche)`);
  if (w.vehicleHoldUntil >= s.time.day) limits.push(`Firmenwagen sichergestellt bis Tag ${w.vehicleHoldUntil} (nachts)`);
  if (accountsWatched(n)) limits.push('Konten beobachtet – keine Auszahlung aus dem Wallet');
  const stashValue = n.stash.reduce((a, i) => a + lootValue(i), 0);
  const lootRow = (it: LootItem) =>
    h(
      'tr',
      {},
      h('td', { class: 'ug-name' }, h('b', {}, it.name), h('small', {}, `${LOOT[it.lootType]?.label ?? it.kind} · aus ${n.buildings[it.origin]?.name ?? it.origin}`), c.tags(it)),
      h('td', {}, `${it.weight.toLocaleString('de-DE')} kg · ${it.size} Pl.`),
      h('td', { class: 'r' }, formatMoney(lootValue(it))),
    );
  const active = n.missions.find((m) => m.status === 'aktiv');
  const offers = n.missions.filter((m) => m.status === 'angebot');
  const done = n.missions.filter((m) => m.status === 'erfuellt' || m.status === 'gescheitert').slice(-4);
  const tier = n.business.tier;
  const next = BUSINESS_TIERS[tier + 1];
  const why = expandBlocked(s);
  const rate = rateFor(s.time.day);

  const missions = h(
    'div',
    { class: 'ug-card' },
    h('h3', {}, 'Nachtaufträge'),
    active
      ? h(
          'div',
          { class: 'ug-banner warn' },
          h('b', {}, active.title),
          ` · ${active.client} · Schwierigkeit ${difficultyLabel(active.difficulty)} · Fortschritt ${active.progress} · bis Tag ${active.expires} · Prämie ${nxc(active.reward)} `,
          h('button', { class: 'ug-btn', onclick: () => c.run(() => abandonMission(), 'Auftrag zurückgegeben.') }, 'Zurückgeben'),
        )
      : h('p', { class: 'ug-muted' }, 'Kein aktiver Auftrag (immer nur einer gleichzeitig).'),
    h(
      'table',
      { class: 'ug-table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Auftrag'), h('th', {}, 'Schwierigkeit'), h('th', { class: 'r' }, 'Prämie'), h('th', {}))),
      h(
        'tbody',
        {},
        ...offers.map((m) => {
          const err = acceptBlocked(n, m.id);
          return h(
            'tr',
            {},
            h('td', { class: 'ug-name' }, h('b', {}, objectiveText(m.objective)), h('small', {}, `${n.buildings[m.buildingId]?.name ?? m.buildingId} · ${m.client} · bis Tag ${m.expires}${m.minRep ? ` · Ruf ab ${m.minRep}` : ''}`)),
            h('td', {}, difficultyLabel(m.difficulty)),
            h('td', { class: 'r ug-mono' }, nxc(m.reward), h('div', { class: 'ug-muted' }, `≈ ${formatMoney(m.reward * rate)}`)),
            h('td', { class: 'r' }, h('button', { class: 'ug-btn primary', disabled: !!err, title: err ?? '', onclick: () => c.run(() => acceptMission(m.id), 'Auftrag angenommen.') }, 'Annehmen')),
          );
        }),
      ),
    ),
    offers.length ? null : h('p', { class: 'ug-muted' }, 'Heute keine Angebote mehr – morgen gibt es neue.'),
    ...done.map((m) => h('p', { class: 'ug-muted' }, `${m.status === 'erfuellt' ? '✔' : '✘'} ${m.title} – ${m.result ?? ''}`)),
  );

  const dossiers = h(
    'div',
    { class: 'ug-card' },
    h('h3', {}, 'Gebäude-Dossiers'),
    h('p', { class: 'ug-muted' }, 'Erledigte offizielle Aufträge verraten Ausstattung, Grundriss, Kameras – manchmal Alarmcode und Wachplan. Fenster und Türen ändern sich im Tagesverlauf; die Beobachtung zeigt nur den Stand von damals.'),
    h(
      'table',
      { class: 'ug-table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Gebäude'), h('th', {}, 'Sicherheit'), h('th', {}, 'Bekannt'), h('th', {}, 'Zuletzt gesehen'), h('th', { class: 'r' }, 'Beute'))),
      h(
        'tbody',
        {},
        ...Object.values(n.buildings).map((b) => {
          const i = b.intel;
          const known = [i.layout ? 'Grundriss' : '', i.cameras ? `${b.cameras} Kamera(s)` : '', i.guard && b.guard ? `Wache ${b.guard.company}` : '', i.alarmCode ? `Code ${b.alarmCode}` : ''].filter(Boolean).join(' · ') || '–';
          const seen = i.observed ? `Tag ${Math.floor(i.observed.at / 1440) + 1}, ${formatClock(i.observed.at % 1440)}: Tür ${DOOR_LABEL[i.observed.door]}, Fenster ${i.observed.windows.map((x) => WINDOW_LABEL[x]).join('/')}` : '–';
          return h(
            'tr',
            {},
            h('td', { class: 'ug-name' }, h('b', {}, b.name), h('small', {}, `${b.jobsDone.length} Auftrag/Aufträge erledigt · ${b.breakIns} Einbruch/Einbrüche`)),
            h('td', {}, `${SECURITY_LABEL[b.security]} (${b.security}/5)`),
            h('td', {}, known),
            h('td', {}, seen),
            h('td', { class: 'r' }, i.equipment ? formatMoney(buildingLootValue(b)) : '?'),
          );
        }),
      ),
    ),
  );

  return c.section(
    'Nacht & Beute',
    'Nächtliche Einbrüche in Kundengebäude (fiktive Spielmechanik). Tagsüber erkundest du ein Gebäude an der Fassade neben der Eingangstür, nachts (22–5 Uhr) planst du dort den Einbruch – mit einem Firmenwagen vor der Tür.',
    h(
      'div',
      { class: 'ug-kpis' },
      kpi('Fahndung', `${starText(w.level)} · ${sum.text}`, sum.stars >= 3 ? 'neg' : ''),
      kpi('Beweislast', `${Math.round(w.evidence)} / 100`),
      kpi('Ruf in der Szene', `${Math.round(w.streetRep)} / 100`),
      kpi('Risikofaktor', `× ${riskFactor(n).toLocaleString('de-DE')}`, riskFactor(n) > 1.6 ? 'neg' : ''),
      kpi('Tarnung (Firmenruf)', `× ${coverFactor(s.company.reputation).toLocaleString('de-DE')}`, 'pos'),
      kpi('Einbrüche / Festnahmen', `${w.heists} / ${w.arrests}`),
      kpi('Strafen gesamt', formatMoney(w.fines), w.fines ? 'neg' : ''),
      kpi('Beschlagnahmt', formatMoney(w.seized), w.seized ? 'neg' : ''),
    ),
    limits.length ? h('div', { class: 'ug-banner err' }, limits.join(' · ')) : null,
    h(
      'div',
      { class: 'ug-card' },
      h('h3', {}, `Beute im Firmenwagen · ${n.stash.length} Gerät(e) · ≈ ${formatMoney(stashValue)}`),
      h('p', { class: 'ug-muted' }, 'Heiße Ware im Fahrzeug fällt bei Polizeikontrollen auf. Fahr zurück aufs Firmengelände und bring sie in den Keller.'),
      n.stash.length ? h('table', { class: 'ug-table' }, h('tbody', {}, ...n.stash.map(lootRow))) : null,
      h('button', { class: 'ug-btn primary', disabled: !n.stash.length, onclick: () => c.run(() => storeStash(), 'Beute ins Kellerlager gebracht.') }, 'In den Keller bringen'),
    ),
    missions,
    h(
      'div',
      { class: 'ug-card' },
      h('h3', {}, `Illegaler Geschäftszweig · ${BUSINESS_TIERS[tier].name}`),
      h('p', { class: 'ug-muted' }, BUSINESS_TIERS[tier].text),
      next
        ? h('div', { class: 'ug-row' }, h('span', {}, h('b', {}, `Nächste Stufe: ${next.name}`), ` (${nxc(next.price)}) – ${next.text}`), h('button', { class: 'ug-btn primary', disabled: !!why, title: why ?? '', onclick: () => c.run(() => expandBusiness(), `Ausgebaut: ${next.name}.`) }, 'Ausbauen'))
        : h('p', {}, 'Höchste Stufe erreicht.'),
      h('p', { class: 'ug-muted' }, `Hehler-Verkäufe: ${n.business.fenced} · Erlös ${nxc(n.business.fenceEarnings)}. Jede Stufe erhöht den Risikofaktor.`),
    ),
    dossiers,
    h(
      'div',
      { class: 'ug-card' },
      h('h3', {}, 'Protokoll'),
      ...[...w.record.slice(0, 6).map((e) => `Tag ${e.day}, ${formatClock(e.minute)} · ${e.text}`), ...n.log.slice(0, 8).map((e) => `Tag ${e.day}, ${formatClock(e.minute)} · ${e.title}: ${e.text}`)].map((t) => h('p', { class: 'ug-muted' }, t)),
    ),
  );
}
