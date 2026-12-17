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

export function validateBuildConfig(env: Record<string, string>, staging = false): string[] {
  const { VITE_CLERK_PUBLISHABLE_KEY: key, VITE_CONVEX_URL: convex, VITE_BACKEND_URL: backend } = env;
  const invalid = new Set(validateFrontendConfig(key, convex));
  if (!staging && !key?.startsWith('pk_live_')) invalid.add('VITE_CLERK_PUBLISHABLE_KEY');
  for (const [name, value] of Object.entries({ VITE_CONVEX_URL: convex, VITE_BACKEND_URL: backend })) {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.origin !== value ||
          ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(url.hostname)) invalid.add(name);
    } catch {
      invalid.add(name);
    }
  }
  for (const name of Object.keys(env)) {
    if (env[name] && /^VITE_.*(API_KEY|SECRET|PRIVATE_KEY)$/.test(name)) invalid.add(name);
  }
  return [...invalid];
}
