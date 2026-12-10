import type { ClerkProviderProps } from '@clerk/react';

export const clerkAppearance = {
  variables: {
    fontFamily: 'var(--font-sans)',
    fontFamilyButtons: 'var(--font-sans)',
    fontFamilyMono: 'var(--font-mono)',
    fontSize: '1rem',
    borderRadius: '0.625rem',
    colorPrimary: 'var(--color-action)',
    colorPrimaryForeground: 'var(--color-on-action)',
    colorBackground: 'var(--color-bg-elevated)',
    colorForeground: 'var(--color-text-primary)',
    colorMuted: 'var(--color-bg-secondary)',
    colorMutedForeground: 'var(--color-text-secondary)',
    colorNeutral: 'var(--color-text-primary)',
    colorInput: 'var(--color-bg-primary)',
    colorInputForeground: 'var(--color-text-primary)',
    colorBorder: 'var(--color-border-medium)',
    colorRing: 'var(--color-focus)',
    colorDanger: 'var(--color-error)',
    colorSuccess: 'var(--color-success)',
    colorWarning: 'var(--color-warning)',
    colorModalBackdrop: 'var(--color-bg-primary)',
  },
  elements: {
    card: { boxShadow: 'none', border: '1px solid var(--color-border-light)' },
    headerTitle: { fontFamily: 'var(--font-heading)', fontWeight: 600 },
    formButtonPrimary: {
      background: 'var(--color-action)',
      color: 'var(--color-on-action)',
      boxShadow: 'none',
      '&:hover': { background: 'var(--color-action-hover)' },
      '&:focus-visible': { outline: '2px solid var(--color-focus)', outlineOffset: '3px' },
    },
    footer: { background: 'var(--color-bg-secondary)', backgroundImage: 'none' },
  },
} satisfies NonNullable<ClerkProviderProps['appearance']>;
