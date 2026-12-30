/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2026 Juan Rossano. */

import * as fs from 'fs';
import * as path from 'path';
import type { Finding } from '../analyze';
import type { PublishedSeverity } from '../features/diagnostics';
import { createWorkspace, type FileFindings, type Workspace, type WorkspaceAnalysis } from '../workspace';
import { pathToUri, uriToPath } from '../uri';

export const USO = `Uso: vfp-analizar <raíz> [--config <archivo.json>] [--format texto|json] [--fail-on error|warning]
                    [--only <archivo>]... [--cache <carpeta>]

  --config   Configuración: las claves de la extensión, con o sin el prefijo "vfp.".
  --format   Salida legible (texto, por defecto) o para otro programa (json).
  --fail-on  Severidad mínima que hace fallar el análisis (error, por defecto).
  --only     Informa solo este archivo, aunque indexa toda la raíz. Se puede repetir.
  --cache    Carpeta donde guardar el índice, para no parsear de nuevo lo que no cambió.

Código de salida: 0 sin hallazgos de esa severidad, 1 con hallazgos, 2 si no se pudo analizar.`;

/** Error de quien llama: opción o archivo inválidos. Termina con código 2. */
class UsageError extends Error {}

interface Args {
  root: string;
  config?: string;
  format: 'texto' | 'json';
  failOn: 'error' | 'warning';
  only: string[];
  cache?: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { root: '', format: 'texto', failOn: 'error', only: [] };
  const elegir = <T extends string>(opcion: string, valor: string, validos: readonly T[]): T => {
    if (!(validos as readonly string[]).includes(valor)) throw new UsageError(`${opcion} tiene que ser ${validos.join(' o ')}, no "${valor}".`);
    return valor as T;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      if (args.root) throw new UsageError(`Sobra el argumento "${a}": se analiza una sola raíz.`);
      args.root = a;
      continue;
    }
    if (!['--config', '--format', '--fail-on', '--only', '--cache'].includes(a)) throw new UsageError(`Opción desconocida: ${a}.`);
    const valor = argv[++i];
    if (valor === undefined) throw new UsageError(`Falta el valor de ${a}.`);
    if (a === '--config') args.config = valor;
    else if (a === '--only') args.only.push(valor);
    else if (a === '--cache') args.cache = valor;
    else if (a === '--format') args.format = elegir(a, valor, ['texto', 'json'] as const);
    else args.failOn = elegir(a, valor, ['error', 'warning'] as const);
  }
  if (!args.root) throw new UsageError('Falta la raíz a analizar.');
  if (!fs.statSync(args.root, { throwIfNoEntry: false })?.isDirectory()) throw new UsageError(`No existe la carpeta "${args.root}".`);
  if (args.cache && fs.statSync(args.cache, { throwIfNoEntry: false })?.isDirectory() === false) throw new UsageError(`--cache tiene que ser una carpeta, y "${args.cache}" es un archivo.`);
  return args;
}

function readConfig(file: string | undefined): Record<string, unknown> {
  if (!file) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new UsageError(`No se pudo leer la configuración "${file}": ${(e as Error).message}`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new UsageError(`La configuración "${file}" tiene que ser un objeto JSON.`);
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.replace(/^vfp\./, ''), v]));
}

/** Los archivos de `--only`. Uno que no se puede analizar es un error: informar «sin hallazgos» sería falso. */
async function analyzeOnly(workspace: Workspace, only: string[]): Promise<WorkspaceAnalysis> {
  const files: FileFindings[] = [];
  for (const uri of new Set(only.map((f) => pathToUri(path.resolve(f))))) {
    const file = workspace.api.index.getFile(uri);
    if (!file) throw new UsageError(`"${uriToPath(uri)}" no está entre los archivos indexados.`);
    const findings = await workspace.analyze(uri);
    if (!findings) throw new UsageError(`"${uriToPath(uri)}" no se analiza entero: supera index.maxFileSizeKB o coincide con index.headersOnly.`);
    files.push({ uri: file.uri, findings });
  }
  files.sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
  return { files, skipped: 0 };
}

const FALLA: Record<Args['failOn'], readonly PublishedSeverity[]> = { error: ['error'], warning: ['error', 'warning'] };

/** Posición base 1, como la muestran los editores. */
const posicion = (p: { line: number; character: number }): { linea: number; columna: number } => ({ linea: p.line + 1, columna: p.character + 1 });

export interface CliOutput {
  out(text: string): void;
  err(text: string): void;
}

/** Corre la CLI y devuelve el código de salida. No toca `process`, para poder probarla. */
export async function runCli(argv: string[], io: CliOutput): Promise<number> {
  if (argv.includes('--help') || argv.includes('-h')) {
    io.out(USO);
    return 0;
  }
  try {
    const args = parseArgs(argv);
    let fallas = 0;
    const workspace = await createWorkspace({
      roots: [args.root],
      settings: { vfp: readConfig(args.config) },
      // La barra final hace que se tome siempre como carpeta: una ruta `x.json` sería el formato viejo, que se borra.
      cacheFile: args.cache && path.resolve(args.cache) + path.sep,
      log: (m) => io.err(m),
      onError: (m) => {
        fallas++;
        io.err(m);
      },
    });
    const { files, skipped } = args.only.length ? await analyzeOnly(workspace, args.only) : await workspace.analyzeAll();
    const raiz = path.resolve(args.root);
    const hallazgos = files.flatMap(({ uri, findings }) =>
      findings.map((f: Finding) => ({
        archivo: path.relative(raiz, uriToPath(uri)).split(path.sep).join('/'),
        ...posicion(f.range.start),
        fin: posicion(f.range.end),
        severidad: f.severity,
        codigo: f.code,
        mensaje: f.message,
      })),
    );
    if (args.format === 'json') {
      io.out(JSON.stringify({ archivos: files.length, salteados: skipped, hallazgos }, null, 2));
    } else {
      for (const h of hallazgos) io.out(`${h.archivo}:${h.linea}:${h.columna} ${h.severidad} ${h.codigo} ${h.mensaje}`);
      io.out(`${files.length} archivos analizados, ${skipped} salteados, ${hallazgos.length} hallazgos.`);
    }
    // Una regla que falló deja el resultado incompleto: no se puede informar como «sin hallazgos».
    if (fallas) return 2;
    return hallazgos.some((h) => FALLA[args.failOn].includes(h.severidad)) ? 1 : 0;
  } catch (e) {
    io.err(e instanceof UsageError ? `${e.message}\n\n${USO}` : `No se pudo analizar: ${(e as Error).message}`);
    return 2;
  }
}
