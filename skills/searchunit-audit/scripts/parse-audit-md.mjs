import { builtInLabels } from './labels.mjs';

const APPENDIX_MARKER = '<!-- searchunit:technical-appendix -->';

function headingIndex(text, heading) {
  let pos = 0;

  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('## ') && line.slice(3).trim() === heading) return pos;

    pos += line.length + (text[pos + line.length] === '\r' ? 2 : 1);
  }

  return -1;
}

function splitColon(text) {
  const idx = text.indexOf(':');

  if (idx === -1) return null;

  return [text.slice(0, idx).trim().toLowerCase(), text.slice(idx + 1).trim()];
}

function fieldKey(fields, name, fallback) {
  return (fields?.[name] ?? fallback).toLowerCase();
}

/**
 * Strips the auto-generated Technical Appendix from markdown so validators and parsers
 * read only the authored audit sections.
 */
export function stripTechnicalAppendix(md, labels = null) {
  let text = String(md ?? '');
  const markerIdx = text.indexOf(APPENDIX_MARKER);

  if (markerIdx !== -1) {
    text = text.slice(0, markerIdx);
  }

  const heading = labels?.sections?.technicalAppendix;

  if (heading) {
    const idx = headingIndex(text, heading);

    if (idx !== -1) {
      text = text.slice(0, idx);
    }
  }

  return text.replace(/\s+$/, '');
}

function reverseMap(group) {
  const map = new Map();

  for (const [token, label] of Object.entries(group ?? {})) {
    map.set(String(label).trim().toLowerCase(), token);
    map.set(token.trim().toLowerCase(), token);
  }

  return map;
}

function unquoteCode(text) {
  return String(text ?? '')
    .trim()
    .replace(/^`+|`+$/g, '');
}

function cleanVal(text) {
  return String(text ?? '')
    .trim()
    .replace(/\.$/, '')
    .trim();
}

function enumTok(map, value, fallback = '') {
  const key = cleanVal(value).toLowerCase();

  return map.get(key) ?? (fallback || cleanVal(value));
}

function splitSections(md, L) {
  const lines = stripTechnicalAppendix(md, L).split(/\r?\n/);
  const sectionByTitle = new Map();

  for (const [key, title] of Object.entries(L.sections ?? {})) {
    sectionByTitle.set(String(title).trim().toLowerCase(), key);
  }

  const preamble = [];
  const sections = new Map();
  let currentKey = null;
  let fenced = false;

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
    }

    if (!fenced && line.startsWith('## ')) {
      const title = line.slice(3).trim().toLowerCase();

      currentKey = sectionByTitle.get(title) ?? title;
      if (!sections.has(currentKey)) sections.set(currentKey, []);
      continue;
    }

    if (currentKey === null) preamble.push(line);
    else sections.get(currentKey).push(line);
  }

  return { preamble, sections };
}

function extractField(lines, label) {
  const prefix = `${label}:`;

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.startsWith(prefix)) {
      return trimmed.slice(prefix.length).trim();
    }
  }

  return null;
}

/**
 * Extracts a numeric brand-part score or null (`n/a`) for the first matching label candidate.
 */
export function matchBrandPart(text, candidates, naTokens) {
  const lower = text.toLowerCase();

  for (const label of candidates) {
    if (!label) continue;

    const target = label.toLowerCase();
    let pos = lower.indexOf(target);

    while (pos !== -1) {
      const token = text.slice(pos + target.length).match(/^\s+([^\s,.)]+)/)?.[1];

      if (token && /^\d+$/.test(token)) return Number(token);
      if (token && naTokens.includes(token.toLowerCase())) return null;

      pos = lower.indexOf(target, pos + 1);
    }
  }

  return undefined;
}

