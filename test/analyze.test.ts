import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fixesFor, type Finding } from '../src/analyze';
import { runCli } from '../src/cli/cli';
import { suppressionFix } from '../src/features/suppressions';
import type { RuleDef } from '../src/features/rules';
import type { Edit } from '../src/fixes';
import type { AnalysisPlugin } from '../src/plugin';
import { splitLines } from '../src/text/encoding';
import { pathToUri } from '../src/uri';
import { createWorkspace, type WorkspaceOptions } from '../src/workspace';
import { FIXTURES } from './helpers';

let dir: string;
beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vfp-core-'))));
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const CUERPO = ['define class Cosa as Custom', '\tfunction Hacer() as Void', '\t\tlocal lcSobra', '\t\tlnTotal = 1', '\tendfunc', 'enddefine', ''];
const escribir = (nombre: string, lineas: string[]): string => {
  fs.writeFileSync(path.join(dir, nombre), lineas.join('\r\n'), 'latin1');
  return pathToUri(path.join(dir, nombre));
};
const abrir = (extra: Partial<WorkspaceOptions> = {}) => createWorkspace({ roots: [dir], ...extra });
const codigos = (f: Finding[] | undefined): string[] => (f ?? []).map((x) => x.code).sort();

function aplicar(texto: string, edits: Edit[]): string {
  const lineas = texto.split('\r\n');
  const offset = (p: { line: number; character: number }): number => lineas.slice(0, p.line).reduce((n, l) => n + l.length + 2, 0) + p.character;
  return edits.reduce((t, e) => t.slice(0, offset(e.range.start)) + e.newText + t.slice(offset(e.range.end)), texto);
}

describe('createWorkspace y analyzeFile', () => {
  it('analiza un workspace sin editor, con la severidad de cada regla ya resuelta', async () => {
    const uri = escribir('cosa.prg', CUERPO);
    const w = await abrir({ settings: { vfp: { diagnostics: { rules: { L1: 'error' } } } } });
    const f = await w.analyze(uri);
    expect(codigos(f)).toEqual(['L1', 'L2']);
    expect(f!.find((x) => x.code === 'L1')!.severity).toBe('error');
    expect(f!.find((x) => x.code === 'L2')!.severity).toBe('hint');
  });

  it('respeta las reglas apagadas y las suprimidas en el código', async () => {
    const uri = escribir('cosa.prg', [...CUERPO.slice(0, 3), '\t\t* vfp-disable-next-line L1', ...CUERPO.slice(3)]);
    const w = await abrir({ settings: { vfp: { 'diagnostics.rules': { L2: 'off' } } } });
    expect(await w.analyze(uri)).toEqual([]);
  });

  it('lo que se indexa solo por encabezados no entra en el análisis', async () => {
    fs.mkdirSync(path.join(dir, 'MiGenerated'));
    escribir('MiGenerated/x.prg', CUERPO);
    escribir('cosa.prg', CUERPO);
    const r = await (await abrir()).analyzeAll();
    expect(r.files.map((x) => path.basename(x.uri))).toEqual(['cosa.prg']);
  });

  it('un plugin suma reglas y diagnósticos, y si falla no tapa a los demás', async () => {
    const uri = escribir('cosa.prg', CUERPO);
    const regla: RuleDef = {
      code: 'X1', title: 'De prueba', defaultSeverity: 'warning', category: 'framework', type: 'codeSmell',
      impacts: [{ quality: 'maintainability', level: 'low' }], remediation: 5, docAnchor: 'x1',
    };
    const rango = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
    const bueno: AnalysisPlugin = { id: 'bueno', registerRules: (r) => r.register(regla), diagnose: () => [{ code: 'X1', message: 'Prueba: hola.', range: rango }] };
    const malo: AnalysisPlugin = { id: 'malo', diagnose: () => { throw new Error('se rompió'); } };
    const errores: string[] = [];
    const w = await abrir({ plugins: [malo, bueno], settings: { vfp: { diagnostics: { rules: { X1: 'error' } } } }, onError: (m) => errores.push(m) });
    const f = await w.analyze(uri);
    expect(codigos(f)).toEqual(['L1', 'L2', 'X1']);
    expect(f!.find((x) => x.code === 'X1')!.severity).toBe('error');
    expect(errores).toEqual(['cosa.prg: malo: se rompió']);
  });

  it('un archivo que no está en el índice da undefined', async () => {
    expect(await (await abrir()).analyze(pathToUri(path.join(dir, 'no.prg')))).toBeUndefined();
  });
});

