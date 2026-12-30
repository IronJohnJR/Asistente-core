/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2026 Juan Rossano. */

import * as path from 'path';
import { argumentDiagnostics } from './features/argumentTypes';
import { deprecatedUseDiagnostics } from './features/deprecatedUses';
import { publishedSeverity, semicolonFix, type PublishedSeverity } from './features/diagnostics';
import { DEFAULT_MAX_METHOD_LINES, LONG_METHOD, longMethodDiagnostics } from './features/methodLength';
import { addThisFix, MISSING_THIS, missingThisDiagnostics } from './features/missingThis';
import { DEEP_NESTING, DEFAULT_MAX_NESTING, deepNestingDiagnostics } from './features/nesting';
import { noteDiagnostics, noteFixes, reclassifyNoteDiagnostics } from './features/noteDiagnostics';
import { buildCursorContext } from './features/resolve';
import { DEFAULT_SUPPRESS_PREFIX, suppressionsOf } from './features/suppressions';
import { declareLocalFix, undeclaredVariableDiagnostics } from './features/undeclaredVariables';
import { dropLocalFix, unusedLocalDiagnostics } from './features/unusedLocals';
import type { Fix, FixTarget } from './fixes';
import type { LayerInfo } from './index/symbolIndex';
import type { ParseDiagnostic, ParsedFile } from './model';
import type { AnalysisApi } from './plugin';
import { noteSettings } from './settings';
import { splitLines } from './text/encoding';
import { formatMs } from './trace';
import { uriToPath } from './uri';

/** Un diagnóstico listo para mostrar: con su severidad ya resuelta contra la configuración. */
export interface Finding extends ParseDiagnostic {
  severity: PublishedSeverity;
}

export interface AnalyzeFileInput {
  uri: string;
  text: string;
  parsed: ParsedFile;
  layer: LayerInfo;
}

export interface AnalyzeFileOptions {
  /** Categorías válidas de `NOTE`. */
  noteCategories: string[];
  /** Prefijos de las directivas de supresión. */
  suppressPrefixes?: readonly string[];
  /** Una regla falló. Las demás siguen: un error en una no deja al archivo sin diagnósticos. */
  onError?(message: string): void;
}

/**
 * Todos los diagnósticos de un archivo: parser, reglas del núcleo y plugins, sin los que están apagados
 * o suprimidos en el código. Es el único lugar donde se calculan, así que el editor, el análisis del
 * workspace y la CLI dan siempre lo mismo.
 */
export function analyzeFile({ uri, text, parsed, layer }: AnalyzeFileInput, api: AnalysisApi, options: AnalyzeFileOptions): Finding[] {
  const { rules, index, resolver, tracer } = api;
  const timing = tracer.timing;
  // Con la traza apagada no se toma ningún tiempo.
  const t0 = timing ? tracer.now() : 0;
  const tramos: string[] = [];
  let mark = t0;
  const lap = (name: string): void => {
    if (!timing) return;
    const now = tracer.now();
    tramos.push(`${name} ${formatMs(now - mark)} ms`);
    mark = now;
  };
  lap('parse');
  const entry = { uri, parsed, layer };
  let base = reclassifyNoteDiagnostics(parsed.diagnostics, parsed);
  for (const pl of api.plugins()) if (pl.transformDiagnostics) base = pl.transformDiagnostics(base, entry, api);
  const out: Finding[] = [];
  const lines = splitLines(text);
  // Las directivas del archivo (P3.3), una sola vez: después se consultan por diagnóstico.
  const callados = suppressionsOf(lines, options.suppressPrefixes ?? [DEFAULT_SUPPRESS_PREFIX], rules);
  /** Suma el diagnóstico, salvo que su regla esté apagada o suprimida en esa línea. */
  const push = (d: ParseDiagnostic): void => {
    if (callados.map.has(d.range.start.line, d.code)) return;
    const severity = publishedSeverity(d, rules);
    if (severity) out.push({ ...d, severity });
  };
  /** Corre una regla aislada: si falla se avisa y el resto sigue. */
  const correr = (nombre: string, tramo: string, regla: () => ParseDiagnostic[]): void => {
    try {
      for (const d of regla()) push(d);
    } catch (e) {
      options.onError?.(`${nombre}: ${(e as Error).message}`);
    }
    lap(tramo);
  };
  for (const d of base) push(d);
  for (const d of callados.diagnostics) push(d);
  lap('core');
  correr('NOTE', 'note', () => noteDiagnostics(entry, lines, noteSettings(rules, options.noteCategories), index));
  const checks = { types: !rules.isOff('T1'), dodefaultArguments: !rules.isOff('A1'), assignments: !rules.isOff('T2') };
  if (checks.types || checks.dodefaultArguments || checks.assignments) {
    correr('Argumentos', 'argumentos', () => argumentDiagnostics(uri, text, parsed, index, resolver, layer, checks));
  }
  if (!rules.isOff(MISSING_THIS)) correr('Llamadas sin this', 'sin this', () => missingThisDiagnostics(uri, text, parsed, api));
  if (!rules.isOff('L2')) correr('Locales sin usar', 'locales', () => unusedLocalDiagnostics(uri, text, parsed, api));
  if (!rules.isOff(LONG_METHOD)) {
    const max = rules.numberOption(LONG_METHOD, 'max', DEFAULT_MAX_METHOD_LINES);
    correr('Métodos largos', 'métodos largos', () => longMethodDiagnostics(uri, text, parsed, api, max));
  }
  if (!rules.isOff(DEEP_NESTING)) {
    const max = rules.numberOption(DEEP_NESTING, 'max', DEFAULT_MAX_NESTING);
    correr('Anidamiento', 'anidamiento', () => deepNestingDiagnostics(uri, text, parsed, api, max));
  }
  if (!rules.isOff('N7')) {
    correr('Obsoletos', 'obsoletos', () =>
      deprecatedUseDiagnostics(buildCursorContext(uri, text, parsed, { line: 0, character: 0 }, index, layer), resolver),
    );
  }
  if (!rules.isOff('L1')) correr('Variables', 'variables', () => undeclaredVariableDiagnostics(uri, text, parsed, api));
  for (const pl of api.plugins()) correr(pl.id, pl.id, () => pl.diagnose?.(entry, { text, lines }, api) ?? []);
  if (timing) {
    tracer.log(`diagnostics ${formatMs(tracer.since(t0))} ms ${path.basename(uriToPath(uri))} — ${tramos.join(', ')} · ${out.length} avisos`);
  }
  return out;
}

/** Las correcciones que arreglan un diagnóstico. No incluye suprimirlo (`suppressionFix`): eso no lo arregla. */
export function fixesFor(diagnostic: FixTarget, lines: string[], options: { noteCategories: string[]; eol?: string }): Fix[] {
  const una = [
    semicolonFix(diagnostic, lines[diagnostic.range.start.line] ?? ''),
    declareLocalFix(diagnostic, options.eol),
    dropLocalFix(diagnostic, lines),
    addThisFix(diagnostic),
  ].filter((f): f is Fix => !!f);
  return [...una, ...noteFixes(diagnostic, lines, options.noteCategories, options.eol)];
}
