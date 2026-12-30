import { useEffect, useRef, useState } from 'react'
import {
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import {
  BookOpen,
  ChevronDown,
  LogOut,
  Menu,
  X,
  Sparkles,
  LayoutDashboard,
  Settings as SettingsIcon,
  UserRound,
} from 'lucide-react'
import { Files, MessageCircle, FileText, ListChecks, NotebookPen, History, Video } from 'lucide-react'
import { Suspense } from 'react'
import { Skeleton } from './Skeleton'
import { navItems as baseNavItems } from '../data'
import { videoPreviewEnabled } from '../lib/videoLearning'
import { supabase } from '../lib/supabase'

import { useAuth } from '../pages/AuthContext'

const Icons = { LayoutDashboard, Files, MessageCircle, FileText, ListChecks, NotebookPen, History, Video, Settings: SettingsIcon }

type ProfileMenuUser = {
  name: string
  email: string
}

export function Brand({ light = false }: { light?: boolean }) {
  return (
    <div className={`brand ${light ? 'brand-light' : ''}`}>
      <div className="brand-mark" aria-hidden="true">
        <BookOpen size={22} />
        <Sparkles size={11} className="brand-spark" />
      </div>
      <div className="brand-copy">
        <div className="brand-name">EduPrompt AI</div>
        <div className="brand-tagline">Your Personal AI Study Companion</div>
      </div>
    </div>
  )
}

export function AppLayout() {
  const {videoBetaEnabled,user}=useAuth()
  const navItems = (videoPreviewEnabled || videoBetaEnabled) ? [
    ...baseNavItems.slice(0,3), { label:'Video Learning', path:'/video-learning', icon:'Video' }, ...baseNavItems.slice(3)
  ] : baseNavItems
  const [mobileOpen, setMobileOpen] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [profileUser, setProfileUser] = useState<ProfileMenuUser>({
    name: 'Student',
    email: '',
  })
  const [loggingOut, setLoggingOut] = useState(false)

  const navigate = useNavigate()
  const location = useLocation()
  const profileMenuRef = useRef<HTMLDivElement>(null)

  const title =
    navItems.find(n => n.path === location.pathname)?.label ?? 'Dashboard'

  useEffect(() => {
    let mounted = true

    async function loadProfile() {
      if (!supabase || !user || !mounted) return
      const email = user.email ?? ''

      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name')
        .eq('user_id', user.id)
        .maybeSingle()

      if (!mounted) return

      const metadataName =
        typeof user.user_metadata?.full_name === 'string'
          ? user.user_metadata.full_name
          : ''

      setProfileUser({
        name: profile?.full_name || metadataName || email.split('@')[0] || 'Student',
        email,
      })
    }

    setProfileUser({name:'Student',email:''})
    // AuthProvider already handles session changes. Skip StrictMode's cancelled mount.
    queueMicrotask(loadProfile)
    return () => { mounted = false }
  }, [user?.id, user?.email, user?.user_metadata?.full_name])

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target as Node)
      ) {
        setProfileMenuOpen(false)
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setProfileMenuOpen(false)
    }

    document.addEventListener('mousedown', handleOutsideClick)
    document.addEventListener('keydown', handleEscape)

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [])

  async function handleLogout() {
    if (loggingOut) return

    setLoggingOut(true)
    setProfileMenuOpen(false)

    if (!supabase) {
      navigate('/login', { replace: true })
      return
    }

    const { error } = await supabase.auth.signOut()

    if (error) {
      console.error('Logout failed:', error.message)
      alert('Unable to log out. Please try again.')
      setLoggingOut(false)
      return
    }

    navigate('/login', { replace: true })
  }

  function openPage(path: string) {
    setProfileMenuOpen(false)
    navigate(path)
  }

  const initials = profileUser.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('') || 'S'

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand">
          <Brand />
          <button
            className="mobile-close"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          >
            <X size={20} />
          </button>
        </div>

        <div className="sidebar-label">WORKSPACE</div>

        <nav className="sidebar-nav" aria-label="Study workspace">
          {navItems.map(item => {
            const Icon =
              Icons[item.icon as keyof typeof Icons] as React.ElementType

            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `nav-link ${isActive ? 'active' : ''}`
                }
              >
                {Icon && <Icon size={18} />}
                <span>{item.label}</span>
              </NavLink>
            )
          })}
        </nav>

        <div className="sidebar-bottom">
          <button className="nav-link logout-link" onClick={handleLogout}>
            <LogOut size={18} />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      {mobileOpen && (
        <div
          className="sidebar-overlay"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
            >
              <Menu size={21} />
            </button>
            <div className="page-heading">{title}</div>
          </div>

          <div className="topbar-right">
            <div className="profile-menu" ref={profileMenuRef}>
              <button
                type="button"
                className={`topbar-welcome ${profileMenuOpen ? 'is-open' : ''}`}
                onClick={() => setProfileMenuOpen(open => !open)}
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
              >
                <span className="topbar-avatar" aria-hidden="true">{initials}</span>
                <span title={profileUser.name}>{profileUser.name}</span>
                <ChevronDown
                  size={16}
                  className={profileMenuOpen ? 'chevron-rotated' : ''}
                />
              </button>

              {profileMenuOpen && (
                <div className="profile-dropdown" role="menu">
                  <div className="profile-dropdown-user">
                    <div className="profile-dropdown-avatar">{initials}</div>
                    <div className="profile-dropdown-identity">
                      <strong>{profileUser.name}</strong>
                      <span>{profileUser.email || 'Signed in student'}</span>
                    </div>
                  </div>

                  <div className="profile-dropdown-divider" />

                  <button
                    type="button"
                    className="profile-dropdown-item"
                    role="menuitem"
                    onClick={() => openPage('/dashboard')}
                  >
                    <LayoutDashboard size={17} />
                    <span>Dashboard</span>
                  </button>

                  <button
                    type="button"
                    className="profile-dropdown-item"
                    role="menuitem"
                    onClick={() => openPage('/settings')}
                  >
                    <UserRound size={17} />
                    <span>My profile</span>
                  </button>

                  <button
                    type="button"
                    className="profile-dropdown-item"
                    role="menuitem"
                    onClick={() => openPage('/settings')}
                  >
                    <SettingsIcon size={17} />
                    <span>Settings</span>
                  </button>

                  <div className="profile-dropdown-divider" />

                  <button
                    type="button"
                    className="profile-dropdown-item profile-dropdown-logout"
                    role="menuitem"
                    onClick={handleLogout}
                    disabled={loggingOut}
                  >
                    <LogOut size={17} />
                    <span>{loggingOut ? 'Logging out...' : 'Log out'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="page-content" key={location.pathname}>
          <Suspense fallback={<Skeleton />}><Outlet /></Suspense>
        </div>
      </main>
    </div>
  )
}
