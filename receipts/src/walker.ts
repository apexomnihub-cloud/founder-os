import * as fs from 'node:fs';
import * as path from 'node:path';

export function matchGlob(filePath: string, pattern: string): boolean {
  const normPath = filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  const normPattern = pattern.replace(/\\/g, '/').replace(/^\.\//, '');

  if (!normPattern.includes('/') && !normPattern.includes('*')) {
    const parts = normPath.split('/');
    return parts.includes(normPattern);
  }

  let regexStr = normPattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\/\*\*(\/|$)/g, '(?:(?:/.*)?|$)')
    .replace(/^(\*\*\/)/, '(?:.*/)?')
    .replace(/\*\*/g, '.*')
    .replace(/\*/g, '[^/]*');

  const regex = new RegExp(`^${regexStr}$`);
  return regex.test(normPath);
}

export function isExcluded(relPath: string, excludePatterns: string[]): boolean {
  for (const pattern of excludePatterns) {
    if (matchGlob(relPath, pattern)) {
      return true;
    }
  }
  return false;
}

export function isIncluded(relPath: string, includePatterns: string[], migrationPatterns: string[]): boolean {
  for (const pattern of migrationPatterns) {
    if (matchGlob(relPath, pattern)) {
      return true;
    }
  }
  for (const pattern of includePatterns) {
    if (matchGlob(relPath, pattern)) {
      return true;
    }
  }
  return false;
}

export function walkDirectory(rootPath: string, includePatterns: string[], excludePatterns: string[], migrationPatterns: string[]): string[] {
  const files: string[] = [];

  function walk(currentDir: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    // Sort entries deterministically by name
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(rootPath, fullPath).replace(/\\/g, '/');

      if (isExcluded(relPath, excludePatterns)) {
        continue;
      }

      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        if (isIncluded(relPath, includePatterns, migrationPatterns)) {
          files.push(relPath);
        }
      }
    }
  }

  walk(rootPath);
  files.sort((a, b) => a.localeCompare(b));
  return files;
}
