# Cambios

## 0.5.1

- Regla nueva `M1`: método de la clase llamado sin `this.`, con su corrección.
- El `NOTE` que se genera desde la firma va en ASCII, que es lo que pide `N5`.

## 0.5.0

Primera versión como proyecto independiente. El código viene del núcleo de Asistente VFP 0.4.1, con su historial.

- El núcleo deja de depender del protocolo LSP: `AnalysisApi` y `AnalysisPlugin` reemplazan, para el análisis, a las interfaces del editor.
- `analyzeFile` calcula todos los diagnósticos de un archivo, con la severidad resuelta y las supresiones aplicadas.
- `createWorkspace` indexa y analiza carpetas sin editor.
- Las correcciones se devuelven como datos (`Fix`), sin formato de editor.
- Los plugins registran sus reglas con `registerRules`, sin necesitar una conexión.
- Línea de comandos `vfp-analizar`, con salida de texto o JSON.
- `--only` informa archivos puntuales sin dejar de indexar el sistema, y `--cache` evita volver a parsear lo que no cambió.
- Guías de la [línea de comandos](docs/cli.md) y del [uso con agentes de IA](docs/agentes.md).
