/**
 * Price in reais of the currency the part of the screen being drawn is shown in (0 = reais).
 * Chart axes are built by a plain function (niceTicks), which cannot read React state, so the shared money
 * hook leaves the rate here each time a component starts drawing. See lib/currency-context.tsx.
 */
export const axis = { rate: 0 };
