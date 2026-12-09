export interface RobotsGroup {
  userAgents: string[];
  disallow: string[];
  allow: string[];
  crawlDelay?: number;
}

export interface RobotsSyntaxError {
  /** 1-based line number. */
  line: number;
  code: 'missing_colon' | 'unknown_directive' | 'no_user_agent';
  /** Lowercase directive name. Null for a line without a colon. */
  directive: string | null;
  /** Whole trimmed source line, at most 300 characters. */
  lineText: string;
}

export interface ParsedRobots {
  groups: RobotsGroup[];
  sitemaps: string[];
  syntaxErrors: RobotsSyntaxError[];
  /** Directive names that Google does not read (`noindex`, `host`, unknown names, ...). */
  unsupported: string[];
}

const LINE_TEXT_CAP = 300;

// content-signal is an AI content-policy directive, not a syntax or unsupported-field error.
const SUPPORTED_DIRECTIVES = new Set([
  'user-agent',
  'allow',
  'disallow',
  'sitemap',
  'crawl-delay',
  'content-signal',
]);

const KNOWN_DIRECTIVES = new Set([
  'user-agent',
  'disallow',
  'allow',
  'crawl-delay',
  'sitemap',
  'content-signal',
  'host',
  'noindex',
  'nofollow',
  'clean-param',
  'request-rate',
]);

function syntaxError(
  index: number,
  raw: string,
  code: RobotsSyntaxError['code'],
  directive: string | null,
): RobotsSyntaxError {
  return { line: index + 1, code, directive, lineText: raw.trim().slice(0, LINE_TEXT_CAP) };
}

/** Applies a disallow, allow, or crawl-delay directive to the open group. */
function applyRuleDirective(group: RobotsGroup, directive: string, value: string): void {
  if (directive === 'disallow') {
    if (value !== '') {
      group.disallow.push(value);
    }
  } else if (directive === 'allow') {
    if (value !== '') {
      group.allow.push(value);
    }
  } else if (directive === 'crawl-delay') {
    const delay = parseFloat(value);

    if (!isNaN(delay)) {
      group.crawlDelay = delay;
    }
  }
}

/** Parses robots.txt into agent groups, rules, and sitemap directives (RFC 9309 groups). */
export function parseRobots(content: string): ParsedRobots {
  const lines = content.split(/\r?\n/);
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  const syntaxErrors: RobotsSyntaxError[] = [];
  const unsupported: string[] = [];

  let currentGroup: RobotsGroup | null = null;
  // True while reading User-agent lines at the top of a group. A rule directive
  // clears it, so the next User-agent starts a fresh group even without a blank line.
  let acceptingAgents = false;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.replace(/#.*$/, '').trim();

    // Blank lines do not end a group (RFC 9309): rules after an empty line still
    // belong to the open group. Only a User-agent line after rules starts a new one.

    if (!line) {
      continue;
    }

    const colonIdx = line.indexOf(':');

    if (colonIdx === -1) {
      syntaxErrors.push(syntaxError(i, raw, 'missing_colon', null));
      continue;
    }

    const directive = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (!SUPPORTED_DIRECTIVES.has(directive)) {
      unsupported.push(directive);
    }

    if (!KNOWN_DIRECTIVES.has(directive)) {
      syntaxErrors.push(syntaxError(i, raw, 'unknown_directive', directive));
      continue;
    }

    if (directive === 'sitemap') {
      if (value) {
        sitemaps.push(value);
      }

      continue;
    }

    if (directive === 'content-signal') {
      continue;
    }

    if (directive === 'user-agent') {
      // If we already have a group and have moved past its User-agent header
      // (i.e. seen at least one rule), close it before starting the new one.
      if (currentGroup && !acceptingAgents) {
        groups.push(currentGroup);
        currentGroup = null;
      }

      if (!currentGroup) {
        currentGroup = { userAgents: [], disallow: [], allow: [] };
        acceptingAgents = true;
      }

      if (value) {
        currentGroup.userAgents.push(value);
      }

      continue;
    }

    if (!currentGroup) {
      syntaxErrors.push(syntaxError(i, raw, 'no_user_agent', directive));
      continue;
    }

    // Any rule directive means we're no longer in the User-agent header phase.

    acceptingAgents = false;
    applyRuleDirective(currentGroup, directive, value);
  }

  if (currentGroup) {
    groups.push(currentGroup);
  }

  return { groups, sitemaps, syntaxErrors, unsupported };
}
