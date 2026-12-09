import * as cheerio from 'cheerio';
import type { ParsedSchemaBlock } from '../../tools/schema/parseSchema.ts';
import { asRecord } from '../../lib/guards.ts';
import { schemaTypeName } from '../../tools/schema/schemaRules.ts';

const CLIP = 60;

/** Words a page may show for each schema.org availability term (English and Portuguese). */
const AVAILABILITY_WORDS: Record<string, string[]> = {
  InStock: ['in stock', 'em estoque', 'disponível'],
  OutOfStock: ['out of stock', 'sem estoque', 'esgotado', 'indisponível'],
  SoldOut: ['sold out', 'esgotado'],
  PreOrder: ['pre-order', 'preorder', 'pré-venda'],
  BackOrder: ['backorder', 'sob encomenda'],
  Discontinued: ['discontinued', 'descontinuado'],
};

interface Context {
  /** Normalized visible text. */
  page: string;
  /** Price-like numbers in the visible text, canonicalized. */
  prices: Set<string>;
}

/** Lowercase, no accents, plain quotes/dashes, single spaces. Page text and JSON-LD values both go through it. */
export function normalizeVisibleText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Text of an HTML fragment: scripts and styles dropped, tags dropped, entities decoded. */
export function plainText(html: string): string {
  const $ = cheerio.load(html);

  $('script, style').remove();

  return $.root().text().replace(/\s+/g, ' ').trim();
}

/**
 * Visible-text price as `integer.cents`. The separators are guessed here: a trailing `,dd` or
 * `.dd` is cents, and other dots and commas are thousands separators.
 */
function visiblePriceForm(value: string): string | null {
  const cents = /[.,](\d{1,2})$/.exec(value);
  const integer = (cents ? value.slice(0, cents.index) : value)
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '');

  return integer ? `${integer}.${(cents?.[1] ?? '00').padEnd(2, '0')}` : null;
}

/** Every price-like number in the visible text, in visible-text form. */
function visiblePrices(visibleText: string): Set<string> {
  const tokens = visibleText.match(/\d[\d.,]*\d|\d/g) ?? [];

  return new Set(tokens.map((token) => visiblePriceForm(token)).filter((p) => p !== null));
}

/** A JSON-LD price is a number with a dot decimal, so it is compared as a number. */
function jsonPriceForm(price: string): string | null {
  const value = Number(price);

  return Number.isFinite(value) ? value.toFixed(2) : null;
}

const BEFORE_WORD_CHAR = /[\p{L}\p{N}]$/u;
const AFTER_WORD_CHAR = /^[\p{L}\p{N}]/u;

/** Whether `phrase` appears in the normalized page as whole words (no substring hits). */
function hasWords(page: string, phrase: string): boolean {
  const target = normalizeVisibleText(phrase);

  if (!target) {
    return false;
  }

  let pos = page.indexOf(target);

  while (pos !== -1) {
    const before = page.slice(0, pos);
    const after = page.slice(pos + target.length);

    if (!BEFORE_WORD_CHAR.test(before) && !AFTER_WORD_CHAR.test(after)) {
      return true;
    }

    pos = page.indexOf(target, pos + 1);
  }

  return false;
}

function absent(ctx: Context, value: string): boolean {
  return !ctx.page.includes(normalizeVisibleText(value));
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function clip(value: string): string {
  return value.length > CLIP ? `${value.slice(0, CLIP)}...` : value;
}

/** `https://schema.org/OutOfStock` becomes `OutOfStock`. */
function availabilityTerm(value: string): string {
  return value.split('/').pop() ?? value;
}

/** `OutOfStock` becomes `out of stock`, the words a page would show. */
function availabilityWords(term: string): string {
  return term.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

function isTypedNode(node: Record<string, unknown>): boolean {
  const type = node['@type'];

  if (typeof type === 'string') {
    return type.trim().length > 0;
  }

  if (!Array.isArray(type)) {
    return false;
  }

  return type.some((item) => typeof item === 'string' && item.trim().length > 0);
}

/** A node that only points at another node, such as `{ "@id": "..." }`. */
function isIdReference(node: Record<string, unknown>): boolean {
  if (isTypedNode(node)) {
    return false;
  }

  const keys = Object.keys(node).filter((key) => key !== '@context');

  return keys.length === 1 && keys[0] === '@id';
}

/**
 * The root, each `@graph` node, and nested typed objects (for example `mainEntity`).
 * The same object is visited once. A bare `@id` reference is not a named node.
 */
function nodesOf(json: unknown): Record<string, unknown>[] {
  const seen = new Set<object>();
  const out: Record<string, unknown>[] = [];

  const walk = (value: unknown, emitUntyped: boolean): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        walk(item, false);
      }

      return;
    }

    const node = asRecord(value);

    if (!node || seen.has(node)) {
      return;
    }

    seen.add(node);

    if (isIdReference(node)) {
      return;
    }

    if (emitUntyped || isTypedNode(node)) {
      out.push(node);
    }

    for (const [key, child] of Object.entries(node)) {
      if (key === '@context') {
        continue;
      }

      walk(child, key === '@graph');
    }
  };

  walk(json, true);

  return out;
}

