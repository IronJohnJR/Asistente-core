/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2026 Juan Rossano. */

import type { ParseDiagnostic } from '../model';
import type { Fix, FixTarget } from '../fixes';
import type { RuleRegistry, RuleSeverity } from './rules';

/**
 * Cómo se escribe un mensaje de diagnóstico (P2.5): **`<Problema>: <detalle>.`** El problema es una
 * etiqueta nominal corta, no una oración; el detalle es una sola oración terminada en punto; los símbolos
 * van como `Clase.Metodo` y los literales entre comillas. El código no se nombra: va en su propio campo.
 */
/** `Clase.Metodo`, o solo el nombre si la declaración no está dentro de una clase. */
export function symbolName(decl: { name: string; className?: string }): string {
  return decl.className ? `${decl.className}.${decl.name}` : decl.name;
}

/** Severidad de un diagnóstico que se publica: `off` no llega hasta acá. */
export type PublishedSeverity = Exclude<RuleSeverity, 'off'>;

/** Severidad con la que se publica una ocurrencia, o undefined si la regla está apagada. */
export function publishedSeverity(d: ParseDiagnostic, rules?: RuleRegistry): PublishedSeverity | undefined {
  // Una regla sin registrar sale como advertencia: es visible, y P3.7 hace que no pase inadvertida.
  const s = d.severity ?? rules?.severityOf(d.code) ?? 'warning';
  return s === 'off' ? undefined : s;
}

/** Corrección de D2: quitar el `;` final del comentario. */
export function semicolonFix(diagnostic: FixTarget, lineText: string): Fix | undefined {
  const data = diagnostic.data as { kind?: string; line: number; character: number } | undefined;
  if (data?.kind !== 'removeTrailingSemicolon') return undefined;
  let end = data.character + 1;
  while (end < lineText.length && /\s/.test(lineText[end])) end++;
  let start = data.character;
  while (start > 0 && /[ \t]/.test(lineText[start - 1])) start--;
  return {
    title: "Quitar el ';' final del comentario",
    preferred: true,
    edits: [{ range: { start: { line: data.line, character: start }, end: { line: data.line, character: end } }, newText: '' }],
  };
}
