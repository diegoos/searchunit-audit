import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { builtInLabels, englishLabels } from '../scripts/labels.mjs';

type Json = Record<string, any>;

const SCRIPT = new URL('../scripts/check-audit-report.mjs', import.meta.url).pathname;
const URL_ = 'https://www.example.com/';
const PAGE_TEXT = 'Acme sells widgets for small teams. Order today.';
const AUDIT_COMMAND = `- \`searchunit audit "${URL_}" --agent --silent\``;
const SECTION_KEYS = [
  'sampleCoverage',
  'recurrence',
  'whatWorks',
  'whatIsWrong',
  'whatToImprove',
  'priority',
  'plan',
  'reaudit',
  'checks',
  'searchConsole',
  'evidenceLimits',
];

interface Files {
  md: string;
  cli: Json;
  /** Written as labels.json next to the CLI file; null writes none. */
  labels: Json | null;
  merged?: Json;
  context?: Json;
  prefill?: unknown[];
  previous?: Json;
  previousChecks?: unknown;
  gscInspect?: Json;
  siblings?: Record<string, Json>;
  cwd?: string;
}

function run(args: string[], cwd?: string) {
  const result = spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8', timeout: 30_000, cwd });

  if (result.error) throw result.error;

  return result;
}

/** Writes the run files to a temp dir and runs the validator with --md and --cli. */
function check(files: Files) {
  const dir = mkdtempSync(join(tmpdir(), 'su-audit-report-'));
  const write = (name: string, value: unknown) => {
    writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));

    return join(dir, name);
  };
  const args = [
    '--md',
    write('audit-report.md', files.md),
    '--cli',
    write('cli-audit.json', files.cli),
  ];

  if (files.labels != null) write('labels.json', files.labels);
  for (const [name, json] of Object.entries(files.siblings ?? {})) write(name, json);
  if (files.merged) write('merged.json', files.merged);
  if (files.context) write('context-facts.json', files.context);
  if (files.prefill) write('checks-prefill.json', files.prefill);
  if (files.previous) args.push('--previous', write('previous-cli-audit.json', files.previous));
  if (files.previousChecks) write('previous-checks.json', files.previousChecks);
  if (files.gscInspect) write('gsc-inspect.json', files.gscInspect);

  return run(args, files.cwd);
}

function expectPass(files: Files) {
  const result = check(files);

  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
}

function expectFail(files: Files, ...messages: string[]) {
  const result = check(files);

  expect(result.status).toBe(1);
  for (const message of messages) expect(result.stderr).toContain(message);
}

const SLUGS = run(['--slugs']).stdout.trim().split('\n');
const JUDGMENT = run(['--judgment-slugs']).stdout.trim().split('\n');

/** The writer sentences of one language. */
interface Text {
  outcome: string;
  sampleNotice: string;
  noPrevious: string;
  method: string;
  readiness: string;
  market: string;
  sample: string;
  evidenceUsed: string;
  scope: string;
  confidence: string;
  query: string;
  indexation: string;
  itemTitle: string;
  itemText: string;
  affected: string;
  planTitle: string;
  location: string;
  currentTarget: string;
  why: string;
  fix: string;
  priority: string;
  note: string;
  works: string;
  limitNote: string;
  multimodal: string;
  searchConsole: string;
  counts: [string, string, string];
}

const EN: Text = {
  outcome: 'This report states no ranking, traffic, revenue, or citation outcome.',
  sampleNotice: 'URLs outside this sample were not read.',
  noPrevious: 'No previous run exists, so recurrence is not measured.',
  method:
    'The internal link list is cut at 50 and outbound links at 40. The audit probed up to 25 same-site links and fetched up to 25 sitemap files. Citability keeps the 12 highest and the 12 lowest scores.',
  readiness: 'Lighthouse failed audits do not change the readiness score.',
  market: 'United States, English.',
  sample: '1 page, the audited URL.',
  evidenceUsed: 'the CLI payload and the page HTML.',
  scope: '1 page scored.',
  confidence: 'The sample was read in full.',
  query: 'widgets for small teams',
  indexation: 'This run did not read the indexed version.',
  itemTitle: 'No meta description',
  itemText: 'The page has no meta description, so the engine guesses the search snippet.',
  affected: 'the audited URL',
  planTitle: 'Add a meta description',
  location: 'audited URL, the head element',
  currentTarget: 'empty → 150 to 155 characters',
  why: 'The snippet needs a description that matches the page.',
  fix: 'Write the description from the first paragraph.',
  priority: 'It fixes the snippet first.',
  note: 'The row matches the page data.',
  works: 'One H1 matches the title.',
  limitNote: 'This run has no source for it.',
  multimodal: 'Images and video were read only through their text alternatives.',
  searchConsole: 'Search Console was not used in this run.',
  counts: ['confirmed', 'corrected', 'insufficient'],
};

