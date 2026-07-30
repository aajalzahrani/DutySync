export async function resolveStaffDirectoryRows<T>({
  isDemoMode,
  input,
  maxResults,
  searchDemo,
  searchProduction,
}: {
  isDemoMode: boolean;
  input: string;
  maxResults: number;
  searchDemo: (input: string, maxResults: number) => T[] | Promise<T[]>;
  searchProduction: (input: string, maxResults: number) => Promise<T[]>;
}) {
  if (isDemoMode) return searchDemo(input, maxResults);
  return searchProduction(input, maxResults);
}
