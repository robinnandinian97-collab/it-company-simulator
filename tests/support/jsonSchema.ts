import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Minimaler JSON-Schema-Prüfer für die Tests (Teilmenge von Draft 2020-12, ohne Zusatzpaket):
 * type, const, enum, required, properties, additionalProperties (Schema), items, minItems, maxItems, minProperties,
 * minimum, maximum, exclusiveMaximum, pattern, oneOf, $ref (lokal und auf die zweite Schemadatei).
 */
type Schema = Record<string, unknown>;

const DIR = 'shared/schemas';
const files: Record<string, Schema> = {};
export function loadSchema(name: string): Schema {
  files[name] ??= JSON.parse(readFileSync(join(DIR, name), 'utf8'));
  return files[name];
}

function resolveRef(ref: string, current: string): { schema: Schema; file: string } {
  const [file, pointer] = ref.split('#');
  const target = file || current;
  let node: unknown = loadSchema(target);
  for (const part of (pointer ?? '').split('/').filter(Boolean)) node = (node as Schema)[part];
  if (!node) throw new Error(`$ref nicht gefunden: ${ref}`);
  return { schema: node as Schema, file: target };
}

const typeOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const typeMatches = (v: unknown, t: string) => typeOf(v) === t || (t === 'number' && typeof v === 'number');

/** Liefert eine Liste von Fehlern (leer = gültig) */
export function validate(value: unknown, schema: Schema, file: string, path = '$'): string[] {
  if (schema.$ref) {
    const r = resolveRef(String(schema.$ref), file);
    return validate(value, r.schema, r.file, path);
  }
  const errors: string[] = [];
  if (schema.oneOf) {
    const matches = (schema.oneOf as Schema[]).filter((s) => validate(value, s, file, path).length === 0).length;
    if (matches !== 1) errors.push(`${path}: passt auf ${matches} statt genau 1 Variante`);
    return errors;
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? (schema.type as string[]) : [String(schema.type)];
    if (!types.some((t) => typeMatches(value, t))) return [`${path}: Typ ${typeOf(value)} statt ${types.join('|')}`];
    if (value === null) return [];
  }
  if ('const' in schema && value !== schema.const) errors.push(`${path}: ${JSON.stringify(value)} ≠ ${JSON.stringify(schema.const)}`);
  if (schema.enum && !(schema.enum as unknown[]).includes(value)) errors.push(`${path}: ${JSON.stringify(value)} nicht erlaubt`);
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) errors.push(`${path}: < ${schema.minimum}`);
    if (typeof schema.maximum === 'number' && value > schema.maximum) errors.push(`${path}: > ${schema.maximum}`);
    if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) errors.push(`${path}: ≥ ${schema.exclusiveMaximum}`);
  }
  if (typeof value === 'string' && schema.pattern && !new RegExp(String(schema.pattern)).test(value)) errors.push(`${path}: Muster verletzt (${value})`);
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) errors.push(`${path}: zu wenige Einträge`);
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) errors.push(`${path}: zu viele Einträge`);
    if (schema.items) value.forEach((v, i) => errors.push(...validate(v, schema.items as Schema, file, `${path}[${i}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    for (const k of (schema.required as string[] | undefined) ?? []) if (!(k in obj)) errors.push(`${path}: Pflichtfeld ${k} fehlt`);
    if (typeof schema.minProperties === 'number' && Object.keys(obj).length < schema.minProperties) errors.push(`${path}: zu wenige Felder`);
    const props = (schema.properties as Record<string, Schema> | undefined) ?? {};
    for (const [k, v] of Object.entries(obj)) {
      if (props[k]) errors.push(...validate(v, props[k], file, `${path}.${k}`));
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') errors.push(...validate(v, schema.additionalProperties as Schema, file, `${path}.${k}`));
    }
  }
  return errors;
}

export const validateMessage = (msg: unknown) => validate(msg, loadSchema('protocol.schema.json'), 'protocol.schema.json');
export const validateSave = (save: unknown) => validate(save, loadSchema('save.schema.json'), 'save.schema.json');