describe('correcciones como datos', () => {
  it('aplicarlas arregla el aviso', async () => {
    const uri = escribir('cosa.prg', CUERPO);
    const texto = CUERPO.join('\r\n');
    const f = (await (await abrir()).analyze(uri))!;
    for (const code of ['L1', 'L2']) {
      const d = f.find((x) => x.code === code)!;
      const [fix] = fixesFor(d, splitLines(texto), { noteCategories: [], eol: '\r\n' });
      escribir('cosa.prg', aplicar(texto, fix.edits).split('\r\n'));
      expect(codigos(await (await abrir()).analyze(uri)), fix.title).not.toContain(code);
    }
  });

  it('D2 se corrige y no se puede suprimir', async () => {
    const texto = ['* Un comentario ;', 'function Hacer()', 'endfunc', ''].join('\r\n');
    const uri = escribir('d2.prg', texto.split('\r\n'));
    const d = (await (await abrir()).analyze(uri))!.find((x) => x.code === 'D2')!;
    const [fix] = fixesFor(d, splitLines(texto), { noteCategories: [] });
    expect(aplicar(texto, fix.edits).startsWith('* Un comentario\r\n')).toBe(true);
    expect(suppressionFix(d, splitLines(texto))).toBeUndefined();
  });
});

describe('CLI', () => {
  const correr = async (...argv: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const codigo = await runCli(argv, { out: (t) => out.push(t), err: (t) => err.push(t) });
    return { codigo, out: out.join('\n'), err: err.join('\n') };
  };

  it('texto: archivo:línea:columna, severidad y código', async () => {
    escribir('cosa.prg', CUERPO);
    const r = await correr(dir);
    expect(r.codigo).toBe(0);
    expect(r.out).toMatch(/^cosa\.prg:4:3 information L1 Variable no declarada: lnTotal/m);
    expect(r.out).toMatch(/1 archivos analizados, 0 salteados, 2 hallazgos\.$/);
  });

  it('--fail-on decide el código de salida, con la severidad configurada', async () => {
    escribir('cosa.prg', CUERPO);
    const config = path.join(dir, 'vfp-reglas.json');
    fs.writeFileSync(config, JSON.stringify({ 'vfp.diagnostics.rules': { L1: 'warning' } }));
    expect((await correr(dir, '--config', config)).codigo).toBe(0);
    expect((await correr(dir, '--config', config, '--fail-on', 'warning')).codigo).toBe(1);
  });

  it('json sobre los fixtures', async () => {
    const r = await correr(FIXTURES, '--format', 'json');
    const j = JSON.parse(r.out);
    expect(r.codigo).toBe(1);
    expect(j.archivos).toBe(21);
    expect(j.hallazgos.filter((h: { codigo: string }) => h.codigo === 'D2')).toMatchObject([{ archivo: 'misc/NoteTrampa.prg', severidad: 'error' }]);
  });

  it('los errores de uso y de configuración dan 2 y explican qué pasó', async () => {
    const roto = path.join(dir, 'roto.json');
    fs.writeFileSync(roto, '{');
    for (const argv of [[], [path.join(dir, 'no')], [dir, '--otra', 'x'], [dir, '--format'], [dir, '--format', 'xml'], [dir, '--config', roto]]) {
      const r = await correr(...argv);
      expect(r.codigo, argv.join(' ')).toBe(2);
      expect(r.err).not.toBe('');
    }
  });
});