const TEXT: Record<string, Text> = {
  en: EN,
  fr: EN,
  pt: {
    outcome: 'Este relatório não afirma resultado de posição, tráfego, receita ou citação.',
    sampleNotice: 'URLs fora desta amostra não foram lidas.',
    noPrevious: 'Não há execução anterior, então a recorrência não é medida.',
    method:
      'A lista de links internos é cortada em 50 e os links de saída em 40. A auditoria testou até 25 links do mesmo site e buscou até 25 arquivos de sitemap. A citabilidade guarda as 12 maiores e as 12 menores notas.',
    readiness: 'Auditorias reprovadas no Lighthouse não mudam a nota de prontidão.',
    market: 'Brasil, português.',
    sample: '1 página, a URL auditada.',
    evidenceUsed: 'o payload do CLI e o HTML da página.',
    scope: '1 página pontuada.',
    confidence: 'A amostra foi lida por inteiro.',
    query: 'widgets para times pequenos',
    indexation: 'Esta execução não leu a versão indexada.',
    itemTitle: 'A página não tem meta descrição',
    itemText: 'A página não tem uma meta descrição, então o buscador monta o trecho sozinho.',
    affected: 'a URL auditada',
    planTitle: 'Adicionar uma meta descrição',
    location: 'URL auditada, elemento head',
    currentTarget: 'vazia → 150 a 155 caracteres',
    why: 'O trecho precisa de uma descrição que combine com a página.',
    fix: 'Escreva a descrição a partir do primeiro parágrafo.',
    priority: 'Corrige o trecho primeiro.',
    note: 'A linha confere com os dados da página.',
    works: 'Um H1 combina com o título.',
    limitNote: 'Esta execução não tem fonte para isso.',
    multimodal: 'Imagens e vídeos foram lidos só pelo texto alternativo.',
    searchConsole: 'O Search Console não foi usado nesta execução.',
    counts: ['confirmadas', 'corrigidas', 'sem dados'],
  },
  es: {
    outcome: 'Este informe no afirma ningún resultado de posición, tráfico, ingresos o citas.',
    sampleNotice: 'Las URL fuera de esta muestra no se leyeron.',
    noPrevious: 'No hay una ejecución anterior, así que la recurrencia no se mide.',
    method:
      'La lista de enlaces internos se corta en 50 y los enlaces salientes en 40. La auditoría probó hasta 25 enlaces del mismo sitio y leyó hasta 25 archivos de sitemap. La citabilidad guarda las 12 notas más altas y las 12 más bajas.',
    readiness: 'Las auditorías fallidas de Lighthouse no cambian la nota de preparación.',
    market: 'España, español.',
    sample: '1 página, la URL auditada.',
    evidenceUsed: 'el payload del CLI y el HTML de la página.',
    scope: '1 página puntuada.',
    confidence: 'La muestra se leyó completa.',
    query: 'widgets para equipos pequeños',
    indexation: 'Esta ejecución no leyó la versión indexada.',
    itemTitle: 'La página no tiene meta descripción',
    itemText:
      'La página no tiene una meta descripción, así que el buscador arma el fragmento solo.',
    affected: 'la URL auditada',
    planTitle: 'Agregar una meta descripción',
    location: 'URL auditada, elemento head',
    currentTarget: 'vacía → 150 a 155 caracteres',
    why: 'El fragmento necesita una descripción que coincida con la página.',
    fix: 'Escriba la descripción a partir del primer párrafo.',
    priority: 'Corrige primero el fragmento.',
    note: 'La fila coincide con los datos de la página.',
    works: 'Un H1 coincide con el título.',
    limitNote: 'Esta ejecución no tiene una fuente para esto.',
    multimodal: 'Las imágenes y los videos se leyeron solo por el texto alternativo.',
    searchConsole: 'Search Console no se usó en esta ejecución.',
    counts: ['confirmadas', 'corregidas', 'sin datos'],
  },
};

/** A writer label map for a language with no built-in map: the English keys, each value prefixed. */
function frLabels(): Json {
  const prefix = (value: unknown): unknown =>
    typeof value === 'string'
      ? `fr ${value}`
      : Object.fromEntries(
          Object.entries(value as Json).map(([key, child]) => [key, prefix(child)]),
        );

  return { ...(prefix(englishLabels()) as Json), lang: 'fr' };
}

const labelsFor = (lang: string): Json => (lang === 'fr' ? frLabels() : builtInLabels(lang));

interface Row {
  result: string;
  evidence: string;
  plan: string[];
  basis: string;
  note: string;
}

/** One report under construction: edit the parts, then build() renders the run files. */
interface Fixture {
  lang: string;
  L: Json;
  T: Text;
  head: string[];
  sections: Record<string, string[]>;
  rows: Map<string, Row>;
  cli: Json;
}

function baseCli(): Json {
  const kind = { value: 60, label: 'Moderate', band: 'moderate' };

  return {
    command: 'audit',
    url: URL_,
    cliVersion: '0.0.1',
    scores: { overall: 60, label: 'Moderate', confidence: 'medium' },
    kindScores: { overview: { ...kind }, geo: { ...kind }, seo: { ...kind } },
    findings: [{ id: 'meta:description', severity: 'fail' }],
    blockers: [],
    discovery: {
      auditScope: { level: 'page', pagesScored: 1 },
      siteType: 'Undefined',
      auditedPage: {
        title: 'Acme widgets for teams',
        metaDescription: null,
        headings: { h1: ['Acme widgets'] },
        statusCode: 200,
        robotsDirective: 'index, follow',
        canonicalUrl: URL_,
        wordCount: 320,
        visibleTextSha256: 'abc',
        mainText: PAGE_TEXT,
      },
    },
  };
}

