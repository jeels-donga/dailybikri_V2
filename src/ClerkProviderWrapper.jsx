import { ClerkProvider } from '@clerk/react';

export default function ClerkProviderWrapper({ children, ...props }) {
  return <ClerkProvider {...props}>{children}</ClerkProvider>;
}