function parseBrandParts(line, L) {
  if (!line) return undefined;

  const notMeasured = cleanVal(L.values?.notMeasured ?? 'not measured').toLowerCase();

  if (cleanVal(line).toLowerCase() === notMeasured) return undefined;

  const parts = L.brandParts ?? {
    presence: 'presence',
    sameAs: 'sameAs',
    reviews: 'reviews',
    mentions: 'mentions',
  };
  const naWord = cleanVal(L.values?.notAvailable ?? 'n/a').toLowerCase();
  const naTokens = naWord && naWord !== 'n/a' ? ['n/a', naWord] : ['n/a'];
  const parsePart = (label) => matchBrandPart(line, [label], naTokens) ?? null;

  const presence = parsePart(parts.presence);

  if (presence === null) return undefined;

  return {
    presence,
    sameAs: parsePart(parts.sameAs),
    reviews: parsePart(parts.reviews),
    mentions: parsePart(parts.mentions),
  };
}

function parseContext(preamble, L) {
  const f = L.fields ?? {};
  const noneVal = cleanVal(L.values?.none ?? 'none').toLowerCase();
  const keys = [
    'scope',
    'market',
    'sample',
    'evidenceUsed',
    'searchConsole',
    'previousRun',
    'delta',
    'query',
    'indexation',
  ];
  const context = [];

  for (const key of keys) {
    const label = f[key];

    if (!label) continue;

    const val = extractField(preamble, label);

    if (val == null) continue;
    if ((key === 'previousRun' || key === 'delta') && cleanVal(val).toLowerCase() === noneVal)
      continue;

    context.push({ key, value: val });
  }

  const conf = extractField(preamble, f.confidence ?? 'Confidence');

  if (conf) {
    const dot = conf.indexOf('.');
    const reading = dot === -1 ? conf : conf.slice(dot + 1).trim();

    if (reading) context.push({ key: 'reading', value: reading });
  }

  return context;
}

function parseWorks(lines, L) {
  const empty = cleanVal(L.values?.emptyList ?? 'None.').toLowerCase();
  const out = [];

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) continue;
    if (cleanVal(trimmed).toLowerCase() === empty) return [];
    if (trimmed.startsWith('- ')) out.push(trimmed.slice(2).trim());
  }

  return out;
}

function extractQuote(text) {
  const m = text.match(/"([^"\n]{3,})"|\u201C([^\u201D\n]{3,})\u201D/);

  return m ? (m[1] ?? m[2] ?? '') : '';
}

