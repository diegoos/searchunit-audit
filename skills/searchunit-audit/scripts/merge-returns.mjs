import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  AUDITORS,
  evidenceLimits,
  findingSlugMatcher,
  judgmentSlugs,
  rulesVersion,
  VERIFIERS,
  workstreamSections,
} from './audit-sections.mjs';
import {
  CHANGE_KINDS,
  CHECK_RESULTS,
  EVIDENCE,
  factsHash,
  findingLevel,
  NOT_APPLICABLE_SLUGS,
  SEVERITIES,
} from './audit-vocabulary.mjs';
import {
  changedChecks,
  previousChecksLang,
  previousChecksRows,
  previousRulesVersion,
  reasonCopiesNote,
  textHashMatches,
} from './previous-run.mjs';

// Merges the step 4 returns, the step 5 verdicts, and checks-prefill.json into $WORK/merged.json:
// one Checks row per workstream slug, the verified findings grouped by root cause and ordered,
// the dismissed notes, the evidence-limit rows, the verification counts, and, when the previous run
// has the same text hash, the checks whose result changed (`checkChanges`). It writes data only:
// the writer writes every report sentence from it.
// Row `basis`: an untouched prefill row keeps its basis (`rule`, `band`, `previous`). A worker row
// with no prefill row is `judgment`. On a `previous` row it stays `previous` with the same result,
// else it is `judgment` and needs a typed `change` ({ kind, rationale }, or legacy "rule: <reason>").
// A worker row that changes a `rule` or `band` row is `override` and needs a rationale of 3+ words.
// A verifier `corrected` or `insufficient` verdict makes the row `verified`; the verdict and its reason
// stay in `verification`, apart from the worker text. `rule:` needs a skill rules version that differs
// from the one in previous-checks.json, and the change rationale is not a copy of the row rationale.
// Exit 1 lists each gap on stderr: a missing return, a slug with no row, an uncovered CLI id, a
// judgment slug with no verdict, an untyped previous-result change, or a short rationale.
// merged.json is written either way, so the orchestrator can fix it.
// Usage: merge-returns.mjs --work <work directory>
const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 };
const IMPACT_RANK = { high: 0, medium: 1, low: 2 };
const EFFORT_RANK = { S: 0, M: 1, L: 2 };
const ROW_VERDICTS = new Set(['corrected', 'insufficient']);
const FINDING_VERDICTS = new Set(['corrected', 'dropped']);
// Bases whose prefill factsHash stays valid; every other row hashes its own result.
const PREFILL_HASHED = new Set(['rule', 'band']);
const args = process.argv.slice(2);

function argValue(name) {
  const index = args.indexOf(name);
  const value = index === -1 ? undefined : args[index + 1];

  return value === undefined || value.startsWith('--') ? null : value;
}

function readJson(path, problems) {
  if (!existsSync(path)) {
    problems?.push(`missing ${path}`);

    return null;
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    problems?.push(`cannot parse ${path}: ${error.message}`);

    return null;
  }
}

// The CLI ids that a finding or a dismissed note must cover: blockers and fail or warn findings.
function mustCover(cli) {
  return [
    ...(cli.blockers ?? []).map((blocker) => `blocker:${blocker.id}`),
    ...(cli.findings ?? [])
      .filter((finding) => ['fail', 'warn'].includes(findingLevel(finding)))
      .map((finding) => finding.id),
  ];
}

function checkRow(row, slug, where, problems) {
  const allowed = NOT_APPLICABLE_SLUGS.has(slug)
    ? [...CHECK_RESULTS, 'not applicable']
    : [...CHECK_RESULTS];

  if (!allowed.includes(row.result)) problems.push(`${where} ${slug}: result ${row.result}`);
  if (!EVIDENCE.has(row.evidence)) problems.push(`${where} ${slug}: evidence ${row.evidence}`);
}

