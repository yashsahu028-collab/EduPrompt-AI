import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { Skeleton } from './components/Skeleton';
import { AppLayout } from './components/Layout';
import { DocumentProvider } from './pages/Documents';

const Landing = lazy(() => import('./pages/Landing'));
const Auth = lazy(() => import('./pages/Auth'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
import Documents from './pages/Documents';
const Chat = lazy(() => import('./pages/Chat'));
const LegacyChat = lazy(() => import('./pages/LegacyChat'));
import { ragPreviewEnabled } from './lib/ai';
import { videoPreviewEnabled } from './lib/videoLearning';

const Summarizer = lazy(() => import('./pages/Tools').then(m => ({default:m.Summarizer})));
const QuizGenerator = lazy(() => import('./pages/Tools').then(m => ({default:m.QuizGenerator})));
const StudyNotes = lazy(() => import('./pages/Tools').then(m => ({default:m.StudyNotes})));

const Quiz = lazy(() => import('./pages/Quiz'));
const History = lazy(() => import('./pages/History'));
const Settings = lazy(() => import('./pages/Settings'));

import { AuthProvider, useAuth } from './pages/AuthContext';
import {
  ProtectedRoute,
  PublicOnlyRoute,
} from './pages/RouteGuards';

const VideoLearning = lazy(() => import('./pages/VideoLearning'));

// Applies the saved appearance as soon as the app starts.
// The Settings page uses the same "eduprompt-theme" localStorage key.
function ThemeInitializer() {
  useEffect(() => {
    const preference = localStorage.getItem('eduprompt-theme') || 'light';
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const isDark =
        preference === 'dark' ||
        (preference === 'system' && mediaQuery.matches);

      document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
      document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    };

    applyTheme();

    if (preference === 'system') {
      mediaQuery.addEventListener('change', applyTheme);

      return () => {
        mediaQuery.removeEventListener('change', applyTheme);
      };
    }
  }, []);

  return null;
}

function VideoEntry() {
  const {videoBetaEnabled,videoBetaLoading}=useAuth();
  if(videoBetaLoading)return <p>Checking Video Learning access…</p>;
  if(!videoPreviewEnabled&&!videoBetaEnabled)return <Navigate to="/dashboard" replace/>;
  return <Suspense fallback={<Skeleton label="Loading video learning" />}><VideoLearning /></Suspense>;
}

export default function App() {
  return (
    <AuthProvider>
      <DocumentProvider>
        <ThemeInitializer />

        <Suspense fallback={<Skeleton />}><Routes>
          {/* Public home page */}
          <Route path="/" element={<Landing />} />

          {/* Login and signup */}
          <Route element={<PublicOnlyRoute />}>
            <Route
              path="/login"
              element={<Auth mode="login" />}
            />
            <Route
              path="/signup"
              element={<Auth mode="signup" />}
            />
          </Route>

          {/* Protected workspace */}
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/documents" element={<Documents />} />
              <Route path="/chat" element={ragPreviewEnabled?<Chat />:<LegacyChat />} />
              <Route path="/video-learning" element={<VideoEntry />} />
              <Route path="/summarizer" element={<Summarizer />} />
              <Route path="/quiz-generator" element={<QuizGenerator />} />
              <Route path="/quiz" element={<Quiz />} />
              <Route path="/study-notes" element={<StudyNotes />} />
              <Route path="/history" element={<History />} />
              <Route path="/settings" element={<Settings />} />
            </Route>
          </Route>

          {/* Unknown routes */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes></Suspense>
      </DocumentProvider>
    </AuthProvider>
  );
}
