/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2026 Juan Rossano. */

import { ParseDiagnostic, ParsedFile, Rng, VarDecl } from './model';
import { ClassEntry, FileEntry, LayerInfo, MemberEntry, SymbolIndex } from './index/symbolIndex';
import type { CursorContext, Resolver } from './features/resolve';
import type { RuleRegistry } from './features/rules';
import type { Tracer } from './trace';

/** Raíz a indexar. */
export interface RootSpec {
  path: string;
  layer: LayerInfo;
}

/** Resultado de inferir el tipo de un receptor. */
export interface TypeResult {
  /** Clases candidatas, la preferida primero. */
  classNames: string[];
  heuristic?: boolean;
  /** Explicación para el hover (por ejemplo "goGlobal.Mensajes → Mensajes"). */
  note?: string;
}

/** Lo que hay bajo el cursor, resuelto. */
export interface ResolvedTarget {
  kind: 'class' | 'member' | 'procedure' | 'file' | 'variable' | 'none';
  word: string;
  range: Rng;
  classes?: ClassEntry[];
  members?: MemberEntry[];
  files?: string[];
  variable?: VarDecl;
  /** Varias ubicaciones válidas (peek), no una ambigüedad. */
  multi?: boolean;
  /** Resolución heurística (por nombre). */
  heuristic?: boolean;
  receiverType?: TypeResult;
  /** Markdown adicional para el hover. */
  hoverExtra?: string[];
}

/** Llamada que contiene un string literal bajo el cursor. */
export interface StringCallContext {
  callee: string;
  receiver: string;
  argIndex: number;
  literal: string;
  /** Literales de todos los argumentos (undefined si no es literal). */
  literals: (string | undefined)[];
  range: Rng;
}

export interface TypeResolver<A extends AnalysisApi = AnalysisApi> {
  /** Tipo de una cadena de receptor (`['_screen','app','sesion']`). undefined = no sabe. */
  resolveChain(chain: string[], ctx: CursorContext, api: A): TypeResult | undefined;
}

export interface StringResolver<A extends AnalysisApi = AnalysisApi> {
  resolveString(call: StringCallContext, ctx: CursorContext, api: A): ResolvedTarget | undefined;
}

/** Lo que el núcleo le ofrece a una regla o a un plugin. No sabe nada de editores ni de protocolos. */
export interface AnalysisApi {
  index: SymbolIndex;
  resolver: Resolver;
  /**
   * Las reglas de diagnóstico de este host. Un plugin registra las suyas en
   * `registerRules(rules)`. De ahí salen la severidad y el link a la documentación.
   */
  rules: RuleRegistry;
  /** Los plugins cargados, para que un feature del núcleo consulte sus ganchos. */
  plugins(): AnalysisPlugin[];
  /** Configuración completa, por sección. */
  settings(): Record<string, unknown>;
  /** Carpetas del workspace, con el proyecto activo primero (la del `.code-workspace`, `"path": "."`). */
  workspaceRoots(): string[];
  /** Texto actual de un documento (abierto o en disco). */
  getText(uri: string): Promise<string | undefined>;
  cursorContext(uri: string, position: { line: number; character: number }): Promise<CursorContext | undefined>;
  log(message: string): void;
  /** Pide reindexar todo. */
  reindex(): Promise<void>;
  /** Cronómetro del servidor (setting `<sección>.trace`). */
  tracer: Tracer;
}

/**
 * Puntos de extensión del análisis. Valen igual en un editor, en la CLI o en un servidor. Un host puede
 * pasarles a los ganchos una interfaz más rica que `AnalysisApi`: es el parámetro `A`.
 */
export interface AnalysisPlugin<A extends AnalysisApi = AnalysisApi> {
  id: string;
  /** Secciones de configuración adicionales que necesita el plugin. */
  configSections?: string[];
  /** Llamadas cuyos argumentos registra el parser (en minúsculas). */
  callNames?: string[];
  typeResolvers?: TypeResolver<A>[];
  /**
   * Tipo del lado derecho de una asignación que el núcleo no sabe resolver: las fábricas del
   * framework (`loX = CrearPieza("Motor")`). El núcleo ya resuelve `createobject()`,
   * `newobject()` y los encadenamientos (`this.CrearAlgo()`).
   */
  assignedFrom?(rhs: string, ctx: CursorContext, api: A): TypeResult | undefined;
  stringResolvers?: StringResolver<A>[];
  /** Raíces adicionales a indexar. */
  roots?(api: A): Promise<RootSpec[]>;
  /** Carga índices externos (por ejemplo `.symbols`) después de indexar las fuentes. */
  afterIndex?(api: A): Promise<void>;
  /** Suma reglas al registro, o cambia sus valores por defecto. Corre antes de leer la configuración. */
  registerRules?(rules: RuleRegistry): void;
  /** Diagnósticos adicionales de un archivo. */
  diagnose?(file: FileEntry, ctx: { text: string; lines: string[] }, api: A): ParseDiagnostic[];
  /** Permite reemplazar o filtrar los diagnósticos del parser (por ejemplo, reclasificar D1). */
  transformDiagnostics?(diagnostics: ParseDiagnostic[], file: FileEntry, api: A): ParseDiagnostic[];
  /** Markdown extra para el hover de un target. */
  hover?(target: ResolvedTarget, ctx: CursorContext, api: A): string[] | undefined;
  /** Opciones de parseo por archivo (por ejemplo, encabezados para generados). */
  parseHint?(path: string, api: A): { headersOnly?: boolean; skip?: boolean } | undefined;
  /**
   * Excluye un archivo de los resultados heurísticos por nombre (receptor de tipo desconocido),
   * por ejemplo mocks o generados. Si todos quedan excluidos, se conservan.
   */
  excludeHeuristic?(uri: string, api: A): boolean;
  /**
   * Excluye un archivo de las búsquedas que recorren todo el workspace (Find References, Call
   * Hierarchy). Distinto de `excludeHeuristic`, que solo filtra candidatos por nombre y conserva la
   * lista si quedara vacía: acá el archivo directamente no se lee.
   */
  excludeFromSearch?(uri: string, api: A): boolean;
  /**
   * Por qué este archivo no se puede editar en un refactor (rename), o undefined si sí se puede.
   * Devuelve el motivo y no un booleano porque el aviso lo escribe quien sabe: el núcleo nombra lo
   * de Visual FoxPro (una clase VCX, un archivo leído solo por encabezados) y el plugin lo suyo.
   * El texto se usa tal cual en un aviso, en plural y en minúscula: "código generado", "un stub".
   */
  readOnly?(uri: string, api: A): string | undefined;
  onParsed?(file: ParsedFile, api: A): void;
}
