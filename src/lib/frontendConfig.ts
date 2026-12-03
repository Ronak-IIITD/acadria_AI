import { parsePublishableKey } from '@clerk/shared/keys';
import { ConvexHttpClient } from 'convex/browser';

export function validateFrontendConfig(clerkKey: unknown, deploymentUrl: unknown): string[] {
  const missing: string[] = [];
  if (typeof clerkKey !== 'string' || !parsePublishableKey(clerkKey)) {
    missing.push('VITE_CLERK_PUBLISHABLE_KEY');
  }
  try {
    if (typeof deploymentUrl !== 'string' || deploymentUrl === 'https://your-project.convex.cloud') {
      throw new Error('Missing deployment URL');
    }
    // The HTTP client validates deployment URLs without opening a connection.
    // This shares Convex's rules for hosted, local, and self-hosted deployments.
    new ConvexHttpClient(deploymentUrl);
  } catch {
    missing.push('VITE_CONVEX_URL');
  }
  return missing;
}
