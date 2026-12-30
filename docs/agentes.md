# Uso con agentes de IA

Cómo hacer que Claude Code u otro agente use `vfp-analizar` para revisar sus propios cambios en un sistema de Visual FoxPro.

El agente no puede compilar ni ejecutar VFP, así que sin ayuda trabaja a ciegas. Con la CLI puede comprobar después de cada cambio si dejó variables sin declarar, tipos que no coinciden o líneas anuladas por un comentario.

Son cuatro pasos, que se hacen una sola vez en el repositorio del sistema:

1. [Instalar la CLI](#1-instalar-la-cli).
2. [Escribir las instrucciones del agente](#2-escribir-las-instrucciones).
3. [Agregar el script que edita los `.prg`](#3-agregar-el-script-de-edición), para no romper los acentos.
4. [Dar permiso para correr la CLI](#4-dar-permiso-para-correr-la-cli).

## 1. Instalar la CLI

Seguir la [instalación](cli.md#instalación) y comprobarla desde el repositorio del sistema:

```bash
vfp-analizar .
```

Agregar `.vfp-cache/` al `.gitignore`.

## 2. Escribir las instrucciones

Este bloque va en el archivo de instrucciones del repositorio. Claude Code lee `CLAUDE.md`; otros agentes, `AGENTS.md`. Para usar los dos, el texto va en `AGENTS.md`, y `CLAUDE.md` lo incluye con una línea que diga `@AGENTS.md`.

```markdown
## Código Visual FoxPro

Los `.prg` están en Windows-1252 con fin de línea CRLF.

**Editar.** Los `.prg` se modifican solo con `node .claude/skills/vfp/prg.mjs`. No usar las
herramientas de edición ni `sed`: guardan en UTF-8 y rompen los acentos y las eñes. Recibe el cambio en
JSON; `viejo` tiene que aparecer una sola vez en el archivo, y va vacío para crear uno nuevo:

    node .claude/skills/vfp/prg.mjs <archivo> <<'FIN'
    { "viejo": "texto actual", "nuevo": "texto nuevo" }
    FIN

**Analizar.** Antes de editar y después de editar:

    vfp-analizar . --only <archivo> --format json --cache .vfp-cache

- La raíz es siempre `.`, aunque se analice un solo archivo.
- Código de salida: 0 y 1 son resultados válidos (1 = hay errores); 2 = no se pudo analizar.
- Comparar las dos salidas por `codigo` y `mensaje`, no por `linea`, porque las líneas se corren.
- Corregir lo que apareció con el cambio. Lo que ya estaba se informa, pero no se toca sin pedido.
- Si cambió la firma o el tipo de algo que usan otros archivos, analizar todo antes de terminar:
  el mismo comando sin `--only`.

**No hacer para que el análisis pase:**
- agregar `vfp-disable` en el código;
- cambiar la configuración de las reglas;
- declarar una variable o cambiar un tipo sin entender por qué aparece el aviso.

Si un aviso parece equivocado, decirlo y explicar por qué. Que no haya avisos no prueba que el código
funcione: el análisis no lo ejecuta.
```

### Como skill de Claude Code

Si el repositorio tiene mucho más que VFP, conviene una skill: Claude la carga solo cuando la tarea la necesita. El mismo texto va en `.claude/skills/vfp/SKILL.md`, con este encabezado:

```markdown
---
name: vfp
description: Editar y analizar código Visual FoxPro (.prg). Usar siempre que haya que crear, modificar o revisar un .prg.
allowed-tools: Bash(vfp-analizar *)
---
```

También se puede invocar a mano con `/vfp`. En ese caso, en `CLAUDE.md` alcanza con una línea: «Para tocar un `.prg`, usar la skill `vfp`».

## 3. Agregar el script de edición

Los `.prg` se guardan en Windows-1252 y los agentes escriben en UTF-8. Hay dos situaciones:

- **El archivo ya tiene acentos.** Las herramientas de edición de Claude Code se niegan a modificarlo, porque no es UTF-8 válido.
- **El archivo no tiene acentos.** Lo modifican, pero si el texto nuevo lleva una `ñ`, el archivo queda en UTF-8 sin ningún aviso, y VFP la muestra como `Ã±`.

Este script reemplaza un texto por otro y conserva la codificación y los fines de línea. Va en `.claude/skills/vfp/prg.mjs`:

```js
// Edita y revisa .prg sin cambiarles la codificación (Windows-1252) ni el fin de línea.
//   node prg.mjs <archivo> < cambio.json     { "viejo": "…", "nuevo": "…" }, en UTF-8
//   node prg.mjs --revisar <archivo>...      avisa cuáles quedaron en UTF-8
import fs from 'node:fs';

const salir = (mensaje) => {
  console.error(mensaje);
  process.exit(1);
};
const [primero, ...resto] = process.argv.slice(2);
if (!primero) salir('Falta el archivo.');

if (primero === '--revisar') {
  let mal = 0;
  for (const archivo of resto) {
    const bytes = fs.readFileSync(archivo);
    if (!bytes.some((b) => b > 0x7f)) continue; // Solo ASCII: es igual en las dos codificaciones.
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      console.log(`${archivo}: parece guardado en UTF-8`);
      mal++;
    } catch {
      // No es UTF-8 válido: es Windows-1252, como corresponde.
    }
  }
  process.exit(mal ? 1 : 0);
}

const { viejo, nuevo } = JSON.parse(fs.readFileSync(0, 'utf8'));
if (typeof viejo !== 'string' || typeof nuevo !== 'string') salir('El cambio tiene que tener "viejo" y "nuevo".');
const raro = [...nuevo].find((c) => c.codePointAt(0) > 0xff || (c >= '\x80' && c <= '\x9f'));
if (raro) salir(`"${raro}" no se puede usar: solo letras con acento, eñes y signos comunes.`);

// latin1 lee y escribe cada byte tal cual, así que lo que no se toca queda idéntico.
const existe = fs.existsSync(primero);
if (existe && viejo === '') salir('"viejo" está vacío, y el archivo ya existe.');
if (!existe && viejo !== '') salir(`No existe ${primero}. Para crearlo, "viejo" va vacío.`);
const texto = existe ? fs.readFileSync(primero, 'latin1') : '';
const fin = existe && !texto.includes('\r\n') ? '\n' : '\r\n';
const ajustar = (t) => t.replace(/\r?\n/g, fin);
const veces = existe ? texto.split(ajustar(viejo)).length - 1 : 1;
if (veces !== 1) salir(`"viejo" aparece ${veces} veces en ${primero}: tiene que aparecer una sola.`);
fs.writeFileSync(primero, existe ? texto.replace(ajustar(viejo), () => ajustar(nuevo)) : ajustar(nuevo), 'latin1');
console.log(`${primero}: listo`);
```

El agente lo usa así:

```bash
node .claude/skills/vfp/prg.mjs ventas/factura.prg <<'FIN'
{ "viejo": "lnTotal = 0", "nuevo": "lnTotal = 0\t&& Año en curso" }
FIN
```

El texto de `viejo` tiene que aparecer una sola vez, igual que en las herramientas de edición habituales. Para crear un archivo, `viejo` va vacío.

Para revisar si algún archivo quedó en UTF-8, por ejemplo antes de confirmar un cambio:

```bash
node .claude/skills/vfp/prg.mjs --revisar ventas/*.prg
```

## 4. Dar permiso para correr la CLI

Claude Code pide confirmación antes de cada comando. Para que pueda analizar sin preguntar, en `.claude/settings.json`:

```json
{
  "permissions": {
    "allow": ["Bash(vfp-analizar *)"]
  }
}
```

Es seguro porque la CLI no modifica los fuentes: solo escribe en la carpeta de `--cache`. El script de edición sí los modifica, así que conviene que siga preguntando.

La línea `allowed-tools` de la skill da el mismo permiso, pero solo mientras la skill está en uso.

## Un perfil más estricto para el agente

En código nuevo se le puede exigir más que al código existente. Por ejemplo, en `vfp-agente.json`:

```json
{
  "diagnostics.rules": {
    "L1": "warning",
    "L2": "warning",
    "T1": "warning",
    "T2": "warning",
    "S138": { "severity": "warning", "max": 60 }
  }
}
```

En las instrucciones, el comando pasa a ser:

```bash
vfp-analizar . --only <archivo> --format json --cache .vfp-cache --config vfp-agente.json --fail-on warning
```

La configuración que usa el equipo no cambia, porque el archivo solo vale para quien lo indica.

## Probar que funciona

Pedirle al agente un cambio chico, como «agregá en este método el cálculo del descuento». Hay que ver que:

1. analiza el archivo antes y después;
2. edita con `prg.mjs`;
3. corrige lo que introdujo, sin tocar los avisos anteriores.

Si saltea alguno, lo más efectivo es acortar las instrucciones que tenga alrededor: cuanto más largo es el archivo, menos se respeta cada regla.

## Límites

- La CLI corre las reglas generales de VFP. Las propias de un framework las aporta un plugin, y la CLI no carga plugins: hay que [usar el núcleo como biblioteca](../README.md#como-biblioteca).
- Lee `.prg`, no `.vcx` ni `.scx`.
- Todavía no hay servidor MCP: el agente usa la CLI como cualquier otro comando.
