# Asistente Core

Núcleo de análisis de **Visual FoxPro** (`.prg`): parser tolerante, índice de símbolos, resolución de tipos y reglas de diagnóstico. No depende de VS Code ni del protocolo LSP, así que sirve de base para un editor, una línea de comandos o un asistente de IA.

Lo usa la extensión [Asistente VFP](https://github.com/IronJohnJR/Asistente-vfp), donde está documentada [cada regla](https://github.com/IronJohnJR/Asistente-vfp#readme).

## Línea de comandos

```bash
npm install
npm run build
node dist/cli.js <raíz> [--config vfp-reglas.json] [--format texto|json] [--fail-on error|warning]
```

| Código de salida | Significa |
|---|---|
| `0` | No hay hallazgos de la severidad pedida (`error`, si no se indica) |
| `1` | Hay hallazgos |
| `2` | No se pudo analizar, o falló una regla y el resultado está incompleto |

La configuración usa las mismas claves que la extensión, con o sin el prefijo `vfp.`:

```json
{
  "diagnostics.rules": { "L1": "warning", "S138": { "severity": "warning", "max": 80 } },
  "note.categories": ["Contrato", "Obsoleto"],
  "extraRoots": ["../Biblioteca"]
}
```

Por ahora este archivo lo lee solo la CLI; la extensión sigue usando la configuración de VS Code. Las rutas relativas se resuelven desde la raíz analizada.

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
