import * as fs from 'fs';
import * as path from 'path';
import fg from 'fast-glob';
import { describe, expect, it } from 'vitest';

const SRC = path.join(__dirname, '..', 'src');
const archivos = fg.sync('**/*.ts', { cwd: SRC });
const importados = (f: string): string[] =>
  [...fs.readFileSync(path.join(SRC, f), 'utf8').matchAll(/(?:from\s+|import\s+|import\(|require\()['"]([^'"]+)['"]/g)].map((m) => m[1]);

describe('el núcleo no depende de ningún editor', () => {
  it('ningún fuente importa VS Code ni el protocolo LSP', () => {
    expect(archivos.length).toBeGreaterThan(20);
    const malos = archivos.flatMap((f) => importados(f).filter((i) => /^vscode(?!-uri$)/.test(i)).map((i) => `${f}: ${i}`));
    expect(malos).toEqual([]);
  });

  it('el núcleo no importa la CLI', () => {
    const malos = archivos.filter((f) => !f.startsWith('cli/') && importados(f).some((i) => /(^|\/)cli(\/|$)/.test(i)));
    expect(malos).toEqual([]);
  });

  it('cada fuente lleva el encabezado de la licencia', () => {
    expect(archivos.filter((f) => !fs.readFileSync(path.join(SRC, f), 'utf8').startsWith('/* This Source Code Form is subject to the terms of the Mozilla Public'))).toEqual([]);
  });
});