function parseIssues(lines, L, maps) {
  const f = L.fields ?? {};
  const noneVal = cleanVal(L.values?.none ?? 'none').toLowerCase();
  const items = [];
  let current = null;
  const bodyLines = [];

  const flush = () => {
    if (!current) return;

    const text = bodyLines.join(' ').replace(/\s+/g, ' ').trim();
    const quote = extractQuote(text);

    items.push({
      ...current,
      text,
      ...(quote ? { quote } : {}),
    });
    bodyLines.length = 0;
  };

  for (const line of lines) {
    if (line.startsWith('### ')) {
      flush();
      current = {
        title: line.slice(4).trim(),
        severity: 'medium',
        evidence: 'direct',
        confidence: 'medium',
        ids: [],
        affected: '',
        plan: '',
      };
      continue;
    }

    if (!current) continue;

    const trimmed = line.trim();

    if (!trimmed) continue;

    if (trimmed.startsWith('- ')) {
      const pair = splitColon(trimmed.slice(2).trim());

      if (pair) {
        const [key, val] = pair;

        if (key === fieldKey(f, 'severity', 'Severity')) {
          current.severity = enumTok(maps.severity, val, 'medium');
        } else if (key === fieldKey(f, 'evidence', 'Evidence')) {
          current.evidence = enumTok(maps.evidence, val, 'direct');
        } else if (key === fieldKey(f, 'confidence', 'Confidence')) {
          current.confidence = enumTok(maps.confidence, val, 'medium');
        } else if (key === fieldKey(f, 'plan', 'Plan')) {
          current.plan = cleanVal(val).toLowerCase();
        } else if (key === fieldKey(f, 'cliIds', 'CLI ids')) {
          if (cleanVal(val).toLowerCase() !== noneVal) {
            current.ids = [...val.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
          }
        } else if (key === fieldKey(f, 'affected', 'Affected')) {
          current.affected = cleanVal(val);
        }
        continue;
      }
    }

    bodyLines.push(trimmed);
  }

  flush();

  return items;
}

/**
 * Parses a numbered priority line (`<n>. <title>. <Severity>: <sev>. <Confidence>: <conf>. <Plan>: P<k>...`).
 */
export function parsePriorityLine(line, fields, { caseInsensitive = false } = {}) {
  const numbered = String(line ?? '')
    .trim()
    .match(/^\d+\.\s+(.+)$/);

  if (!numbered) return null;

  const rest = numbered[1];
  const haystack = caseInsensitive ? rest.toLowerCase() : rest;
  const marker = (label) => `. ${caseInsensitive ? label.toLowerCase() : label}:`;
  const sevMarker = marker(fields.severity ?? 'Severity');
  const confMarker = marker(fields.confidence ?? 'Confidence');
  const planMarker = marker(fields.plan ?? 'Plan');
  const sevAt = haystack.indexOf(sevMarker);

  if (sevAt === -1) return null;

  const confAt = haystack.indexOf(confMarker, sevAt + sevMarker.length);

  if (confAt === -1) return null;

  const planAt = haystack.indexOf(planMarker, confAt + confMarker.length);

  if (planAt === -1) return null;

  const title = rest.slice(0, sevAt).trim();
  const severity = rest.slice(sevAt + sevMarker.length, confAt).trim();
  const confidence = rest.slice(confAt + confMarker.length, planAt).trim();
  const tail = rest.slice(planAt + planMarker.length).match(/^\s*(P\d+)(\b.*)$/i);

  if (!title || !severity || !confidence || !tail) return null;

  return {
    title,
    severity,
    confidence,
    plan: tail[1],
    hasPlanPeriod: tail[2].startsWith('.'),
    text: tail[2].replace(/^\.\s*/, '').trim(),
  };
}

function parsePriority(lines, L, maps) {
  const f = L.fields ?? {};
  const items = [];

  for (const line of lines) {
    const parsed = parsePriorityLine(line, f, { caseInsensitive: true });

    if (!parsed || !parsed.hasPlanPeriod) continue;

    items.push({
      title: parsed.title,
      severity: enumTok(maps.severity, parsed.severity, 'medium'),
      action: parsed.plan.toLowerCase(),
      text: parsed.text,
    });
  }

  return items;
}

function emptyAction(id, title) {
  return {
    id,
    title,
    severity: 'medium',
    phase: '1',
    effort: 'M',
    impact: 'medium',
    evidence: 'direct',
    horizon: 'medium term',
    stage: 'structure',
    owner: 'dev',
    source: '',
    location: '',
    current: '',
    target: '',
    why: '',
    fix: '',
    fixKind: 'markup',
    decision: 'none',
    dependsOn: 'none',
    verify: '',
  };
}

function applyPlanMetaLine(action, body, f, maps) {
  for (const part of body.split('.')) {
    const pair = splitColon(part.trim());

    if (!pair) continue;

    const [pk, pv] = pair;

    if (pk === fieldKey(f, 'severity', 'Severity')) {
      action.severity = enumTok(maps.severity, pv, 'medium');
    } else if (pk === fieldKey(f, 'phase', 'Phase')) {
      action.phase = cleanVal(pv);
    } else if (pk === fieldKey(f, 'effort', 'Effort')) {
      action.effort = enumTok(maps.effort, pv, 'M');
    } else if (pk === fieldKey(f, 'impact', 'Impact')) {
      const scopeMatch = pv.match(/\(([^)]+)\)\s*$/);
      const imp = pv.replace(/\s*\([^)]*\)\s*$/, '').trim();

      action.impact = enumTok(maps.impact, imp, 'medium');
      if (scopeMatch) {
        action.impactScope = enumTok(maps.impactScope, scopeMatch[1], scopeMatch[1].trim());
      }
    } else if (pk === fieldKey(f, 'owner', 'Owner')) {
      action.owner = enumTok(maps.owner, pv, 'dev');
    }
  }
}

