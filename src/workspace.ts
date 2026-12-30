/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2026 Juan Rossano. */

import * as path from 'path';
import { analyzeFile, type Finding } from './analyze';
import { buildCursorContext, Resolver } from './features/resolve';
import { CORE_RULES, RuleRegistry } from './features/rules';
import { DEFAULT_SUPPRESS_PREFIX } from './features/suppressions';
import { SymbolIndex, type FileEntry, type LayerInfo } from './index/symbolIndex';
import { headersOnlyMatcher, ParseCache, scanRoots } from './index/workspaceScanner';
import { DEFAULT_CALL_NAMES } from './parser/prgParser';
import type { AnalysisApi, AnalysisPlugin, RootSpec } from './plugin';
import { readOnlyReason } from './readOnly';
import { readAnalysisSettings, type AnalysisSettings } from './settings';
import { readPrg } from './text/encoding';
import { Tracer } from './trace';
import { normalizePath, normalizeUri, uriToPath } from './uri';

export const WORKSPACE_LAYER: LayerInfo = { id: 'workspace', label: 'Workspace', priority: 0, role: 'source', quality: 'fuente' };

/**
 * Capa de la carpeta `i` del workspace, con el proyecto activo en la posición 0: el activo tiene prioridad 0 y
 * los proyectos referenciados 1 (todos antes de `extraRoots`, fuentes de solución, .symbols y stubs).
 */
export function workspaceLayer(folder: string, i: number): LayerInfo {
  return { ...WORKSPACE_LAYER, id: `workspace:${i}`, label: path.basename(folder) || 'Workspace', priority: i === 0 ? 0 : 1 };
}

