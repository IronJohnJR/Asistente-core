# Contribuir a Asistente Core

Este proyecto tiene **titular único**: las contribuciones de terceros solo se aceptan con cesión
expresa de derechos, porque el autor licencia además el núcleo bajo otros términos para las
extensiones que lo especializan. Antes de abrir un PR, conviene plantear el cambio en un issue.

## Desarrollo

```bash
npm install
npm run typecheck
npm test
npm run build        # dist/cli.js
```

[Asistente-vfp](https://github.com/IronJohnJR/Asistente-vfp) lo consume como carpeta hermana (`file:../Asistente-core`): después de un cambio acá, correr también sus tests. La versión 0.5.x de uno va con la 0.5.x del otro.

### Estructura

- `src/text/`, `src/parser/`: lectura 1252, scanner, líneas lógicas, parser PRG y `NOTE`.
- `src/index/`: índice de símbolos por capas, escaneo y cache.
- `src/features/`: resolución, inferencia, referencias, registro de reglas y cada regla con su corrección.
- `src/analyze.ts`: `analyzeFile`, el único lugar donde se calculan los diagnósticos.
- `src/workspace.ts`: índice y análisis sin editor.
- `src/plugin.ts`: puntos de extensión.
- `src/cli/`: la línea de comandos. El núcleo no la importa.

### Reglas del repo

- **Nada de editores.** `src/` no importa `vscode` ni `vscode-languageserver*`; `test/pureza.test.ts` lo verifica. `vscode-uri` es solo un parser de URI.
- **Nada de un framework.** Lo que solo vale en un sistema concreto va en un plugin.
- **Una regla nueva** se registra en `CORE_RULES` y se suma a `analyzeFile`. También hay que documentarla en el README y el `package.json` de Asistente-vfp, cuyos tests comparan los tres.

## Licencia de lo que se aporta

Todo lo que entra queda bajo [Mozilla Public License 2.0](LICENSE), con la autoría conservada.
