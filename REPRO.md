# Rolldown chunk-splitter emits orphan `init_*()` calls in MUI v4 colors barrel

## Bug

When Vite 8 (which uses rolldown for `optimizeDeps`) pre-bundles
`@material-ui/core@4.12.4`'s ESM barrel, the line

```js
// node_modules/@material-ui/core/esm/index.js
import * as colors from './colors';
export { colors };
```

is rendered into the optimized chunk as a side-effect-call chain:

```js
init_indigo(), init_blue(), init_pink(), init_red(),
init_common(), init_green(), init_orange(), init_grey();
```

…but the chunk **does not import any of those `init_*` functions**. The
deferred-init wrappers are defined in a sibling chunk (`grey-*.js`), and a
*different* sibling chunk (`colors-*.js`) does correctly import them — but
the chunk containing `@material-ui/core/esm/index.js` itself is missing the
cross-chunk import wiring.

Runtime result: blank page, `Uncaught ReferenceError: init_indigo is not defined`.

## Minimal trigger (3 imports)

```jsx
// src/App.jsx
import { colors, Button } from '@material-ui/core';   // (1)
import { red } from '@material-ui/core/colors';        // (2)
import HomeIcon from '@material-ui/icons/Home';        // (3)

void colors; void red; void HomeIcon;
export default function App() { return <Button>x</Button>; }
```

**All three are load-bearing.** Removing any one of them makes the bug go
away. Each does a specific thing:

1. **`import { ... } from '@material-ui/core'`** — pulls in MUI's main ESM
   barrel (`esm/index.js`), which contains the offending
   `import * as colors from './colors'; export { colors };` lines that
   generate the orphan call chain.
2. **`import { red } from '@material-ui/core/colors'`** — makes Vite
   register `@material-ui/core/colors` as a **separate top-level
   optimizeDeps entry** alongside `@material-ui/core`. Both entries
   transitively reach the same `./colors/red.js`, `./colors/blue.js`, etc.,
   modules. Rolldown decides to dedupe them into a shared chunk and switch
   on its **deferred-init codegen** for those color modules.
3. **`import HomeIcon from '@material-ui/icons/Home'`** — this resolves to
   a **CJS file** (not `/esm/Home`), so Vite marks it `needsInterop: true`.
   Adding even one CJS-interop entry to the optimizeDeps graph is what
   actually flips rolldown into emitting `__esmMin` lazy-init wrappers for
   ESM modules. Without it, rolldown inlines colors directly and the bug is
   impossible.

`(1)` and `(2)` together create the offending split; `(3)` enables the
deferred codegen that makes the split go wrong.

## Setup

* `package.json` — 4 deps total (`@material-ui/core@4.12.4`,
  `@material-ui/icons@4.11.3`, `react@18`, `react-dom@18`) + `vite@^8`
  + `@vitejs/plugin-react`.
* `vite.config.js` — bare `react()` plugin, nothing else.
* `index.html`, `src/main.jsx`, `src/App.jsx` — minimal React 18 wiring.

No workspace, no transitive deps, no `optimizeDeps.include`, no Vite plugin
config, no rolldown-vite alias, no babel-plugin-react-compiler, no tsdown,
no pnpm peer-variant tricks. Just Vite 8 stable + pnpm install.

## Reproduce

```bash
cd mui-min-repro
pnpm install
pnpm dev
# open http://localhost:5174
# Devtools console: Uncaught ReferenceError: init_indigo is not defined
#                   at @material-ui_core.js:23157
```

## Where to look in the output

After dev server starts, inspect
`node_modules/.vite/deps/@material-ui_core.js`. The orphan call site is at
the bottom of the file, marked by the comment
`//#region .../@material-ui/core/esm/index.js`:

```
init_indigo(), init_blue(), init_pink(), init_red(),
init_common(), init_green(), init_orange(), init_grey();
```

Then `grep` the file for `init_indigo` and confirm there is no
`import { ... init_indigo ... } from ...` at the top.

The actual `init_*` functions are defined a sibling chunk
(`node_modules/.vite/deps/grey-*.js`):

```js
import { n as __esmMin } from "./chunk-*.js";
//#region .../@material-ui/core/esm/colors/common.js
var common;
var init_common = __esmMin((() => { common = { black: "#000", ... }; }));
// ...same for red, pink, indigo, blue, green, orange, grey
```

The colors barrel chunk (`colors-*.js`) imports them correctly. Only the
main MUI barrel chunk is broken.

## Versions used

* `vite@8.0.14` (Vite 8 stable, uses rolldown internally for optimizeDeps)
* `@material-ui/core@4.12.4`
* `@material-ui/icons@4.11.3`
* `pnpm@11.3.0`, Node 24.6.0, Windows 11 / WSL2 Ubuntu

## Suggested rolldown issue title

> [optimizeDeps] Orphan `init_*()` side-effect calls emitted without
> corresponding cross-chunk imports when a re-exported `import * as ns`
> namespace is split across chunks due to a parallel deep-subpath optimizeDeps
> entry, in the presence of any CJS-interop entry
