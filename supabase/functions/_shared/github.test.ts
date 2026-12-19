import { describe, expect, it } from 'vitest';
import { parseRepoUrl, priority, selectFiles, skipReason, type TreeEntry } from './github';

const blob = (path: string, size = 1000): TreeEntry => ({ path, size, type: 'blob' });

describe('parseRepoUrl', () => {
  it('accepts plain repo URLs only', () => {
    expect(parseRepoUrl('https://github.com/forge10hq/forge10-test-slot-booker-great')).toEqual({ owner: 'forge10hq', repo: 'forge10-test-slot-booker-great' });
    expect(parseRepoUrl('https://github.com/a/b.git')).toEqual({ owner: 'a', repo: 'b' });
    expect(parseRepoUrl('https://github.com/a/b/tree/main')).toBeNull();
    expect(parseRepoUrl('http://github.com/a/b')).toBeNull();
    expect(parseRepoUrl('https://gitlab.com/a/b')).toBeNull();
  });
});

describe('skipReason', () => {
  it.each([
    ['node_modules/react/index.js', 'node_modules/ folder'],
    ['web/dist/app.js', 'dist/ folder'],
    ['build/out.js', 'build/ folder'],
    ['package-lock.json', 'lockfile'],
    ['yarn.lock', 'lockfile'],
    ['.env.local', 'env file'],
    ['LICENSE', 'license'],
    ['public/logo.png', 'binary or media'],
    ['assets/font.woff2', 'binary or media'],
    ['static/app.min.js', 'minified or source map'],
  ])('%s → %s', (path, reason) => {
    expect(skipReason(blob(path))).toBe(reason);
  });

  it('skips files over 100 KB', () => {
    expect(skipReason(blob('src/huge.ts', 100_001))).toBe('over 100 KB');
    expect(skipReason(blob('src/ok.ts', 100_000))).toBeNull();
  });
});

describe('selectFiles', () => {
  it('reads README first, then source and tests, and records skips', () => {
    const { selected, skipped } = selectFiles([
      blob('src/deep/util.ts'),
      blob('README.md'),
      blob('package.json'),
      blob('tests/allocate.test.ts'),
      blob('src/allocate.ts'),
      blob('scripts/seed.ts'),
      blob('package-lock.json'),
      { path: 'src', size: 0, type: 'tree' },
    ]);
    expect(selected.map((s) => s.path)).toEqual([
      'README.md',
      'src/allocate.ts',
      'tests/allocate.test.ts',
      'src/deep/util.ts',
      'package.json',
      'scripts/seed.ts',
    ]);
    expect(skipped).toEqual([{ path: 'package-lock.json', reason: 'lockfile' }]);
  });

  it('stops at the total budget (~150 KB) and records the rest', () => {
    const tree = Array.from({ length: 20 }, (_, i) => blob(`src/f${String(i).padStart(2, '0')}.ts`, 10_000));
    const { selected, skipped } = selectFiles(tree);
    expect(selected).toHaveLength(15);
    expect(selected.reduce((n, s) => n + s.size, 0)).toBeLessThanOrEqual(150_000);
    expect(skipped).toHaveLength(5);
    expect(skipped.every((s) => s.reason === 'over 150 KB total budget')).toBe(true);
  });

  it('gives README the top priority', () => {
    expect(priority('README.md')).toBeLessThan(priority('src/index.ts'));
  });
});
