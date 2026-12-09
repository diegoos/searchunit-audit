import * as cheerio from 'cheerio';
import { getRulesForType, ruleRootKeys, schemaTypeName } from './schemaRules';

export interface ParsedSchemaBlock {
  index: number;
  raw: string;
  json: unknown;
  parseError?: string;
  types: string[];
  /** Parent keys this entity alone may use. Presence checks read it. Other facts stay on `json`. */
  root?: Record<string, unknown>;
}

/** Recursively collects @type values from a JSON-LD object or @graph array. */
function extractTypes(json: unknown): string[] {
  if (!json || typeof json !== 'object') {
    return [];
  }

  const obj = json as Record<string, unknown>;

  if (Array.isArray(obj['@graph'])) {
    return obj['@graph'].flatMap((item) => extractTypes(item));
  }

  const type = obj['@type'];

  if (Array.isArray(type)) {
    return type.filter((t): t is string => typeof t === 'string').map((t) => schemaTypeName(t));
  }

  if (typeof type === 'string') {
    return [schemaTypeName(type)];
  }

  return [];
}

interface GraphNode {
  node: unknown;
  root?: Record<string, unknown>;
  claims: Set<string>;
}

function typeNames(type: unknown): string[] {
  if (Array.isArray(type)) {
    return type.filter((item): item is string => typeof item === 'string');
  }

  if (typeof type === 'string') {
    return [type];
  }

  return [];
}

/** Rule keys of this object's own `@type`. A `@graph` container is not flattened. */
function typeRuleKeys(type: unknown): Set<string> {
  const keys = new Set<string>();
  const names = typeNames(type);

  for (const name of names) {
    const rules = getRulesForType(schemaTypeName(name));

    if (!rules) {
      continue;
    }

    for (const prop of [...rules.required, ...rules.recommended]) {
      for (const key of ruleRootKeys(prop)) {
        keys.add(key);
      }
    }
  }

  return keys;
}

function addClaims(into: Set<string>, keys: ReadonlySet<string>): void {
  for (const key of keys) {
    into.add(key);
  }
}

/**
 * Keeps a parent key only for the one entity whose rules read it.
 * The container `@type` and every nested entity count once. The key stays off `json`.
 */
function assignExclusiveRoots(
  parent: Record<string, unknown>,
  nodes: GraphNode[],
  wrapperClaims: ReadonlySet<string>,
): void {
  const counts = new Map<string, number>();

  for (const key of wrapperClaims) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  for (const expanded of nodes) {
    for (const key of expanded.claims) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  for (const expanded of nodes) {
    const kept = expanded.root && expanded.root !== parent ? { ...expanded.root } : {};

    for (const key of expanded.claims) {
      if (counts.get(key) !== 1 || !Object.hasOwn(parent, key) || Object.hasOwn(kept, key)) {
        continue;
      }

      kept[key] = parent[key];
    }

    expanded.root = Object.keys(kept).length > 0 ? kept : undefined;
  }
}

/** Expands `@graph` and arrays. Wrapper claims bubble up once, not once per child. */
function expandTree(
  json: unknown,
  context?: unknown,
  root?: Record<string, unknown>,
): {
  nodes: GraphNode[];
  wrapperClaims: Set<string>;
} {
  if (Array.isArray(json)) {
    const nodes: GraphNode[] = [];
    const wrapperClaims = new Set<string>();

    for (const item of json) {
      const child = expandTree(item, context, root);

      nodes.push(...child.nodes);
      addClaims(wrapperClaims, child.wrapperClaims);
    }

    return { nodes, wrapperClaims };
  }

  if (!json || typeof json !== 'object') {
    return { nodes: [{ node: json, root, claims: new Set() }], wrapperClaims: new Set() };
  }

  const obj = json as Record<string, unknown>;
  const ctx = obj['@context'] ?? context;

  if (Array.isArray(obj['@graph'])) {
    const nodes: GraphNode[] = [];
    const wrapperClaims = typeRuleKeys(obj['@type']);

    for (const item of obj['@graph']) {
      const child = expandTree(item, ctx, obj);

      nodes.push(...child.nodes);
      addClaims(wrapperClaims, child.wrapperClaims);
    }

    assignExclusiveRoots(obj, nodes, wrapperClaims);

    return { nodes, wrapperClaims };
  }

  const node =
    ctx !== undefined && obj['@context'] === undefined ? { ...obj, '@context': ctx } : obj;

  return {
    nodes: [{ node, root, claims: typeRuleKeys(obj['@type']) }],
    wrapperClaims: new Set(),
  };
}

/** Parses JSON-LD text, including CMS wrappers (`<!-- … -->`, CDATA). */
function parseJsonLdText(raw: string): unknown {
  let text = raw.trim();

  if (text.startsWith('<!--') && text.endsWith('-->')) {
    text = text.slice(4, -3).trim();
  }

  if (text.startsWith('<![CDATA[') && text.endsWith(']]>')) {
    text = text.slice(9, -3).trim();
  }

  return JSON.parse(text);
}

/** One JSON.parse per ld+json script (undefined json is a parse failure). */
export function parseJsonLdScripts(
  $: cheerio.CheerioAPI,
): { raw: string; json: unknown | undefined }[] {
  const scripts: { raw: string; json: unknown | undefined }[] = [];

  $('script[type*="ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();

    if (!raw) {
      scripts.push({ raw, json: undefined });

      return;
    }

    try {
      scripts.push({ raw, json: parseJsonLdText(raw) });
    } catch {
      scripts.push({ raw, json: undefined });
    }
  });

  return scripts;
}

/** Builds schema blocks from already-parsed ld+json scripts. */
export function parseSchemaFromScripts(
  scripts: readonly { raw: string; json: unknown | undefined }[],
): ParsedSchemaBlock[] {
  const blocks: ParsedSchemaBlock[] = [];
  let index = 0;
  const addBlock = (block: Omit<ParsedSchemaBlock, 'index'>): void => {
    blocks.push({ index, ...block });
    index++;
  };
  for (const script of scripts) {
    if (script.json === undefined) {
      addBlock({ raw: script.raw, json: null, parseError: 'invalid JSON', types: [] });
      continue;
    }

    try {
      for (const expanded of expandTree(script.json).nodes) {
        addBlock({
          raw: script.raw,
          json: expanded.node,
          types: extractTypes(expanded.node),
          ...(expanded.root ? { root: expanded.root } : {}),
        });
      }
    } catch (err) {
      addBlock({
        raw: script.raw,
        json: null,
        parseError: err instanceof SyntaxError ? err.message : 'invalid JSON',
        types: [],
      });
    }
  }

  return blocks;
}

function parseSchemaFromDom($: cheerio.CheerioAPI): ParsedSchemaBlock[] {
  return parseSchemaFromScripts(parseJsonLdScripts($));
}

/** Extracts and parses JSON-LD blocks from HTML script tags. */
export function parseSchema(html: string): ParsedSchemaBlock[] {
  return parseSchemaFromDom(cheerio.load(html));
}
