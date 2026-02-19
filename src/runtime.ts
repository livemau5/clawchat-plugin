// ============================================================================
// CLAWCHAT MOBILE PLUGIN — RUNTIME
//
// Holds reference to the OpenClaw plugin runtime, set during register().
// ============================================================================

let _runtime: any = null;

export function setPluginRuntime(runtime: any): void {
  _runtime = runtime;
}

export function getPluginRuntime(): any {
  if (!_runtime) {
    throw new Error("[clawchat-mobile] Plugin runtime not initialized");
  }
  return _runtime;
}