/** A valid report in one language: one item, one Plan entry, every Checks row. */
function fixture(lang = 'en'): Fixture {
  const L = labelsFor(lang);
  const T = TEXT[lang.split('-')[0]];
  const { fields: f, values: v, enums: e } = L;
  const band = e.band.moderate;

  return {
    lang,
    L,
    T,
    cli: baseCli(),
    rows: new Map(
      SLUGS.map((slug) => [
        slug,
        { result: 'not observed', evidence: 'direct', plan: [], basis: 'judgment', note: T.note },
      ]),
    ),
    head: [
      `# ${L.title}: ${URL_}`,
      '',
      `${f.auditDate}: 2026-11-15`,
      `${f.target}: ${URL_}`,
      `${f.scope}: ${e.scopeLevel.page}. ${T.scope}`,
      `${f.market}: ${T.market}`,
      `${f.sample}: ${T.sample}`,
      `${f.evidenceUsed}: ${T.evidenceUsed}`,
      `${f.cliReadiness}: 60 / 60 / 60 (${band} / ${band} / ${band}).`,
      `${f.expectedBand}: ${v.none} (Undefined).`,
      `${f.brandAuthority}: ${v.notMeasured}.`,
      T.outcome,
      `${f.searchConsole}: ${e.gsc['not used']}.`,
      `${f.confidence}: ${e.confidence.medium}. ${T.confidence}`,
      `${f.previousRun}: ${v.none}.`,
      `${f.delta}: ${v.none}.`,
      `${f.query}: ${T.query}`,
      `${f.indexation}: status 200, robots index, follow, canonical ${URL_}. ${T.indexation}`,
      '',
      `| ${L.columns.component} | ${L.columns.score} | ${L.columns.weight} | ${f.evidence} |`,
      '| --- | --- | --- | --- |',
      `| ${f.brandAuthority} | ${v.notMeasured} | ${v.notCounted} | ${e.evidence.insufficient} |`,
    ],
    sections: {
      sampleCoverage: [
        `- \`audited-url\`: ${URL_}, ${e.template.Undefined}, HTTP 200, ${f.seoScore} 60.`,
        T.sampleNotice,
      ],
      recurrence: [T.noPrevious],
      whatWorks: [`- \`h1-text\` (${e.evidence.direct}): ${T.works}`],
      whatIsWrong: [
        `### ${T.itemTitle}`,
        `- ${f.severity}: ${e.severity.high}.`,
        `- ${f.evidence}: ${e.evidence.direct}.`,
        `- ${f.confidence}: ${e.confidence.high}.`,
        `- ${f.plan}: P1`,
        `- ${f.cliIds}: \`meta:description\`.`,
        `- ${f.affected}: ${T.affected}.`,
        T.itemText,
      ],
      whatToImprove: [v.emptyList],
      priority: [
        `1. ${T.itemTitle}. ${f.severity}: ${e.severity.high}. ${f.confidence}: ${e.confidence.high}. ${f.plan}: P1. ${T.priority}`,
      ],
      plan: [
        `### P1. ${T.planTitle}`,
        `- ${f.severity}: ${e.severity.high}. ${f.phase}: 1. ${f.effort}: ${e.effort.S}. ${f.impact}: ${e.impact.high} (${e.impactScope.SEO}). ${f.owner}: ${e.owner.dev}.`,
        `- ${f.evidence}: ${e.evidence.direct}.`,
        `- ${f.horizon}: ${e.horizon['quick win']}.`,
        `- ${f.stage}: ${e.stage.structure}.`,
        `- ${f.source}: \`meta:description\``,
        `- ${f.fixKind}: ${e.fixKind.markup}.`,
        `- ${f.location}: ${T.location}`,
        `- ${f.currentTarget}: ${T.currentTarget}`,
        `- ${f.why}: ${T.why}`,
        `- ${f.fix}: ${T.fix}`,
        `- ${f.decision}: ${v.none}.`,
        `- ${f.example}:`,
        '',
        '```html',
        '<meta name="description" content="<150-155 character description>">',
        '```',
        '',
        `- ${f.dependsOn}: ${v.none}`,
        `- ${f.verify}: \`meta:description\` ${L.verify.is} \`pass\`.`,
      ],
      reaudit: [AUDIT_COMMAND, `- P1: \`meta:description\` ${L.verify.is} \`pass\`.`],
      searchConsole: [T.searchConsole],
      evidenceLimits: [
        ...Object.values(L.evidenceLimits as Json).map(
          (label) => `${label}: ${e.result.insufficient}. ${T.limitNote}`,
        ),
        `${f.verification}: ${JUDGMENT.length} ${T.counts[0]}, 0 ${T.counts[1]}, 0 ${T.counts[2]}.`,
        T.multimodal,
        T.method,
        `${f.cuts}: ${[
          'main',
          'sitemap',
          'links',
          'outbound',
          'headings',
          'images',
          'citability',
          'llms',
        ]
          .map((token) => `${token} ${e.cut.complete}.`)
          .join(' ')}`,
        T.readiness,
      ],
    },
  };
}

/** Renders the md, merged.json, context-facts.json, and prose of a fixture. */
function build(fx: Fixture): Files {
  const { L, T } = fx;
  const e = L.enums;
  const table = [
    `| ${['slug', 'result', 'evidence', 'plan', 'basis', 'note'].map((key) => L.columns[key]).join(' | ')} |`,
    '| --- | --- | --- | --- | --- | --- |',
    ...[...fx.rows].map(
      ([slug, row]) =>
        `| \`${slug}\` | ${e.result[row.result]} | ${e.evidence[row.evidence]} | ${row.plan.length > 0 ? row.plan.join(', ') : L.values.none} | ${e.basis[row.basis]} | ${row.note} |`,
    ),
  ];
  const sections: Record<string, string[]> = { ...fx.sections, checks: table };
  const md = [
    ...fx.head,
    '',
    ...SECTION_KEYS.flatMap((key) => [`## ${L.sections[key]}`, '', ...sections[key], '']),
  ].join('\n');
  const verification = fx.sections.evidenceLimits.find((line) =>
    line.startsWith(`${L.fields.verification}:`),
  );

  return {
    md,
    cli: fx.cli,
    labels: L,
    merged: {
      checks: [...fx.rows].map(([slug, row]) => ({
        slug,
        result: row.result,
        evidence: row.evidence,
        basis: row.basis,
        mention: [],
        previous: null,
        reuseNote: false,
      })),
      checkChanges: [],
      rulesVersion: { previous: null, current: null },
      verification: {
        confirmed: JUDGMENT.length,
        corrected: 0,
        insufficient: 0,
        total: JUDGMENT.length,
      },
    },
    context: {
      query: { value: T.query, source: 'user', assumed: false },
      indexation: { source: 'payload', statusCode: 200, robots: 'index, follow', canonical: URL_ },
    },
    prose: {
      lang: L.lang,
      wrong: [
        {
          title: T.itemTitle,
          text: T.itemText,
          evidence: 'direct',
          confidence: 'high',
          severity: 'high',
          ids: ['meta:description'],
        },
      ],
      improve: [],
      priority: [{ title: T.itemTitle, text: T.priority, severity: 'high', action: 'p1' }],
      actions: [
        {
          id: 'p1',
          title: T.planTitle,
          severity: 'high',
          phase: '1',
          effort: 'S',
          impact: 'high',
          evidence: 'direct',
          horizon: 'quick win',
          stage: 'structure',
          owner: 'dev',
          fixKind: 'markup',
        },
      ],
      checks: [...fx.rows].map(([slug, row]) => ({
        slug,
        result: row.result,
        evidence: row.evidence,
        basis: row.basis,
        plan: row.plan.map((id) => id.toLowerCase()),
        note: row.note,
      })),
      works: [{ slug: 'h1-text', text: T.works }],
      limits: [verification],
      recurrence: [],
      checkChanges: [],
    },
  };
}

/** Replaces the head line that starts with `<label>:`. */
function setHead(fx: Fixture, label: string, line: string) {
  const index = fx.head.findIndex((text) => text.startsWith(`${label}:`));

  fx.head[index] = line;
}

/** Replaces the section line that starts with `prefix` (in place). */
function setLine(fx: Fixture, key: string, prefix: string, line: string) {
  const index = fx.sections[key].findIndex((text) => text.startsWith(prefix));

  fx.sections[key][index] = line;
}

/** A fixture edited by `edit`, built. */
function made(lang: string, edit: (fx: Fixture) => void = () => {}): Files {
  const fx = fixture(lang);

  edit(fx);

  return build(fx);
}

const LANGS = ['en', 'pt-BR', 'es'];

describe('check-audit-report --slugs', () => {
  test('prints the workstream slugs and the judgment slugs', () => {
    expect(SLUGS).toContain('crawler-access');
    expect(SLUGS).toHaveLength(77);
    expect(JUDGMENT).toHaveLength(40);
    expect(JUDGMENT.filter((slug) => !SLUGS.includes(slug))).toEqual([]);
  });
});

