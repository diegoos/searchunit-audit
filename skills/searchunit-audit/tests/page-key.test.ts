import { describe, expect, test } from 'bun:test';
import { pageKey } from '../scripts/page-key.mjs';

describe('pageKey', () => {
  test('drops tracking parameters, sorts the rest, and strips www and a trailing slash', () => {
    expect(pageKey('https://WWW.Example.com/post/?b=2&utm_source=x&a=1&gclid=1&fbclid=2')).toBe(
      'example.com/post?a=1&b=2',
    );
  });

  test('reads a scheme-less key the same as https', () => {
    expect(pageKey('www.example.com/post/?utm_source=x')).toBe('example.com/post');
    expect(pageKey('example.com/post')).toBe(pageKey('https://www.example.com/post/'));
  });

  test('keeps a non-default port and returns the original text when parse fails', () => {
    expect(pageKey('https://example.com:8080/a/')).toBe('example.com:8080/a');
    expect(pageKey('not a url')).toBe('not a url');
  });
});
