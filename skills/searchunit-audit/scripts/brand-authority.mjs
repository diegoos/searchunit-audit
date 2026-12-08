// Brand Authority Signals from the SearchUnit scoring methodology. The CLI reads only the page,
// so the skill measures this component with web search and blends it into the overall here.

/** Full methodology component weights. The CLI weights are these without Brand Authority, renormalized. */
export const COMPONENT_WEIGHTS = {
  ai_citability_visibility: 0.25,
  content_quality: 0.2,
  technical_foundations: 0.15,
  structured_data: 0.1,
  platform_optimization: 0.1,
};
export const BRAND_WEIGHT = 0.2;
export const BRAND_PARTS = [
  ['presence', 0.35],
  ['sameAs', 0.25],
  ['reviews', 0.2],
  ['mentions', 0.2],
];
const NO_PRESENCE_CAP = 30;

/**
 * Weighted mean of the measured parts. Presence is required when web search runs (0 when no
 * platform is found). Null when presence is null, or when no part was measured. The other parts
 * are each 0-100, or null when not measured. A missing part moves its weight to the others. No
 * external presence caps the score at 30.
 */
export function brandAuthorityScore(parts) {
  if (parts.presence == null) return null;

  const measured = BRAND_PARTS.filter(([key]) => parts[key] != null);

  const weight = measured.reduce((sum, [, w]) => sum + w, 0);
  const raw = measured.reduce((sum, [key, w]) => sum + parts[key] * w, 0) / weight;
  const capped = parts.presence === 0 ? Math.min(raw, NO_PRESENCE_CAP) : raw;

  return Math.round(capped);
}

/**
 * Methodology-weighted mean of the scored CLI components and the brand score. Null when the brand score is
 * missing or no CLI component is scored: the brand score alone is not an overall.
 */
export function overallWithBrand(breakdown, brand) {
  const rows = (breakdown ?? []).filter(
    (row) => row.score != null && COMPONENT_WEIGHTS[row.component] != null,
  );

  if (brand == null || rows.length === 0) return null;

  const weight =
    rows.reduce((sum, row) => sum + COMPONENT_WEIGHTS[row.component], 0) + BRAND_WEIGHT;
  const total =
    rows.reduce((sum, row) => sum + row.score * COMPONENT_WEIGHTS[row.component], 0) +
    brand * BRAND_WEIGHT;

  return Math.round(total / weight);
}