/** Las raíces a indexar: workspace, `extraRoots`, las de los plugins y `downstreamRoots`, sin repetir. */
export async function analysisRoots(folders: string[], settings: AnalysisSettings, api: AnalysisApi): Promise<RootSpec[]> {
  const resolver = (p: string): string => normalizePath(path.isAbsolute(p) ? p : path.resolve(folders[0] ?? process.cwd(), p));
  const roots: RootSpec[] = folders.map((f, i) => ({ path: normalizePath(f), layer: workspaceLayer(f, i) }));
  settings.extraRoots.forEach((r, i) => {
    const p = resolver(r);
    roots.push({ path: p, layer: { id: `extra:${i}`, label: path.basename(p), priority: 10 + i, role: 'source', quality: 'fuente' } });
  });
  for (const pl of api.plugins()) if (pl.roots) roots.push(...(await pl.roots(api)));
  settings.downstreamRoots.forEach((r, i) => {
    const p = resolver(r);
    roots.push({
      path: p,
      layer: { id: `downstream:${i}`, label: `${path.basename(p)} (consumidor)`, priority: 1000 + i, role: 'downstream', quality: 'fuente' },
    });
  });
  // Sin duplicados: la primera aparición manda.
  const seen = new Set<string>();
  return roots.filter((r) => {
    const k = r.path.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** La capa de un archivo: la de la raíz más específica que lo contiene. */
export function layerOf(filePath: string, roots: readonly RootSpec[]): LayerInfo {
  const norm = normalizePath(filePath).toLowerCase();
  let best: RootSpec | undefined;
  for (const r of roots) {
    const rp = normalizePath(r.path).toLowerCase();
    if (norm.startsWith(rp + path.sep) || norm === rp) {
      if (!best || rp.length > normalizePath(best.path).length) best = r;
    }
  }
  return best?.layer ?? WORKSPACE_LAYER;
}

/** Qué dice el primer plugin que opine sobre cómo parsear este archivo. */
export function parseHintOf(filePath: string, api: AnalysisApi): { headersOnly?: boolean; skip?: boolean } | undefined {
  for (const pl of api.plugins()) {
    const h = pl.parseHint?.(filePath, api);
    if (h) return h;
  }
  return undefined;
}

/**
 * Arma la pregunta «¿el índice deja a este archivo sin modelo completo?». Las tres razones del escaneo: lo
 * dice un plugin (generados), coincide con `index.headersOnly`, o pasa de `index.maxFileSizeKB`.
 */
export function partialModelCheck(settings: AnalysisSettings, api: AnalysisApi): (uri: string, text: string) => boolean {
  let glob: ((filePath: string) => boolean) | undefined;
  return (uri, text) => {
    if (!uri.startsWith('file:')) return false;
    const filePath = uriToPath(uri);
    const hint = parseHintOf(filePath, api);
    if (hint?.skip) return true;
    if (hint?.headersOnly !== undefined) return hint.headersOnly;
    if (text.length > settings.maxFileSizeKB * 1024) return true;
    glob ??= headersOnlyMatcher(settings.headersOnly);
    return glob(normalizePath(filePath));
  };
}

/** Los archivos que analiza «todo el workspace»: fuentes propias que alguien edita a mano. */
export function analyzableFiles(api: AnalysisApi): FileEntry[] {
  return [...api.index.allFiles()].filter((f) => f.uri.startsWith('file:') && f.layer.role === 'source' && !readOnlyReason(f.uri, api));
}

export interface WorkspaceOptions {
  /** Carpetas a analizar, la activa primero. */
  roots: string[];
  /** Configuración por sección (`{ vfp: { … } }`), con las mismas claves que en el editor. */
  settings?: Record<string, unknown>;
  /** Sección de configuración del núcleo. */
  section?: string;
  plugins?: AnalysisPlugin[];
  /** Prefijos de supresión además de `vfp`. */
  suppressPrefixes?: string[];
  /** Dónde guardar la cache del índice (una carpeta con ese nombre, sin `.json`); sin ella se parsea todo cada vez. */
  cacheFile?: string;
  log?(message: string): void;
  onError?(message: string): void;
}

export interface FileFindings {
  uri: string;
  findings: Finding[];
}

export interface WorkspaceAnalysis {
  files: FileFindings[];
  /** Los que el índice no parsea enteros, o que no se pudieron leer. */
  skipped: number;
}

/** Un conjunto de fuentes indexado y listo para analizar, sin editor. */
export interface Workspace {
  api: AnalysisApi;
  settings: AnalysisSettings;
  roots(): readonly RootSpec[];
  /** Diagnósticos de un archivo del índice, o undefined si no está o no se analiza entero. */
  analyze(uri: string): Promise<Finding[] | undefined>;
  /** Diagnósticos de todas las fuentes propias. */
  analyzeAll(): Promise<WorkspaceAnalysis>;
}

/** Indexa las carpetas y devuelve el workspace. Es lo que usan la CLI y cualquier host sin editor. */
export async function createWorkspace(options: WorkspaceOptions): Promise<Workspace> {
  const log = options.log ?? ((): void => undefined);
  const onError = options.onError ?? log;
  const plugins = options.plugins ?? [];
  const raw = options.settings ?? {};
  const section = raw[options.section ?? 'vfp'] as Record<string, unknown> | undefined;
  const settings = readAnalysisSettings(section);
  const folders = options.roots.map(normalizePath);
  const suppressPrefixes = [...new Set([...(options.suppressPrefixes ?? []), DEFAULT_SUPPRESS_PREFIX])];
  const callNames = [...DEFAULT_CALL_NAMES, ...plugins.flatMap((p) => p.callNames ?? [])];
  const index = new SymbolIndex();
  const rules = new RuleRegistry(CORE_RULES);
  let roots: RootSpec[] = [];

  const getText = (uri: string): Promise<string | undefined> => readPrg(uriToPath(uri)).catch(() => undefined);
  const load = async (): Promise<void> => {
    roots = await analysisRoots(folders, settings, api);
    const key = JSON.stringify({ calls: [...callNames].sort(), fb: settings.fallbackComments });
    const cache = options.cacheFile ? new ParseCache(options.cacheFile, key) : undefined;
    await cache?.load();
    index.clear();
    await scanRoots(roots, index, {
      exclude: settings.exclude,
      // Los `.h` solo se registran por nombre, para los links de `#INCLUDE`.
      auxExtensions: ['h'],
      headersOnly: settings.headersOnly,
      maxFileSizeKB: settings.maxFileSizeKB,
      callNames,
      fallbackComments: settings.fallbackComments,
      parseHint: (p) => parseHintOf(p, api),
      cache,
    });
    for (const pl of plugins) {
      try {
        await pl.afterIndex?.(api);
      } catch (e) {
        onError(`${pl.id}: ${(e as Error).message}`);
      }
    }
    // No poder guardar la cache no afecta el resultado: se avisa, pero no es un error del análisis.
    await cache?.save().catch((e: Error) => log(e.message));
  };
  const api: AnalysisApi = {
    index,
    rules,
    resolver: new Resolver(index, () => plugins, () => api),
    plugins: () => plugins,
    settings: () => raw,
    workspaceRoots: () => folders,
    getText,
    cursorContext: async (uri, position) => {
      const file = index.getFile(normalizeUri(uri));
      const text = file && (await getText(file.uri));
      return file && text !== undefined ? buildCursorContext(file.uri, text, file.parsed, position, index, file.layer) : undefined;
    },
    log,
    reindex: load,
    tracer: new Tracer(log),
  };
  for (const pl of plugins) pl.registerRules?.(rules);
  rules.configure(section, log);
  await load();

  const partial = partialModelCheck(settings, api);
  const analyzeEntry = async (file: FileEntry): Promise<Finding[] | undefined> => {
    const text = await getText(file.uri);
    if (text === undefined || partial(file.uri, text)) return undefined;
    return analyzeFile({ uri: file.uri, text, parsed: file.parsed, layer: file.layer }, api, {
      noteCategories: settings.noteCategories,
      suppressPrefixes,
      onError: (m) => onError(`${path.basename(uriToPath(file.uri))}: ${m}`),
    });
  };
  return {
    api,
    settings,
    roots: () => roots,
    analyze: async (uri) => {
      const file = index.getFile(normalizeUri(uri));
      return file && analyzeEntry(file);
    },
    analyzeAll: async () => {
      const files: FileFindings[] = [];
      let skipped = 0;
      for (const file of analyzableFiles(api)) {
        const findings = await analyzeEntry(file);
        if (findings) files.push({ uri: file.uri, findings });
        else skipped++;
      }
      files.sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
      return { files, skipped };
    },
  };
}
