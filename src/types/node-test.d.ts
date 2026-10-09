// =============================================================================
// MIDAS — node:test type augmentation
// @types/node@20.19.43 (installed) only types the deprecated
// MockModuleOptions.namedExports field. The Node runtime in this repo
// (v26) implements the non-deprecated `exports` option instead — using it
// is a type error (TS2353) purely because the shipped types lag the
// runtime, not because the code is wrong. Augment rather than fall back to
// the deprecated field.
// =============================================================================

declare module 'node:test' {
  interface MockModuleOptions {
    exports?: Record<string, unknown>;
  }
}
