# Asistente Core

Núcleo de análisis de **Visual FoxPro** (`.prg`): parser tolerante, índice de símbolos, resolución de tipos y reglas de diagnóstico. No depende de VS Code ni del protocolo LSP, así que sirve de base para un editor, una línea de comandos o un asistente de IA.

Lo usa la extensión [Asistente VFP](https://github.com/IronJohnJR/Asistente-vfp), donde está documentada [cada regla](https://github.com/IronJohnJR/Asistente-vfp#readme).

## Línea de comandos

```bash
npm ci
npm run build
npm install -g .
vfp-analizar <raíz>
```

- [Guía de la línea de comandos](docs/cli.md): opciones, configuración, formato JSON, códigos de salida e integración continua.
- [Uso con agentes de IA](docs/agentes.md): cómo instruir a Claude Code u otro agente para que analice sus propios cambios.

## Como biblioteca

El paquete expone el fuente TypeScript: quien lo consume lo compila o empaqueta (por ejemplo, con esbuild).

```ts
import { createWorkspace, fixesFor } from 'asistente-core';

const workspace = await createWorkspace({ roots: ['/ruta/al/sistema'] });
const { files, skipped } = await workspace.analyzeAll();
```

- `createWorkspace` indexa las carpetas y analiza uno o todos los archivos.
- `analyzeFile` calcula los diagnósticos de un archivo ya parseado, para quien maneja su propio índice.
- `fixesFor` devuelve las correcciones como datos: «reemplazar este rango por este texto».
- `AnalysisPlugin` permite sumar reglas, tipos y raíces propias de un framework.

Las posiciones de la API son base 0; las de la CLI, base 1. Los fuentes se leen como Windows-1252.

## Licencia

[Mozilla Public License 2.0](LICENSE). Copyright (c) 2026 Juan Rossano.
