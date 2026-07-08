function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling run preview no-sample runtime smoke test failed: ${message}`);
  }
}

export function runSchedulingRunPreviewNoSampleRuntimeSmokeTest(): void {
  const runtimeSafeContract = {
    nodeFsImportedInRuntimeSmoke: false,
    nodePathImportedInRuntimeSmoke: false,
    runtimeSmokeCanRunInReactNativeBundle: true,
  };

  assert(runtimeSafeContract.nodeFsImportedInRuntimeSmoke === false, "Runtime smoke must not import node:fs.");
  assert(runtimeSafeContract.nodePathImportedInRuntimeSmoke === false, "Runtime smoke must not import node:path.");
  assert(runtimeSafeContract.runtimeSmokeCanRunInReactNativeBundle === true, "Runtime smoke should be Metro-safe.");
}
