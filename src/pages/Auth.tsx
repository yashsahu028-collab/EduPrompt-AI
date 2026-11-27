
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  UserRound,
} from 'lucide-react';

import { Brand } from '../components/Layout';
import { Button, Notice } from '../components/ui';
import {
  supabase,
  isSupabaseConfigured,
} from '../lib/supabase';

export default function Auth({
  mode,
}: {
  mode: 'login' | 'signup';
}) {
  const signup = mode === 'signup';

  const [show, setShow] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const nav = useNavigate();

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage('');

    if (!isSupabaseConfigured || !supabase) {
      setMessage(
        'Supabase is not configured. Please check your .env file and restart Vite.'
      );
      return;
    }

    setIsSubmitting(true);

    try {
      if (signup) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: name.trim(),
            },
          },
        });

        if (error) throw error;

        if (data.session) {
          nav('/dashboard');
        } else {
          setMessage(
            'Your account has been created! Please check your email to confirm your account before logging in.'
          );
        }
      } else {
        const { error } =
          await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
          });

        if (error) throw error;

        nav('/dashboard');
      }
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Something went wrong. Please try again.';

      setMessage(errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-side">
        <Link to="/" className="auth-back">
          <ArrowLeft size={16} />
          Back to home
        </Link>

        <div className="auth-promo">
          <div className="auth-glow">
            <div className="auth-book">
              <Brand light />
            </div>
            <div className="auth-orbit orbit-a" />
            <div className="auth-orbit orbit-b" />
          </div>

          <h2>
            Make learning
            <br />
            <span>feel limitless.</span>
          </h2>

          <p>
            Your ideas, your materials, and a little help from AI.
            Start building a study routine that works for you.
          </p>

          <div className="auth-quote">
            “Small steps every day add up to big understanding.”
          </div>
        </div>

        <div className="auth-side-foot">
          EDUPROMPT AI · LEARN WITH PURPOSE
        </div>
      </div>

      <main className="auth-main">
        <div className="auth-card">
          <Link to="/" className="auth-mobile-brand">
            <Brand />
          </Link>

          <div className="eyebrow">
            {signup ? 'GET STARTED' : 'WELCOME BACK'}
          </div>

          <h1>
            {signup ? 'Create your account' : 'Welcome back'}
          </h1>

          <p className="auth-sub">
            {signup
              ? 'Set up your personal AI-powered study space.'
              : 'Sign in to continue your learning journey.'}
          </p>

          {message && <Notice>{message}</Notice>}

          <form onSubmit={submit} className="auth-form">
            {signup && (
              <label className="field">
                <span>Full name</span>
                <div className="input-wrap">
                  <UserRound />
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                  />
                </div>
              </label>
            )}

            <label className="field">
              <span>Email address</span>
              <div className="input-wrap">
                <Mail />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
            </label>

            <label className="field">
              <span>Password</span>
              <div className="input-wrap">
                <LockKeyhole />
                <input
                  required
                  minLength={6}
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                />

                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShow(!show)}
                >
                  {show ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </label>

            {!signup && (
              <div className="auth-options">
                <label className="check-label">
                  <input type="checkbox" />
                  Remember me
                </label>

                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    setMessage(
                      'Password reset will be available after configuring the password recovery flow.'
                    )
                  }
                >
                  Forgot password?
                </button>
              </div>
            )}

            <Button
              type="submit"
              className="auth-submit"
              disabled={isSubmitting}
            >
              {isSubmitting
                ? 'Please wait...'
                : signup
                  ? 'Create account'
                  : 'Sign in'}
              <span>→</span>
            </Button>
          </form>

          <div className="auth-switch">
            {signup
              ? 'Already have an account?'
              : 'New to EduPrompt AI?'}

            {' '}

            <Link to={signup ? '/login' : '/signup'}>
              {signup ? 'Log in' : 'Create an account'}
            </Link>
          </div>

          <div className="auth-legal">
            By continuing, you agree to use EduPrompt AI responsibly
            and keep your account secure.
          </div>
        </div>
      </main>
    </div>
  );
}
