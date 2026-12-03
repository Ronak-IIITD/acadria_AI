type TokenGetter = (options?: { template?: string; skipCache?: boolean }) => Promise<string | null>;

export const getClerkToken = async (tokenGetter?: TokenGetter): Promise<string | null> => {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const clerk = (window as typeof window & { Clerk?: any }).Clerk;
    const getToken = tokenGetter ?? (clerk?.session ? clerk.session.getToken.bind(clerk.session) : undefined);
    if (!getToken) return null;

    // Some Clerk projects do not have a Convex JWT template. Its lookup can
    // reject rather than return null; the backend also accepts session tokens.
    try {
      const token = await getToken({ template: 'convex' });
      if (token) return token;
    } catch {
      // Fall through to the normal session token.
    }
    return await getToken({ skipCache: true });
  } catch (error) {
    console.error('Failed to get Clerk token:', error);
    return null;
  }
};
