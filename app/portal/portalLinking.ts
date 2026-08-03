export const portalLinking = {
  prefixes: [] as string[],
  config: {
    screens: {
      Login: 'login',
      PolicyScreen: 'policy',
      OperationsPortal: {
        path: 'portal/:module?',
        parse: { module: (value: string) => value || 'dashboard' },
      },
      PortalNotFound: '*',
    },
  },
};
