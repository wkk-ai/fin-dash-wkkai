// Lets the tests load library files that import each other without the ".ts" ending (as the app does).
// Run: node --experimental-strip-types --import ./tests/resolve.mjs tests/insights.test.ts
import { registerHooks } from "node:module";
registerHooks({
    resolve(specifier, context, next) {
        if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return next(specifier + ".ts", context);
        return next(specifier, context);
    },
});
