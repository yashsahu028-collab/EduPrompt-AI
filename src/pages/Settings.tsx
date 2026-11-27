import { useEffect, useState } from 'react';
import {
  Bell,
  LockKeyhole,
  LogOut,
  ShieldCheck,
  UserRound,
  ChevronRight,
  Sun,
  Moon,
  Monitor,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import {
  Button,
  Card,
  Field,
  Notice,
  PageHeader,
} from '../components/ui';

import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';

type ThemePreference = 'light' | 'dark' | 'system';

const THEME_STORAGE_KEY = 'eduprompt-theme';

function getSavedTheme(): ThemePreference {
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);

  if (saved === 'light' || saved === 'dark' || saved === 'system') {
    return saved;
  }

  return 'light';
}

function applyTheme(preference: ThemePreference) {
  const systemPrefersDark = window.matchMedia(
    '(prefers-color-scheme: dark)',
  ).matches;

  const activeTheme =
    preference === 'system'
      ? systemPrefersDark
        ? 'dark'
        : 'light'
      : preference;

  document.documentElement.dataset.theme = activeTheme;
  document.documentElement.style.colorScheme = activeTheme;
}

export default function Settings() {
  const nav = useNavigate();
  const { user } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [notifications, setNotifications] = useState(true);
  const [theme, setTheme] = useState<ThemePreference>(getSavedTheme);

  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadProfile() {
      if (!supabase || !user) return;

      setEmail(user.email ?? '');

      const { data, error: profileError } = await supabase
        .from('profiles')
        .select('full_name')
        .eq('user_id', user.id)
        .maybeSingle();

      if (profileError) {
        setError(`Could not load profile: ${profileError.message}`);
        return;
      }

      setName(
        data?.full_name ??
          user.user_metadata?.full_name ??
          '',
      );
    }

    void loadProfile();
  }, [user]);

  // Save the preference and apply it immediately.
  useEffect(() => {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    applyTheme(theme);

    if (theme !== 'system') return;

    const mediaQuery = window.matchMedia(
      '(prefers-color-scheme: dark)',
    );

    const handleSystemThemeChange = () => applyTheme('system');

    mediaQuery.addEventListener('change', handleSystemThemeChange);

    return () => {
      mediaQuery.removeEventListener('change', handleSystemThemeChange);
    };
  }, [theme]);

  async function saveProfile() {
    if (!supabase || !user) {
      setError('Please sign in to update your profile.');
      return;
    }

    if (!name.trim()) {
      setError('Please enter your display name.');
      return;
    }

    setLoading(true);
    setError('');
    setSaved('');

    const { error: updateError } = await supabase
      .from('profiles')
      .upsert(
        {
          user_id: user.id,
          full_name: name.trim(),
        },
        { onConflict: 'user_id' },
      );

    if (updateError) {
      setError(`Profile update failed: ${updateError.message}`);
    } else {
      setSaved('Your profile has been updated successfully.');
    }

    setLoading(false);
  }

  async function changePassword() {
    if (!supabase || !user) {
      setError('Please sign in first.');
      return;
    }

    if (password.length < 6) {
      setError('Password must contain at least 6 characters.');
      return;
    }

    setLoading(true);
    setError('');
    setSaved('');

    const { error: passwordError } = await supabase.auth.updateUser({
      password,
    });

    if (passwordError) {
      setError(`Password update failed: ${passwordError.message}`);
    } else {
      setSaved('Your password has been changed successfully.');
      setPassword('');
    }

    setLoading(false);
  }

  async function handleLogout() {
    if (!supabase) {
      nav('/login', { replace: true });
      return;
    }

    setLoading(true);
    setError('');

    const { error: logoutError } = await supabase.auth.signOut();

    if (logoutError) {
      setError(`Logout failed: ${logoutError.message}`);
      setLoading(false);
      return;
    }

    nav('/login', { replace: true });
  }

  function updateTheme(nextTheme: ThemePreference) {
    setTheme(nextTheme);
    setSaved('Appearance preference saved.');
    setError('');
  }

  return (
    <>
      <PageHeader
        eyebrow="MAKE IT YOURS"
        title="Settings"
        description="Manage your profile and preferences."
      />

      <div className="settings-layout">
        <Card>
          <div className="settings-section-title">
            <span className="settings-icon">
              <UserRound />
            </span>
            <div>
              <h3>Student profile</h3>
              <p>Your personal account details.</p>
            </div>
          </div>

          <div className="settings-form">
            <Field label="Display name">
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Enter your name"
              />
            </Field>

            <Field label="Email address">
              <input type="email" value={email} readOnly />
            </Field>

            <Button
              onClick={() => void saveProfile()}
              disabled={loading}
            >
              {loading ? 'Please wait...' : 'Save profile'}
            </Button>
          </div>
        </Card>

        <Card>
          <div className="settings-section-title">
            <span className="settings-icon">
              <Bell />
            </span>
            <div>
              <h3>Preferences</h3>
              <p>Choose how your workspace behaves.</p>
            </div>
          </div>

          <div className="setting-line">
            <div>
              <b>Study reminders</b>
              <small>Toggle your study reminder preference.</small>
            </div>

            <button
              className={`toggle ${notifications ? 'on' : ''}`}
              onClick={() => setNotifications((current) => !current)}
              aria-label="Toggle study reminders"
              aria-pressed={notifications}
              type="button"
            >
              <i />
            </button>
          </div>

          <div className="setting-line theme-setting-line">
            <div>
              <b>Appearance</b>
              <small>Choose how EduPrompt AI looks on your device.</small>
            </div>
          </div>

          <div className="theme-options" role="group" aria-label="Appearance">
            <button
              type="button"
              className={`theme-option ${theme === 'light' ? 'active' : ''}`}
              onClick={() => updateTheme('light')}
              aria-pressed={theme === 'light'}
            >
              <Sun size={17} />
              <span>Light</span>
            </button>

            <button
              type="button"
              className={`theme-option ${theme === 'dark' ? 'active' : ''}`}
              onClick={() => updateTheme('dark')}
              aria-pressed={theme === 'dark'}
            >
              <Moon size={17} />
              <span>Dark</span>
            </button>

            <button
              type="button"
              className={`theme-option ${theme === 'system' ? 'active' : ''}`}
              onClick={() => updateTheme('system')}
              aria-pressed={theme === 'system'}
            >
              <Monitor size={17} />
              <span>System</span>
            </button>
          </div>

          <p className="theme-description">
            {theme === 'system'
              ? 'EduPrompt AI will follow your device appearance setting.'
              : `${theme === 'dark' ? 'Dark' : 'Light'} appearance is selected.`}
          </p>
        </Card>

        <Card>
          <div className="settings-section-title">
            <span className="settings-icon">
              <ShieldCheck />
            </span>
            <div>
              <h3>Security & account</h3>
              <p>Keep your account protected.</p>
            </div>
          </div>

          <div className="settings-form">
            <Field label="New password">
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter your new password"
                autoComplete="new-password"
              />
            </Field>

            <Button
              variant="secondary"
              onClick={() => void changePassword()}
              disabled={loading || !password}
            >
              <LockKeyhole size={16} />
              Change password
            </Button>
          </div>

          <button
            className="settings-action danger-action"
            onClick={() => void handleLogout()}
            disabled={loading}
            type="button"
          >
            <LogOut />
            <span>
              <b>Log out</b>
              <small>Securely sign out of your account.</small>
            </span>
            <ChevronRight />
          </button>
        </Card>
      </div>

      {(saved || error) && (
        <div className="settings-feedback">
          {saved && <Notice>{saved}</Notice>}
          {error && <Notice>{error}</Notice>}
        </div>
      )}
    </>
  );
}
