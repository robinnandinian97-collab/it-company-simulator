/** Datenmodell für das generische Info-/Untersuchungs-Panel. */
export interface InfoRow {
  label: string;
  value: string;
  /** optionaler Status zur farblichen Hervorhebung */
  status?: 'ok' | 'warn' | 'error' | 'muted';
}

/** Eingabefeld im Info-Panel (z. B. Annahmeprotokoll) – Werte erhalten die Aktionen */
export interface InfoField {
  id: string;
  label: string;
  type: 'select' | 'checks' | 'textarea';
  options?: { value: string; label: string }[];
  /** Vorbelegung (bei „checks“ die angehakten Werte) */
  value?: string | string[];
  hint?: string;
}

export type InfoValues = Record<string, string | string[]>;

export interface InfoSection {
  heading: string;
  rows?: InfoRow[];
  text?: string;
  list?: string[];
  fields?: InfoField[];
}

export interface InfoAction {
  label: string;
  primary?: boolean;
  /** Rückgabe true = Panel schließen; values = aktuelle Eingaben der Felder */
  onClick: (values: InfoValues) => boolean | void;
}

export interface InfoPanelData {
  title: string;
  subtitle?: string;
  /** Kategorie-Tag oben rechts, z. B. "Hardware" */
  tag?: string;
  sections: InfoSection[];
  /** Lern-Hinweis (Lernsystem für FISI) */
  learn?: { topic: string; text: string };
  actions?: InfoAction[];
}
