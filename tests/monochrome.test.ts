import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function channels(value: string): [number, number, number] | null {
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (![3, 4, 6, 8].includes(hex.length)) return null;
    const expanded = hex.length <= 4 ? [...hex].map((character) => character + character).join('') : hex;
    return [0, 2, 4].map((offset) => Number.parseInt(expanded.slice(offset, offset + 2), 16)) as [number, number, number];
  }
  const values = value.match(/[\d.]+/g)?.map(Number) ?? [];
  return values.length >= 3 ? [values[0], values[1], values[2]] : null;
}

describe('黑白灰主题', () => {
  it('除 Logo 规则外不包含彩色 CSS 值', () => {
    const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const violations: string[] = [];
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = match[1].trim();
      const body = match[2];
      if (selector.includes('brand-mark')) continue;
      for (const color of body.match(/#[\da-fA-F]{3,8}\b|rgba?\([^)]*\)/g) ?? []) {
        const rgb = channels(color);
        if (rgb && !(rgb[0] === rgb[1] && rgb[1] === rgb[2])) {
          violations.push(`${selector}: ${color}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
