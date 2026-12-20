// Thin TypeScript wrapper over the pure helper in `./userFacingError.cjs`.
// Keeping the logic in the CJS file lets Node-side smokes exercise the
// decision table without instantiating any React Native runtime.

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pure = require('./userFacingError.cjs') as {
  pickUserFacingErrorCopy: (err: unknown, fallback: string) => string;
};

export function pickUserFacingErrorCopy(err: unknown, fallback: string): string {
  return pure.pickUserFacingErrorCopy(err, fallback);
}
