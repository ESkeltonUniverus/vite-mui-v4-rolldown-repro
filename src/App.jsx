// MINIMAL REPRODUCTION of rolldown chunk-splitter orphan init_*() bug
// with MUI v4's `import * as colors` barrel re-export.
//
// All THREE imports below are required. Remove any one and the bug disappears.

// (1) Barrel — pulls @material-ui/core/esm/index.js which has the trigger line
//     `import * as colors from './colors'; export { colors };`
import { colors, Button } from '@material-ui/core';

// (2) Forces @material-ui/core/colors as a SEPARATE optimizeDeps entry.
//     With both (1) and (2) Vite optimizes the main barrel and the colors barrel
//     as parallel entries, making rolldown dedupe + chunk-split the color modules.
import { red } from '@material-ui/core/colors';

// (3) CJS-interop entry. `@material-ui/icons/Home` resolves to a CJS file
//     (not /esm/Home) → Vite marks it `needsInterop: true`. Mixing one CJS-interop
//     entry into the optimize graph flips rolldown into its deferred-init codegen
//     (__esmMin wrappers), which is what makes the orphan init_*() calls possible.
import HomeIcon from '@material-ui/icons/Home';

void colors; void red; void HomeIcon;

export default function App() {
  return <Button>x</Button>;
}
