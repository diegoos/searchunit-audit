// Renders the HTML audit report body and header metadata in pure Node ESM.

const SEV = {
  fail: ['Fail', 'fail', '×'],
  warn: ['Warning', 'warn', '!'],
  pass: ['Ok', 'ok', '✓'],
  info: ['Note', 'info', 'i'],
};

export function createRenderer(ctx, normHelpers) {
  const {
    RUN,
    t,
    tn,
    enumText,
    fieldName,
    bandToken,
    bandText,
    esc,
    richText,
    safeHref,
    evidenceOf,
    confOf,
    formatWhen,
    formatNum,
    yn,
  } = ctx;
  const { scoreText, clampPct, crawlerState, groupLabel } = normHelpers;

  function isBlank(value) {
    if (value == null || value === '') return true;
    if (Array.isArray(value) && value.length === 0) return true;
    return false;
  }

  const TONE_ICON = { fail: '×', warn: '!', ok: '✓', info: 'i' };

  function markHtml(tone, word) {
    const cls = tone || '';
    const icon = TONE_ICON[cls] || '–';
    return `<span class="mark ${esc(cls)}"><span class="glyph ${esc(cls)}" aria-hidden="true">${icon}</span>${esc(word)}</span>`;
  }

  function sevChip(severity) {
    const [word, cls, icon] = SEV[severity] || ['Note', 'info', 'i'];
    return { word: t(word), cls, icon };
  }

  /* Prose severity tokens and their tones. The word comes from the run map. */
  const PRIORITY_TONE = { critical: 'fail', high: 'warn', medium: 'info', low: '' };

  function priorityMark(priority) {
    const value = String(priority || '');
    return [enumText('severity', value), PRIORITY_TONE[value] || ''];
  }

  function factsHtml(rows) {
    return `<dl class="facts">${rows
      .map((row) => {
        const href = row.href ? safeHref(row.href) : '';
        const value = href ? `<a href="${esc(href)}">${esc(row.value)}</a>` : esc(row.value);
        return `<div><dt>${esc(row.label)}</dt><dd>${value}</dd></div>`;
      })
      .join('')}</dl>`;
  }

  function rowsOrNote(rows, missing, empty) {
    if (rows == null) return `<p class="empty">${esc(missing)}</p>`;
    if (!rows.length) return `<p class="empty">${esc(empty)}</p>`;
    return factsHtml(rows);
  }

  function tableHtml(caption, headers, rows, cls = '') {
    const head = headers.map((name) => `<th scope="col">${esc(name)}</th>`).join('');
    const body = rows
      .map(
        (cells) =>
          `<tr>${cells.map((cell, index) => `<td data-label="${esc(headers[index])}"><span class="cell">${cell}</span></td>`).join('')}</tr>`,
      )
      .join('');
    const title = caption ? `<caption>${esc(caption)}</caption>` : '';
    return `<div class="scroller"><table class="stack${cls ? ` ${esc(cls)}` : ''}">${title}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function subscoreHtml(name, score, note) {
    const n = score ? Number(score.value) : Number.NaN;
    const has = !Number.isNaN(n);
    const text = has ? scoreText(n) : t('no score');
    return `<li class="subscore">
        <div class="subscore-head"><span class="subscore-name">${esc(name)}</span><span class="subscore-value">${esc(text)}${has ? ` <small>${esc(t('of 100'))}</small>` : ''}</span></div>
        <div class="bar" role="img" aria-label="${esc(name)} ${esc(text)}${has ? ` ${esc(t('of 100'))}` : ''}"><span style="width: ${clampPct(n)}%"></span></div>
        <p class="subscore-note">${esc(note)}</p>
      </li>`;
  }

  /* CrUX facts on one line: `Status: skipped · CrUX key: no`. */
  function factLine(rows) {
    return (rows || []).map((row) => `${row.label}: ${row.value}`).join(' · ');
  }

  function cruxHtml(doc) {
    const inScore = doc.cruxAvailable === true;
    const note = factLine(doc.cruxFacts);
    return `<li class="subscore">
        <div class="subscore-head"><span class="subscore-name">CrUX</span><span class="subscore-value is-text">${esc(inScore ? t('In the score') : t('Out of the score'))}</span></div>
        ${note ? `<p class="subscore-note">${esc(note)}</p>` : ''}
      </li>`;
  }

  /* The CLI band thresholds (src/engine/scoring.ts), lowest first. */
  const SCALE_BANDS = [
    ['0–39', 'needs_attention'],
    ['40–54', 'below_average'],
    ['55–69', 'moderate'],
    ['70–84', 'good'],
    ['85–100', 'excellent'],
  ];

  function heroHtml(doc, counts) {
    const value = doc.headline?.value;
    const has = !(value == null || value === '') && !Number.isNaN(Number(value));
    const n = has ? Number(value) : Number.NaN;
    const text = has ? scoreText(n) : t('no score');
    const band = bandToken(doc.headline?.band, doc.headline?.label);
    const label = (band && bandText(band, doc.headline?.label)) || t('No label');
    const conf = confOf(doc.confidence) || t('no value');
    const ev = evidenceOf(doc.evidenceQuality) || t('no value');
    const sentence = has
      ? t('Score {n} of 100, {label}.', { n: text, label: label.toLowerCase() })
      : '';
    const firstStep = doc.priority?.[0]?.title
      ? `${sentence ? ' ' : ''}${t('First step: {title}.', { title: doc.priority[0].title })}`
      : '';
    const mark = has ? `<span class="scale-mark" style="left: ${clampPct(n)}%"></span>` : '';
    const scaleLabel = has
      ? t('Score {n} on a 0 to 100 scale', { n: text })
      : t('No score on a 0 to 100 scale');
    return `<section class="hero" id="readiness" aria-labelledby="readiness-title">
        <h2 class="hero-title" id="readiness-title" tabindex="-1">${esc(t('Result'))}</h2>
        <div class="hero-grid">
          <div>
            <p class="hero-num${has ? '' : ' is-empty'}">${esc(text)}${has ? `<small>${esc(t('of 100'))}</small>` : ''}</p>
            <p class="hero-label">${esc(label)}</p>
            <p class="hero-caption">${esc(doc.headline?.caption || t('Readiness'))}</p>
            <p class="hero-sentence">${esc(sentence)}${esc(firstStep)}</p>
          </div>
          <ul class="subscores">
            ${subscoreHtml('SEO', doc.seo, t('Google search and the like.'))}
            ${subscoreHtml('GEO', doc.geo, t('AI answers that cite the page.'))}
            ${cruxHtml(doc)}
          </ul>
        </div>
        <div class="scale">
          <div class="scale-track" role="img" aria-label="${esc(scaleLabel)}">${SCALE_BANDS.map(() => '<span></span>').join('')}${mark}</div>
          <ul class="scale-labels">
            ${SCALE_BANDS.map(([range, token]) => `<li><span class="scale-range">${range}</span>${esc(bandText(token))}</li>`).join('')}
          </ul>
        </div>
        <dl class="tally">
          <div class="${counts.fails ? 'fail' : ''}"><dt>${esc(t('Fails'))}</dt><dd><a href="#findings" data-filter="fail" aria-label="${esc(tn(counts.fails, '{n} fail, show it in Findings', '{n} fails, show them in Findings'))}">${counts.fails}</a></dd></div>
          <div class="${counts.warns ? 'warn' : ''}"><dt>${esc(t('Warnings'))}</dt><dd><a href="#findings" data-filter="warn" aria-label="${esc(tn(counts.warns, '{n} warning, show it in Findings', '{n} warnings, show them in Findings'))}">${counts.warns}</a></dd></div>
          <div><dt>${esc(t('Ok'))}</dt><dd><a href="#findings" data-filter="pass" aria-label="${esc(t('{n} ok, show them in Findings', { n: counts.oks }))}">${counts.oks}</a></dd></div>
          <div class="${counts.blockers ? 'fail' : ''}"><dt>${esc(t('Blockers'))}</dt><dd>${counts.blockers}</dd></div>
        </dl>
        <p class="hero-foot">${esc(t('The score comes from the HTML the server returned. Visits, rank, and AI citation stay out of that number.'))} ${esc(t('Confidence {v}.', { v: conf }))} ${esc(t('Evidence {v}.', { v: ev }))}</p>
      </section>`;
  }

  function methodologySentence(weights, brandWeight) {
    const named = [
      ['ai_citability_visibility', t('AI citability')],
      ['brand', t('brand authority')],
      ['content_quality', t('content quality')],
      ['technical_foundations', t('technical foundations')],
      ['structured_data', t('structured data')],
      ['platform_optimization', t('platform optimization')],
    ];

    return named
      .map(([key, label]) => {
        const value = key === 'brand' ? brandWeight : weights?.[key];

        return `${label} ${Math.round(Number(value) * 100)}%`;
      })
      .join(', ');
  }

  function breakdownHtml(rows, brand, weights, brandWeight) {
    if (!rows?.length) return `<p class="empty">${esc(t('This file has no component table.'))}</p>`;

    // Brand authority is always the sixth row. Not measured, its weight is out of the sum.
    const shown = brand
      ? [
          ...rows.map((row) => ({
            ...row,
            weight:
              typeof weights?.[row.component] === 'number' ? weights[row.component] : row.weight,
          })),
          {
            name: t('Brand authority'),
            score: brand.score,
            weight: brandWeight,
            evidence: 'proxy',
          },
        ]
      : [
          ...rows,
          {
            name: t('Brand authority'),
            score: null,
            weight: brandWeight,
            evidence: 'insufficient',
          },
        ];
    const items = shown
      .map(
        (row) => `<li class="part">
          <div class="part-head"><span>${esc(row.name)}</span><span class="part-val">${row.score == null ? esc(t('N/A')) : esc(formatNum(row.score))}</span></div>
          <div class="bar" aria-hidden="true"><span style="width: ${row.score == null ? 0 : clampPct(row.score)}%"></span></div>
          <p class="part-meta">${esc(t('Weight {w}, evidence {e}.', { w: row.score == null ? t('not counted') : formatNum(row.weight), e: evidenceOf(row.evidence) }))}</p>
        </li>`,
      )
      .join('');
    return `<p class="muted prose">${esc(t('Each bar is one part of the score. The weight says how much it counts in the total. Lab, on this bar, is what the static HTML shows. CrUX is the field metric.'))}</p>
      <ul class="parts">${items}</ul>`;
  }

  function blockersHtml(rows) {
    if (!rows?.length) return '';
    const items = rows
      .map(
        (row) =>
          `<li class="callout"><span class="glyph fail" aria-hidden="true">×</span><p><strong>${esc(t('Blocker'))}</strong> <code>${esc(row.id)}</code> ${esc(t('caps {component} at {cap}.', { component: row.component, cap: formatNum(row.cap) }))}</p></li>`,
      )
      .join('');
    return `<ul class="callouts">${items}</ul>`;
  }

  /* Brand authority comes from the skill's web search, not the CLI. The fill computed both numbers. */
  function brandHtml(brand, weights, brandWeight) {
    if (!brand) {
      return `<p class="muted prose">${esc(t('Brand authority was not measured. The overall is the CLI score.'))}</p>`;
    }
    const parts = Object.entries(brand.parts)
      .map(
        ([key, value]) =>
          `${esc((RUN && RUN.brandParts && RUN.brandParts[key]) || key)} ${value === null ? esc(t('n/a')) : esc(formatNum(value))}`,
      )
      .join(', ');
    return `<ul class="parts"><li class="part">
          <div class="part-head"><span>${esc(t('Brand authority'))}</span><span class="part-val">${esc(formatNum(brand.score))}</span></div>
          <div class="bar" aria-hidden="true"><span style="width: ${clampPct(brand.score)}%"></span></div>
          <p class="part-meta">${esc(t('Weight {w}, from web search:', { w: formatNum(brandWeight) }))} ${parts}.</p>
        </li></ul>
        <p class="muted prose">${esc(t('Overall with brand: {n}.', { n: formatNum(brand.overall) }))} ${esc(t('It uses the methodology weights: {list}. A component without a score stays out.', { list: methodologySentence(weights, brandWeight) }))}</p>`;
  }

  function readingHtml(doc) {
    const blockers = blockersHtml(doc.blockers);
    return `<div class="reading">
        <div class="context"><h3>${esc(t('About this reading'))}</h3>${rowsOrNote(doc.context, t('No reading context.'), t('No reading context.'))}</div>
        <div class="${blockers ? '' : 'wide'}">
          <h3>${esc(t('Where the score comes from'))}</h3>
          ${breakdownHtml(doc.breakdown, doc.brand, doc.componentWeights, doc.brandWeight)}
          ${brandHtml(doc.brand, doc.componentWeights, doc.brandWeight)}
        </div>
        ${blockers ? `<div><h3>${esc(t('What caps the score'))}</h3>${blockers}</div>` : ''}
      </div>`;
  }

  function severityChip(severity) {
    if (!severity) return '';
    const [word, cls] = priorityMark(severity);
    return `<span class="sev ${esc(cls)}">${esc(word)}</span>`;
  }

  /* The Plan id as the page shows it: p1 reads as P1. The anchor keeps the lowercase id. */
  function planLabel(plan) {
    return String(plan || '').toUpperCase();
  }

  function idsHtml(ids) {
    if (!ids?.length) return '';
    return `<p class="ids">${ids.map((id) => `<code>${esc(id)}</code>`).join('')}</p>`;
  }

  /* Small key/value line under an item: evidence, confidence, Plan link, affected scope. */
  function metaHtml(pairs) {
    const rows = pairs
      .filter(([, value]) => value)
      .map(
        ([name, value, wide]) =>
          `<div${wide ? ' class="wide"' : ''}><dt>${esc(name)}</dt><dd>${value}</dd></div>`,
      )
      .join('');
    return rows ? `<dl class="item-meta">${rows}</dl>` : '';
  }

  function planLink(plan) {
    if (!plan) return '';
    return `<a href="#${esc(encodeURIComponent(String(plan)))}">${esc(planLabel(plan))}</a>`;
  }

  function issueList(items, cls, icon, empty) {
    if (items == null) return '';
    if (!items.length) return `<p class="empty">${esc(empty)}</p>`;
    return `<ul class="items">${items
      .map((item) => {
        const quote = item.quote ? `<blockquote><p>"${esc(item.quote)}"</p></blockquote>` : '';
        const meta = metaHtml([
          [t('Evidence'), esc(evidenceOf(item.evidence) || t('no label'))],
          [t('Confidence'), esc(confOf(item.confidence) || t('no label'))],
          [t('Plan'), planLink(item.plan)],
          [
            t('Affects'),
            item.affected ? `<span class="break">${esc(item.affected)}</span>` : '',
            true,
          ],
        ]);
        return `<li class="item ${cls}">
          <div class="item-head"><span class="glyph ${cls}" aria-hidden="true">${icon}</span><h4>${esc(item.title)}</h4>${severityChip(item.severity)}</div>
          <p>${richText(item.text)}</p>
          ${quote}
          ${idsHtml(item.ids)}
          ${meta}
        </li>`;
      })
      .join('')}</ul>`;
  }

  function diagnosisHtml(doc) {
    if (doc.wrong == null && doc.improve == null) {
      return `<p class="empty">${esc(t('The prose diagnosis is not in this file.'))}</p>`;
    }
    return `<div class="split">
        <div><h3>${esc(t('What is wrong'))}</h3>${issueList(doc.wrong, 'fail', '×', t('No confirmed issues found. Evidence limitation: the list was empty.'))}</div>
        <div><h3>${esc(t('What to improve'))}</h3>${issueList(doc.improve, 'warn', '!', t('No confirmed issues found. Evidence limitation: the list was empty.'))}</div>
      </div>`;
  }

  /* Severity rank inside a group: what needs work comes first. */
  const SEV_RANK = { fail: 0, warn: 1, info: 2, pass: 3 };

  /* The CLI finding title as received. A localized title may exist only keyed by finding `code` or `id`, never by English text; this template has none. */
  function findingTitle(finding) {
    return finding.title ? String(finding.title) : '';
  }

  function hasData(finding) {
    return (
      finding &&
      finding.data != null &&
      typeof finding.data === 'object' &&
      !Array.isArray(finding.data) &&
      Object.keys(finding.data).length > 0
    );
  }

  /* A finding data key: the run map label (`dataKeys.length`), else the raw key as code. */
  function dataKeyHtml(key) {
    const word = RUN && RUN.dataKeys ? RUN.dataKeys[key] : undefined;
    return typeof word === 'string' ? esc(word) : `<code>${esc(key)}</code>`;
  }

  function dataKeyText(key) {
    const word = RUN && RUN.dataKeys ? RUN.dataKeys[key] : undefined;
    return typeof word === 'string' ? word : key;
  }

  function isPlain(value) {
    return value == null || typeof value !== 'object';
  }

  function plainText(value) {
    if (value == null) return '—';
    if (typeof value === 'boolean') return yn(value);
    if (typeof value === 'number') return formatNum(value);
    return String(value);
  }

  /* A data value: a scalar as text, an array of scalars joined, an object as nested key/value rows. */
  function dataValueHtml(value) {
    if (isPlain(value)) return esc(plainText(value));
    if (Array.isArray(value)) {
      if (value.every(isPlain)) return esc(value.map(plainText).join(', '));
      return value.map(dataValueHtml).join('<br>');
    }
    return dataRowsHtml(value);
  }

  function dataEntriesHtml(data) {
    return Object.entries(data)
      .map(
        ([key, value]) =>
          `<div data-key="${esc(key)}"><dt>${dataKeyHtml(key)}</dt><dd>${dataValueHtml(value)}</dd></div>`,
      )
      .join('');
  }

  function dataRowsHtml(data) {
    return `<dl class="fields data-rows">${dataEntriesHtml(data)}</dl>`;
  }

  /* The one-line preview of a finding that needs work: its data as `Label: value` pairs, else the CLI detail. */
  function findingPreview(finding) {
    if (!hasData(finding)) return finding.detail == null ? '' : String(finding.detail);
    return Object.entries(finding.data)
      .filter(([, value]) => isPlain(value) || (Array.isArray(value) && value.every(isPlain)))
      .map(
        ([key, value]) =>
          `${dataKeyText(key)}: ${Array.isArray(value) ? value.map(plainText).join(', ') : plainText(value)}`,
      )
      .join(' · ');
  }

  function sevRank(severity) {
    return SEV_RANK[severity] ?? 2;
  }

  function findingsHtml(items) {
    if (!items?.length) return `<p class="empty">${esc(t('No finding in this file.'))}</p>`;
    /* One group per label, in the order of first appearance. A source split across the payload joins one group. */
    const byLabel = new Map();
    items.forEach((finding, order) => {
      const label = groupLabel(finding.source);
      if (!byLabel.has(label)) byLabel.set(label, { label, order, items: [] });
      byLabel.get(label).items.push(finding);
    });
    const groups = [...byLabel.values()]
      .map((group) => ({
        ...group,
        items: group.items
          .map((finding, index) => ({ finding, index }))
          .sort(
            (a, b) =>
              sevRank(a.finding.severity) - sevRank(b.finding.severity) || a.index - b.index,
          )
          .map((entry) => entry.finding),
      }))
      .map((group) => ({ ...group, worst: sevRank(group.items[0].severity) }))
      .sort((a, b) => a.worst - b.worst || a.order - b.order);
    let firstFailOpen = false;
    const blocks = groups
      .map((group) => {
        const count = (severity) => group.items.filter((f) => f.severity === severity).length;
        const fails = count('fail');
        const warns = count('warn');
        const oks = count('pass');
        const notes = group.items.length - fails - warns - oks;
        const tallies = [
          [fails, fails === 1 ? 'fail' : 'fails', 'fail'],
          [warns, warns === 1 ? 'warning' : 'warnings', 'warn'],
          [notes, notes === 1 ? 'note' : 'notes', 'info'],
          [oks, 'ok', 'ok'],
        ]
          .filter(([n]) => n)
          .map(([n, word, tone]) => `<span class="tally-chip ${tone}">${n} ${esc(t(word))}</span>`)
          .join('');
        const total = tn(group.items.length, '{n} item', '{n} items');
        const rows = group.items
          .map((finding) => {
            const { word, cls, icon } = sevChip(finding.severity);
            const open = finding.severity === 'fail' && !firstFailOpen ? ' open' : '';
            if (open) firstFailOpen = true;
            const needsWork = finding.severity === 'fail' || finding.severity === 'warn';
            const detail = findingPreview(finding);
            const preview =
              needsWork && detail ? `<span class="row-detail">${esc(detail)}</span>` : '';
            const code = finding.code
              ? `<div><dt>${esc(t('Code'))}</dt><dd><code>${esc(finding.code)}</code></dd></div>`
              : '';
            const body = hasData(finding)
              ? dataEntriesHtml(finding.data)
              : `<div><dt>${esc(t('Detail'))}</dt><dd>${esc(finding.detail == null || finding.detail === '' ? t('no detail') : finding.detail)}</dd></div>`;
            return `<details class="action finding" data-finding data-severity="${esc(finding.severity || 'info')}"${open}>
              <summary><span class="glyph ${cls}" aria-hidden="true">${icon}</span><span class="row-main"><span class="row-line"><span class="row-title">${esc(findingTitle(finding))}</span><code class="row-id">${esc(finding.id)}</code></span>${preview}</span><span class="mark ${cls}">${esc(word)}</span><span class="chev" aria-hidden="true"></span></summary>
              <div><dl class="fields"><div><dt>${esc(t('Source'))}</dt><dd>${esc(finding.source || t('no source'))}</dd></div>${code}${body}</dl></div>
            </details>`;
          })
          .join('');
        /* Groups with a fail or a warning start open. A group of ok and notes starts closed. */
        const startOpen = group.worst <= 1;
        return `<details class="group" data-group${startOpen ? ' open data-start-open' : ''}>
            <summary class="group-head"><h3><span class="chev" aria-hidden="true"></span><span class="group-name">${esc(group.label)}</span><span class="group-count"><span class="tallies">${tallies}</span><span class="group-total">${esc(total)}</span></span></h3></summary>
            <div class="rows">${rows}</div>
          </details>`;
      })
      .join('');
    return `<div class="findings"><div class="tools">
        <div>
          <p class="tool-label" id="severity-label">${esc(t('Severity'))}</p>
          <div class="segmented" role="group" aria-labelledby="severity-label" id="filters">
            <button type="button" data-sev="all" aria-pressed="true">${esc(t('All'))}</button>
            <button type="button" data-sev="fail" aria-pressed="false">${esc(t('Fails'))}</button>
            <button type="button" data-sev="warn" aria-pressed="false">${esc(t('Warnings'))}</button>
            <button type="button" data-sev="pass" aria-pressed="false">${esc(t('Ok'))}</button>
            <button type="button" data-sev="info" aria-pressed="false">${esc(t('Notes'))}</button>
          </div>
        </div>
        <div>
          <label class="tool-label" for="filter-text">${esc(t('Filter by text'))}</label>
          <input id="filter-text" type="search" autocomplete="off" placeholder="${esc(t('Filter findings'))}" />
        </div>
      </div>
      <p id="count" class="count-line" aria-live="polite"></p>
      <p id="filter-empty" class="empty" hidden>${esc(t('No finding matches that filter.'))}</p>
      ${blocks}</div>`;
  }

  /* Impact word, with the impact scope in parentheses when the prose names it. */
  function impactText(action) {
    const impact = enumText('impact', action.impact);
    const scope = enumText('impactScope', action.impactScope);
    return impact && scope ? `${impact} (${scope})` : impact;
  }

  function actionsHtml(items) {
    if (items == null) {
      return `<p class="empty">${esc(t('The Plan is not in this file.'))}</p>`;
    }
    if (!items.length) return `<p class="empty">${esc(t('No Plan entry in this file.'))}</p>`;
    const cards = items
      .map((action) => {
        const pills = [
          severityChip(action.severity),
          action.phase
            ? `<span class="tag">${esc(t('Phase {v}', { v: action.phase }))}</span>`
            : '',
          action.effort
            ? `<span class="tag">${esc(t('effort {v}', { v: enumText('effort', action.effort) }))}</span>`
            : '',
          action.impact
            ? `<span class="tag">${esc(t('impact {v}', { v: impactText(action) }))}</span>`
            : '',
          action.owner
            ? `<span class="tag">${esc(t('owner {v}', { v: enumText('owner', action.owner) }))}</span>`
            : '',
        ]
          .filter(Boolean)
          .join('');
        const detailRows = [
          ['Current', action.current],
          ['Target', action.target],
          ['Location', action.location],
        ]
          .filter(([, value]) => value)
          .map(
            ([name, value]) =>
              `<div${name === 'Target' ? ' class="target"' : ''}><dt>${esc(t(name))}</dt><dd>${richText(value)}</dd></div>`,
          )
          .join('');
        const detailsFold = detailRows
          ? `<details class="action-details"><summary><span class="chev" aria-hidden="true"></span>${esc(t('Details'))}</summary><dl class="fields">${detailRows}</dl></details>`
          : '';
        return `<article class="action-card" id="${esc(action.id || '')}">
          <header class="action-head">
            <span class="plan-id">${esc(planLabel(action.id))}</span>
            <h3 class="action-title">${esc(action.title)}</h3>
            <div class="action-pills">${pills}</div>
          </header>
          <div class="action-body">
            ${action.why ? `<p class="action-line"><strong>${esc(t('Why'))}:</strong> ${richText(action.why)}</p>` : ''}
            ${action.fix ? `<p class="action-line"><strong>${esc(t('Fix'))}:</strong> ${richText(action.fix)}</p>` : ''}
            ${detailsFold}
          </div>
        </article>`;
      })
      .join('');
    return `<div class="plan-list">${cards}</div>`;
  }

  /* A writer notice (`prose.notices.<key>`), as one paragraph, or nothing. */
  function noticeHtml(doc, key, cls = 'prose') {
    const text = doc.notices && doc.notices[key];
    return isBlank(text) ? '' : `<p class="${cls}" data-notice="${esc(key)}">${richText(text)}</p>`;
  }

  function sampleHtml(doc) {
    if (doc.sample == null)
      return `<p class="empty">${esc(t('The sample coverage is not in this file.'))}</p>`;
    const sentence = doc.sampleSentence
      ? `<p class="muted prose">${esc(doc.sampleSentence)}</p>`
      : '';
    const notice =
      doc.notices?.sample === doc.sampleSentence ? '' : noticeHtml(doc, 'sample', 'muted prose');
    if (!doc.sample.length)
      return `<p class="empty">${esc(t('No sample URL in this file.'))}</p>${notice}`;
    const rows = doc.sample.map((row) => [
      `<span class="break">${esc(row.url)}</span>`,
      row.role ? `<code>${esc(row.role)}</code>` : '',
      esc(row.template ? enumText('template', row.template) : t('unnamed')),
      esc(row.status || t('no status')),
      esc(row.seo || t('no score')),
    ]);
    return `${tableHtml('', [t('URL'), t('Role'), t('Template'), t('Status'), 'SEO'], rows)}${sentence}${notice}`;
  }

  function crawlersHtml(rows) {
    if (rows == null) return `<p class="empty">${esc(t('The crawlers are not in this file.'))}</p>`;
    if (!rows.length) return `<p class="empty">${esc(t('No crawler in this file.'))}</p>`;
    const allowed = rows.filter((r) => r.status === 'allowed').length;
    const body = rows.map((row) => {
      const [word, cls] = crawlerState(row.status);
      return [`<strong>${esc(row.bot)}</strong>`, markHtml(cls, word), esc(t(row.role))];
    });
    return `<p>${esc(tn(rows.length, '{a} of {n} agent allowed by robots.txt.', '{a} of {n} agents allowed by robots.txt.', { a: allowed }))}</p>
      ${tableHtml(t('Agent, robots.txt status, and catalog role'), [t('Agent'), t('Status'), t('Role')], body)}`;
  }

  function headersHtml(rows) {
    if (rows == null) return `<p class="empty">${esc(t('The headers are not in this file.'))}</p>`;
    const body = rows.map((row) => [
      `<strong class="header-name">${esc(row.name)}</strong>`,
      markHtml(row.tone || '', row.present ? t('present') : t('absent')),
      row.value
        ? `<code class="header-value">${esc(row.value)}</code>`
        : '<span class="muted">—</span>',
    ]);
    return tableHtml(
      t('Present or absent on the response'),
      [t('Header'), t('Status'), t('Value')],
      body,
      'headers-table',
    );
  }

  function textBlock(value, missing) {
    if (value == null || value === '') return `<p class="empty">${esc(missing)}</p>`;
    if (Array.isArray(value)) {
      if (!value.length) return `<p class="empty">${esc(t('No line in this file.'))}</p>`;
      return `<ul class="lines">${value.map((line) => `<li>${richText(line)}</li>`).join('')}</ul>`;
    }
    return `<p class="prose">${esc(value)}</p>`;
  }

  // The Cuts line keeps its label. A value that already starts with the label is not doubled.
  function cutsLine(value) {
    if (isBlank(value)) return '';
    const label = fieldName('cuts', 'Cuts');
    let text = String(value).trim();
    const head = ['Cuts', 'Cortes', label].find((word) =>
      text.toLowerCase().startsWith(`${word.toLowerCase()}:`),
    );
    if (head) text = text.slice(head.length + 1).trim();
    return `<p class="prose">${esc(label)}: ${esc(text)}</p>`;
  }

  function worksHtml(items) {
    return `<ul class="works">${items
      .map(
        (item) =>
          `<li><span class="glyph ok" aria-hidden="true">✓</span><span>${richText(item)}</span></li>`,
      )
      .join('')}</ul>`;
  }

  function codeCell(value) {
    return `<code>${esc(value)}</code>`;
  }

  function breakCell(value) {
    return `<span class="break">${esc(value)}</span>`;
  }

  function appendTable(parts, caption, headers, rows) {
    if (!rows.length) return;

    parts.push(tableHtml(caption, headers, rows));
  }

  function strikingTable(rows) {
    const hasPage = rows.some((row) => row.page);

    if (hasPage) {
      return {
        headers: [t('Query'), t('Page'), t('Position')],
        cells: rows.map((row) => [codeCell(row.query), breakCell(row.page), esc(row.position)]),
      };
    }

    return {
      headers: [t('Query'), t('Clicks'), t('Impressions'), t('Position')],
      cells: rows.map((row) => [
        codeCell(row.query),
        esc(row.clicks || ''),
        esc(row.impressions || ''),
        esc(row.position),
      ]),
    };
  }

  function inspectionTable(rows) {
    const hasDetail = rows.some((row) => row.coverage || row.note);

    if (hasDetail) {
      return {
        headers: [t('Role'), t('Verdict'), t('Coverage'), t('Note')],
        cells: rows.map((row) => [
          esc(row.url),
          esc(row.verdict),
          esc(row.coverage || ''),
          esc(row.note || ''),
        ]),
      };
    }

    return {
      headers: [t('URL'), t('Verdict')],
      cells: rows.map((row) => [breakCell(row.url), esc(row.verdict)]),
    };
  }

  function gscHtml(gsc) {
    if (!gsc || typeof gsc === 'string') {
      return gsc ? `<p class="muted prose">${esc(gsc)}</p>` : '';
    }

    const parts = [];
    const pages = gsc.queryPages || [];

    if (gsc.summary) parts.push(`<p class="muted prose">${esc(gsc.summary)}</p>`);

    appendTable(
      parts,
      t('Audited URL'),
      [t('Query'), t('Clicks'), t('Impressions'), t('Position')],
      pages
        .filter((row) => !row.page || row.scope === 'audited')
        .map((row) => [
          codeCell(row.query),
          esc(row.clicks),
          esc(row.impressions),
          esc(row.position),
        ]),
    );
    appendTable(
      parts,
      t('Site'),
      [t('Query'), t('Page'), t('Clicks'), t('Impressions'), t('Position')],
      pages
        .filter((row) => row.page && row.scope !== 'audited')
        .map((row) => [
          codeCell(row.query),
          breakCell(row.page),
          esc(row.clicks),
          esc(row.impressions),
          esc(row.position),
        ]),
    );

    const striking = strikingTable(gsc.strikingDistance || []);

    appendTable(parts, t('Striking distance'), striking.headers, striking.cells);

    const inspections = inspectionTable(gsc.inspections || []);

    appendTable(parts, t('Inspections'), inspections.headers, inspections.cells);

    return parts.join('');
  }

  function recurrenceHtml(rec) {
    if (!rec) return '';
    const blocks = [];
    if (rec.items?.length) blocks.push(textBlock(rec.items, ''));
    if (rec.checkChanges?.length) {
      blocks.push(`<h3>${esc(t('Verification changes'))}</h3>${textBlock(rec.checkChanges, '')}`);
    }
    return blocks.join('');
  }

  function signalCard(label, value, note) {
    return `<li class="signal-card">
      <p class="signal-label">${esc(label)}</p>
      <p class="signal-value">${esc(value)}</p>
      ${note ? `<p class="signal-note">${esc(note)}</p>` : ''}
    </li>`;
  }

  function signalsHtml(doc) {
    const indexLabel = fieldName('indexation', 'Indexation');
    const indexRow = (doc.context || []).find((row) => row.label === indexLabel);
    const fullIndex = indexRow ? indexRow.value.trim() : '';
    const firstSentence = fullIndex ? fullIndex.split(/\.\s+/)[0] : '';
    const verdictMatch = fullIndex.match(/\b(PASS|FAIL|NEUTRAL|VERDICT_UNSPECIFIED)\b/);
    let indexValue =
      (doc.page || []).find((row) => row.label === t('Status'))?.value || t('no value');

    if (verdictMatch) indexValue = verdictMatch[1];
    else if (firstSentence) indexValue = firstSentence.split(',')[0].trim();

    const indexNote = fullIndex && fullIndex !== indexValue ? fullIndex : '';

    const cruxVal = doc.cruxAvailable ? t('In the score') : t('Out of the score');
    const cruxParts = [];

    for (const name of ['LCP', 'INP', 'CLS']) {
      const row = (doc.cruxMetrics || []).find((metric) => metric.name === name);

      if (row) cruxParts.push(`${name} ${row.value}`);
    }

    const cruxSummary = cruxParts.join(' · ');
    const lh = doc.lighthouse;
    const lhParts = [];

    if (lh && lh.status === 'ok' && lh.metrics) {
      if (lh.metrics.lcpMs != null) lhParts.push(`LCP ${Math.round(lh.metrics.lcpMs)} ms`);
      if (lh.metrics.cls != null) lhParts.push(`CLS ${lh.metrics.cls}`);
      if (lh.metrics.tbtMs != null) lhParts.push(`TBT ${Math.round(lh.metrics.tbtMs)} ms`);
    }

    const lhVal = lhParts.join(' · ');
    const perfValue = doc.cruxAvailable ? cruxVal : lhVal || cruxVal;
    const perfNote = [
      doc.cruxAvailable ? cruxSummary : '',
      factLine(doc.cruxFacts),
      lhVal && doc.cruxAvailable ? lhVal : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const crawlers = doc.crawlers || [];
    const allowedCount = crawlers.filter((c) => c.status === 'allowed').length;
    const blockedCount = crawlers.filter((c) => c.status === 'blocked').length;
    const crawlerValue = crawlers.length
      ? `${allowedCount} ${t('allowed')} / ${blockedCount} ${t('blocked')}`
      : t('no value');

    const gsc = doc.gsc || {};
    const hasGsc = Array.isArray(gsc.queryPages) && gsc.queryPages.length > 0;
    const gscValue = hasGsc ? tn(gsc.queryPages.length, '{n} row', '{n} rows') : t('Not used');
    const gscNote = gsc.summary || '';

    return `<ul class="signals-grid">
      ${signalCard(t('Indexation'), indexValue, indexNote)}
      ${signalCard('CrUX / Lighthouse', perfValue, perfNote)}
      ${signalCard(t('Crawlers'), crawlerValue, '')}
      ${signalCard(t('Search Console'), gscValue, gscNote)}
    </ul>`;
  }

  function technicalHtml(doc) {
    const counts = {
      crawlers: (doc.crawlers || []).length,
      headers: (doc.headers || []).length,
      sample: (doc.sample || []).length,
      findings: (doc.findings || []).length,
    };
    const summary = [
      `${counts.crawlers} ${t('Crawlers').toLowerCase()}`,
      `${counts.headers} ${t('Security').toLowerCase()}`,
      `${counts.sample} ${t('Sample').toLowerCase()}`,
      tn(counts.findings, '{n} finding', '{n} findings'),
    ].join(' · ');
    const gscBlock =
      doc.gsc && typeof doc.gsc === 'object'
        ? `<div class="tech-sub">
        <h3>${esc(t('Search Console'))}</h3>
        ${gscHtml(doc.gsc)}
      </div>`
        : '';
    const body = `
      <div class="tech-sub">
        <h3>${esc(t('Crawlers'))}</h3>
        ${crawlersHtml(doc.crawlers)}
      </div>
      <div class="tech-sub">
        <h3>${esc(t('Security'))}</h3>
        ${headersHtml(doc.headers)}
      </div>
      <div class="tech-sub">
        <h3>${esc(t('Sample'))}</h3>
        ${sampleHtml(doc)}
      </div>
      ${gscBlock}
      <div class="tech-sub" id="findings">
        <h3>${esc(t('Findings'))}</h3>
        ${findingsHtml(doc.findings)}
      </div>`;

    return `<section class="block fold-block" id="technical" aria-labelledby="technical-title">
      <details class="fold" data-fold>
        <summary>
          <span class="fold-head">
            <h2 id="technical-title" tabindex="-1">${esc(t('Technical data'))}</h2>
            <span class="fold-sum">${esc(summary)}</span>
          </span>
          <span class="chev" aria-hidden="true"></span>
        </summary>
        <div class="block-body">${body}</div>
      </details>
    </section>`;
  }

  function limitsBody(doc) {
    return `${noticeHtml(doc, 'outcome')}
           ${textBlock(doc.limits, t('The six limit lines are not in this file.'))}
           ${cutsLine(doc.cuts)}
           <p class="prose muted"><strong>${esc(t('Full technical details'))}:</strong> ${esc(t('See audit-report.md for full checks, code examples, and re-audit verification commands.'))}</p>`;
  }

  const NAV_READ = [
    ['readiness', 'Result'],
    ['signals', 'Key signals'],
    ['diagnosis', 'Diagnosis'],
    ['actions', 'Action plan'],
  ];

  function render(doc) {
    const findings = doc.findings || [];
    const counts = {
      fails: findings.filter((f) => f.severity === 'fail').length,
      warns: findings.filter((f) => f.severity === 'warn').length,
      oks: findings.filter((f) => f.severity === 'pass').length,
      blockers: (doc.blockers || []).length,
    };
    const read = [...NAV_READ].map(([id, label]) => [id, t(label)]);
    if (doc.recurrence) read.push(['recurrence', t('Recurrence')]);
    if (!isBlank(doc.works)) read.push(['works', t('What works')]);
    const evidence = [
      ['technical', t('Technical data')],
      ['limits', t('Scope and limits')],
    ];
    const link = ([id, label]) => `<a href="#${id}">${esc(label)}</a>`;

    return `<div class="layout">
      <nav class="toc" aria-label="${esc(t('Report sections'))}">
        <p class="toc-group">${esc(t('Read'))}</p>
        ${read.map(link).join('')}
        <p class="toc-group">${esc(t('Evidence'))}</p>
        ${evidence.map(link).join('')}
      </nav>
      <div class="main">
        ${heroHtml(doc, counts)}
        ${readingHtml(doc)}
        ${sectionCard('signals', t('Key signals'), '', signalsHtml(doc))}
        ${sectionCard('diagnosis', t('Diagnosis'), t('What this reading confirms, and what can still improve.'), diagnosisHtml(doc))}
        ${sectionCard('actions', t('Action plan'), '', actionsHtml(doc.actions))}
        ${doc.recurrence ? sectionCard('recurrence', t('Recurrence'), '', recurrenceHtml(doc.recurrence)) : ''}
        ${isBlank(doc.works) ? '' : sectionCard('works', t('What works'), '', worksHtml(doc.works))}
        ${technicalHtml(doc)}
        ${sectionCard('limits', t('Scope and limits'), '', limitsBody(doc))}
      </div>
    </div>`;
  }

  function sectionCard(id, title, sub, body) {
    return `<section class="block" id="${id}" aria-labelledby="${id}-title">
      <header class="block-head">
        <h2 id="${id}-title" tabindex="-1">${esc(title)}</h2>
        ${sub ? `<p class="block-sub">${esc(sub)}</p>` : ''}
      </header>
      <div class="block-body">${body}</div>
    </section>`;
  }

  function headerMeta(doc) {
    let host = '';
    try {
      host = new URL(doc.url).host;
    } catch {
      host = '';
    }
    const href = safeHref(doc.url);
    return {
      title: host ? `SearchUnit Audit, ${host}` : 'SearchUnit Audit',
      skipLabel: t('Skip to the score'),
      targetText: host ? `${t('Audit for:')} ${host}` : doc.url || t('No URL in the file.'),
      host,
      url: doc.url || '',
      urlLabel: t('URL:'),
      href,
      fetchedAtText: doc.fetchedAt ? formatWhen(doc.fetchedAt) : t('No date in the file.'),
      command: doc.command || '',
      cruxAvailable: Boolean(doc.cruxAvailable),
      cruxText: doc.cruxAvailable ? t('CrUX in the score') : t('CrUX out of the score'),
      cruxTitle: factLine(doc.cruxFacts),
      isExample: Boolean(doc.example),
      exampleNotice: doc.example ? t('Structure example, with no measurement.') : '',
      themeDarkLabel: t('Switch to the dark theme'),
      themeLightLabel: t('Switch to the light theme'),
      findingOne: t('{n} finding'),
      findingMany: t('{n} findings'),
    };
  }

  return { render, headerMeta };
}
