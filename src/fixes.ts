/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2026 Juan Rossano. */

import type { Rng } from './model';

/** Reemplazar un rango por un texto. Un rango vacío inserta; un texto vacío borra. */
export interface Edit {
  range: Rng;
  newText: string;
}

/**
 * Una corrección como dato: qué cambia en el archivo del diagnóstico. Quien la recibe decide qué hacer con
 * ella: un editor la muestra como quick fix; una herramienta la aplica.
 */
export interface Fix {
  title: string;
  edits: Edit[];
  /** Es la corrección obvia: se puede aplicar sin elegir entre varias. */
  preferred?: boolean;
}

/** Lo que hace falta de un diagnóstico para corregirlo. Sirve también el que devuelve un editor. */
export interface FixTarget {
  code?: string | number;
  range: Rng;
  data?: unknown;
}

export function insertAt(position: Rng['start'], newText: string): Edit {
  return { range: { start: position, end: position }, newText };
}

/** El fin de línea del texto: las correcciones escriben el mismo que ya usa el archivo. */
export function eolOf(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}
