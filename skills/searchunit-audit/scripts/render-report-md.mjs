import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { evidenceLimits, workstreamSections } from './audit-sections.mjs';
import { SITE_TYPE_BANDS } from './audit-vocabulary.mjs';
import {
  BRAND_PARTS,
  BRAND_WEIGHT,
  COMPONENT_WEIGHTS,
  brandAuthorityScore,
  overallWithBrand,
} from './brand-authority.mjs';
import { loadLabels, primaryTag } from './labels.mjs';
import { pageKey } from './page-key.mjs';

// Renders `$RUN/audit-report.md` deterministically from `$WORK` artifacts + `$WORK/editorial.json`.
// Leaves `## Technical Appendix` out so Step 8 (`fill-audit-html.mjs`) appends it once.
// Usage: render-report-md.mjs --work <$WORK> --out <$RUN/audit-report.md> [--editorial <$WORK/editorial.json>]
const PHASE_RANK = { 1: 0, 2: 1, 3: 2 };
const STAGE_RANK = { crawl: 0, trust: 1, structure: 2, depth: 3, extraction: 4 };
const IMPACT_RANK = { high: 0, medium: 1, low: 2 };
const EFFORT_RANK = { S: 0, M: 1, L: 2 };
const LOW_PLAN_CAP = 6;

function argValue(args, name) {
  const index = args.indexOf(name);
  const value = index === -1 ? undefined : args[index + 1];

  return value === undefined || value.startsWith('--') ? null : value;
}

function readJsonIfPresent(path) {
  if (!path || !existsSync(path)) return null;

  return JSON.parse(readFileSync(path, 'utf8'));
}

function enumWord(labels, group, token) {
  return labels.enums?.[group]?.[token] ?? token;
}

function prep(lang) {
  const p = primaryTag(lang);

  if (p === 'pt') return 'para';
  if (p === 'es') return 'para';

  return 'for';
}

function cutValues(cli) {
  const page = cli.discovery?.auditedPage ?? {};
  const { headings = {}, images = {} } = page;
  const flag = (cut) => (cut === true ? 'truncated' : 'complete');
  const headingCut = (count, list) => (count ?? 0) > (list?.length ?? 0);
  const stateOf = ({ status, reason }) =>
    status === 'ok' ? 'ok' : `${status} ${reason ?? ''}`.trim();
  const values = {
    main: flag(page.mainTextTruncated),
    sitemap: flag(cli.discovery?.sitemap?.urlsTruncated),
    links: flag(page.internalLinksTruncated),
    outbound: flag(page.outboundLinksTruncated),
    headings: flag(
      headingCut(headings.h2NonEmpty, headings.h2) || headingCut(headings.h3NonEmpty, headings.h3),
    ),
    images: flag((images.total ?? 0) > (images.items?.length ?? 0)),
    citability: flag(page.citability?.blocksTruncated),
    llms: flag(cli.discovery?.llmsTxt?.linksTruncated),
  };

  if (cli.discovery?.renderedPage != null) values.render = stateOf(cli.discovery.renderedPage);
  if (cli.lighthouse != null) values.lighthouse = stateOf(cli.lighthouse);

  return values;
}