// Groups findings that share a CLI id or a fix key (workstreams.md Return schema `fix_key`): one
// group is one root cause, so one report item.
function groupFindings(findings) {
  const groups = [];

  for (const finding of findings) {
    const ids = finding.cli_ids ?? [];
    const fixKey = typeof finding.fix_key === 'string' ? finding.fix_key.trim() : '';
    const fixKeys = new Set(fixKey === '' ? [] : [fixKey]);
    const matches = groups.filter(
      (group) =>
        ids.some((id) => group.cliIds.has(id)) ||
        [...fixKeys].some((key) => group.fixKeys.has(key)),
    );
    const group = { findings: [finding], cliIds: new Set(ids), fixKeys };

    for (const match of matches) {
      group.findings.unshift(...match.findings);
      for (const id of match.cliIds) group.cliIds.add(id);
      for (const key of match.fixKeys) group.fixKeys.add(key);
      groups.splice(groups.indexOf(match), 1);
    }
    groups.push(group);
  }

  return groups;
}

function rankOf(table, value) {
  return table[value] ?? Object.keys(table).length;
}

// What Is Wrong holds blockers, CLI fails, and critical items. What To Improve holds the rest.
function bucketOf(group, levels) {
  const severity = group.severity;
  const failed = [...group.cliIds].some((id) => ['fail', 'blocker'].includes(levels.get(id)));

  return failed || severity === 'critical' ? 'wrong' : 'improve';
}