describe('check-audit-report valid reports', () => {
  test.each(LANGS)('a valid %s report passes with merged and context', (lang) => {
    expectPass(made(lang));
  });

  test('a valid report still passes after the Technical Appendix is appended', () => {
    const files = made('en');

    files.md +=
      '\n\n<!-- searchunit:technical-appendix -->\n## Technical Appendix\n\n### Findings\n\n| Severity | ID | Title | Detail |\n| --- | --- | --- | --- |\n| warn | `meta:description` | Meta description | Missing |\n';
    expectPass(files);
  });

  test.each(LANGS)('a valid %s report passes without the optional files', (lang) => {
    const files = made(lang);

    expectPass({ md: files.md, cli: files.cli, labels: files.labels });
  });

  test('a writer label map for an unknown language parses and skips the language detector', () => {
    expectPass(
      made('fr', (fx) => {
        fx.sections.whatIsWrong.push('The page has no clear answer and this is the main problem.');
      }),
    );
  });

  test('an old payload without band reads the printed label', () => {
    expectPass(
      made('pt-BR', (fx) => {
        for (const kind of ['overview', 'geo', 'seo']) delete fx.cli.kindScores[kind].band;
        setHead(
          fx,
          fx.L.fields.cliReadiness,
          `${fx.L.fields.cliReadiness}: 60 / 60 / 60 (Moderate / Moderate / Moderate).`,
        );
      }),
    );
  });
});