function formatCutsLine(cli, labels) {
  const values = cutValues(cli);
  const parts = Object.entries(values).map(([token, val]) => {
    if (token === 'render' || token === 'lighthouse') {
      return `${token} ${val === 'ok' ? 'ok' : `\`${val}\``}`;
    }

    return `${token} ${enumWord(labels, 'cut', val)}`;
  });

  return `${labels.fields.cuts}: ${parts.join('. ')}.`;
}

function escapeRe(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseBrandLine(brandValue, labels) {
  if (!brandValue || /^not measured/i.test(brandValue.trim())) return null;

  const naLocal = labels?.values?.notAvailable;
  const naRegex = naLocal && naLocal !== 'n/a' ? `n/a|${escapeRe(naLocal)}` : 'n/a';
  const parts = {};

  for (const [name] of BRAND_PARTS) {
    const localLabel = labels?.brandParts?.[name];
    const nameGroup =
      localLabel && localLabel !== name
        ? `(?:${escapeRe(name)}|${escapeRe(localLabel)})`
        : escapeRe(name);
    const match = brandValue.match(new RegExp(`${nameGroup}\\s+(\\d+|${naRegex})`, 'iu'));

    if (!match) return null;

    parts[name] = /^\d+$/.test(match[1]) ? Number(match[1]) : null;
  }

  return parts;
}

function formatBrandLine(brandText, cli, labels) {
  const parts = parseBrandLine(brandText, labels);

  if (parts == null) return `${labels.values.notMeasured}.`;

  const score = brandAuthorityScore(parts);
  const overall = overallWithBrand(cli.scores?.breakdown, score);
  const partStr = BRAND_PARTS.map(([key]) => {
    const label = labels.brandParts?.[key] ?? key;
    const val = parts[key] == null ? labels.values.notAvailable : String(parts[key]);

    return `${label} ${val}`;
  }).join(', ');

  return `${score} (${partStr}). ${labels.fields.overallWithBrand}: ${overall}.`;
}

function formatBreakdownTable(cli, brandParts, labels) {
  const c = labels.columns;
  const rows = [];
  const breakdown = cli.scores?.breakdown ?? [];
  const brandMeasured = brandParts != null;

  for (const comp of breakdown) {
    const name = enumWord(labels, 'component', comp.component);
    const score = comp.score == null ? labels.values.notAvailable : String(comp.score);
    const weight = brandMeasured
      ? comp.score == null
        ? labels.values.notCounted
        : (COMPONENT_WEIGHTS[comp.component] ?? comp.weight ?? 0).toFixed(2)
      : Number(comp.weight ?? 0).toFixed(2);
    const ev = enumWord(labels, 'evidence', comp.evidence_type ?? 'insufficient');

    rows.push(`| ${name} | ${score} | ${weight} | ${ev} |`);
  }

  const overviewName = enumWord(labels, 'component', 'overview');
  const overviewScore =
    cli.kindScores?.overview?.value ?? cli.scores?.overall ?? labels.values.notAvailable;

  rows.push(
    `| ${overviewName} | ${overviewScore} | — | ${enumWord(labels, 'evidence', cli.scores?.evidence_quality ?? 'mixed')} |`,
  );

  const confName = enumWord(labels, 'component', 'cliConfidence');
  const confLabel = enumWord(labels, 'confidence', cli.scores?.confidence ?? 'medium');

  rows.push(`| ${confName} | ${confLabel} | — | — |`);

  if (brandMeasured) {
    const score = brandAuthorityScore(brandParts);

    rows.push(
      `| ${labels.ui['Brand authority']} | ${score} | ${BRAND_WEIGHT.toFixed(2)} | ${enumWord(labels, 'evidence', 'proxy')} |`,
    );
  } else {
    rows.push(
      `| ${labels.ui['Brand authority']} | ${labels.values.notMeasured} | ${labels.values.notCounted} | ${enumWord(labels, 'evidence', 'insufficient')} |`,
    );
  }

  return [
    `| ${c.component} | ${c.score} | ${c.weight} | ${c.evidence} |`,
    '| --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

function formatExpectedBand(cli, businessType, labels) {
  const siteType = cli.discovery?.siteType ?? 'Undefined';
  const effectiveType = siteType === 'Undefined' && businessType === 'agency' ? 'agency' : siteType;
  const band = SITE_TYPE_BANDS[effectiveType];
  const p = prep(labels.lang);

  if (band) return `${band[0]}-${band[1]} ${p} ${effectiveType}.`;

  return `${labels.values.none} ${p} ${effectiveType}.`;
}

function formatPreviousAndDelta(diff, labels) {
  const f = labels.fields;
  const none = labels.values.none;

  if (diff == null) {
    return [`${f.previousRun}: ${none}.`, `${f.delta}: ${none}.`];
  }

  const hashText = enumWord(labels, 'hashState', diff.hash);
  const r = diff.readiness?.before ?? {};
  const blockers = diff.blockersBefore?.length
    ? diff.blockersBefore.map((id) => `\`${id}\``).join(', ')
    : none;
  const fieldPart = (key, label) => {
    const fld = diff.fields?.[key];

    if (!fld || fld.before == null) return `${label}: ${none}.`;
    if (fld.same) return `${label}: ok.`;

    return `${label}: ${JSON.stringify(String(fld.before))}.`;
  };
  const words = diff.fields?.words ?? {};
  const wordsText =
    words.before == null
      ? `${labels.ui.Words}: ${none}.`
      : words.same
        ? `${labels.ui.Words}: ${words.before}.`
        : `${labels.ui.Words}: ${words.before} → ${words.after}.`;

  const prevLine = [
    `${f.previousRun}: ${diff.dir}`,
    `${hashText}.`,
    `${r.overview ?? none} / ${r.geo ?? none} / ${r.seo ?? none}.`,
    `Blockers: ${blockers}.`,
    fieldPart('title', labels.ui.Title),
    fieldPart('h1', 'H1'),
    wordsText,
    fieldPart('canonical', labels.ui.Canonical),
  ].join(' ');

  const signed = (n) => (n > 0 ? `+${n}` : String(n ?? 0));
  const d = diff.delta ?? {};
  const cause = enumWord(labels, 'deltaCause', diff.cause);
  const verClause = diff.cliVersion?.changed
    ? ` (${diff.cliVersion.before ?? none} → ${diff.cliVersion.after})`
    : '';
  const deltaLine = `${f.delta}: overview ${signed(d.overview)}, geo ${signed(d.geo)}, seo ${signed(d.seo)}. ${cause}${verClause}.`;

  return [prevLine, deltaLine];
}

function formatQueryAndIndexation(contextFacts, labels) {
  const f = labels.fields;
  const q = contextFacts?.query;
  const queryLine = q
    ? `${f.query}: ${q.assumed ? `${labels.values.assumption}. ` : ''}${q.value}`
    : `${f.query}: ${labels.values.none}.`;
  const idx = contextFacts?.indexation;
  let idxValue = `${labels.values.none}.`;

  if (idx?.source === 'gsc-inspect') {
    idxValue = `Search Console: ${idx.verdict ?? 'VERDICT_UNSPECIFIED'}, "${idx.coverageState ?? ''}", ${idx.indexingState ?? ''}, ${idx.crawledAs ?? ''}, ${idx.lastCrawlTime ?? ''}, rich results ${idx.richResultsVerdict ?? ''}.`;
  } else if (idx) {
    idxValue = `HTTP ${idx.statusCode ?? labels.values.none}, robots ${idx.robots ?? labels.values.none}, canonical ${idx.canonical ?? labels.values.none}.`;
  }

  return [queryLine, `${f.indexation}: ${idxValue}`];
}

function formatSampleCoverage(cli, manifest, labels) {
  const page = cli.discovery?.auditedPage ?? {};
  const primaryTemplate = enumWord(
    labels,
    'template',
    page.pageKind ?? cli.discovery?.pageKind ?? 'Undefined',
  );
  const primaryScore = cli.kindScores?.seo?.value ?? labels.values.notAvailable;
  const lines = [
    `- \`primary\`: ${page.url ?? cli.url}, ${primaryTemplate}, HTTP ${page.statusCode ?? '?'}, ${labels.fields.seoScore} ${primaryScore}.`,
  ];

  for (const ctx of manifest?.contexts ?? []) {
    const roleLabel = ctx.role;
    const tpl = enumWord(labels, 'template', ctx.template ?? 'Undefined');
    const http = ctx.httpStatus ?? ctx.status ?? '?';
    const score = ctx.seoScore ?? labels.values.notAvailable;
    const extra = ctx.role === 'contrast' ? ` ${labels.sentences.contrastRow}` : '';

    lines.push(
      `- \`${roleLabel}\`: ${ctx.finalUrl}, ${tpl}, HTTP ${http}, ${labels.fields.seoScore} ${score}.${extra}`,
    );
  }

  for (const skip of manifest?.skipped ?? []) {
    if (skip.note?.startsWith('not sampled')) {
      lines.push(`- \`${skip.role}\`: ${labels.values.notSampled} (${skip.note}).`);
    }
  }

  lines.push('', labels.sentences.sample);

  return lines.join('\n');
}

function formatRecurrence({ cli, previousCli, merged, orderedPlan, labels }) {
  if (previousCli == null) {
    return labels.sentences.noPreviousRun;
  }

  const prevMap = new Map();

  for (const f of previousCli.findings ?? []) {
    const sev = f.severity ?? f.status;

    if (sev === 'fail' || sev === 'warn') prevMap.set(f.id, sev);
  }

  const currMap = new Map();

  for (const f of cli.findings ?? []) {
    const sev = f.severity ?? f.status;

    if (sev === 'fail' || sev === 'warn') currMap.set(f.id, sev);
  }

  const allIds = [...new Set([...prevMap.keys(), ...currMap.keys()])];
  const planByCliId = new Map();

  for (const entry of orderedPlan) {
    for (const id of entry.cliIds ?? []) planByCliId.set(id, entry.planId);
  }

  const dismissedMap = new Map(
    (merged?.dismissed ?? []).map((d) => [d.cli_id, d.rationale || d.reason || '']),
  );
  const lines = [];

  for (const id of allIds) {
    const prev = prevMap.get(id);
    const curr = currMap.get(id);
    let state = 'recurring';

    if (!prev && curr) state = 'new';
    else if (prev && !curr) state = 'resolved';
    else if (prev === 'warn' && curr === 'fail') state = 'worsened';
    else if (prev === 'fail' && curr === 'warn') state = 'improved';

    const stateLabel = enumWord(labels, 'recurrence', state);
    const planId = planByCliId.get(id);

    if (planId) {
      lines.push(`- \`${id}\`: ${stateLabel}. ${labels.fields.plan}: ${planId}.`);
    } else {
      const reason =
        dismissedMap.get(id) || (state === 'resolved' ? `${stateLabel}.` : 'Advisory.');

      lines.push(
        `- \`${id}\`: ${stateLabel}. ${labels.fields.plan}: ${labels.values.none}. ${reason}`,
      );
    }
  }

  if (lines.length === 0) lines.push(labels.values.emptyList);

  const checkChanges = merged?.checkChanges ?? [];

  if (checkChanges.length > 0) {
    lines.push('', `### ${labels.sections.checkChanges}`, '');

    for (const ch of checkChanges) {
      const kind = enumWord(labels, 'changeKind', ch.kind ?? 'correction');
      const from = enumWord(labels, 'result', ch.from);
      const to = enumWord(labels, 'result', ch.to);

      lines.push(`- \`${ch.slug}\`: ${from} → ${to}. ${kind}: ${ch.rationale}`);
    }
  }

  return lines.join('\n');
}

function orderPlanItems(items) {
  const phaseOf = (item) => {
    if (item.phase) return String(item.phase);
    if (item.severity === 'critical' || item.severity === 'high') return '1';
    if (item.impact === 'high' && item.effort === 'S') return '1';
    if (item.impact === 'high' || item.impact === 'medium') return '2';

    return '3';
  };

  const sorted = [...(items ?? [])].sort((a, b) => {
    return (
      (PHASE_RANK[phaseOf(a)] ?? 9) - (PHASE_RANK[phaseOf(b)] ?? 9) ||
      (STAGE_RANK[a.stage] ?? 9) - (STAGE_RANK[b.stage] ?? 9) ||
      (IMPACT_RANK[a.impact] ?? 9) - (IMPACT_RANK[b.impact] ?? 9) ||
      (EFFORT_RANK[a.effort] ?? 9) - (EFFORT_RANK[b.effort] ?? 9)
    );
  });

  let lowCount = 0;

  return sorted.map((item, idx) => {
    const isLow = item.severity === 'low';

    if (isLow) lowCount += 1;

    return {
      ...item,
      phase: phaseOf(item),
      planId: `P${idx + 1}`,
      optional: item.optional ?? (isLow && lowCount > LOW_PLAN_CAP),
    };
  });
}

function formatFindingsSection(items, labels) {
  if (!items.length) return labels.values.emptyList;

  const f = labels.fields;

  return items
    .map((item) => {
      const sev = enumWord(labels, 'severity', item.severity);
      const ev = enumWord(labels, 'evidence', item.evidence);
      const conf = enumWord(labels, 'confidence', item.confidence ?? 'medium');
      const cliIds = item.cliIds?.length
        ? item.cliIds.map((id) => `\`${id}\``).join(', ')
        : labels.values.none;

      return [
        `### ${item.title}`,
        '',
        `- ${f.severity}: ${sev}`,
        `- ${f.evidence}: ${ev}`,
        `- ${f.confidence}: ${conf}`,
        `- ${f.plan}: ${item.planId}`,
        `- ${f.cliIds}: ${cliIds}`,
        `- ${f.affected}: ${item.affected}`,
        ...(item.trust ? [`- ${f.trust}: ${enumWord(labels, 'trust', item.trust)}`] : []),
        '',
        item.summary,
      ].join('\n');
    })
    .join('\n\n');
}

function formatPlanSection(orderedPlan, cli, labels) {
  if (!orderedPlan.length) return labels.values.emptyList;

  const f = labels.fields;
  const lowConfidence = cli.scores?.confidence === 'low';

  return orderedPlan
    .map((item) => {
      const prefix = item.optional ? `${labels.values.optional}: ` : '';
      const fixText =
        lowConfidence && !item.fix.startsWith(labels.values.verifyFirst)
          ? `${labels.values.verifyFirst}: ${item.fix}`
          : item.fix;
      const verifyLines = (item.verify ?? []).map((v) => `- ${f.verify}: ${v}`);
      const deps = item.dependsOn?.length ? item.dependsOn.join(', ') : labels.values.none;
      const sourceIds = item.cliIds?.length
        ? item.cliIds.map((id) => `\`${id}\``).join(', ')
        : labels.values.none;
      const rawExample = typeof item.example === 'string' ? item.example.trim() : '';
      const exampleVal =
        !rawExample || /^(not needed|none)\.?$/i.test(rawExample)
          ? `${labels.values.notNeeded}.`
          : rawExample;
      const exampleLine = /^(```|~~~)/.test(exampleVal.trim())
        ? `- ${f.example}:\n\n${exampleVal}`
        : `- ${f.example}: ${exampleVal}`;
      const metaLine = [
        `${f.severity}: ${enumWord(labels, 'severity', item.severity)}`,
        `${f.phase}: ${item.phase}`,
        `${f.effort}: ${enumWord(labels, 'effort', item.effort)}`,
        `${f.impact}: ${enumWord(labels, 'impact', item.impact)} (${enumWord(labels, 'impactScope', item.impactScope ?? 'both')})`,
        `${f.owner}: ${enumWord(labels, 'owner', item.owner)}`,
      ].join('. ');
      const lines = [
        `### ${item.planId}. ${prefix}${item.title}`,
        '',
        `- ${metaLine}.`,
        `- ${f.evidence}: ${enumWord(labels, 'evidence', item.evidence)}.`,
        `- ${f.horizon}: ${enumWord(labels, 'horizon', item.horizon)}`,
        `- ${f.stage}: ${enumWord(labels, 'stage', item.stage)}`,
        `- ${f.source}: ${sourceIds}`,
        `- ${f.fixKind}: ${enumWord(labels, 'fixKind', item.fixKind)}`,
        `- ${f.location}: ${item.location}`,
        `- ${f.currentTarget}: ${item.current} → ${item.target}`,
        `- ${f.why}: ${item.why}`,
        `- ${f.fix}: ${fixText}`,
        `- ${f.decision}: ${item.decision || `${labels.values.none}.`}`,
        exampleLine,
        `- ${f.dependsOn}: ${deps}`,
        ...verifyLines,
        `- ${f.confidence}: ${enumWord(labels, 'confidence', item.confidence)}`,
      ];

      return lines.join('\n');
    })
    .join('\n\n');
}

function formatReauditSection(orderedPlan, cli, manifest, labels) {
  const publicBin = manifest?.bin?.startsWith('npx') ? 'npx --yes @searchunit/cli' : 'searchunit';
  const primaryUrl = cli.discovery?.auditedPage?.url ?? cli.url;
  const commands = new Set([`${publicBin} audit "${primaryUrl}" --agent --silent`]);
  const roleUrl = new Map((manifest?.contexts ?? []).map((c) => [c.role, c.finalUrl]));
  const checklist = [];

  for (const item of orderedPlan) {
    for (const v of item.verify ?? []) {
      const seoMatch = v.match(/^seo-check\s+([a-z0-9-]+):/i);

      if (seoMatch && roleUrl.has(seoMatch[1])) {
        commands.add(`${publicBin} seo-check "${roleUrl.get(seoMatch[1])}" --agent --silent`);
      }

      if (/^gsc:/i.test(v)) {
        commands.add(`${publicBin} gsc "${primaryUrl}" --agent --silent`);
      }

      checklist.push(`- ${item.planId}: ${v}`);
    }
  }

  return [
    ...[...commands].map((cmd) => `- \`${cmd}\``),
    '',
    ...(checklist.length ? checklist : [labels.values.emptyList]),
  ].join('\n');
}

function defaultCheckNote(row, labels) {
  if (row.reuseNote && row.previous?.lang === labels.lang && row.previous?.note) {
    return row.previous.note;
  }

  const formatMention = (m) => (/^[a-z0-9-]+:[a-z0-9_:-]+$/i.test(m) ? `\`${m}\`` : m);
  const mentions = (row.mention ?? []).map((m) => formatMention(String(m))).filter(Boolean);
  const mentionSuffix = mentions.length ? ` (${mentions.join(', ')})` : '';
  const resultLabel = enumWord(labels, 'result', row.result ?? 'insufficient');
  const code = row.reasonCode ?? row.slug;
  const reasonNote = labels.reasonNotes?.[code];
  const base =
    row.rationale ||
    (reasonNote
      ? `${reasonNote}${mentionSuffix}.`
      : `\`${code}\`: ${resultLabel}${mentionSuffix}.`);

  if (row.verification?.verdict === 'corrected' || row.verification?.verdict === 'insufficient') {
    return `${base} ${labels.sentences.correctedNote}${row.verification.reason ?? ''}`.trim();
  }

  return base;
}

function formatChecksSection(merged, orderedPlan, editorial, labels) {
  const c = labels.columns;
  const planBySlug = new Map();

  for (const item of orderedPlan) {
    for (const slug of item.slugs ?? []) {
      if (!planBySlug.has(slug)) planBySlug.set(slug, item.planId);
    }
  }

  const rowsBySlug = new Map((merged?.checks ?? []).map((r) => [r.slug, r]));
  const allSlugs = workstreamSections().flatMap((s) => s.slugs);
  const customNotes = editorial?.checkNotes ?? {};
  const lines = [
    `| ${c.slug} | ${c.result} | ${c.evidence} | ${c.plan} | ${c.basis} | ${c.note} |`,
    '| --- | --- | --- | --- | --- | --- |',
  ];

  for (const slug of allSlugs) {
    const row = rowsBySlug.get(slug) ?? {
      slug,
      result: 'insufficient',
      evidence: 'insufficient',
      basis: 'judgment',
    };
    const resLabel = enumWord(labels, 'result', row.result);
    const evLabel = enumWord(labels, 'evidence', row.evidence);
    const planLabel = planBySlug.get(slug) ?? labels.values.none;
    const basisLabel = enumWord(labels, 'basis', row.basis);
    let note = (customNotes[slug] ?? defaultCheckNote(row, labels)).replace(/\|/g, '\\|');

    if (
      row.result === 'observed' &&
      planLabel === labels.values.none &&
      !note.startsWith(labels.sentences.noAction)
    ) {
      note = `${labels.sentences.noAction}${note}`;
    }

    lines.push(
      `| \`${slug}\` | ${resLabel} | ${evLabel} | ${planLabel} | ${basisLabel} | ${note} |`,
    );
  }

  return lines.join('\n');
}

function formatGscSection(cli, manifest, gscPerf, gscInspect, labels) {
  if (manifest?.gsc?.status !== 'used' || gscPerf?.status !== 'ok') {
    const reason = manifest?.gsc?.reason ?? 'not-run';

    return `${labels.fields.searchConsole}: ${enumWord(labels, 'gsc', 'not used')} (\`${reason}\`). ${labels.sentences.gscNotUsed}`;
  }

  const f = labels.fields;
  const c = labels.columns;
  const auditedKey = pageKey(cli.url);
  const win = gscPerf.window ?? {};
  const parts = [
    `\`${gscPerf.siteUrl ?? cli.url}\` (${win.startDate ?? ''} → ${win.endDate ?? ''}).`,
    '',
  ];

  const pqRows =
    (gscPerf.pageQueries?.pages ?? []).find((p) => pageKey(p.url) === auditedKey)?.rows ?? [];
  const qpRows = gscPerf.queryPages?.rows ?? [];
  const auditedMap = new Map();

  for (const r of pqRows) {
    if (r?.keys?.[0]) auditedMap.set(r.keys[0], r);
  }

  for (const r of qpRows) {
    if (pageKey(r?.keys?.[1]) === auditedKey && r?.keys?.[0] && !auditedMap.has(r.keys[0])) {
      auditedMap.set(r.keys[0], r);
    }
  }

  parts.push(`${f.auditedUrl}:`, '');

  if (auditedMap.size === 0) {
    parts.push(labels.sentences.noAuditedUrlGsc, '');
  } else {
    parts.push(
      `| ${c.query} | ${c.clicks} | ${c.impressions} | ${c.position} |`,
      '| --- | --- | --- | --- |',
    );
    for (const [q, r] of auditedMap) {
      parts.push(
        `| \`${q}\` | ${r.clicks ?? 0} | ${r.impressions ?? 0} | ${Number(r.position ?? 0).toFixed(1)} |`,
      );
    }
    parts.push('');
  }

  parts.push(`${f.site}:`, '');

  if (qpRows.length === 0) {
    parts.push(labels.values.emptyList, '');
  } else {
    parts.push(
      `| ${c.query} | ${c.page} | ${c.clicks} | ${c.impressions} | ${c.position} |`,
      '| --- | --- | --- | --- | --- |',
    );
    for (const r of qpRows.slice(0, 5)) {
      const pageLabel =
        pageKey(r.keys?.[1]) === auditedKey ? labels.fields.auditedUrl : r.keys?.[1];

      parts.push(
        `| \`${r.keys?.[0]}\` | ${pageLabel} | ${r.clicks ?? 0} | ${r.impressions ?? 0} | ${Number(r.position ?? 0).toFixed(1)} |`,
      );
    }
    parts.push('');
  }

  const striking = [...auditedMap.entries()].filter(([, r]) => r.position >= 4 && r.position <= 20);

  parts.push(`${f.strikingDistance}:`, '');

  if (striking.length === 0) {
    parts.push(labels.values.emptyList, '');
  } else {
    parts.push(
      `| ${c.query} | ${c.clicks} | ${c.impressions} | ${c.position} |`,
      '| --- | --- | --- | --- |',
    );
    for (const [q, r] of striking) {
      parts.push(
        `| \`${q}\` | ${r.clicks ?? 0} | ${r.impressions ?? 0} | ${Number(r.position ?? 0).toFixed(1)} |`,
      );
    }
    parts.push('');
  }

  const inspections = gscInspect?.inspections ?? [];
  const roleByKey = new Map([
    [auditedKey, 'primary'],
    ...(manifest?.contexts ?? []).map((ctx) => [pageKey(ctx.finalUrl), ctx.role]),
  ]);

  parts.push(`${f.inspections}:`, '');

  if (inspections.length === 0) {
    parts.push(labels.values.emptyList, '');
  } else {
    parts.push(
      `| ${c.role} | ${c.verdict} | ${c.coverage} | ${c.note} |`,
      '| --- | --- | --- | --- |',
    );
    for (const ins of inspections) {
      const role = enumWord(labels, 'role', roleByKey.get(pageKey(ins.url)) ?? 'primary');

      parts.push(
        `| ${role} | ${ins.verdict ?? 'VERDICT_UNSPECIFIED'} | ${ins.coverageState ?? ''} | ${ins.indexingState ?? ''} |`,
      );
    }
    parts.push('');
  }

  const sliceNames = [
    'queries',
    'pages',
    'queryPages',
    'pageQueries',
    'sampledPages',
    'sitemaps',
    'searchAppearance',
    'discover',
    'googleNews',
  ];
  const sliceErrors = sliceNames
    .map((name) => [name, gscPerf[name]?.error])
    .filter(([, err]) => err != null);

  parts.push(`${f.sliceErrors}:`, '');

  if (sliceErrors.length === 0) {
    parts.push(labels.values.emptyList);
  } else {
    parts.push(`| ${c.slice} | ${c.reason} |`, '| --- | --- |');
    for (const [name, err] of sliceErrors) {
      parts.push(`| \`${name}\` | \`${String(err)}\` |`);
    }
  }

  return parts.join('\n');
}

const EVIDENCE_LIMIT_PREFIXES = {
  backlinks: ['Backlinks'],
  'crawl-logs': ['Crawl logs', 'Logs de rastreio', 'Registros de rastreo'],
  crux: ['CrUX'],
  'observed-citations': [
    'Observed citations',
    'Citações observadas',
    'Citacoes observadas',
    'Citas observadas',
  ],
  'gbp-nap': ['GBP/NAP'],
  conversions: ['Conversions', 'Conversões', 'Conversoes', 'Conversiones'],
};

function stripEvidencePrefix(note, slug, localLabel) {
  const prefixes = [localLabel, ...(EVIDENCE_LIMIT_PREFIXES[slug] ?? [])].filter(Boolean);
  let out = String(note ?? '').trim();

  for (const prefix of prefixes) {
    const re = new RegExp(`^${escapeRe(prefix)}\\s*:\\s*`, 'iu');

    if (re.test(out)) {
      out = out.replace(re, '').trim();
      break;
    }
  }

  if (out.length > 0 && /^[a-zà-öø-ÿ]/.test(out)) {
    out = out[0].toUpperCase() + out.slice(1);
  }

  return out;
}

function formatEvidenceLimits({ cli, merged, manifest, editorial, labels }) {
  const f = labels.fields;
  const rowsBySlug = new Map((merged?.checks ?? []).map((r) => [r.slug, r]));
  const customNotes = editorial?.checkNotes ?? {};
  const lines = [];

  for (const { slug } of evidenceLimits()) {
    const label = labels.evidenceLimits[slug];
    const row = rowsBySlug.get(slug);
    const res = enumWord(labels, 'result', row?.result ?? 'insufficient');
    const rawNote = customNotes[slug] ?? (row ? defaultCheckNote(row, labels) : '');
    const note = stripEvidencePrefix(rawNote, slug, label);

    lines.push(`${label}: ${res}. ${note}`.trim());
  }

  for (const tool of manifest?.missingTools ?? []) {
    const toolName = tool.tool === 'chrome' ? 'Chrome' : 'Lighthouse';
    const state = enumWord(labels, 'install', tool.state ?? 'not installed');

    lines.push(`${toolName}: ${state}.`);
  }

  const render = cli.discovery?.renderedPage;

  if (render && render.status && render.status !== 'ok') {
    const reason = render.reason ? `\`${render.reason}\`` : `\`${render.status}\``;

    lines.push(
      `Render (${labels.ui['Chrome render']}): ${enumWord(labels, 'result', 'insufficient')} (${reason}).`,
    );
  }

  const lh = cli.lighthouse;

  if (lh && lh.status && lh.status !== 'ok') {
    const reason = lh.reason ? `\`${lh.reason}\`` : `\`${lh.status}\``;

    lines.push(
      `Lab (${labels.ui.Lighthouse}): ${enumWord(labels, 'result', 'insufficient')} (${reason}; \`lighthouse\` + Chrome).`,
    );
  }

  const v = merged?.verification ?? { confirmed: 0, corrected: 0, insufficient: 0 };
  const verText = labels.sentences.verificationLine
    .replace('{confirmed}', String(v.confirmed))
    .replace('{corrected}', String(v.corrected))
    .replace('{insufficient}', String(v.insufficient))
    .replace(/\b1 (confirmad|corrigid|corregid)as\b/g, '1 $1a');

  lines.push(`${f.verification}: ${verText}`);
  lines.push(labels.sentences.multimodalAbsent);
  lines.push(labels.sentences.method);
  lines.push(formatCutsLine(cli, labels));
  lines.push(labels.sentences.readiness);

  return lines.join('\n');
}

/** Builds the complete `audit-report.md` body (without `## Technical Appendix`). */
export function renderReportMarkdown({
  cli,
  merged,
  labels,
  manifest,
  contextFacts,
  previousDiff,
  previousCli,
  gscPerformance,
  gscInspect,
  brand,
  editorial,
}) {
  const s = labels.sections;
  const f = labels.fields;
  const auditedUrl = cli.discovery?.auditedPage?.url ?? cli.url;
  const auditDate = String(cli.fetchedAt ?? new Date().toISOString()).slice(0, 10);
  const scope = cli.discovery?.auditScope ?? { level: 'page', pagesScored: 1, contextFetches: {} };
  const ctxPairs = Object.entries(scope.contextFetches ?? {})
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  const brandParts = parseBrandLine(brand?.brand, labels);
  const orderedPlan = orderPlanItems(editorial?.items ?? []);
  const wrongItems = orderedPlan.filter((i) => i.bucket === 'wrong');
  const improveItems = orderedPlan.filter((i) => i.bucket === 'improve');
  const [prevLine, deltaLine] = formatPreviousAndDelta(previousDiff, labels);
  const [queryLine, indexLine] = formatQueryAndIndexation(contextFacts, labels);
  const ks = cli.kindScores ?? {};
  const readinessNums = `${ks.overview?.value ?? cli.scores?.overall ?? 0} / ${ks.geo?.value ?? 0} / ${ks.seo?.value ?? 0}`;
  const readinessLabels = `${enumWord(labels, 'band', ks.overview?.band ?? cli.scores?.band ?? 'moderate')} / ${enumWord(labels, 'band', ks.geo?.band ?? 'moderate')} / ${enumWord(labels, 'band', ks.seo?.band ?? 'moderate')}`;
  const sampleCount = 1 + (manifest?.contexts?.length ?? 0);
  const gscUsed = manifest?.gsc?.status === 'used';

  const preamble = [
    `# ${labels.title}: ${auditedUrl}`,
    '',
    `${f.auditDate}: ${auditDate}`,
    `${f.target}: ${auditedUrl}`,
    `${f.scope}: ${enumWord(labels, 'scopeLevel', 'page')}. pagesScored=${scope.pagesScored ?? 1}, ${ctxPairs}.`,
    `${f.market}: ${editorial?.market ?? 'inferred'}`,
    `${f.sample}: ${sampleCount}`,
    `${f.evidenceUsed}: SearchUnit CLI audit --agent${gscUsed ? ', Search Console' : ''}${brandParts ? ', Web search' : ''}`,
    `${f.cliReadiness}: ${readinessNums} (${readinessLabels}).`,
    `${f.expectedBand}: ${formatExpectedBand(cli, editorial?.businessType, labels)}`,
    `${f.brandAuthority}: ${formatBrandLine(brand?.brand, cli, labels)}`,
    labels.sentences.outcome,
    `${f.searchConsole}: ${enumWord(labels, 'gsc', gscUsed ? 'used' : 'not used')}.`,
    `${f.confidence}: ${enumWord(labels, 'confidence', cli.scores?.confidence ?? 'medium')}. ${editorial?.confidenceNote ?? ''}`.trim(),
    prevLine,
    deltaLine,
    queryLine,
    indexLine,
    '',
    formatBreakdownTable(cli, brandParts, labels),
  ].join('\n');

  const worksBody = editorial?.whatWorks?.length
    ? editorial.whatWorks.map((w) => `- ${w}`).join('\n')
    : labels.values.emptyList;
  const priorityBody = orderedPlan.length
    ? orderedPlan
        .map(
          (i, idx) =>
            `${idx + 1}. ${i.title}. ${f.severity}: ${enumWord(labels, 'severity', i.severity)}. ${f.confidence}: ${enumWord(labels, 'confidence', i.confidence ?? 'medium')}. ${f.plan}: ${i.planId}. ${i.why}`,
        )
        .join('\n')
    : labels.values.emptyList;

  return [
    preamble,
    '',
    `## ${s.sampleCoverage}`,
    '',
    formatSampleCoverage(cli, manifest, labels),
    '',
    `## ${s.recurrence}`,
    '',
    formatRecurrence({ cli, previousCli, merged, orderedPlan, labels }),
    '',
    `## ${s.whatWorks}`,
    '',
    worksBody,
    '',
    `## ${s.whatIsWrong}`,
    '',
    formatFindingsSection(wrongItems, labels),
    '',
    `## ${s.whatToImprove}`,
    '',
    formatFindingsSection(improveItems, labels),
    '',
    `## ${s.priority}`,
    '',
    priorityBody,
    '',
    `## ${s.plan}`,
    '',
    formatPlanSection(orderedPlan, cli, labels),
    '',
    `## ${s.reaudit}`,
    '',
    formatReauditSection(orderedPlan, cli, manifest, labels),
    '',
    `## ${s.checks}`,
    '',
    formatChecksSection(merged, orderedPlan, editorial, labels),
    '',
    `## ${s.searchConsole}`,
    '',
    formatGscSection(cli, manifest, gscPerformance, gscInspect, labels),
    '',
    `## ${s.evidenceLimits}`,
    '',
    formatEvidenceLimits({ cli, merged, manifest, editorial, labels }),
    '',
  ].join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const work = argValue(args, '--work');
  const out = argValue(args, '--out');
  const editorialPath =
    argValue(args, '--editorial') ?? (work ? join(work, 'editorial.json') : null);

  if (work == null || out == null) {
    process.stderr.write(
      'Usage: render-report-md.mjs --work <$WORK> --out <$RUN/audit-report.md> [--editorial <$WORK/editorial.json>]\n',
    );
    process.exitCode = 1;
  } else {
    const cli = readJsonIfPresent(join(work, 'cli-audit.json'));
    const merged = readJsonIfPresent(join(work, 'merged.json'));
    const labels = loadLabels({ dir: work, lang: argValue(args, '--lang') ?? 'en' });
    const manifest = readJsonIfPresent(join(work, 'sample-manifest.json')) ?? {
      contexts: [],
      skipped: [],
      missingTools: [],
      gsc: { status: 'not used' },
    };
    const contextFacts = readJsonIfPresent(join(work, 'context-facts.json'));
    const previousDiff = readJsonIfPresent(join(work, 'previous-diff.json'));
    const previousCli = readJsonIfPresent(join(work, 'previous-cli-audit.json'));
    const gscPerformance = readJsonIfPresent(join(work, 'gsc-performance.json'));
    const gscInspect = readJsonIfPresent(join(work, 'gsc-inspect.json'));
    const brand = readJsonIfPresent(join(work, 'returns', 'brand.json'));
    const editorial = readJsonIfPresent(editorialPath) ?? {};

    const md = renderReportMarkdown({
      cli,
      merged,
      labels,
      manifest,
      contextFacts,
      previousDiff,
      previousCli,
      gscPerformance,
      gscInspect,
      brand,
      editorial,
    });

    writeFileSync(out, md);
    process.stdout.write(`${JSON.stringify({ out, bytes: Buffer.byteLength(md) })}\n`);
  }
}
