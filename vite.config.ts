/// <reference types="vitest" />
import { validateBuildConfig } from './src/lib/frontendConfig';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { parsePublishableKey } from '@clerk/shared/keys';

export default defineConfig(({ mode, command }) => {
    const env = loadEnv(mode, process.cwd(), '');
    if (command === 'build') {
      const invalid = validateBuildConfig(env, mode === 'staging');
      if (invalid.length) throw new Error(`Invalid release configuration for ${invalid.join(', ')}. See docs/PRODUCTION.md.`);
    }
    const isDev = mode === 'development';
    const clerkDomain = parsePublishableKey(env.VITE_CLERK_PUBLISHABLE_KEY)?.frontendApi;
    const clerkOrigin = clerkDomain ? `https://${clerkDomain}` : '';
    const clerkProtectOrigin = 'https://*.protect.clerk.com';

    // In development, we need 'unsafe-eval' for React DevTools, Vite HMR, and some libraries
    // In production, this should be removed for better security
    const scriptSrc = isDev
      ? "'self' 'unsafe-eval' 'unsafe-inline'"
      : "'self' 'unsafe-inline'";

    return {
      server: {
        port: 3174,
        strictPort: true,
        host: '0.0.0.0',
        headers: {
          // Keep popup-compatible policy for auth providers
          'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
          // Allow external scripts and CDNs
          'Content-Security-Policy': `script-src ${scriptSrc} ${clerkOrigin} ${clerkProtectOrigin} https://challenges.cloudflare.com https://apis.google.com https://www.gstatic.com https://*.googleapis.com https://cdn.jsdelivr.net https://aistudiocdn.com; frame-src 'self' ${clerkOrigin} ${clerkProtectOrigin} https://challenges.cloudflare.com https://*.firebaseapp.com https://accounts.google.com; worker-src 'self' blob:; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net; img-src 'self' data: https:;`
        },
        // Exclude venv and other directories from file watching to prevent ENOSPC errors
        watch: {
          ignored: ['**/venv/**', '**/.venv/**', '**/node_modules/**', '**/.git/**', '**/dist/**']
        }
      },
      plugins: [react()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, './src'),
        }
      },
      build: {
        // Production build optimizations
        target: 'esnext',
        minify: 'esbuild',
        sourcemap: false,
        // Chunk splitting for better caching
        rollupOptions: {
          input: ['index.html', 'onedrive-redirect.html'],
          output: {
            manualChunks: {
              // Vendor chunks
              'vendor-react': ['react', 'react-dom'],
              'vendor-pdf': ['pdfjs-dist'],
              'vendor-katex': ['katex'],
              'vendor-highlight': ['highlight.js'],
            }
          }
        },
        // Increase chunk size warning limit (PDF worker is large)
        chunkSizeWarningLimit: 1200,
      },
    // Prebundle the shared startup imports together, including the auth providers.
    optimizeDeps: {
      include: [
        'react', 'react-dom', 'react-dom/client', 'lucide-react',
        '@clerk/react', '@clerk/shared/keys',
        'convex/browser', 'convex/react', 'convex/react-clerk',
      ],
    },
    // Vitest configuration
    test: {
      globals: true,
      environment: 'happy-dom',
      setupFiles: './src/test/setup.ts',
      include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
      coverage: {
        reporter: ['text', 'json', 'html'],
      },
    },
  };
});
