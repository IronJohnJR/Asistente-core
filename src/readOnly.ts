/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2026 Juan Rossano. */

import type { AnalysisApi } from './plugin';

/**
 * Por qué este archivo no se edita a mano, o undefined si sí se puede. Lo usan las reglas (un aviso ahí no
 * tendría a quién avisarle) y los refactors.
 *
 * El núcleo pone lo que es de Visual FoxPro; lo demás lo nombran los plugins con el gancho
 * `readOnly`, porque el motivo lo tiene que escribir quien sabe de dónde salió el archivo.
 */
export function readOnlyReason(uri: string, api: AnalysisApi): string | undefined {
  // Primero los plugins: el suyo es el motivo útil. Un generado también se lee solo por
  // encabezados, pero lo que hay que decirle a quien renombra es que lo escribe otro programa.
  for (const p of api.plugins()) {
    const motivo = p.readOnly?.(uri, api);
    if (motivo) return motivo;
  }
  const file = api.index.getFile(uri);
  if (file?.parsed.classes.some((c) => c.fileType === 'vcx')) return 'una clase VCX';
  if (file?.parsed.headersOnly) return 'un archivo del que solo se leyeron los encabezados';
  if (!uri.startsWith('file:')) return 'una ubicación que no es un archivo del disco';
  return undefined;
}
