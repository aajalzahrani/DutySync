export function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function browserStackAppUrl(): string {
  return requiredEnvironment('BROWSERSTACK_APP_URL');
}
