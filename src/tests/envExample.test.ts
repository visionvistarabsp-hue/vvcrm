import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const EXTENSIONS = ['.ts', '.tsx', '.mjs', '.cjs', '.mts'];
const IGNORED_ENV_KEYS = new Set([
  'NODE_ENV',
  'VERCEL',
  'AWS_LAMBDA_FUNCTION_NAME',
  'VITEST',
]);

function filesIn(dir: string): string[] {
  const root = join(ROOT, dir);
  const result: string[] = [];

  const walk = (path: string) => {
    for (const entry of readdirSync(path)) {
      const full = join(path, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (EXTENSIONS.some((ext) => entry.endsWith(ext))) result.push(full);
    }
  };

  walk(root);
  return result;
}

function rootFiles(): string[] {
  return readdirSync(ROOT)
    .filter((entry) => EXTENSIONS.some((ext) => entry.endsWith(ext)))
    .filter((entry) => statSync(join(ROOT, entry)).isFile())
    .map((entry) => join(ROOT, entry));
}

function isTestFile(path: string): boolean {
  const rel = relative(ROOT, path);
  return rel.startsWith(`src${sep}tests${sep}`) || rel.startsWith(`tests${sep}`) || rel.endsWith('.test.ts');
}

function allFiles(): string[] {
  return [...filesIn('src'), ...filesIn('scripts'), ...rootFiles()];
}

function runtimeFiles(): string[] {
  return allFiles().filter((path) => !isTestFile(path));
}

function declaredKeys(path: string): Set<string> {
  const source = readFileSync(join(ROOT, path), 'utf8');
  return new Set(Array.from(source.matchAll(/^([A-Z0-9_]+)=/gm), (match) => match[1]));
}

function referencedEnvKeys(source: string): Set<string> {
  const keys = new Set<string>();
  const patterns = [
    /\b(?:process\.env|env)\.([A-Z0-9_]+)/g,
    /\b(?:envOrArg|requireEnv|readEnv)\(\s*'([A-Z0-9_]+)'/g,
    /\bread\(\s*'[^']*'\s*,\s*'([A-Z0-9_]+)'/g,
    /\benv:\s*'([A-Z0-9_]+)'/g,
    /\b(?:optional|ENV_KEYS)\s*(?::[^=]+)?=\s*\[([^\]]+)\]/g,
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      if (pattern === patterns[4]) {
        for (const key of match[1].matchAll(/'([A-Z0-9_]+)'/g)) keys.add(key[1]);
      } else {
        keys.add(match[1]);
      }
    }
  }

  return keys;
}

function missingKeys(paths: string[], declared: Set<string>): string[] {
  const missing = new Set<string>();
  for (const path of paths) {
    for (const key of referencedEnvKeys(readFileSync(path, 'utf8'))) {
      if (!declared.has(key) && !IGNORED_ENV_KEYS.has(key)) missing.add(key);
    }
  }
  return Array.from(missing).sort();
}

describe('single .env configuration', () => {
  it('uses .env as the only environment file', () => {
    expect(existsSync(join(ROOT, '.env'))).toBe(true);
    expect(['.env.example', '.env.test.example', '.env.tmp']
      .filter((file) => existsSync(join(ROOT, file)))).toEqual([]);
  });

  it('documents every environment variable read by runtime code and tests in .env', () => {
    expect(missingKeys(allFiles(), declaredKeys('.env'))).toEqual([]);
  });
});
