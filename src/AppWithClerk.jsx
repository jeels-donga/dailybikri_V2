import { useAuth, useUser, useClerk } from '@clerk/react';
import { AppShell } from './App.jsx';

export default function AppWithClerk() {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  const { user } = useUser();
  const { signOut } = useClerk();

  const clerkSession = {
    isLoaded,
    isSignedIn: Boolean(isSignedIn),
    userId: userId || '',
    fullName: user?.fullName || user?.firstName || '',
    primaryEmail: user?.primaryEmailAddress?.emailAddress || '',
    getToken,
    signOut
  };

  return <AppShell clerkEnabled={true} clerkSession={clerkSession} />;
}
