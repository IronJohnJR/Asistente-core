# Línea de comandos: `vfp-analizar`

Analiza una carpeta con fuentes de Visual FoxPro y lista los problemas que encuentra. No necesita Visual FoxPro ni un editor, y no modifica los fuentes.

Para que la use un asistente de IA, ver [Uso con agentes](agentes.md).

## Instalación

Hace falta Node.js 18 o posterior. El paquete no está en npm: se instala desde el repositorio.

```bash
git clone https://github.com/IronJohnJR/Asistente-core.git
cd Asistente-core
npm ci
npm run build
npm install -g .
```

El último comando deja `vfp-analizar` disponible en cualquier carpeta. Apunta al repositorio clonado, así que no hay que borrarlo. Para actualizar: `git pull`, `npm ci` y `npm run build`.

Sin instalación global también funciona, con la ruta completa: `node /ruta/a/Asistente-core/dist/cli.js`.

## Uso

```bash
vfp-analizar <raíz> [opciones]
```

| Opción | Para qué sirve |
|---|---|
| `--config <archivo.json>` | Configuración de las reglas y del índice |
| `--format texto\|json` | Salida para leer (`texto`, por defecto) o para otro programa (`json`) |
| `--fail-on error\|warning` | Severidad mínima que hace terminar con código 1 (`error`, por defecto) |
| `--only <archivo>` | Informa solo ese archivo. Se puede repetir |
| `--cache <carpeta>` | Guarda el índice en esa carpeta, para no volver a parsear lo que no cambió |
| `--help` | Muestra la ayuda |

Ejemplos:

```bash
# Todo el sistema
vfp-analizar .

# Dos archivos, con cache
vfp-analizar . --only ventas/factura.prg --only ventas/cliente.prg --cache .vfp-cache
```

**La raíz es siempre la del sistema completo**, también con `--only`: las reglas de tipos y de argumentos necesitan conocer las clases de los demás archivos. La ruta de `--only` se resuelve desde la carpeta actual, no desde la raíz.

La carpeta de `--cache` conviene agregarla al `.gitignore`.

### Salida

```text
variables/Sueltas.prg:70:2 information L1 Variable no declarada: lcProcedimiento no está en local, lparameters ni parameters del método.
21 archivos analizados, 0 salteados, 36 hallazgos.
```

Cada línea es `archivo:línea:columna severidad código mensaje`. Con `--format json`:

```json
{
  "archivos": 21,
  "salteados": 0,
  "hallazgos": [
    {
      "archivo": "variables/Sueltas.prg",
      "linea": 70,
      "columna": 2,
      "fin": { "linea": 70, "columna": 17 },
      "severidad": "information",
      "codigo": "L1",
      "mensaje": "Variable no declarada: lcProcedimiento no está en local, lparameters ni parameters del método."
    }
  ]
}
```

- `archivo` es relativo a la raíz y usa `/` también en Windows.
- `linea` y `columna` empiezan en 1.
- `salteados` cuenta los archivos que no se analizan enteros porque superan `index.maxFileSizeKB` o coinciden con `index.headersOnly`.

Los resultados van a la salida estándar; los avisos sobre la configuración y los errores, a la de errores.

### Código de salida

| Código | Significa |
|---|---|
| `0` | No hay hallazgos de la severidad de `--fail-on`. Puede haberlos de una menor |
| `1` | Hay hallazgos de esa severidad o de una mayor |
| `2` | No se pudo analizar: opción o archivo inválidos, o una regla que falló y dejó el resultado incompleto |

## Configuración

