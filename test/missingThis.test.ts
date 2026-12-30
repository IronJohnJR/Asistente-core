import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fixesFor, type Finding } from '../src/analyze';
import { generateNote } from '../src/features/noteEditor';
import type { MemberDecl } from '../src/model';
import { pathToUri } from '../src/uri';
import { createWorkspace } from '../src/workspace';

let dir: string;
beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vfp-m1-'))));
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const FIRMA = '\tprotected function ObtenerID( tcCodigo as String, tdFecha as Date ) as String';
/** Una clase con `ObtenerID` y un método cuyo cuerpo es `cuerpo`. */
const clase = (...cuerpo: string[]): string[] => ['define class Cosa as Base', '\tfunction Usar( tcX as String ) as Void', ...cuerpo.map((l) => `\t\t${l}`), '\tendfunc', FIRMA, '\t\treturn tcCodigo', '\tendfunc', 'enddefine'];

async function analizar(lineas: string[], otros: Record<string, string[]> = {}): Promise<Finding[]> {
  for (const [n, l] of Object.entries({ 'cosa.prg': lineas, ...otros })) fs.writeFileSync(path.join(dir, n), l.join('\r\n') + '\r\n', 'latin1');
  const w = await createWorkspace({ roots: [dir] });
  return (await w.analyze(pathToUri(path.join(dir, 'cosa.prg'))))!;
}
const m1 = async (lineas: string[], otros?: Record<string, string[]>) => (await analizar(lineas, otros)).filter((f) => f.code === 'M1');

describe('M1: método llamado sin this', () => {
  it('avisa sobre el nombre, y la corrección agrega this. y deja ver los tipos mal pasados', async () => {
    const lineas = clase('local lcID as String', 'lcID = ObtenerID( 1, 2 )');
    const [aviso, ...resto] = await m1(lineas);
    expect(resto).toEqual([]);
    expect(aviso).toMatchObject({ severity: 'warning', range: { start: { line: 3, character: 9 }, end: { line: 3, character: 18 } } });
    expect(aviso.message).toBe('Falta el receptor: ObtenerID es un método de Cosa y se llama con this delante.');
    const [fix] = fixesFor(aviso, lineas, { noteCategories: [] });
    expect(fix.edits).toEqual([{ range: { start: { line: 3, character: 9 }, end: { line: 3, character: 9 } }, newText: 'this.' }]);
    const codigos = (await analizar(clase('local lcID as String', 'lcID = this.ObtenerID( 1, 2 )'))).map((f) => f.code);
    expect(codigos.filter((c) => c === 'T1')).toHaveLength(2);
    expect(codigos).not.toContain('M1');
  });

  it('ve los métodos heredados, también dentro de una expresión y en una línea partida', async () => {
    const base = { 'base.prg': ['define class Base as Custom', '\tfunction Heredado( tnA ) as Integer', '\tendfunc', 'enddefine'] };
    const avisos = await m1(clase('if .t. and heredado( 1 ) > 0', 'endif', 'this.Otro( ;', '\tHeredado( 2 ) )'), base);
    expect(avisos.map((a) => a.range.start)).toEqual([{ line: 2, character: 13 }, { line: 5, character: 3 }]);
    expect(avisos[0].message).toContain('es un método de Base');
  });

  it.each([
    ['con receptor', ['this.ObtenerID( 1 )', 'loX.ObtenerID( 1 )', 'with this', '\t.ObtenerID( 1 )', 'endwith']],
    ['en un texto o un comentario', ['? "ObtenerID( 1 )"', '* ObtenerID( 1 )', 'x = 1 && ObtenerID( 1 )']],
    ['un arreglo del método', ['dimension ObtenerID( 3 )', '? ObtenerID( 1 )']],
    ['una función de DLL', ['declare integer ObtenerID in kernel32 integer', '? ObtenerID( 1 )']],
    ['una función de DLL declarada en varias líneas', ['declare integer ObtenerID ;', '\tin WIN32API ;', '\tstring @cX', '? ObtenerID( 1 )']],
    ['con macro', ['? ObtenerID( &lcX )']],
  ])('no avisa: %s', async (_caso, cuerpo) => {
    expect(await m1(clase(...cuerpo))).toEqual([]);
  });

  it('no avisa si el nombre es de un procedimiento, un .prg o una función nativa, ni fuera de una clase', async () => {
    expect(await m1(clase('? ObtenerID( 1 )'), { 'libreria.prg': ['function ObtenerID( tnA )', 'endfunc'] })).toEqual([]);
    fs.rmSync(path.join(dir, 'libreria.prg'));
    expect(await m1(clase('? ObtenerID( 1 )'), { 'obtenerid.prg': ['return 1'] })).toEqual([]);
    fs.rmSync(path.join(dir, 'obtenerid.prg'));
    expect(await m1(['? ObtenerID( 1 )', ...clase()])).toEqual([]);
    // `Set` no tiene ayuda de parámetros, pero es nativa; y `release (x)` al principio de la línea es el comando.
    expect(await m1(['define class C as Custom', '\tfunction Set( tcX )', '\t\tx = set( tcX )', '\t\trelease ( tcX )', '\tendfunc', '\tfunction Release( tcX )', '\tendfunc', 'enddefine'])).toEqual([]);
    expect(await m1(['define class C as Custom', '\tfunction Alltrim( tcX )', '\t\treturn alltrim( tcX )', '\tendfunc', 'enddefine'])).toEqual([]);
  });
});

it('el NOTE generado es ASCII puro, que es lo que pide N5', () => {
  const m = { name: 'Algo', params: [{ name: 'tcA' }], returnType: 'String' } as MemberDecl;
  expect(generateNote(m, '\t', 'Contrato').join('\n')).toMatch(/^[\x00-\x7f]+$/);
});
