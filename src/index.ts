/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2026 Juan Rossano. */

/** API pública del núcleo: análisis de Visual FoxPro sin editor ni protocolo. La CLI no se exporta. */
export * from './model';
export * from './uri';
export * from './plugin';
export * from './text/encoding';
export * from './text/scanner';
export * from './text/logicalLines';
export * from './parser/prgParser';
export * from './parser/noteParser';
export * from './parser/noteMarkdown';
export * from './index/symbolIndex';
export * from './index/workspaceScanner';
export * from './features/resolve';
export * from './features/assignments';
export * from './features/context';
export * from './features/references';
export * from './data/nativeFunctions';
export * from './features/hover';
export * from './features/rules';
export * from './features/suppressions';
export * from './features/deprecatedUses';
export * from './features/unusedLocals';
export * from './features/methodLength';
export * from './features/missingThis';
export * from './features/nesting';
export * from './text/blocks';
export * from './features/diagnostics';
export * from './features/noteDiagnostics';
export * from './features/noteEditor';
export * from './features/argumentTypes';
export * from './features/undeclaredVariables';
export * from './trace';
export * from './readOnly';
export * from './fixes';
export * from './settings';
export * from './analyze';
export * from './workspace';
