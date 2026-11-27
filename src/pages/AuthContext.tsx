import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

type AuthContextType = {
  session: Session | null;
  user: User | null;
  loading: boolean;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  // Restore the existing Supabase session and listen for auth changes.
  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;

      if (error) {
        console.error('Session error:', error.message);
      }

      setSession(data.session);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      if (!mounted) return;
      setSession(currentSession);
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Create a profile only when one does not already exist.
  // ignoreDuplicates prevents login/token refresh from overwriting a
  // display name the student previously saved in Settings.
  useEffect(() => {
    if (!supabase || !session?.user) return;

    const client = supabase;
    const currentUser = session.user;
    const userId = currentUser.id;
    const metadataName =
      typeof currentUser.user_metadata?.full_name === 'string'
        ? currentUser.user_metadata.full_name.trim()
        : '';

    async function ensureProfileExists() {
      const { error } = await client
        .from('profiles')
        .upsert(
          {
            user_id: userId,
            full_name: metadataName || null,
          },
          {
            onConflict: 'user_id',
            ignoreDuplicates: true,
          },
        );

      if (error) {
        console.error('Profile creation error:', error.message);
      }
    }

    void ensureProfileExists();
  }, [session?.user?.id]);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        loading,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return context;
}
