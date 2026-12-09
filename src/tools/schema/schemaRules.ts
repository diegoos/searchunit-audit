export interface SchemaRuleSet {
  required: string[];
  recommended: string[];
}

const RULES: Record<string, SchemaRuleSet> = {
  Organization: {
    required: ['name', 'url'],
    recommended: ['logo', 'sameAs', 'contactPoint', 'description'],
  },
  LocalBusiness: {
    required: ['name', 'address', '@id'],
    recommended: ['telephone', 'openingHours', 'url', 'geo', 'sameAs'],
  },
  Person: {
    required: ['name'],
    recommended: ['url', 'sameAs', 'jobTitle', 'worksFor', 'image'],
  },
  Article: {
    required: ['headline', 'image', 'datePublished', 'author'],
    recommended: ['dateModified', 'publisher', 'description', 'url'],
  },
  BlogPosting: {
    required: ['headline', 'datePublished', 'author'],
    recommended: ['image', 'dateModified', 'publisher', 'description'],
  },
  NewsArticle: {
    required: ['headline', 'datePublished', 'author'],
    recommended: ['image', 'dateModified', 'publisher', 'description', 'articleSection'],
  },
  Product: {
    required: ['name', 'image', 'offers.price|offers.lowPrice', 'offers.priceCurrency'],
    recommended: ['description', 'brand', 'sku'],
  },
  FAQPage: {
    required: ['mainEntity'],
    recommended: [],
  },
  WebSite: {
    required: ['name', 'url'],
    recommended: ['potentialAction', 'description'],
  },
  BreadcrumbList: {
    required: ['itemListElement.name', 'itemListElement[:-1].item'],
    recommended: [],
  },
  Event: {
    required: ['name', 'startDate', 'location'],
    recommended: ['endDate', 'description', 'organizer', 'image'],
  },
  Review: {
    required: ['itemReviewed', 'author', 'reviewBody', 'reviewRating'],
    recommended: [],
  },
  HowTo: {
    required: ['name', 'step'],
    recommended: ['description', 'totalTime', 'tool', 'supply'],
  },
  Recipe: {
    required: ['name', 'recipeIngredient', 'recipeInstructions'],
    recommended: ['description', 'image', 'author', 'cookTime', 'nutrition'],
  },
  VideoObject: {
    required: ['name', 'description', 'thumbnailUrl', 'uploadDate', 'creator|author'],
    recommended: ['duration', 'contentUrl', 'embedUrl'],
  },
  WebPage: {
    required: ['name', 'url'],
    recommended: ['description', 'breadcrumb', 'dateModified', 'author'],
  },
  NewsMediaOrganization: {
    required: ['name', 'url'],
    recommended: ['logo', 'sameAs', 'foundingDate', 'contactPoint', 'description'],
  },
  ItemList: {
    required: ['itemListElement'],
    recommended: ['name', 'description', 'numberOfItems'],
  },
  SoftwareApplication: {
    required: ['name', 'operatingSystem', 'applicationCategory'],
    recommended: ['offers', 'aggregateRating', 'screenshot', 'description'],
  },
};

/** Types that no longer produce a useful rich result (auditor/site-and-content.md). */
const DEPRECATED_TYPES = new Set([
  'Course',
  'ClaimReview',
  'EstimatedSalary',
  'LearningVideo',
  'SpecialAnnouncement',
  'VehicleListing',
  'PracticeProblem',
]);

const ALIASES: Record<string, string> = {
  Corporation: 'Organization',
  EducationalOrganization: 'Organization',
  GovernmentOrganization: 'Organization',
  MedicalOrganization: 'Organization',
  NGO: 'Organization',
  SportsOrganization: 'Organization',
  Restaurant: 'LocalBusiness',
  Hotel: 'LocalBusiness',
  Store: 'LocalBusiness',
  LegalService: 'LocalBusiness',
  // WebPage subtypes
  AboutPage: 'WebPage',
  ContactPage: 'WebPage',
  ProfilePage: 'WebPage',
  ItemPage: 'WebPage',
  CollectionPage: 'WebPage',
  CheckoutPage: 'WebPage',
  // Article subtypes
  TechArticle: 'Article',
  ScholarlyArticle: 'Article',
  ReportageNewsArticle: 'NewsArticle',
};

