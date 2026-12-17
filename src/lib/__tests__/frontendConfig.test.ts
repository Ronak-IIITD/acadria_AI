import { describe, expect, it } from 'vitest';
import { validateBuildConfig, validateFrontendConfig } from '../frontendConfig';

const paddedKey = 'pk_live_Y2xlcmsuYWNhZGlyYS5haSQ=';

describe('frontend startup configuration', () => {
  it.each([
    'https://small-mouse-123.convex.cloud',
    'http://127.0.0.1:3210',
    'http://localhost:3210',
    'https://convex.example.com',
  ])('accepts a padded Clerk key and deployment %s', url => {
    expect(validateFrontendConfig(paddedKey, url)).toEqual([]);
  });

  it.each([undefined, '', 'not-a-key', 'pk_test_xxx'])('rejects malformed Clerk key %s', key => {
    expect(validateFrontendConfig(key, 'http://127.0.0.1:3210')).toEqual(['VITE_CLERK_PUBLISHABLE_KEY']);
  });

  it.each([undefined, '', 'https://your-project.convex.cloud', 'not-a-url', 'ftp://example.com', 'https://small-mouse-123.convex.site'])('rejects invalid deployment %s', url => {
    expect(validateFrontendConfig(paddedKey, url)).toEqual(['VITE_CONVEX_URL']);
  });
});

it('requires remote release services and rejects browser secrets', () => {
  const release = {VITE_CLERK_PUBLISHABLE_KEY: paddedKey, VITE_CONVEX_URL: 'https://ci.example.org', VITE_BACKEND_URL: 'https://api.example.org'};
  expect(validateBuildConfig({})).toHaveLength(3);
  expect(validateBuildConfig(release)).toEqual([]);
  expect(validateBuildConfig({...release, VITE_API_KEY: 'synthetic'})).toEqual(['VITE_API_KEY']);
  expect(validateBuildConfig({...release, VITE_BACKEND_URL: 'http://localhost:8000'})).toEqual(['VITE_BACKEND_URL']);
});