const list = (value) => (Array.isArray(value) ? value : []);
const wordCount = (text) =>
  String(text ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
const DETACHED = { reasonCode: null, facts: null, mention: [], factsHash: null };

// A prefill row in the merged row shape, with no worker text yet. A legacy row with no basis is a rule.
function prefillEntry(row) {
  const basis = row.basis ?? 'rule';

  return {
    slug: row.slug,
    result: row.result,
    evidence: row.evidence,
    basis,
    source: basis === 'previous' ? 'previous' : 'prefill',
    reasonCode: row.reasonCode ?? null,
    facts: row.facts ?? null,
    mention: list(row.mention),
    factsHash: row.factsHash ?? null,
    rationale: null,
    quotes: [],
    fieldRefs: [],
    ids: [],
    verification: null,
  };
}

// The typed change of a worker row: { kind, rationale }, or null when the row has none.
function typedChange(change) {
  if (change == null || typeof change !== 'object') return null;

  return { kind: change.kind ?? null, rationale: String(change.rationale ?? '').trim() };
}

// The basis of a worker row against its prefill row (see the header).
function workerBasis(row, base) {
  if (base == null) return 'judgment';
  if (base.basis === 'previous') return base.result === row.result ? 'previous' : 'judgment';
  if (base.result === row.result && base.evidence === row.evidence) return base.basis;

  return 'override';
}

function changeProblems(change, rationale, where, { sameRules, previousVersion }) {
  const problems = [];

  if (!CHANGE_KINDS.includes(change.kind)) {
    problems.push(`${where}: change kind ${change.kind} is not ${CHANGE_KINDS.join(', ')}`);
  }

  if (wordCount(change.rationale) < 3) {
    problems.push(`${where}: the change rationale has under 3 words. Say why the result changed`);
  } else if (reasonCopiesNote(change.rationale, rationale)) {
    problems.push(
      `${where}: the change reason repeats the row rationale. Say why the result changed`,
    );
  }

  if (change.kind === 'rule' && sameRules) {
    problems.push(
      `${where}: change kind rule, but the skill rules version (${previousVersion}) is the same as in the previous run. Use correction`,
    );
  }

  return problems;
}

function applyAuditorReturns(work, sections, prefillOf, rows, problems, rules) {
  const findings = [];
  const dismissed = [];
  const blockers = [];

  for (const [name, sectionIds] of Object.entries(AUDITORS)) {
    const returned = readJson(join(work, 'returns', `${name}.json`), problems);

    if (returned == null) continue;

    const owned = new Set(
      sections.filter((s) => sectionIds.includes(s.id)).flatMap((s) => s.slugs),
    );

    for (const row of returned.checks ?? []) {
      const slug = row.item;
      const where = `returns/${name}.json ${slug}`;

      if (!owned.has(slug)) {
        problems.push(`returns/${name}.json: slug ${slug} is not in its sections`);
        continue;
      }

      checkRow(row, slug, `returns/${name}.json`, problems);

      const base = prefillOf.get(slug);
      const basis = workerBasis(row, base);
      const rationale = row.rationale ?? null;
      const change = typedChange(row.change);

      if (base?.basis === 'previous' && base.result !== row.result && change == null) {
        problems.push(
          `${where}: changes the previous result (same page text) without a typed change ({ kind, rationale })`,
        );
      }

      if (change != null) problems.push(...changeProblems(change, rationale, where, rules));

      if (basis === 'override' && wordCount(rationale) < 3) {
        problems.push(
          `${where}: overrides the prefill (${base.basis}) without a rationale of 3+ words`,
        );
      }

      rows.set(slug, {
        ...(basis === base?.basis ? base : { slug, ...DETACHED }),
        result: row.result,
        evidence: row.evidence,
        basis,
        source: name,
        rationale,
        quotes: list(row.quotes),
        fieldRefs: list(row.fieldRefs),
        ids: list(row.ids),
        verification: null,
        ...(change ? { change } : {}),
      });
    }

    for (const [index, finding] of (returned.findings ?? []).entries()) {
      const id = finding.id ?? `${name}-${index + 1}`;

      if (!SEVERITIES.has(finding.severity))
        problems.push(`finding ${id}: severity ${finding.severity}`);

      if (!EVIDENCE.has(finding.evidence))
        problems.push(`finding ${id}: evidence ${finding.evidence}`);

      findings.push({ ...finding, id, worker: name });
    }

    for (const note of returned.dismissed ?? []) {
      dismissed.push({
        cli_id: note.cli_id,
        reasonCode: note.reasonCode ?? null,
        rationale: note.rationale ?? null,
        worker: name,
      });
    }

    for (const blocker of returned.blockers ?? []) blockers.push({ worker: name, blocker });
  }

  return { findings, dismissed, blockers };
}

// Step 5 verdicts. The verifier's verdict wins (verification.md Applying the verdicts).
function applyVerifierVerdicts(work, rows, findings, problems) {
  const judgment = judgmentSlugs();
  const verdicts = new Map();

  for (const name of Object.keys(VERIFIERS)) {
    const returned = readJson(join(work, 'verification', `${name}.json`), problems);

    if (returned == null) continue;

    for (const slug of returned.confirmedRows ?? []) {
      verdicts.set(slug, 'confirmed');

      const current = rows.get(slug);

      if (current != null) {
        rows.set(slug, { ...current, verification: { verdict: 'confirmed', reason: null } });
      }
    }

    for (const row of returned.rows ?? []) {
      if (!ROW_VERDICTS.has(row.verdict)) {
        problems.push(`verification/${name}.json ${row.item}: verdict ${row.verdict}`);
        continue;
      }

      verdicts.set(row.item, row.verdict);

      const current = rows.get(row.item);

      if (current == null) continue;

      const verification = { verdict: row.verdict, reason: row.reason ?? null };
      const corrected = row.verdict === 'corrected';

      if (corrected) checkRow(row, row.item, `verification/${name}.json`, problems);

      rows.set(row.item, {
        ...current,
        ...DETACHED,
        result: corrected ? row.result : 'insufficient',
        evidence: corrected || EVIDENCE.has(row.evidence) ? row.evidence : 'insufficient',
        basis: 'verified',
        source: 'verification',
        verification,
        change: { kind: 'correction', rationale: String(row.reason ?? '').trim() },
      });
    }

    for (const id of returned.confirmedFindings ?? []) {
      const finding = findings.find((entry) => entry.id === id);

      if (finding != null) finding.verdict = 'confirmed';
      else problems.push(`verification/${name}.json: finding ${id} not found`);
    }

    for (const verdict of returned.findings ?? []) {
      const finding = findings.find((entry) => entry.id === verdict.id);

      if (finding == null || !FINDING_VERDICTS.has(verdict.verdict)) {
        problems.push(
          `verification/${name}.json: finding ${verdict.id} verdict ${verdict.verdict}`,
        );
        continue;
      }

      finding.verdict = verdict.verdict;

      if (
        verdict.verdict === 'corrected' &&
        verdict.changes &&
        typeof verdict.changes === 'object'
      ) {
        Object.assign(finding, verdict.changes);
      }

      if (verdict.verdict === 'dropped') finding.dropReason = verdict.reason;
    }
  }

  return {
    findings: findings.filter((finding) => finding.verdict !== 'dropped'),
    dropped: findings.filter((finding) => finding.verdict === 'dropped'),
    verdicts,
    judgment,
  };
}

function rankFindingItems(findings, levels) {
  const slugOf = findingSlugMatcher();

  return groupFindings(findings)
    .map((group) => {
      const severity = group.findings
        .map((finding) => finding.severity)
        .sort((a, b) => rankOf(SEVERITY_RANK, a) - rankOf(SEVERITY_RANK, b))[0];
      const lead = group.findings.find((finding) => finding.severity === severity);
      const entry = { ...group, severity, lead };

      return {
        bucket: bucketOf(entry, levels),
        severity,
        impact: lead.impact,
        effort: lead.effort,
        cliIds: [...group.cliIds],
        fixKeys: [...group.fixKeys],
        slugs: [
          ...new Set([
            ...group.findings.map((finding) => finding.slug),
            ...[...group.cliIds].map(slugOf),
          ]),
        ].filter(Boolean),
        findingIds: group.findings.map((finding) => finding.id),
        findings: group.findings,
      };
    })
    .sort(
      (a, b) =>
        rankOf(SEVERITY_RANK, a.severity) - rankOf(SEVERITY_RANK, b.severity) ||
        rankOf(IMPACT_RANK, a.impact) - rankOf(IMPACT_RANK, b.impact) ||
        rankOf(EFFORT_RANK, a.effort) - rankOf(EFFORT_RANK, b.effort),
    )
    .map((item, index) => ({ rank: index + 1, ...item }));
}

// The merged row of one slug: the prefill hash while the basis stays rule or band, else the hash
// of this result on this page text, and the previous run's row of the same slug.
function buildMergedChecks({ sections, rows, sectionOf, previousOf, previousLang, textHashInput }) {
  const entry = (slug) => {
    const { change, ...row } = rows.get(slug);
    const hash =
      PREFILL_HASHED.has(row.basis) && row.factsHash != null
        ? row.factsHash
        : factsHash({
            slug,
            result: row.result,
            evidence: row.evidence,
            ...textHashInput,
          });
    const before = previousOf.get(slug);
    const previous = before
      ? {
          note: before.note,
          factsHash: before.factsHash,
          lang: previousLang,
          result: before.result,
        }
      : null;

    return {
      section: sectionOf.get(slug),
      slug,
      result: row.result,
      evidence: row.evidence,
      basis: row.basis,
      source: row.source,
      reasonCode: row.reasonCode,
      facts: row.facts,
      mention: row.mention,
      factsHash: hash,
      rationale: row.rationale,
      quotes: row.quotes,
      fieldRefs: row.fieldRefs,
      ids: row.ids,
      verification: row.verification,
      previous,
      reuseNote: previous?.factsHash != null && previous.factsHash === hash,
    };
  };

  return sections.flatMap((section) => section.slugs.filter((slug) => rows.has(slug)).map(entry));
}

export function merge(work) {
  const problems = [];
  const previousChecks = readJson(join(work, 'previous-checks.json'));
  const previousVersion = previousRulesVersion(previousChecks);
  const previousLang = previousChecksLang(previousChecks);
  const previousOf = new Map(
    (previousChecksRows(previousChecks) ?? []).map((row) => [row.slug, row]),
  );
  const rules = {
    sameRules: previousVersion != null && previousVersion === rulesVersion(),
    previousVersion,
  };
  const cli = readJson(join(work, 'cli-audit.json'), problems) ?? {};
  const previousCli = readJson(join(work, 'previous-cli-audit.json'));
  const auditedPage = cli.discovery?.auditedPage ?? {};
  const textHash = auditedPage.mainTextSha256 ?? auditedPage.visibleTextSha256 ?? null;
  const usesMainHash =
    auditedPage.mainTextSha256 != null &&
    (previousCli == null || previousCli.discovery?.auditedPage?.mainTextSha256 != null);
  const textHashInput = usesMainHash
    ? { mainTextSha256: auditedPage.mainTextSha256 }
    : { visibleTextSha256: auditedPage.visibleTextSha256 ?? null };
  const prefill = list(readJson(join(work, 'checks-prefill.json')));
  const sections = workstreamSections();
  const sectionOf = new Map(
    sections.flatMap((section) => section.slugs.map((slug) => [slug, section.id])),
  );
  const levels = new Map([
    ...(cli.blockers ?? []).map((blocker) => [`blocker:${blocker.id}`, 'blocker']),
    ...(cli.findings ?? []).map((finding) => [finding.id, findingLevel(finding)]),
  ]);
  const prefillOf = new Map(prefill.map((row) => [row.slug, prefillEntry(row)]));
  const rows = new Map(prefillOf);
  const {
    findings: auditorFindings,
    dismissed,
    blockers,
  } = applyAuditorReturns(work, sections, prefillOf, rows, problems, rules);
  const { findings, dropped, verdicts, judgment } = applyVerifierVerdicts(
    work,
    rows,
    auditorFindings,
    problems,
  );
  const covered = new Set([
    ...findings.flatMap((finding) => finding.cli_ids ?? []),
    ...dismissed.map((note) => note.cli_id),
  ]);

  // A dropped finding of a CLI fail or warn becomes a dismissed note that cites the id.
  for (const finding of dropped) {
    for (const id of finding.cli_ids ?? []) {
      if (covered.has(id)) continue;

      dismissed.push({
        cli_id: id,
        reasonCode: 'dropped-in-verification',
        rationale: finding.dropReason ?? null,
        worker: 'verification',
      });
      covered.add(id);
    }
  }

  for (const slug of sections.flatMap((section) => section.slugs)) {
    if (!rows.has(slug)) problems.push(`Checks: no row for slug ${slug}`);
  }

  for (const id of mustCover(cli)) {
    if (!covered.has(id)) problems.push(`CLI id ${id}: no finding and no dismissed note`);
  }

  const sameText =
    previousChecksRows(previousChecks) != null &&
    textHash != null &&
    textHashMatches(previousCli, cli);

  for (const slug of judgment) {
    if (verdicts.has(slug)) continue;

    const row = rows.get(slug);
    const autoConfirmed =
      row != null &&
      (row.basis === 'rule' || row.basis === 'band' || (row.basis === 'previous' && sameText));

    if (autoConfirmed) {
      verdicts.set(slug, 'confirmed');
      rows.set(slug, { ...row, verification: { verdict: 'confirmed', reason: null } });
    } else {
      problems.push(`Verification: no verdict for judgment slug ${slug}`);
    }
  }

  const counts = { confirmed: 0, corrected: 0, insufficient: 0, total: judgment.length };

  for (const slug of judgment) if (verdicts.has(slug)) counts[verdicts.get(slug)] += 1;

  const items = rankFindingItems(findings, levels);
  const checks = buildMergedChecks({
    sections,
    rows,
    sectionOf,
    previousOf,
    previousLang,
    textHashInput,
  });
  // Same page text as the previous run: a changed result needs a reason in the report.
  const checkChanges = sameText
    ? changedChecks(previousChecks, checks).map((change) => ({
        ...change,
        kind: rows.get(change.slug)?.change?.kind ?? null,
        rationale: rows.get(change.slug)?.change?.rationale ?? null,
      }))
    : [];
  const limitFields = [
    'result',
    'evidence',
    'basis',
    'reasonCode',
    'facts',
    'mention',
    'factsHash',
    'rationale',
  ];
  const checkOf = new Map(checks.map((row) => [row.slug, row]));

  return {
    merged: {
      checks,
      checkChanges,
      // The previous version is null for a report written before the fill embedded it.
      rulesVersion: { previous: previousVersion, current: rulesVersion() },
      items,
      dismissed,
      evidenceLimits: evidenceLimits().map(({ slug }) => ({
        slug,
        ...Object.fromEntries(limitFields.map((key) => [key, checkOf.get(slug)?.[key] ?? null])),
      })),
      verification: counts,
      blockers,
    },
    problems,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const work = argValue('--work');

  if (work == null) {
    process.stderr.write('Usage: merge-returns.mjs --work <work directory>\n');
    process.exitCode = 1;
  } else {
    const { merged, problems } = merge(work);

    writeFileSync(join(work, 'merged.json'), `${JSON.stringify(merged, null, 1)}\n`);
    process.stdout.write(
      `${JSON.stringify({ path: join(work, 'merged.json'), items: merged.items.length, checks: merged.checks.length, verification: merged.verification })}\n`,
    );

    if (problems.length > 0) {
      process.stderr.write(`${problems.join('\n')}\n`);
      process.exitCode = 1;
    }
  }
}