/** Short type name from compact or IRI `@type` (`https://schema.org/Article` → `Article`). */
export function schemaTypeName(type: string): string {
  const trimmed = type.trim();
  const hash = trimmed.lastIndexOf('#');
  const slash = trimmed.lastIndexOf('/');
  const cut = Math.max(hash, slash);

  return cut >= 0 ? trimmed.slice(cut + 1) : trimmed;
}

/** Returns required/recommended property rules for a schema.org type (with aliases). */
export function getRulesForType(type: string): SchemaRuleSet | null {
  const name = schemaTypeName(type);

  if (Object.hasOwn(RULES, name)) {
    return RULES[name] ?? null;
  }

  const alias = Object.hasOwn(ALIASES, name) ? ALIASES[name] : undefined;

  return alias && Object.hasOwn(RULES, alias) ? RULES[alias] : null;
}

const EXCEPT_LAST = '[:-1]';

/** Object keys a rule property reads. `offers.price|offers.lowPrice` is `offers`. */
export function ruleRootKeys(prop: string): string[] {
  const keys: string[] = [];

  for (const alternative of prop.split('|')) {
    const segment = alternative.split('.')[0] ?? '';
    const key = segment.endsWith(EXCEPT_LAST) ? segment.slice(0, -EXCEPT_LAST.length) : segment;

    if (key !== '' && !keys.includes(key)) {
      keys.push(key);
    }
  }

  return keys;
}

function positionOf(entry: unknown): number | null {
  if (!entry || typeof entry !== 'object') {
    return null;
  }

  const raw = (entry as Record<string, unknown>).position;

  if (typeof raw !== 'number' && typeof raw !== 'string') {
    return null;
  }

  const position = Number(raw);

  return Number.isFinite(position) ? position : null;
}

/** Sorts list items by `position` only when every item has one; otherwise keeps document order. */
export function orderedByPosition(items: unknown[]): unknown[] {
  const positions = items.map((entry) => positionOf(entry));

  if (positions.some((position) => position === null)) {
    return items;
  }

  return items
    .map((entry, index) => ({ entry, position: positions[index] ?? 0 }))
    .toSorted((a, b) => a.position - b.position)
    .map((item) => item.entry);
}

function valuePresent(value: unknown, path: string[]): boolean {
  if (path.length === 0) {
    if (typeof value === 'string') {
      return value.trim().length > 0;
    }

    return value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0);
  }

  if (Array.isArray(value)) {
    return value.length > 0 && value.every((item) => valuePresent(item, path));
  }

  if (!value || typeof value !== 'object') {
    return false;
  }

  const segment = path[0]!;
  const rest = path.slice(1);
  const record = value as Record<string, unknown>;

  if (!segment.endsWith(EXCEPT_LAST)) {
    return valuePresent(record[segment], rest);
  }

  const child = record[segment.slice(0, -EXCEPT_LAST.length)];

  if (child === undefined || child === null) {
    return false;
  }

  const items = orderedByPosition(Array.isArray(child) ? child : [child]);

  return items.slice(0, -1).every((item) => valuePresent(item, rest));
}

/**
 * True when a node holds a rule property. A dotted name (`offers.price`) reads
 * into nested objects, and an array needs the rest of the name in every item.
 * `a[:-1].b` checks every item of `a` except the last. A `|` lists alternatives.
 */
export function schemaPropPresent(node: unknown, prop: string): boolean {
  return prop.split('|').some((alternative) => valuePresent(node, alternative.split('.')));
}

/** True for a type in the deprecated rich result list. */
export function isDeprecatedType(type: string): boolean {
  return DEPRECATED_TYPES.has(schemaTypeName(type));
}

/** Returns true when the type has validation rules in the schema rules registry. */
export function isKnownType(type: string): boolean {
  const name = schemaTypeName(type);

  return Object.hasOwn(RULES, name) || Object.hasOwn(ALIASES, name);
}