Es un archivo JSON con las mismas claves que la extensión [Asistente VFP](https://github.com/IronJohnJR/Asistente-vfp), con o sin el prefijo `vfp.`:

```json
{
  "extraRoots": ["../Biblioteca"],
  "exclude": ["**/.git/**", "**/obsoletos/**"],
  "diagnostics.rules": {
    "L1": "warning",
    "L2": "off",
    "S138": { "severity": "warning", "max": 80 }
  }
}
```

Solo se lee si se indica con `--config`. La extensión no usa este archivo: toma su configuración de VS Code.

| Clave | Por defecto | Para qué sirve |
|---|---|---|
| `diagnostics.rules` | `{}` | Severidad y opciones de cada regla |
| `extraRoots` | `[]` | Otras carpetas con clases que el sistema usa, como bibliotecas |
| `downstreamRoots` | `[]` | Carpetas de sistemas que usan a este. Se indexan, pero no se informan |
| `exclude` | `node_modules`, `.git`, `bin`, `obj` | Patrones que no se indexan. Reemplaza a la lista por defecto |
| `index.headersOnly` | `["**/*Generated*/**"]` | Archivos de los que solo se leen las declaraciones. No se analizan |
| `index.maxFileSizeKB` | `512` | A partir de este tamaño, solo se leen las declaraciones |
| `note.categories` | `[]` | Categorías válidas en los comentarios `NOTE` |

Las rutas relativas de `extraRoots` y `downstreamRoots` se resuelven desde la raíz analizada.

### Severidades

De mayor a menor: `error`, `warning`, `information` y `hint`. Con `off` la regla no se informa. El valor de una regla es una severidad o un objeto con `severity` y sus opciones.

| Regla | Qué detecta | Por defecto |
|---|---|---|
| `D1` | `NOTE` huérfano | `warning` |
| `D2` | Comentario terminado en `;`, que anula la línea siguiente | `error` |
| `M1` | Método de la clase llamado sin `this.` | `warning` |
| `A1` | Más argumentos que parámetros en `dodefault()` | `warning` |
| `T1` | Argumento de un tipo distinto al del parámetro | `information` |
| `T2` | Valor de un tipo distinto al de la variable | `information` |
| `L1` | Variable no declarada | `information` |
| `L2` | Variable local sin usar | `hint` |
| `S134` | Condicionales demasiado anidadas (opción `max`) | `information` |
| `S138` | Método demasiado largo (opción `max`) | `information` |
| `N0`–`N7` | Convención de comentarios `NOTE` | Según la regla; `N1` y `N6`, apagadas |
| `S1` | Supresión que no nombra ninguna regla | `information` |

Cada una se explica en el [README de Asistente VFP](https://github.com/IronJohnJR/Asistente-vfp#readme).

### Suprimir un aviso en el código

```foxpro
* vfp-disable-next-line T1, L1
this.Metodo( lnValor )
lnTotal = 0                      && vfp-disable-line L1

* vfp-disable T1
* … tramo sin avisos de T1 …
* vfp-enable T1
```

Siempre hay que nombrar la regla. `D2` no se puede suprimir, porque el código que anula no llega a compilarse.

## Integración continua

Ejemplo para GitHub Actions. El análisis falla si hay algún `error`; para exigir también los `warning`, se agrega `--fail-on warning`.

```yaml
name: Análisis VFP
on: [pull_request]
jobs:
  analizar:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          path: sistema
      - uses: actions/checkout@v4
        with:
          repository: IronJohnJR/Asistente-core
          path: asistente-core
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci && npm run build
        working-directory: asistente-core
      - run: node asistente-core/dist/cli.js sistema --config sistema/vfp-reglas.json
```

En un proyecto real conviene fijar la versión del analizador con `ref`, para que una regla nueva no haga fallar un cambio que no tiene que ver.

En un sistema con muchos avisos anteriores, lo práctico es empezar con el valor por defecto y subir la severidad de a una regla, a medida que se corrige.

## Problemas comunes

**`vfp-analizar: command not found`.** Falta `npm install -g .`, o la carpeta global de npm no está en el `PATH`. Se puede usar `node /ruta/a/Asistente-core/dist/cli.js`.

**Termina con código 1 y no parece un error.** Es lo esperado: encontró hallazgos. Los errores de ejecución dan 2.

**Un archivo no aparece.** Si `salteados` no es 0, puede superar `index.maxFileSizeKB` o coincidir con `index.headersOnly`. Si no, puede estar en `exclude`. Con `--only` el mensaje dice cuál de los dos casos es.

**No reconoce una clase o un tipo.** La clase está fuera de la raíz: hay que agregar su carpeta a `extraRoots`. Se analizan los `.prg`; las clases visuales (`.vcx`) y los formularios (`.scx`) no se leen.

**Los acentos salen mal en los mensajes.** Los fuentes se leen como Windows-1252. Si un archivo se guardó en UTF-8, la `ó` se ve como `Ã³`. Hay que volver a guardarlo en Windows-1252.

**«No es una regla conocida; se ignora».** El código está mal escrito en `diagnostics.rules`, o es de una regla que aporta un plugin y la CLI no incluye.
