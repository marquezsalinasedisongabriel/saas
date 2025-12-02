/**
 * scripts/fix-routes.js  (CommonJS)
 * Arregla patrones incompatibles con path-to-regexp v6:
 *  - :param/*            -> :param/:rest*
 *  - /* (al final)       -> /:rest*
 *  - router.use('*',...) -> router.use('/:rest*', ...)
 *  - '/status?'          -> '(?:/status)?'
 *  - '/algo?'            -> '(?:/algo)?' (cuando hay / antes)
 * Además, lista sospechosos como '::' o '/:' sin nombre de parámetro.
 */
const fs = require('fs')
const path = require('path')

const root = path.resolve(process.cwd(), 'src')
const exts = new Set(['.js', '.mjs', '.cjs'])

const files = []
function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name)
    const st = fs.statSync(p)
    if (st.isDirectory()) {
      walk(p)
    } else if (exts.has(path.extname(name))) {
      files.push(p)
    }
  }
}

function replaceAll(text, reps) {
  let out = text
  for (const [re, repl] of reps) out = out.replace(re, repl)
  return out
}

walk(root)

let changed = 0
const flagged = new Set()

for (const f of files) {
  const src = fs.readFileSync(f, 'utf8')

  const reps = [
    // 1) :param/*  -> :param/:rest*
    [/(["'`][^"'`]*:[A-Za-z0-9_]+)\s*\/\s*\*([^"'`]*["'`])/g, '$1/:rest*$2'],

    // 2) /* al final de string de ruta -> /:rest*
    [/(['"`][^"'`]*?)\/\*(['"`])/g, '$1/:rest*$2'],

    // 3) router.use('*', ...) -> router.use('/:rest*', ...)
    [/router\.(use|get|post|put|patch|delete|all)\(\s*(['"`])\*\2\s*,/g, "router.$1('/:rest*',"],

    // 4) '/status?' -> '(?:/status)?'
    [/(['"`][^"'`]*)(\/status)\?(['"`])/g, '$1(?:/status)?$3'],

    // 5) '/algo?' (segmento opcional genérico) -> '(?:/algo)?'
    // Solo cuando hay una barra antes (previene falsos positivos).
    [/(['"`][^"'`]*\/[^"'`\/\?]+)\?(['"`])/g, '$1(?:)?$2'],
  ]

  const out = replaceAll(src, reps)

  if (out !== src) {
    fs.writeFileSync(f, out, 'utf8')
    changed++
    console.log('[FIXED]', path.relative(process.cwd(), f))
  }

  // Flags para revisión manual: '::' o '/:' seguido de separador (nombre faltante)
  if (/::|\/:\s*[/,)]/.test(out)) {
    flagged.add(f)
  }
}

console.log(`\nArchivos modificados: ${changed}`)
if (flagged.size) {
  console.log('\nRevisar manualmente posibles params mal formados en:')
  for (const f of flagged) console.log(' -', path.relative(process.cwd(), f))
}
