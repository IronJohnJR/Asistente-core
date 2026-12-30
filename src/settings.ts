/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2026 Juan Rossano. */

import type { NoteSettings } from './features/noteDiagnostics';
import { settingAt, type RuleRegistry } from './features/rules';

/** Configuración del análisis. Las opciones de presentación son de cada editor y no van acá. */
export interface AnalysisSettings {
  extraRoots: string[];
  downstreamRoots: string[];
  exclude: string[];
  headersOnly: string[];
  maxFileSizeKB: number;
  fallbackComments: boolean;
  /**
   * Categorías válidas al principio de un `NOTE`, y de la plantilla `funcnote`. Si se exige una, y las
   * demás reglas de la convención, lo dice el registro de reglas (P3.2), no esto.
   */
  noteCategories: string[];
}

/** Lee la sección de configuración. Acepta claves planas (`"index.headersOnly"`) o anidadas. */
export function readAnalysisSettings(raw: Record<string, unknown> | undefined): AnalysisSettings {
  const get = <T>(key: string, def: T): T => settingAt(raw, key, def);
  return {
    extraRoots: get('extraRoots', [] as string[]),
    downstreamRoots: get('downstreamRoots', [] as string[]),
    exclude: get('exclude', ['**/node_modules/**', '**/.git/**', '**/bin/**', '**/obj/**']),
    headersOnly: get('index.headersOnly', ['**/*Generated*/**']),
    maxFileSizeKB: get('index.maxFileSizeKB', 512),
    fallbackComments: get('docstring.fallbackComments', true),
    noteCategories: get('note.categories', [] as string[]),
  };
}

/**
 * Las reglas de `NOTE` que hay que correr, según el registro. `noteDiagnostics` las recibe como
 * booleanos porque no sabe de severidades: quién está encendida se decide acá.
 */
export function noteSettings(rules: RuleRegistry, categories: string[]): NoteSettings {
  return {
    categories,
    requireCategory: !rules.isOff('N1'),
    checkAscii: !rules.isOff('N5'),
    requireOnPublicMethods: !rules.isOff('N6'),
  };
}
