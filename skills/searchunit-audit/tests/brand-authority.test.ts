import { describe, expect, test } from 'bun:test';
import { brandAuthorityScore, overallWithBrand } from '../scripts/brand-authority.mjs';

const NONE = { presence: null, sameAs: null, reviews: null, mentions: null };

describe('brandAuthorityScore', () => {
  test('returns null when every part is not measured', () => {
    expect(brandAuthorityScore(NONE)).toBeNull();
  });

  test('caps the score at 30 when presence is 0', () => {
    expect(brandAuthorityScore({ presence: 0, sameAs: 100, reviews: 100, mentions: 100 })).toBe(30);
  });

  test('moves the weight of a part that is not measured to the other parts', () => {
    // (80 x 0.35 + 70 x 0.25 + 50 x 0.20) / 0.80 = 69.375
    expect(brandAuthorityScore({ presence: 80, sameAs: 70, reviews: null, mentions: 50 })).toBe(69);
  });

  test('rounds a half up', () => {
    // (28 x 0.35 + 82 x 0.25) / 0.60 = 50.5
    expect(brandAuthorityScore({ ...NONE, presence: 28, sameAs: 82 })).toBe(51);
  });

  test('does not change a presence 0 score that is already below 30', () => {
    // (0 x 0.35 + 20 x 0.25) / 0.60 = 8.33
    expect(brandAuthorityScore({ ...NONE, presence: 0, sameAs: 20 })).toBe(8);
  });

  test('returns null when presence is not measured, whatever the other parts', () => {
    expect(brandAuthorityScore({ ...NONE, sameAs: 60 })).toBeNull();
  });
});

describe('overallWithBrand', () => {
  const breakdown = [
    { component: 'ai_citability_visibility', score: 64 },
    { component: 'content_quality', score: 43 },
    { component: 'technical_foundations', score: 95 },
    { component: 'structured_data', score: 77 },
    { component: 'platform_optimization', score: 33 },
  ];

  test('weights the scored CLI components with the methodology weights and the brand score', () => {
    expect(overallWithBrand(breakdown, 69)).toBe(64);
  });

  test('returns null when no CLI component is scored', () => {
    const unscored = breakdown.map((row) => ({ ...row, score: null }));

    expect(overallWithBrand(unscored, 69)).toBeNull();
    expect(overallWithBrand(undefined, 69)).toBeNull();
  });

  test('leaves an N/A CLI component and its weight out of the sum', () => {
    // (64 x 0.25 + 95 x 0.15 + 33 x 0.10 + 69 x 0.20) / 0.70 = 67.6
    const partial = breakdown.map((row) =>
      row.component === 'content_quality' || row.component === 'structured_data'
        ? { ...row, score: null }
        : row,
    );

    expect(overallWithBrand(partial, 69)).toBe(68);
  });

  test('ignores a component that has no methodology weight', () => {
    const extra = [...breakdown, { component: 'unknown_component', score: 10 }];

    expect(overallWithBrand(extra, 69)).toBe(64);
  });

  test('returns null when the brand score is null', () => {
    expect(overallWithBrand(breakdown, null)).toBeNull();
  });
});
