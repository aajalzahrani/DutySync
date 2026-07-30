import { isDemoUser } from '../demoData';

export function shouldPersistProductionSession(user: unknown): boolean {
  return !!user && !isDemoUser(user);
}

export function shouldClearProductionSession(previousUser: unknown): boolean {
  return !isDemoUser(previousUser);
}

export function isLegacyDemoSessionCache(user: unknown): boolean {
  return isDemoUser(user);
}
