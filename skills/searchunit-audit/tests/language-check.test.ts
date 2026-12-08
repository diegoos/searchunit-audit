import { describe, expect, test } from 'bun:test';
import { foreignSentences } from '../scripts/language-check.mjs';

describe('foreignSentences', () => {
  test('flags an English sentence in a Portuguese text', () => {
    const text =
      'A página não tem uma descrição. The page has no clear answer and this is the main problem.';

    expect(foreignSentences(text, 'pt-BR')).toEqual([
      {
        sentence: 'The page has no clear answer and this is the main problem.',
        detected: 'en',
      },
    ]);
  });

  test('a sentence in the report language passes', () => {
    expect(foreignSentences('A página não tem uma meta descrição com a marca.', 'pt')).toEqual([]);
    expect(foreignSentences('The page has no description that matches the title.', 'en')).toEqual(
      [],
    );
  });

  test('flags Portuguese in Spanish and Spanish in English', () => {
    expect(
      foreignSentences('A página não tem uma resposta clara e isso é um problema.', 'es')[0]
        ?.detected,
    ).toBe('pt');
    expect(
      foreignSentences('La página no tiene una respuesta y el texto es muy corto.', 'en')[0]
        ?.detected,
    ).toBe('es');
  });

  test('skips sentences under four words', () => {
    expect(foreignSentences('The title is', 'pt')).toEqual([]);
  });

  test('skips code spans, quotes, URLs, and ids', () => {
    const text =
      'A página cita "the page is the best and this is the one" e `the is and this that`. Veja https://example.com/is/the/and e meta:the.';

    expect(foreignSentences(text, 'pt')).toEqual([]);
  });

  test('an unknown report language skips the check', () => {
    expect(foreignSentences('The page has no clear answer and this is the problem.', 'fr')).toEqual(
      [],
    );
  });

  test('needs more than twice the own hits', () => {
    // Three English hits against two Portuguese hits.
    expect(foreignSentences('The texto é the página com the marca.', 'pt')).toEqual([]);
  });

  test('flags a 6+ word foreign sentence with two hits when own language has zero hits', () => {
    const line =
      'Claude-SearchBot is `allowed`, `author.names` lists "Example", `outboundLinks` links a traceable source, and `textExcerpts.head` holds extractable prose.';

    expect(foreignSentences(line, 'pt-BR')).toEqual([
      {
        sentence:
          'Claude-SearchBot is , lists , links a traceable source, and holds extractable prose.',
        detected: 'en',
      },
    ]);
  });
});
