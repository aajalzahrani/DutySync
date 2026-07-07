import * as SmokeRegistry from "../app/schedulingEngine/smokeTestRegistry";

type SmokeTest = {
  name: string;
  run: () => void | Promise<void>;
};

function isSmokeTestArray(value: unknown): value is readonly SmokeTest[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item &&
        typeof item === "object" &&
        typeof (item as SmokeTest).name === "string" &&
        typeof (item as SmokeTest).run === "function",
    )
  );
}

async function main(): Promise<void> {
  const candidates = Object.values(SmokeRegistry).filter(isSmokeTestArray);

  if (candidates.length === 0) {
    throw new Error("No exported scheduling smoke test array found.");
  }

  const tests = candidates.reduce<SmokeTest[]>((largest, current) => {
    return current.length > largest.length ? [...current] : largest;
  }, []);

  if (tests.length === 0) {
    throw new Error("Scheduling smoke test array is empty.");
  }

  const seen = new Set<string>();

  for (const test of tests) {
    if (seen.has(test.name)) {
      throw new Error(`Duplicate scheduling smoke test name at runtime: ${test.name}`);
    }

    seen.add(test.name);
    await Promise.resolve(test.run());
    console.log(`PASS scheduling smoke: ${test.name}`);
  }

  console.log(`Executed ${tests.length} scheduling smoke tests.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