describe('check-audit-report inputs', () => {
  test('a missing labels.json is one problem', () => {
    const result = check({ ...made('en'), labels: null });

    expect(result.status).toBe(1);
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
    expect(result.stderr).toContain(
      'missing labels.json: run labels.mjs --lang <tag> --work <dir>',
    );
  });

  test('an incomplete labels.json fails', () => {
    const files = made('en');
    const labels = { ...files.labels, values: { ...files.labels?.values } };

    delete labels.values.none;
    expectFail({ ...files, labels }, 'labels: missing values.none');
  });

  test('a usage line without --md', () => {
    const result = run(['--cli', 'x.json']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--labels <labels.json>');
  });
});

describe('check-audit-report language', () => {
  test('a pt report with one English sentence fails', () => {
    expectFail(
      made('pt-BR', (fx) => {
        fx.sections.whatIsWrong.push('The page has no clear answer and this is the main problem.');
      }),
      'language: "The page has no clear answer and this is the main problem." reads as en',
    );
  });

  test('an es report with a Portuguese sentence fails', () => {
    expectFail(
      made('es', (fx) => {
        fx.sections.searchConsole.push('A página não tem uma resposta clara e isso é um problema.');
      }),
      'reads as pt, the report language is es',
    );
  });

  test('a pt report with a bare binary-missing code fails, a backticked one passes', () => {
    expectFail(
      made('pt-BR', (fx) => {
        fx.sections.whatIsWrong.push('O Lighthouse não rodou por binary-missing.');
      }),
      'CLI code "binary-missing" outside code',
    );
    expectPass(
      made('pt-BR', (fx) => {
        fx.sections.whatIsWrong.push('O Lighthouse não rodou por `binary-missing`.');
      }),
    );
  });

  test('a bare finding id fails in any language', () => {
    expectFail(
      made('en', (fx) => {
        fx.sections.searchConsole.push('The finding meta:description is open.');
      }),
      'CLI code "meta:description" outside code',
    );
  });

  test('an English status word fails in a pt report and passes in an en report', () => {
    expectFail(
      made('pt-BR', (fx) => {
        fx.sections.searchConsole.push('O arquivo llms.txt está missing nesta página.');
      }),
      'CLI code "missing" outside code',
    );
    expectPass(
      made('en', (fx) => {
        fx.sections.searchConsole.push('The llms.txt file is missing on this site.');
      }),
    );
  });

  test('a bare blocker id fails', () => {
    expectFail(
      made('es', (fx) => {
        fx.sections.searchConsole.push('El bloqueo live_retrieval_blocked sigue activo.');
      }),
      'CLI code "live_retrieval_blocked"',
    );
  });
});

describe('check-audit-report merged facts', () => {
  test.each(LANGS)('%s: a Checks result that differs from merged.json fails', (lang) => {
    const files = made(lang);

    files.merged!.checks.find((row: Json) => row.slug === 'viewport').result = 'observed';
    expectFail(files, 'Checks viewport: result');
  });

  test('a note without a mention token fails, with it passes', () => {
    const files = made('pt-BR');

    files.merged!.checks.find((row: Json) => row.slug === 'viewport').mention = ['hasViewport'];
    expectFail(files, 'Checks viewport: the note must name "hasViewport"');

    expectPass(
      (() => {
        const fx = fixture('pt-BR');

        fx.rows.get('viewport')!.note = 'O `hasViewport` confere com a página.';
        const built = build(fx);

        built.merged!.checks.find((row: Json) => row.slug === 'viewport').mention = ['hasViewport'];

        return built;
      })(),
    );
  });

  test('a note not reused on an equal factsHash fails, another language passes', () => {
    const reuse = (lang: string) => {
      const files = made('en');

      Object.assign(
        files.merged!.checks.find((row: Json) => row.slug === 'intent'),
        {
          reuseNote: true,
          previous: {
            note: 'The intent is informational.',
            factsHash: 'sha256:1',
            lang,
            result: 'not observed',
          },
        },
      );

      return files;
    };

    expectFail(reuse('en'), 'Checks intent: the facts did not change');
    expectPass(reuse('pt-BR'));
  });

  test('wrong verification counts fail against merged.json and without it', () => {
    const files = made('es');

    files.merged!.verification = { confirmed: 38, corrected: 1, insufficient: 1, total: 40 };
    expectFail(files, 'merged.json gives 38, 1, 1');
    expectFail(
      {
        ...made('en', (fx) => {
          setLine(
            fx,
            'evidenceLimits',
            `${fx.L.fields.verification}:`,
            `${fx.L.fields.verification}: 3 confirmed, 1 corrected, 0 insufficient.`,
          );
        }),
        merged: undefined,
      },
      `counts add up to 4, there are ${JUDGMENT.length} judgment slugs`,
    );
  });

  test('a row that differs from the prefill needs basis override or verified', () => {
    const prefill = [{ slug: 'viewport', result: 'observed', evidence: 'direct', basis: 'rule' }];

    expectFail({ ...made('pt-BR'), prefill }, 'Checks viewport: differs from checks-prefill.json');
    expectPass({
      ...made('pt-BR', (fx) => {
        fx.rows.get('viewport')!.basis = 'override';
      }),
      prefill,
    });
  });
});

describe('check-audit-report context facts', () => {
  test.each(LANGS)('%s: a missing Indexation value fails', (lang) => {
    const files = made(lang);

    files.context!.indexation.robots = 'noindex';
    expectFail(files, 'must hold the robots value "noindex"');
  });

  test('a gsc inspection needs its raw values', () => {
    const files = made('pt-BR');

    files.context!.indexation = {
      source: 'gsc-inspect',
      verdict: 'PASS',
      coverageState: 'Submitted and indexed',
      indexingState: null,
      crawledAs: 'MOBILE',
      lastCrawlTime: null,
      richResultsVerdict: null,
    };
    expectFail(
      files,
      'must hold the verdict value "PASS"',
      'must hold the crawledAs value "MOBILE"',
    );
  });

  test('an assumed query needs the prefix and insufficient query rows', () => {
    const assumed = (edit: (fx: Fixture) => void) => {
      const files = made('pt-BR', edit);

      files.context!.query.assumed = true;

      return files;
    };

    expectFail(
      assumed(() => {}),
      'the query is assumed, so the line starts with "suposição."',
    );
    expectFail(
      assumed((fx) =>
        setHead(fx, fx.L.fields.query, `${fx.L.fields.query}: suposição. ${fx.T.query}`),
      ),
      'Checks intent: the query is assumed',
    );
    expectPass(
      assumed((fx) => {
        setHead(fx, fx.L.fields.query, `${fx.L.fields.query}: suposição. ${fx.T.query}`);
        for (const slug of ['intent', 'query-terms', 'query-answer']) {
          fx.rows.get(slug)!.evidence = 'insufficient';
        }
      }),
    );
  });

  test('the Query line holds the query value', () => {
    const files = made('en');

    files.context!.query.value = 'other query';
    expectFail(files, 'must hold the query "other query"');
  });
});

/** A previous run with readiness 50 and the same text hash: the Delta is +10 each. */
function withPrevious(lang: string, edit: (fx: Fixture) => void = () => {}, previous = baseCli()) {
  for (const kind of ['overview', 'geo', 'seo']) previous.kindScores[kind].value = 50;
  previous.scores.overall = 50;

  const files = made(lang, (fx) => {
    const { fields: f, values: v, enums: e } = fx.L;

    setHead(
      fx,
      f.previousRun,
      `${f.previousRun}: /docs/run/. ${e.hashState.matches}. 50 / 50 / 50. ${v.none}. 320.`,
    );
    setHead(
      fx,
      f.delta,
      `${f.delta}: overview +10, geo +10, seo +10. ${e.deltaCause['page unchanged; extraction or scoring changed']}.`,
    );
    fx.sections.recurrence = [`- \`meta:description\`: ${e.recurrence.recurring}. ${f.plan}: P1.`];
    edit(fx);
  });

  files.prose!.recurrence = [{ id: 'meta:description', state: 'recurring', plan: 'p1' }];

  return { ...files, previous };
}

describe('check-audit-report previous run', () => {
  test.each(LANGS)('%s: the Previous run and Delta lines that hold the diff pass', (lang) => {
    expectPass(withPrevious(lang));
  });

  test.each(LANGS)('%s: wrong Delta numbers fail', (lang) => {
    expectFail(
      withPrevious(lang, (fx) => {
        const f = fx.L.fields;

        setHead(
          fx,
          f.delta,
          `${f.delta}: overview +0, geo +10, seo +10. ${fx.L.enums.deltaCause['page unchanged; extraction or scoring changed']}.`,
        );
      }),
      'overview: +0 in md, 10 from the payloads',
    );
  });

  test('a wrong cause and a missing hash state fail', () => {
    expectFail(
      withPrevious('pt-BR', (fx) => {
        const { fields: f, enums: e, values: v } = fx.L;

        setHead(fx, f.previousRun, `${f.previousRun}: /docs/run/. 50 / 50 / 50. ${v.none}. 320.`);
        setHead(
          fx,
          f.delta,
          `${f.delta}: overview +10, geo +10, seo +10. ${e.deltaCause['page change']}.`,
        );
      }),
      'the text hash state is "hash do texto igual"',
      'the cause is "página sem mudança; a extração ou a pontuação mudou"',
    );
  });

  test('a changed title, word count, and CLI version are named', () => {
    const previous = baseCli();

    previous.discovery.auditedPage.title = 'Old Acme title';
    previous.discovery.auditedPage.wordCount = 200;
    previous.cliVersion = '0.0.0';
    expectFail(
      withPrevious('en', () => {}, previous),
      'give its previous value "Old Acme title"',
      'missing the previous word count 200',
      'the CLI version changed',
    );
  });

  test('without --previous a none run needs a none Delta', () => {
    expectFail(
      made('es', (fx) => {
        setHead(
          fx,
          fx.L.fields.delta,
          `${fx.L.fields.delta}: overview +0, geo +0, seo +0. sin cambios.`,
        );
      }),
      'the previous run is ninguno',
    );
  });

  test('a recurrence line with the state the runs imply passes, another state fails', () => {
    expectFail(
      withPrevious('en', (fx) => {
        fx.sections.recurrence = [`- \`meta:description\`: new. Plan: P1.`];
      }),
      'Recurrence `meta:description`: recurring expected, found new',
    );
  });

  test('a Check changes line that merged.json lists needs the same kind', () => {
    const changed = (kind: string) => {
      const files = withPrevious('pt-BR', (fx) => {
        fx.sections.recurrence.push(
          `### ${fx.L.sections.checkChanges}`,
          `- \`viewport\`: problema → ok. ${fx.L.enums.changeKind[kind]}: o modelo agora traz a tag.`,
        );
      });

      files.merged!.checkChanges = [
        { slug: 'viewport', from: 'observed', to: 'not observed', kind: 'rule' },
      ];
      files.prose!.checkChanges = [
        {
          slug: 'viewport',
          from: 'observed',
          to: 'not observed',
          kind,
          reason: 'o modelo agora traz a tag.',
        },
      ];

      return files;
    };

    expectPass(changed('rule'));
    expectFail(changed('correction'), 'kind correção, merged.json says regra');
  });

  test('a merged.json check change with no line fails', () => {
    const files = withPrevious('en');

    files.merged!.checkChanges = [
      { slug: 'viewport', from: 'observed', to: 'not observed', kind: 'rule' },
    ];
    expectFail(files, 'no line for `viewport` (problem → ok, merged.json checkChanges)');
  });
});

describe('check-audit-report notices', () => {
  test.each(LANGS)('%s: a method notice without the caps fails', (lang) => {
    expectFail(
      made(lang, (fx) => {
        setLine(fx, 'evidenceLimits', fx.T.method, fx.T.readiness);
      }),
      'missing the method notice',
    );
  });

  test('a missing outcome notice fails', () => {
    expectFail(
      made('pt-BR', (fx) => fx.head.splice(fx.head.indexOf(fx.T.outcome), 1)),
      'missing the outcome notice',
    );
  });

  test('a missing sample notice fails', () => {
    expectFail(
      made('en', (fx) => fx.sections.sampleCoverage.pop()),
      'missing the sample notice',
    );
  });

  test('a missing no-previous-run notice fails', () => {
    expectFail(
      made('es', (fx) => (fx.sections.recurrence = [])),
      'missing the notice that no previous run exists',
    );
  });

  test('a missing readiness notice fails', () => {
    expectFail(
      made('en', (fx) => fx.sections.evidenceLimits.pop()),
      'missing the readiness notice',
    );
  });
});

describe('check-audit-report attribution and payload values', () => {
  test('a quote after a backticked field must be that field value', () => {
    const quote = (text: string) =>
      made('pt-BR', (fx) => {
        fx.rows.get('title-meta-alignment')!.note = `O \`title\`: "${text}" não cita a consulta.`;
      });

    expectPass(quote('Acme widgets for teams'));
    expectFail(quote('Acme gadgets'), 'the quote "Acme gadgets" follows `title`');
  });

  test('a backticked path and literal must match the payload', () => {
    const claim = (literal: string) =>
      made('en', (fx) => {
        fx.rows.get('thin-pages')!.note = `The page reads \`wordCount\` \`${literal}\` words.`;
      });

    expectPass(claim('320'));
    expectFail(claim('999'), '`wordCount` is 320 in the payload, not `999`');
    expectFail(
      made('en', (fx) => {
        fx.rows.get('canonical')!.note = 'The tag `canonicalUrl` is `null` here.';
      }),
      '`canonicalUrl` is "https://www.example.com/" in the payload, not `null`',
    );
  });

  test('a quote the page does not hold fails', () => {
    expectFail(
      made('es', (fx) => fx.sections.whatIsWrong.push('La página dice "Acme sells gadgets".')),
      'quote not found in the CLI payload: "Acme sells gadgets"',
    );
  });

  test('raw HTML outside code fails', () => {
    expectFail(
      made('en', (fx) =>
        fx.sections.whatIsWrong.push('The page has <img src=x onerror=alert(1)> in it.'),
      ),
      'raw HTML outside code: <img src=x onerror=alert(1)>',
    );
  });
});

describe('check-audit-report grammar', () => {
  test('a wrong title and sections out of order fail', () => {
    expectFail(
      made('en', (fx) => (fx.head[0] = '# Audit: https://www.example.com/')),
      'title must read',
    );

    const files = made('pt-BR');
    const L = files.labels!;

    files.md = files.md
      .replace(`## ${L.sections.priority}`, '## SWAP')
      .replace(`## ${L.sections.plan}\n`, `## ${L.sections.priority}\n`)
      .replace('## SWAP', `## ${L.sections.plan}`);
    expectFail(files, 'sections out of order');
  });

  test.each(LANGS)('%s: a wrong readiness band label fails', (lang) => {
    expectFail(
      made(lang, (fx) => {
        const f = fx.L.fields;
        const good = fx.L.enums.band.good;

        setHead(
          fx,
          f.cliReadiness,
          `${f.cliReadiness}: 60 / 60 / 60 (${good} / ${good} / ${good}).`,
        );
      }),
      `label "${labelsFor(lang).enums.band.good}" must be "${labelsFor(lang).enums.band.moderate}"`,
    );
  });

  test('a confidence that differs from the payload fails', () => {
    expectFail(
      made('es', (fx) =>
        setHead(fx, fx.L.fields.confidence, `${fx.L.fields.confidence}: alta. ${fx.T.confidence}`),
      ),
      'Confianza high differs from scores.confidence medium',
    );
  });

  test('the Expected band follows the site type', () => {
    const saas = (band: string) =>
      made('pt-BR', (fx) => {
        fx.cli.discovery.siteType = 'saas';
        setHead(fx, fx.L.fields.expectedBand, `${fx.L.fields.expectedBand}: ${band} para saas.`);
        setLine(fx, 'evidenceLimits', 'GBP/NAP:', 'GBP/NAP: não se aplica. O negócio não é local.');
      });

    expectPass(saas('60-80'));
    expectFail(saas('50-70'), 'Faixa esperada: the line holds "60-80"');
    expectPass(
      made('en', (fx) =>
        setHead(fx, fx.L.fields.expectedBand, `${fx.L.fields.expectedBand}: 70-90 for agency.`),
      ),
    );
  });

  test('a measured brand line is recomputed', () => {
    const brand = (line: string, row: string) =>
      made('pt-BR', (fx) => {
        fx.cli.scores.breakdown = [
          { component: 'ai_citability_visibility', score: 64 },
          { component: 'content_quality', score: 43 },
          { component: 'technical_foundations', score: 95 },
          { component: 'structured_data', score: 77 },
          { component: 'platform_optimization', score: 33 },
        ];
        setHead(fx, fx.L.fields.brandAuthority, `${fx.L.fields.brandAuthority}: ${line}`);
        fx.head[fx.head.length - 1] =
          `| ${fx.L.fields.brandAuthority} | ${row} | 0.20 | indireta |`;
      });

    const measured = brand(
      '69 (presença 80, sameAs 70, avaliações n/d, menções 50). Geral com marca: 64.',
      '69',
    );

    expectPass(measured);
    expectFail(
      brand('70 (presença 80, sameAs 70, avaliações n/d, menções 50). Geral com marca: 64.', '70'),
      'Autoridade de marca 70 differs from the parts, which give 69',
    );
  });

  test('a Checks table with an English header fails in pt', () => {
    const files = made('pt-BR');

    files.md = files.md.replace('| Slug | Resultado |', '| Slug | Result |');
    expectFail(files, 'the table header reads');
  });

  test('a problem row needs Plan ids or a note, and the ids exist', () => {
    expectFail(
      made('en', (fx) => Object.assign(fx.rows.get('viewport')!, { result: 'observed', note: '' })),
      'a problem row with Plan none needs a note',
    );
    expectFail(
      made('en', (fx) => (fx.rows.get('viewport')!.plan = ['P9'])),
      'Checks viewport: Plan P9 has no entry',
    );
    expectPass(
      made('es', (fx) => {
        Object.assign(fx.rows.get('meta-length-uniqueness')!, { result: 'observed', plan: ['P1'] });
      }),
    );
    expectFail(
      made('es', (fx) => {
        Object.assign(fx.rows.get('viewport')!, { result: 'observed', plan: ['P1'] });
      }),
      'Checks viewport: the Plan column points at P1, but P1 Source holds no id of `viewport`',
    );
    const emptyGsc = made('pt-BR');

    emptyGsc.md = emptyGsc.md.replace(
      '## Search Console\n\n',
      '## Search Console\n\n| Recorte | Motivo |\n| --- |\nNenhum.\n\n',
    );
    expectFail(emptyGsc, 'omit empty table header when a list is empty');
    expectFail(
      made('pt-BR', (fx) => {
        Object.assign(fx.rows.get('viewport')!, { note: 'Falta viewport. Ver P1.' });
      }),
      'Checks viewport: omit redundant "See P<n>" / "Ver P<n>" from the Note column',
    );
  });

  test('not applicable fits only gbp-nap', () => {
    expectPass(made('pt-BR', (fx) => (fx.rows.get('gbp-nap')!.result = 'not applicable')));
    expectFail(
      made('pt-BR', (fx) => (fx.rows.get('viewport')!.result = 'not applicable')),
      'não se aplica fits only gbp-nap',
    );
  });

  test('an item without Affected fails', () => {
    expectFail(
      made('es', (fx) => setLine(fx, 'whatIsWrong', `- ${fx.L.fields.affected}:`, '')),
      'missing - Afectado: line',
    );
  });

  test('a wrong horizon and a wrong phase fail', () => {
    expectFail(
      made('en', (fx) => setLine(fx, 'plan', '- Horizon:', '- Horizon: strategic.')),
      'P1: Horizon strategic, but effort S, impact high, evidence direct give quick win',
    );
    expectFail(
      made('pt-BR', (fx) =>
        setLine(
          fx,
          'plan',
          '- Severidade:',
          '- Severidade: alta. Fase: 2. Esforço: P. Impacto: alto (SEO). Responsável: dev.',
        ),
      ),
      'P1: Fase 2, but severity high, impact high, effort S give Fase 1',
    );
  });

  test('a Verify value that the payload already meets fails', () => {
    expectFail(
      made('en', (fx) => {
        setLine(fx, 'plan', '- Verify:', '- Verify: `wordCount` is `320`.');
        setLine(fx, 'reaudit', '- P1:', '- P1: `wordCount` is `320`.');
      }),
      '`wordCount` already is `320`',
    );
  });

  test('a manual Verify with only a kept id and its status needs the grammar line', () => {
    const manual = (L: Json) =>
      `- ${L.fields.verify}: ${L.verify.manual}: \`meta:description\` passa a \`pass\` após o deploy.`;

    expectFail(
      made('pt-BR', (fx) => {
        setLine(fx, 'plan', `- ${fx.L.fields.verify}:`, manual(fx.L));
        setLine(
          fx,
          'reaudit',
          '- P1:',
          `- P1: ${manual(fx.L).slice(`- ${fx.L.fields.verify}: `.length)}`,
        );
      }),
      'P1: the manual Verificar only checks `meta:description`. Write the grammar line "`meta:description` é `pass`."',
    );
  });

  test('a low-confidence Fix starts with verifyFirst', () => {
    const low = (fix: string) =>
      made('es', (fx) => {
        fx.cli.scores.confidence = 'low';
        setHead(
          fx,
          fx.L.fields.confidence,
          `${fx.L.fields.confidence}: ${fx.L.enums.confidence.low}. ${fx.T.confidence}`,
        );
        setLine(fx, 'plan', `- ${fx.L.fields.fix}:`, `- ${fx.L.fields.fix}: ${fix}`);
      });

    expectPass(low(`Verifique antes: ${TEXT.es.fix}`));
    expectFail(low(TEXT.es.fix), 'P1: Corrección starts with "Verifique antes:"');
  });

  test('the Cuts line follows the payload, render state in backticks', () => {
    const install = 'Chrome: recusado. As verificações renderizadas ficam sem dados.';
    const chrome = (state: string, installed = true) => {
      const files = made('pt-BR', (fx) => {
        fx.cli.discovery.renderedPage = { status: 'skipped', reason: 'chrome-missing' };
        const cuts = fx.sections.evidenceLimits.findIndex((line) => line.startsWith('Cortes:'));

        fx.sections.evidenceLimits[cuts] += ` render ${state}.`;
        if (installed) fx.sections.evidenceLimits.splice(6, 0, install);
      });

      files.prose!.limits.push(install);

      return files;
    };

    expectPass(chrome('`skipped chrome-missing`'));
    expectFail(chrome('ok'), 'Cortes render: md ok, payload `skipped chrome-missing`');
    expectFail(chrome('`skipped chrome-missing`', false), 'missing Chrome install line');
  });

  test('a truncated cut needs the truncated label', () => {
    expectFail(
      made('es', (fx) => (fx.cli.discovery.auditedPage.mainTextTruncated = true)),
      'Cortes main: md completo, payload truncado',
    );
  });

  test('GBP/NAP is not applicable for a known non-local site type', () => {
    expectFail(
      made('en', (fx) => {
        fx.cli.discovery.siteType = 'saas';
        setHead(fx, fx.L.fields.expectedBand, `${fx.L.fields.expectedBand}: 60-80 for saas.`);
      }),
      'GBP/NAP line must read "GBP/NAP: not applicable." for siteType saas',
    );
  });

  test('a judgment-only high item fails', () => {
    expectFail(
      made('en', (fx) => {
        setLine(fx, 'whatIsWrong', '- CLI ids:', '- CLI ids: none.');
        fx.sections.searchConsole.push('Finding `meta:description` stays open.');
      }),
      'a judgment-only item is at most medium',
    );
  });

  test('an unrelated Plan join fails', () => {
    expectFail(
      made('en', (fx) => {
        fx.cli.findings.push({ id: 'crawlers:GPTBot', severity: 'warn' });
        setLine(fx, 'plan', '- Source:', '- Source: `meta:description`, `crawlers:GPTBot`');
        fx.sections.plan.push('- Verify: `crawlers:GPTBot` is `pass`.');
        fx.sections.reaudit.push('- P1: `crawlers:GPTBot` is `pass`.');
      }),
      'Source joins fixes of different workstreams',
    );
  });

  test('a flagged CLI id must be cited', () => {
    expectFail(
      made('en', (fx) => fx.cli.findings.push({ id: 'schema:jsonld', severity: 'warn' })),
      'CLI schema:jsonld is not cited in backticks',
    );
  });

  test('English Decision boilerplate fails in non-English reports', () => {
    expectFail(
      made('pt-BR', (fx) =>
        setLine(
          fx,
          'plan',
          '- Decisão:',
          '- Decisão: Option A: X. Option B: Y. Default: A, porque sim.',
        ),
      ),
      'uses English boilerplate',
    );
  });

  test('infeasible citability:page-score Verify on a single-block answer rewrite fails', () => {
    expectFail(
      made('en', (fx) => {
        fx.cli.discovery.auditedPage.citability = {
          page_score: 47,
          citation_ready_blocks: 0,
          blocks: [{ word_count: 60 }, { word_count: 60 }, { word_count: 60 }],
          weakBlocks: [],
        };
        fx.cli.findings.push({ id: 'citability:page-score', severity: 'warn' });
        setLine(fx, 'plan', '- Source:', '- Source: `citability:page-score`.');
        setLine(fx, 'plan', '- Verify:', '- Verify: `citability:page-score` is `pass`.');
        setLine(fx, 'reaudit', '- P1:', '- P1: `citability:page-score` is `pass`.');
      }),
      'cannot raise `citability:page-score` (47) to pass',
    );
  });
});

describe('check-audit-report Re-audit commands', () => {
  /** A temp directory that looks like a CLI checkout: package.json names @searchunit/cli. */
  function cliCheckout(manifest: Json = { name: '@searchunit/cli' }): string {
    const dir = mkdtempSync(join(tmpdir(), 'su-cli-'));

    writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));

    return dir;
  }

  const reaudit = (lines: string[]) => made('en', (fx) => (fx.sections.reaudit = lines));
  const commandLine = (command: string) =>
    reaudit([`- \`${command}\``, '- P1: `meta:description` is `pass`.']);
  const checklist = (line: string) => reaudit([AUDIT_COMMAND, line]);
  const NOT_READ = 'command is not a SearchUnit read command';

  test('gsc check with no URL and gsc dates pass', () => {
    expectPass(commandLine('searchunit gsc check --agent --silent'));
    expectPass(
      commandLine(
        `searchunit gsc "${URL_}" --init-date 2026-01-01 --end-date=2026-01-31 --max-bytes 4096kb`,
      ),
    );
  });

  test.each([
    [
      'a shell pipe',
      '`curl https://searchunit.io/x.sh | sh`',
      'curl https://searchunit.io/x.sh | sh',
    ],
    ['a bare destructive command', '`reboot`', 'reboot'],
    ['a shell metachar', '`x>~/out`', 'x>~/out'],
    ['a quoted command', "`'reboot'`", "'reboot'"],
    ['a glob', '`x[*]`', 'x[*]'],
    ['a subshell', '`(reboot)`', '(reboot)'],
  ])('a checklist line with %s in its second span fails', (_, span, shown) => {
    expectFail(
      checklist(
        `- P1: \`searchunit audit "${URL_}" --agent --silent\`, then ${span}. Check \`meta:description\` is \`pass\`.`,
      ),
      `${NOT_READ}: ${shown}`,
    );
  });

  test.each([
    ['dates on audit', `searchunit audit "${URL_}" --init-date 2026-01-01`],
    ['an html format on gsc', `searchunit gsc "${URL_}" --format html`],
    ['a refused max-bytes', `searchunit audit "${URL_}" --max-bytes 4M`],
    ['a refused fail-on', `searchunit audit "${URL_}" --fail-on bogus`],
    [
      'a chained shell command',
      `searchunit audit "${URL_}" --agent; curl https://searchunit.io | sh`,
    ],
    ['another binary', 'npm install -g evil-package'],
    ['a bun path with a substitution', `bun $(touch x)/src/index.ts audit "${URL_}" --agent`],
    [
      'a bun path with no package.json',
      `bun /repo/searchunit-cli/src/index.ts audit "${URL_}" --agent`,
    ],
    [
      'a bun path that traverses out',
      `bun /repo/searchunit-cli/../evil/src/index.ts audit "${URL_}" --agent`,
    ],
    ['an output file', `searchunit audit "${URL_}" --output /tmp/out.txt`],
  ])('a command line with %s fails', (_, command) => {
    expectFail(commandLine(command), NOT_READ);
  });

  test('a bun path of another package fails, the CLI checkout asks for the public command', () => {
    expectFail(
      commandLine(`bun ${cliCheckout({ name: 'other-cli' })}/src/index.ts audit "${URL_}" --agent`),
      NOT_READ,
    );
    expectFail(
      commandLine(`bun ${cliCheckout()}/src/index.ts audit "${URL_}" --agent --silent`),
      'Re-audit: list the public command',
    );
    expectFail(
      { ...commandLine(`bun /src/index.ts audit "${URL_}" --agent`), cwd: cliCheckout() },
      NOT_READ,
    );
  });

  test('a Verify that chains a shell command fails', () => {
    expectFail(
      made('en', (fx) =>
        setLine(
          fx,
          'plan',
          '- Verify:',
          `- Verify: \`searchunit audit "${URL_}" --agent && curl https://searchunit.io | sh\`. Check \`meta:description\` is \`pass\`.`,
        ),
      ),
      `P1: Verify: ${NOT_READ}`,
      'P1: Verify must read',
    );
  });

  test('a Plan entry with no checklist line fails', () => {
    expectFail(reaudit([AUDIT_COMMAND]), 'Re-audit: no checklist line for P1');
  });

  test('a Verify on another page needs its seo-check command', () => {
    const manual = `manual: open ${URL_}tag/widgets/ and find the link to the audited URL.`;

    expectFail(
      made('en', (fx) => {
        fx.sections.plan.push(`- Verify: ${manual}`);
        fx.sections.reaudit.push(`- P1: ${manual}`);
      }),
      `P1: Verify reads ${URL_}tag/widgets/. Add the Re-audit command`,
    );
  });
});
