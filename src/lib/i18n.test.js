import { describe, expect, it } from 'vitest';
import { dictionaries } from './i18n.jsx';

function flatten(value, prefix = '', out = {}) {
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === 'object') flatten(child, path, out);
    else out[path] = child;
  }
  return out;
}

const en = flatten(dictionaries.en);
const ne = flatten(dictionaries.ne);
const placeholders = (text) => [...String(text).matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();

describe('Nepali translations', () => {
  it('has Nepali text for every English key', () => {
    expect(Object.keys(en).filter((key) => typeof ne[key] !== 'string')).toEqual([]);
  });

  it('has no Nepali keys that English does not have', () => {
    expect(Object.keys(ne).filter((key) => !(key in en))).toEqual([]);
  });

  it('keeps the same {{placeholders}} as English', () => {
    const problems = Object.keys(en)
      .filter((key) => typeof ne[key] === 'string')
      .filter((key) => placeholders(en[key]).join() !== placeholders(ne[key]).join())
      .map((key) => `${key}: en {${placeholders(en[key])}} ne {${placeholders(ne[key])}}`);
    expect(problems).toEqual([]);
  });

  it('is plain Unicode: no zero-width spaces and no stray vowel signs', () => {
    const problems = Object.entries(ne).filter(([, text]) => (
      typeof text === 'string'
      && (/[​‌﻿]/.test(text) || /(^|[^क-हक़-य़़])[ा-्]/.test(text))
    ));
    expect(problems).toEqual([]);
  });
});
