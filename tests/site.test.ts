import { expect, test } from 'vitest';
import { sourceAddress } from '../src/site.ts';

test('the website knows where its source code is', () => {
  expect(sourceAddress({ hostname: 'somebody.github.io', pathname: '/chess-the-campaign/' })).toBe('https://github.com/somebody/chess-the-campaign');
  expect(sourceAddress({ hostname: 'localhost', pathname: '/' })).toBeUndefined();
  expect(sourceAddress({ hostname: 'somebody.github.io', pathname: '/' })).toBeUndefined();
});