function applyPlanField(action, key, val, f, maps) {
  if (key === fieldKey(f, 'evidence', 'Evidence')) {
    action.evidence = enumTok(maps.evidence, val.split('.')[0], 'direct');
  } else if (key === fieldKey(f, 'horizon', 'Horizon')) {
    action.horizon = enumTok(maps.horizon, val, 'medium term');
  } else if (key === fieldKey(f, 'stage', 'Stage')) {
    action.stage = enumTok(maps.stage, val, 'structure');
  } else if (key === fieldKey(f, 'source', 'Source')) {
    action.source = cleanVal(val);
  } else if (key === fieldKey(f, 'fixKind', 'Fix kind')) {
    action.fixKind = enumTok(maps.fixKind, val, 'markup');
  } else if (key === fieldKey(f, 'location', 'Location')) {
    action.location = cleanVal(val);
  } else if (key === fieldKey(f, 'currentTarget', 'Current → target')) {
    const arrow = val.split('→');

    action.current = (arrow[0] ?? '').trim();
    action.target = cleanVal(arrow.slice(1).join('→'));
  } else if (key === fieldKey(f, 'why', 'Why')) {
    action.why = val;
  } else if (key === fieldKey(f, 'fix', 'Fix')) {
    action.fix = val;
  } else if (key === fieldKey(f, 'decision', 'Decision')) {
    action.decision = cleanVal(val);
  } else if (key === fieldKey(f, 'dependsOn', 'Depends on')) {
    action.dependsOn = cleanVal(val).toLowerCase();
  } else if (key === fieldKey(f, 'verify', 'Verify')) {
    action.verify = action.verify ? `${action.verify} ${val}` : val;
  }
}

function parsePlan(lines, L, maps) {
  const f = L.fields ?? {};
  const actions = [];
  let current = null;
  let fenced = false;

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;

    if (line.startsWith('### ')) {
      const m = line
        .slice(4)
        .trim()
        .match(/^(P\d+)[.:]\s*(.+)$/i);

      if (m) {
        if (current) actions.push(current);
        current = emptyAction(m[1].toLowerCase(), m[2].trim());
        continue;
      }
    }

    if (!current) continue;

    const trimmed = line.trim();

    if (!trimmed.startsWith('- ')) continue;

    const body = trimmed.slice(2).trim();
    const pair = splitColon(body);

    if (!pair) continue;

    const [key, val] = pair;

    if (key === fieldKey(f, 'severity', 'Severity')) {
      applyPlanMetaLine(current, body, f, maps);
    } else {
      applyPlanField(current, key, val, f, maps);
    }
  }

  if (current) actions.push(current);

  return actions;
}

function parseMarkdownTables(lines) {
  const tables = [];
  let current = null;

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());

      if (!current) {
        current = { headers: cells, rows: [] };
      } else if (cells.every((c) => /^:?-+:?$/.test(c))) {
        continue;
      } else {
        current.rows.push(cells);
      }
    } else if (current) {
      tables.push(current);
      current = null;
    }
  }

  if (current) tables.push(current);

  return tables;
}

function parseChecks(lines, L, maps) {
  const noneVal = cleanVal(L.values?.none ?? 'none').toLowerCase();
  const tables = parseMarkdownTables(lines);

  if (tables.length === 0) return [];

  return tables[0].rows.map((cells) => {
    const slug = unquoteCode(cells[0] ?? '');
    const result = enumTok(maps.result, cells[1] ?? '', 'insufficient');
    const evidence = enumTok(maps.evidence, cells[2] ?? '', 'insufficient');
    const planRaw = (cells[3] ?? '').trim();
    const plan =
      !planRaw || planRaw.toLowerCase() === noneVal
        ? []
        : [...planRaw.matchAll(/P\d+/gi)].map((m) => m[0].toLowerCase());
    const basis = enumTok(maps.basis, cells[4] ?? '', 'rule');
    const note = (cells[5] ?? '').trim();

    return {
      slug,
      result,
      evidence,
      plan,
      basis,
      ...(note ? { note } : {}),
    };
  });
}

function stripSeoSuffix(rest, seoScoreLabel) {
  const m = rest.match(/^(.*?)(?:,\s*)?([^,]*?)\s+\d+\.?$/);

  if (!m) return rest;

  const label = m[2].trim().toLowerCase();

  if (label === seoScoreLabel.toLowerCase() || label === 'seo score') {
    return m[1].trim();
  }

  return rest;
}