function isFaqPage(node: Record<string, unknown>): boolean {
  const type = node['@type'];

  return (Array.isArray(type) ? type : [type]).some(
    (item) => schemaTypeName(String(item)) === 'FAQPage',
  );
}

function firstNodeType(node: Record<string, unknown>): string | null {
  const type = node['@type'];
  const first = Array.isArray(type) ? type.find((item) => text(item) !== null) : text(type);

  if (typeof first !== 'string' || !first.trim()) {
    return null;
  }

  return schemaTypeName(first.trim());
}

/** The name or headline of a node, when the page does not show it. */
function nameMissing(node: Record<string, unknown>, ctx: Context): string[] {
  const name = text(node.name) ?? text(node.headline);

  if (!name || !absent(ctx, name)) {
    return [];
  }

  const nodeType = firstNodeType(node);

  return [nodeType ? `name (${nodeType}): ${clip(name)}` : `name: ${clip(name)}`];
}

/** The first offer's price (a number, matched to the visible digits) and availability (whole words). */
function offerMissing(node: Record<string, unknown>, ctx: Context): string[] {
  const offer = asRecord(Array.isArray(node.offers) ? node.offers[0] : node.offers);

  if (!offer) {
    return [];
  }

  const rawPrice = offer.price;
  const price = typeof rawPrice === 'number' ? String(rawPrice) : text(rawPrice);
  const canonical = price ? jsonPriceForm(price) : null;
  const availability = text(offer.availability);
  const missing: string[] = [];

  if (price && canonical && !ctx.prices.has(canonical)) {
    missing.push(`price: ${price}`);
  }

  if (availability) {
    const term = availabilityTerm(availability);
    const words = Object.hasOwn(AVAILABILITY_WORDS, term)
      ? AVAILABILITY_WORDS[term]!
      : [availabilityWords(term)];

    if (words.every((word) => !hasWords(ctx.page, word))) {
      missing.push(`availability: ${availabilityWords(term)}`);
    }
  }

  return missing;
}

/** Each FAQ question and its answer text, with tags and entities removed from the answer. */
function faqMissing(node: Record<string, unknown>, ctx: Context): string[] {
  if (!isFaqPage(node)) {
    return [];
  }

  const entries = Array.isArray(node.mainEntity) ? node.mainEntity : [node.mainEntity];

  return entries.flatMap((entry) => {
    const question = asRecord(entry);
    const questionName = text(question?.name);
    const rawAccepted = question?.acceptedAnswer;
    const accepted = Array.isArray(rawAccepted) ? rawAccepted[0] : rawAccepted;
    const answer = text(asRecord(accepted)?.text);
    const plainAnswer = answer ? plainText(answer) : null;

    return [
      questionName && absent(ctx, questionName) ? `question: ${clip(questionName)}` : null,
      plainAnswer && absent(ctx, plainAnswer) ? `answer: ${clip(plainAnswer)}` : null,
    ].filter((item): item is string => item !== null);
  });
}

/**
 * JSON-LD values the visible text does not contain: each node's name or headline, the first
 * offer's price and availability, and each FAQ question and answer. Only the missing values
 * come back, clipped, so the page text is not kept.
 */
export function jsonLdMissingVisible(
  blocks: readonly ParsedSchemaBlock[],
  visibleText: string,
): string[] {
  const ctx: Context = {
    page: normalizeVisibleText(visibleText),
    prices: visiblePrices(visibleText),
  };

  return blocks
    .flatMap((block) => nodesOf(block.json))
    .flatMap((node) => [
      ...nameMissing(node, ctx),
      ...offerMissing(node, ctx),
      ...faqMissing(node, ctx),
    ]);
}
