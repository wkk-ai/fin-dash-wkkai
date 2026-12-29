/**
 * Today's dollar while the part of the screen being drawn is in dollars (0 otherwise).
 * Chart axes are built by a plain function (niceTicks), which cannot read React state, so the shared money
 * hook leaves the rate here each time a component starts drawing. See lib/currency-context.tsx.
 */
export const axis = { dollar: 0 };
