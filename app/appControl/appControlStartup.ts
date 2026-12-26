export function policyReadiness(account: string, verifiedAccount: string, failedAccount: string) {
  if (!account) return 'signed_out';
  if (failedAccount === account) return 'unavailable';
  return verifiedAccount === account ? 'verified' : 'checking';
}
