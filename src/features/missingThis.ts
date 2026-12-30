/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2026 Juan Rossano. */

import { isNativeFunctionName } from '../data/nativeFunctions';
import { insertAt, type Fix, type FixTarget } from '../fixes';
import type { ClassDecl, MemberDecl, ParseDiagnostic, ParsedFile } from '../model';
import { memberLocals } from '../parser/prgParser';
import type { AnalysisApi } from '../plugin';
import { readOnlyReason } from '../readOnly';
import { splitLines } from '../text/encoding';
import { logicalLineAt, toPosition } from '../text/logicalLines';
import { scanLines } from '../text/scanner';
import { baseNameNoExt, uriToPath } from '../uri';

/** Código del diagnóstico (para filtrarlo o desactivarlo). */
export const MISSING_THIS = 'M1';

/** Una llamada sin receptor: `Nombre(`, sin `.` ni `::` delante. */
const BARE_CALL_RE = /(?<![\w.:&])([A-Za-z_]\w*)\s*\(/g;
/** Una línea que declara arreglos, o que nombra un procedimiento suelto a propósito. */
const SKIP_LINE_RE = /^\s*(?:dime\w*|decl\w*|do|local|priv\w*|publ\w*|exte\w*)\s/i;
/** Los nombres de un `dimension` / `declare`: los que llevan subíndice. */
const ARRAY_LINE_RE = /^\s*(?:dime\w*|decl\w*|local|priv\w*|publ\w*)\s/i;
/** Comandos que aceptan una expresión entre paréntesis: al principio de la línea son el comando, no un método. */
const COMMANDS = new Set(
  (
    'activate append calculate cd close copy count create deactivate define delete display edit erase error export go goto ' +
    'import index insert keyboard list locate modify move open pack release rename replace report restore run save scatter ' +
    'seek select set show size skip sort sum throw total unlock update use validate wait zap'
  ).split(' '),
);
/** `declare … Nombre in biblioteca [as Alias]`: una función de una DLL, que se llama sin receptor. */
const DLL_RE = /^\s*decl\w*\s+(?:\w+\s+)?(\w+)\s+in\s+\S+(?:\s+as\s+(\w+))?/i;

/**
 * **M1**: dentro de una clase, `Metodo( … )` sin `this.`, cuando `Metodo` es de la clase o de un ancestro. VFP no
 * busca en la clase: busca una función suelta y, si no la hay, falla recién al ejecutar esa línea.
 *
 * No avisa si el nombre puede ser otra cosa: una función nativa, un procedimiento o un `.prg` del índice, una
 * función de DLL declarada en el archivo, o una variable o arreglo del método. Tampoco en las líneas con macro.
 */
export function missingThisDiagnostics(uri: string, text: string, parsed: ParsedFile, api: AnalysisApi): ParseDiagnostic[] {
  const out: ParseDiagnostic[] = [];
  if (!parsed.classes.length || readOnlyReason(uri, api)) return out;
  const { index } = api;
  const lines = splitLines(text);
  const scanned = scanLines(lines);
  let sueltos: Set<string> | undefined;
  /** Se arma solo si aparece un candidato, que es raro: recorre el índice. */
  const esSuelto = (name: string): boolean => {
    if (isNativeFunctionName(name) || index.procedures(name, { includeDownstream: true }).length) return true;
    if (!sueltos) {
      sueltos = new Set([...index.allFiles()].filter((f) => f.uri.startsWith('file:')).map((f) => baseNameNoExt(uriToPath(f.uri)).toLowerCase()));
      for (let n = 0; n < scanned.length; n++) {
        const ll = logicalLineAt(scanned, n);
        if (!ll) continue;
        n = ll.endLine;
        const d = DLL_RE.exec(ll.masked);
        if (d) sueltos.add((d[2] ?? d[1]).toLowerCase());
      }
    }
    return sueltos.has(name.toLowerCase());
  };

  for (const cls of parsed.classes) {
    const metodos = methodsOf(cls, uri, api);
    for (const member of cls.members) if (member.kind === 'method') checkMember(member, metodos);
  }
  return out;

  function checkMember(member: MemberDecl, metodos: Map<string, string>): void {
    let variables: Set<string> | undefined;
    const esVariable = (lower: string): boolean => {
      if (!variables) {
        variables = new Set([...member.params, ...(member.locals ?? memberLocals(lines, member))].map((v) => v.name.toLowerCase()));
        for (let n = member.range.start.line + 1; n <= member.range.end.line && n < lines.length; n++) {
          if (ARRAY_LINE_RE.test(lines[n])) for (const m of lines[n].matchAll(/([A-Za-z_]\w*)\s*[([]/g)) variables.add(m[1].toLowerCase());
        }
      }
      return variables.has(lower);
    };
    const primera = logicalLineAt(scanned, member.range.start.line);
    // La primera línea lógica es la declaración del método, no es cuerpo.
    for (let line = (primera?.endLine ?? member.range.start.line) + 1; line <= member.range.end.line && line < scanned.length; line++) {
      const ll = logicalLineAt(scanned, line);
      if (!ll) continue;
      line = ll.endLine;
      if (SKIP_LINE_RE.test(ll.masked) || ll.masked.includes('&')) continue;
      for (const m of ll.masked.matchAll(BARE_CALL_RE)) {
        const nombre = m[1];
        const lower = nombre.toLowerCase();
        const dueño = metodos.get(lower);
        if (COMMANDS.has(lower) && !ll.masked.substring(0, m.index).trim()) continue;
        if (!dueño || esVariable(lower) || esSuelto(nombre)) continue;
        const start = toPosition(ll, m.index);
        out.push({
          range: { start, end: toPosition(ll, m.index + nombre.length) },
          code: MISSING_THIS,
          message: `Falta el receptor: ${nombre} es un método de ${dueño} y se llama con this delante.`,
          data: { kind: 'addThis' } satisfies AddThisData,
        });
      }
    }
  }
}

interface AddThisData {
  kind: 'addThis';
}

/** Los métodos que la clase tiene o hereda, en minúscula, con la clase que los define. */
function methodsOf(cls: ClassDecl, uri: string, api: AnalysisApi): Map<string, string> {
  const out = new Map<string, string>();
  const add = (c: ClassDecl): void => {
    for (const m of c.members) if (m.kind === 'method' && !out.has(m.name.toLowerCase())) out.set(m.name.toLowerCase(), c.name);
  };
  add(cls);
  const entry = api.index.classEntries(cls.name, { includeDownstream: true }).find((e) => e.decl.uri === uri);
  if (entry) for (const a of api.index.ancestors(entry)) add(a.decl);
  return out;
}

/** Corrección de M1: anteponer `this.`. */
export function addThisFix(diagnostic: FixTarget): Fix | undefined {
  if ((diagnostic.data as AddThisData | undefined)?.kind !== 'addThis') return undefined;
  return { title: 'Agregar this.', preferred: true, edits: [insertAt(diagnostic.range.start, 'this.')] };
}