function parseSample(lines, L) {
  const roleMap = reverseMap(L.enums?.role);
  const seoScoreLabel = L.fields?.seoScore ?? 'SEO score';
  const sample = [];
  let sampleSentence = '';

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) continue;

    if (trimmed.startsWith('- ')) {
      const full = trimmed.match(/^-\s*`([^`]+)`:\s*([^,]+),\s*([^,]+),\s*(.+)$/);

      if (full) {
        const role = enumTok(roleMap, full[1], full[1]);
        const url = full[2].trim();
        const template = full[3].trim();
        const rest = full[4].trim();
        const seoMatch = rest.match(/(\d+)\.?$/);

        sample.push({
          role,
          url,
          template,
          status: stripSeoSuffix(rest, seoScoreLabel),
          seo: seoMatch ? seoMatch[1] : '',
        });
      } else {
        const short = trimmed.match(/^-\s*`([^`]+)`:\s*(.+)$/);

        if (short) {
          const role = enumTok(roleMap, short[1], short[1]);

          sample.push({
            role,
            url: '',
            template: '',
            status: short[2].trim(),
            seo: '',
          });
        }
      }
    } else if (!trimmed.startsWith('#')) {
      sampleSentence = trimmed;
    }
  }

  return { sample, sampleSentence };
}

function strikingDistanceRow(row) {
  const query = unquoteCode(row[0] ?? '');

  if (row.length >= 4) {
    return {
      query,
      page: '',
      clicks: row[1] ?? '',
      impressions: row[2] ?? '',
      position: row[3] ?? '',
    };
  }

  return {
    query,
    page: row[1] ?? '',
    clicks: '',
    impressions: '',
    position: row[2] ?? '',
  };
}

