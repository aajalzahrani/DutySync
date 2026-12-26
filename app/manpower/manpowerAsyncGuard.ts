export function createManpowerAsyncGuard() {
  let generation = 0;
  let active: object | null = null;
  return {
    begin(): object | null {
      if (active) return null;
      active = Object.freeze({ generation });
      return active;
    },
    isCurrent(token: object): boolean { return active === token; },
    finish(token: object): boolean {
      if (active !== token) return false;
      active = null;
      return true;
    },
    invalidate(): void { generation++; active = null; },
  };
}
