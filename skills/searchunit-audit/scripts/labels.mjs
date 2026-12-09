import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// The run label map: the report language words of every markdown heading, field label, enum value,
// and structural marker, plus the HTML UI captions (SKILL.md step 1). One JSON per language, same keys.
// The skill ships en, pt (pt-BR), and es in labels/. For any other language the writer writes
// $WORK/labels.json with the keys of labels/en.json. Every parser reads labels from the run map.
// Usage:
//   labels.mjs --lang <BCP 47 tag> --work <work directory>
//     Built-in language: writes <work>/labels.json. Other language: checks the existing
//     <work>/labels.json, or exits 1 and asks the writer to write it.
//   labels.mjs --check <labels.json> [--lang <BCP 47 tag>]
//     Checks completeness (the keys of labels/en.json), non-empty strings, and unique values.
// Stdout: {"lang":"<tag>","source":"built-in"|"writer","path":"<file>"}.
const LABELS_DIR = new URL('../labels/', import.meta.url);
export const BUILT_IN = ['en', 'pt', 'es'];
// Groups whose values a parser reads back, so two keys of one group never share a value.
const UNIQUE_GROUPS = [
  'sections',
  'fields',
  'columns',
  'values',
  'verify',
  'brandParts',
  'evidenceLimits',
];
const TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

// The primary subtag of a BCP 47 tag, lowercase.
export const primaryTag = (tag) =>
  String(tag ?? '')
    .split('-')[0]
    .toLowerCase();

export const isLangTag = (tag) => TAG.test(String(tag ?? ''));

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

// The built-in map of a tag (`pt-BR` reads pt.json), with `lang` set to the tag, or null.
export function builtInLabels(tag) {
  const primary = primaryTag(tag);

  if (!BUILT_IN.includes(primary)) return null;

  return { ...readJson(new URL(`${primary}.json`, LABELS_DIR)), lang: tag };
}

export const englishLabels = () => readJson(new URL('en.json', LABELS_DIR));

// Leaf paths of a label map, as key arrays: ["sections", "plan"]. A ui key may hold a period.
function leafPaths(value, prefix = []) {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return [prefix];

  return Object.entries(value).flatMap(([key, child]) => leafPaths(child, [...prefix, key]));
}

function leaf(value, path) {
  return path.reduce((node, key) => (node == null ? undefined : node[key]), value);
}

function pathKey(path) {
  return JSON.stringify(path);
}

// Problems of a label map against labels/en.json: a missing or extra key, an empty value, a value
// shared by two keys of one parsed group, or a `lang` that is not a BCP 47 tag (or not `expectedLang`).
export function checkLabels(map, expectedLang = null) {
  const problems = [];

  if (map == null || typeof map !== 'object' || Array.isArray(map))
    return ['labels: not an object'];
  if (!isLangTag(map.lang)) problems.push('labels: lang must be a BCP 47 tag');
  if (expectedLang != null && map.lang !== expectedLang) {
    problems.push(`labels: lang ${map.lang}, the run language is ${expectedLang}`);
  }

  const english = englishLabels();
  const wanted = leafPaths(english).filter((path) => path[0] !== 'lang');

  for (const path of wanted) {
    const value = leaf(map, path);

    if (value === undefined) problems.push(`labels: missing ${path.join('.')}`);
    else if (typeof value !== 'string' || value.trim() === '')
      problems.push(`labels: empty ${path.join('.')}`);
  }

  const known = new Set(wanted.map(pathKey));

  for (const path of leafPaths(map)) {
    if (path[0] !== 'lang' && !known.has(pathKey(path)))
      problems.push(`labels: unknown key ${path.join('.')}`);
  }

  const groups = [
    ...UNIQUE_GROUPS.map((name) => [name, map[name]]),
    ...Object.entries(map.enums ?? {}).map(([name, value]) => [`enums.${name}`, value]),
  ];

  for (const [name, group] of groups) {
    if (group == null || typeof group !== 'object') continue;

    const seen = new Map();

    for (const [item, value] of Object.entries(group)) {
      const norm = String(value).trim().toLowerCase();

      if (seen.has(norm))
        problems.push(`labels: ${name}.${item} repeats ${name}.${seen.get(norm)}`);
      else seen.set(norm, item);
    }
  }

  return problems;
}

// The run map: <dir>/labels.json when it exists, else the built-in map of `lang`. Throws when neither exists.
export function loadLabels({ dir = null, file = null, lang = null } = {}) {
  const path = file ?? (dir == null ? null : join(dir, 'labels.json'));

  if (path != null && existsSync(path)) return readJson(path);

  const builtIn = lang == null ? null : builtInLabels(lang);

  if (builtIn != null) return builtIn;

  throw new Error(
    `no label map: run labels.mjs --lang <tag> --work <work directory> first${path ? ` (${path})` : ''}`,
  );
}

// The report label of an enum token, or the token when the map has none.
export function enumLabel(labels, group, token) {
  return labels?.enums?.[group]?.[token] ?? token;
}

// The enum token of a report label (case-insensitive, trailing period dropped), or null.
export function enumToken(labels, group, text) {
  const value = String(text ?? '')
    .trim()
    .replace(/\.$/, '')
    .toLowerCase();
  const found = Object.entries(labels?.enums?.[group] ?? {}).find(
    ([, label]) => String(label).toLowerCase() === value,
  );

  return found ? found[0] : null;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const value = (name) => {
    const index = args.indexOf(name);
    const found = index === -1 ? undefined : args[index + 1];

    return found === undefined || found.startsWith('--') ? null : found;
  };
  const lang = value('--lang');
  const check = value('--check');
  const work = value('--work');
  const fail = (lines) => {
    process.stderr.write(`${lines.join('\n')}\n`);
    process.exitCode = 1;
  };

  if (check != null) {
    try {
      const map = readJson(check);
      const problems = checkLabels(map, lang);

      if (problems.length > 0) fail(problems);
      else
        process.stdout.write(
          `${JSON.stringify({ lang: map.lang, source: 'checked', path: check })}\n`,
        );
    } catch (error) {
      fail([`cannot read ${check}: ${error.message}`]);
    }
  } else if (lang == null || work == null || !isLangTag(lang)) {
    fail([
      'Usage: labels.mjs --lang <BCP 47 tag> --work <work directory> | --check <labels.json> [--lang <tag>]',
    ]);
  } else {
    const path = join(work, 'labels.json');
    const builtIn = builtInLabels(lang);

    if (builtIn != null) {
      writeFileSync(path, `${JSON.stringify(builtIn, null, 2)}\n`);
      process.stdout.write(`${JSON.stringify({ lang, source: 'built-in', path })}\n`);
    } else if (!existsSync(path)) {
      fail([
        `no built-in labels for ${lang}. Write ${path}: the keys of ${new URL('en.json', LABELS_DIR).pathname} with each value in ${lang}, and "lang": "${lang}". Then run this command again.`,
      ]);
    } else {
      const problems = checkLabels(readJson(path), lang);

      if (problems.length > 0) fail(problems);
      else process.stdout.write(`${JSON.stringify({ lang, source: 'writer', path })}\n`);
    }
  }
}