function parseGsc(lines, L) {
  const f = L.fields ?? {};
  const subsections = [
    [f.auditedUrl ?? 'Audited URL', 'auditedUrl'],
    [f.site ?? 'Site', 'site'],
    [f.strikingDistance ?? 'Striking distance', 'strikingDistance'],
    [f.inspections ?? 'Inspections', 'inspections'],
    [f.sliceErrors ?? 'Slice errors', 'sliceErrors'],
  ];
  const isSubHeader = (trimmed) => subsections.some(([label]) => trimmed.startsWith(`${label}:`));
  const hasTable = lines.some((l) => l.trim().startsWith('|'));
  let summary = '';

  if (hasTable) {
    const introLines = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith('|') || isSubHeader(trimmed)) break;
      if (!trimmed.startsWith('#')) introLines.push(trimmed.replace(/`([^`]+)`/g, '$1'));
    }
    summary = introLines.join(' ');
  } else {
    summary = lines
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && !isSubHeader(l))
      .join(' ');
  }
  const queryPages = [];
  const strikingDistance = [];
  const inspections = [];
  const errors = [];

  let active = null;
  let tableLines = [];

  const flushTable = () => {
    if (!tableLines.length || !active) {
      tableLines = [];
      return;
    }

    const parsed = parseMarkdownTables(tableLines)[0];

    tableLines = [];
    if (!parsed) return;

    for (const row of parsed.rows) {
      if (active === 'auditedUrl') {
        queryPages.push({
          scope: 'audited',
          query: unquoteCode(row[0] ?? ''),
          page: '',
          clicks: row[1] ?? '',
          impressions: row[2] ?? '',
          position: row[3] ?? '',
        });
      } else if (active === 'site') {
        queryPages.push({
          scope: 'site',
          query: unquoteCode(row[0] ?? ''),
          page: row[1] ?? '',
          clicks: row[2] ?? '',
          impressions: row[3] ?? '',
          position: row[4] ?? '',
        });
      } else if (active === 'strikingDistance') {
        strikingDistance.push(strikingDistanceRow(row));
      } else if (active === 'inspections') {
        inspections.push({
          url: row[0] ?? '',
          verdict: row[1] ?? '',
          coverage: row[2] ?? '',
          note: row[3] ?? '',
        });
      } else if (active === 'sliceErrors') {
        errors.push({
          slice: row[0] ?? '',
          reason: row[1] ?? '',
        });
      }
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      tableLines.push(trimmed);
      continue;
    }

    flushTable();

    const matched = subsections.find(([label]) => trimmed.startsWith(`${label}:`));

    if (matched) active = matched[1];
  }

  flushTable();

  return { summary, queryPages, strikingDistance, inspections, errors };
}

function parseRecurrence(lines) {
  const items = [];
  const checkChanges = [];
  let inCheckChanges = false;

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) continue;
    if (trimmed.startsWith('### ')) {
      inCheckChanges = true;
      continue;
    }
    if (trimmed.startsWith('- ')) {
      const text = trimmed.slice(2).trim();

      if (inCheckChanges) checkChanges.push(text);
      else items.push(text);
    }
  }

  return items.length || checkChanges.length ? { items, checkChanges } : null;
}

function parseLimits(lines, preamble, L) {
  const f = L.fields ?? {};
  const cutsLabel = `${f.cuts ?? 'Cuts'}:`;
  const limits = [];
  let cuts = '';

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) continue;

    if (trimmed.startsWith(cutsLabel)) {
      cuts = trimmed;
      continue;
    }

    limits.push(trimmed);
  }

  const brandIdx = preamble.findIndex((l) =>
    l.trim().startsWith(`${f.brandAuthority ?? 'Brand authority'}:`),
  );
  const outcome = brandIdx !== -1 && preamble[brandIdx + 1] ? preamble[brandIdx + 1].trim() : '';

  return {
    limits,
    cuts,
    notices: outcome ? { outcome } : {},
  };
}

/**
 * Parses `audit-report.md` using the run label map into the normalized prose structure
 * consumed by `fill-audit-html.mjs` and `previous-run.mjs`.
 */
export function parseAuditMarkdown(md, labels = builtInLabels('en')) {
  const L = labels ?? builtInLabels('en');
  const maps = {
    severity: reverseMap(L.enums?.severity),
    evidence: reverseMap(L.enums?.evidence),
    confidence: reverseMap(L.enums?.confidence),
    impact: reverseMap(L.enums?.impact),
    impactScope: reverseMap(L.enums?.impactScope),
    effort: reverseMap(L.enums?.effort),
    owner: reverseMap(L.enums?.owner),
    horizon: reverseMap(L.enums?.horizon),
    stage: reverseMap(L.enums?.stage),
    fixKind: reverseMap(L.enums?.fixKind),
    result: reverseMap(L.enums?.result),
    basis: reverseMap(L.enums?.basis),
  };

  const { preamble, sections } = splitSections(md, L);
  const f = L.fields ?? {};
  const brandLine = extractField(preamble, f.brandAuthority ?? 'Brand authority');
  const brand = parseBrandParts(brandLine, L);
  const context = parseContext(preamble, L);
  const works = parseWorks(sections.get('whatWorks') ?? [], L);
  const wrong = parseIssues(sections.get('whatIsWrong') ?? [], L, maps);
  const improve = parseIssues(sections.get('whatToImprove') ?? [], L, maps);
  const priority = parsePriority(sections.get('priority') ?? [], L, maps);
  const actions = parsePlan(sections.get('plan') ?? [], L, maps);
  const checks = parseChecks(sections.get('checks') ?? [], L, maps);
  const { sample, sampleSentence } = parseSample(sections.get('sampleCoverage') ?? [], L);
  const gsc = parseGsc(sections.get('searchConsole') ?? [], L);
  const recurrence = parseRecurrence(sections.get('recurrence') ?? []);
  const { limits, cuts, notices } = parseLimits(sections.get('evidenceLimits') ?? [], preamble, L);

  return {
    lang: L.lang ?? 'en',
    context,
    works,
    wrong,
    improve,
    priority,
    actions,
    checks,
    sample,
    sampleSentence,
    gsc,
    ...(recurrence ? { recurrence } : {}),
    limits,
    cuts,
    notices,
    ...(brand ? { brand } : {}),
  };
}
