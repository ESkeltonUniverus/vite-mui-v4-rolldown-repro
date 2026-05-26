# [Bug]: optimizeDeps emits orphan `init_*()` side-effect calls without matching cross-chunk imports when `import * as ns` namespace re-export is split (MUI v4 colors barrel)

## Reproduction link or steps

Repo: https://github.com/ESkeltonUniverus/vite-mui-v4-rolldown-repro

```bash
git clone https://github.com/ESkeltonUniverus/vite-mui-v4-rolldown-repro
cd vite-mui-v4-rolldown-repro
pnpm install
pnpm dev
# open http://localhost:5174
```

The browser console shows:

> `Uncaught ReferenceError: init_indigo is not defined`
> at `@material-ui_core.js:23157`

The whole app is **3 imports** in one file ([`src/App.jsx`](https://github.com/ESkeltonUniverus/vite-mui-v4-rolldown-repro/blob/main/src/App.jsx)):

```jsx
import { colors, Button } from '@material-ui/core';
import { red } from '@material-ui/core/colors';
import HomeIcon from '@material-ui/icons/Home';

void colors; void red; void HomeIcon;
export default function App() { return <Button>x</Button>; }
```

All three imports are load-bearing — remove any one and the bug disappears. The full bisection and analysis is in [REPRO.md](https://github.com/ESkeltonUniverus/vite-mui-v4-rolldown-repro/blob/main/REPRO.md).

## What is expected?

The pre-bundled `@material-ui/core` chunk under `node_modules/.vite/deps/` should either:

(a) inline the `@material-ui/core/esm/colors/*.js` modules directly into the chunk that contains `@material-ui/core/esm/index.js`'s `import * as colors from './colors'; export { colors };` lines, **or**

(b) emit the corresponding cross-chunk `import { init_indigo, init_blue, ... } from './grey-*.js'` statement at the top of the chunk that ends up calling those `init_*()` functions.

Either is fine. The app should render without runtime errors.

## What is actually happening?

Rolldown does (b) — splits the color modules into a sibling chunk and wraps each in `__esmMin(() => { ... })` lazy initializers — but then **forgets to emit the cross-chunk import** in the chunk that consumes them.

The MUI main barrel chunk `node_modules/.vite/deps/@material-ui_core.js` contains, at line ~23157:

```js
//#region node_modules/.pnpm/@material-ui+core@4.12.4_.../esm/index.js
init_indigo(), init_blue(), init_pink(), init_red(),
init_common(), init_green(), init_orange(), init_grey();
init_utils();
init_SvgIcon();
```

…but `init_indigo`, `init_blue`, etc. **do not appear anywhere in the import statements at the top of the file** (verified by grep). They're defined in a sibling chunk `node_modules/.vite/deps/grey-*.js`:

```js
import { n as __esmMin } from "./chunk-*.js";
//#region .../@material-ui/core/esm/colors/common.js
var common;
var init_common = __esmMin((() => { common = { black: "#000", white: "#fff" }; }));
// ...same wrapping for red, pink, indigo, blue, green, orange, grey
```

Another sibling chunk (`colors-*.js`, the `@material-ui/core/colors` barrel entry's chunk) correctly imports these:

```js
import { a as green, c as init_blue, d as init_pink, /* ... */ u as init_indigo }
  from "./grey-*.js";
```

…so rolldown is aware of the `init_*` exports and successfully wires them up into one of the two consuming chunks but not the other.

The runtime error fires at module-eval time before any user code runs:

```
Uncaught ReferenceError: init_indigo is not defined
    at @material-ui_core.js:23157
```

## Conditions that trigger the bug

Bisected from a much larger real-world failure (`udp-react-enterprise-component-library` consumed by a Vite 8 app with 200+ optimizeDeps entries) down to the smallest set that still reproduces. All three of these must be present:

1. **An optimizeDeps entry whose ESM source contains `import * as ns from './foo'; export { ns };`** — here that's `@material-ui/core` whose `esm/index.js` has `import * as colors from './colors'; export { colors };` (lines 7–8 of MUI v4's barrel). This is the actual code rolldown is mis-splitting.

2. **A second optimizeDeps entry that points at the *same* `./foo` directory's barrel** — here `@material-ui/core/colors`. With both `@material-ui/core` and `@material-ui/core/colors` as parallel top-level entries, rolldown decides to dedupe the individual color modules into a shared chunk and lazy-init them. With only entry (1), the colors get inlined directly and the bug is impossible.

3. **Any one `needsInterop: true` optimizeDeps entry in the same graph** — here `@material-ui/icons/Home` (resolves to a CJS file, not the ESM `/esm/Home`). Without any CJS-interop entry, rolldown does not switch on its `__esmMin` lazy-init codegen for ESM modules, and the colors get inlined. Adding even one CJS entry flips the switch.

Conditions (1) + (2) create the cross-chunk split; (3) enables the deferred codegen that makes the split go wrong.

The `_metadata.json` of the failing build is small enough to paste:

```json
{
  "optimized": {
    "@material-ui/core":       { "file": "@material-ui_core.js",       "needsInterop": false },
    "@material-ui/core/colors":{ "file": "@material-ui_core_colors.js","needsInterop": false },
    "@material-ui/icons/Home": { "file": "@material-ui_icons_Home.js", "needsInterop": true  },
    "react":                   { "file": "react.js",                   "needsInterop": true  },
    "react-dom":               { "file": "react-dom.js",               "needsInterop": true  },
    "react-dom/client":        { "file": "react-dom_client.js",        "needsInterop": true  },
    "react/jsx-dev-runtime":   { "file": "react_jsx-dev-runtime.js",   "needsInterop": true  },
    "react/jsx-runtime":       { "file": "react_jsx-runtime.js",       "needsInterop": true  }
  }
}
```

The runtime helper chunk also gains `__esmMin` only when condition (3) is satisfied — without it, the runtime chunk only exports `__exportAll`, `__toESM`, `__commonJSMin`.

## System Info

```Shell
  System:
    OS: Linux 5.15 Ubuntu 24.04.2 LTS (WSL2)
    CPU: (16) x64 Intel(R) Core(TM) Ultra 7 265H
    Memory: 8.15 GB / 15.35 GB
    Shell: 5.2.21 - /bin/bash
  Binaries:
    Node: 24.6.0
    npm: 11.5.1
    pnpm: 10.15.1   (reproduces identically on pnpm 11.3.0)
  Browsers:
    Chrome: 138.0.7204.183
  npmPackages:
    rolldown: 1.0.2 (transitive via vite@8.0.14)
    vite: 8.0.14
    @material-ui/core: 4.12.4
    @material-ui/icons: 4.11.3
    react: 18.3.1
    react-dom: 18.3.1
```

## Any additional comments?

- **Not a pnpm issue.** Originally reported internally as "broke when we bumped pnpm 10 → 11"; verified by pinning both pnpm `10.15.1` and `11.3.0` against the same lockfile — both reproduce identically. The pnpm bump was coincidental with something else changing.
- **Not a Vite plugin issue.** Vanilla `vite@8` with just `@vitejs/plugin-react`. No `optimizeDeps.include`/`exclude`, no `resolve.alias`, no custom plugins.
- **Workaround on consumer side:** removing any one of the three trigger imports avoids the bug — e.g. importing colors only from `@material-ui/core` and never from `@material-ui/core/colors`, or avoiding CJS-resolving subpath imports like `@material-ui/icons/Foo` (use `@material-ui/icons/esm/Foo` instead). Neither is a fix on the rolldown side.
- **MUI patch as additional evidence:** applying a pnpm patch to MUI's `esm/index.js` that replaces `import * as colors from './colors'; export { colors };` with explicit per-color imports + an inline `export const colors = { common, red, ..., blueGrey };` also avoids the bug. Confirms the namespace-import-with-namespace-re-export pattern is what rolldown is mis-splitting.
