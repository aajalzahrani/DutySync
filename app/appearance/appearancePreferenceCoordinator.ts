import { normalizePremiumAppearance, type PremiumAppearanceMode } from './premiumAppearancePolicy';

export function createAppearancePreferenceCoordinator({ read, write, publish }: {
  read: () => Promise<unknown>;
  write: (mode: PremiumAppearanceMode) => Promise<void>;
  publish: (mode: PremiumAppearanceMode) => void;
}) {
  let active = false;
  let revision = 0;
  let tail: Promise<void> = Promise.resolve();
  return {
    async activate() {
      active = true;
      const request = ++revision;
      await tail.catch(() => undefined);
      const saved = await read();
      if (active && request === revision) publish(normalizePremiumAppearance(saved));
    },
    deactivate() { active = false; revision++; },
    setMode(value: PremiumAppearanceMode): Promise<void> {
      const mode = normalizePremiumAppearance(value);
      const request = ++revision;
      const next = tail.catch(() => undefined).then(() => write(mode));
      tail = next;
      return next.then(() => { if (active && request === revision) publish(mode); });
    },
  };
}
