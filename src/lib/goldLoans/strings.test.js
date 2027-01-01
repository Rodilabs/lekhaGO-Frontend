import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { goldLoansEn } from './strings';

const SRC = path.resolve(__dirname, '../..');
const FOLDERS = ['components/goldLoans', 'pages/goldLoans'];

function sourceFiles() {
  return FOLDERS.flatMap((folder) =>
    fs
      .readdirSync(path.join(SRC, folder))
      .filter((name) => /\.jsx?$/.test(name) && !/\.test\./.test(name))
      .map((name) => path.join(SRC, folder, name)),
  );
}

function lookUp(key) {
  return key
    .split('.')
    .slice(1)
    .reduce((value, part) => (value == null ? undefined : value[part]), goldLoansEn);
}

describe('gold loan words', () => {
  it('every goldLoans.* key used on the screens is a piece of text, not a group', () => {
    const problems = [];
    for (const file of sourceFiles()) {
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(/\bt\(\s*['"]((goldLoans\.)[a-zA-Z0-9_.]+)['"]/g)) {
        const value = lookUp(match[1]);
        if (typeof value !== 'string') {
          problems.push(`${path.basename(file)}: ${match[1]} is ${value === undefined ? 'missing' : typeof value}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('the New loan button has its own label', () => {
    expect(goldLoansEn.addLoan).toBe('New loan');
  });
});
