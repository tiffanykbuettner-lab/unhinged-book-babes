import { useEffect, useState } from 'react'
import { Outlet, NavLink, useLocation } from 'react-router-dom'
import {
  BookOpen,
  UsersRound,
  Heart,
  PackageCheck,
  Sparkles,
  BookMarked,
  WandSparkles,
  Download,
  LibraryBig,
  Ellipsis,
  X,
} from 'lucide-react'
import { T } from '../lib/theme'
import StartBook from './StartBook'

// "primary" pages sit in the phone's bottom bar; the rest live under "More".
// On a computer every page shows in the sidebar.
const navItems = [
  { to: '/', label: 'My Library', short: 'Library', Icon: BookOpen, primary: true },
  { to: '/tbr', label: 'My TBR', short: 'TBR', Icon: BookMarked, primary: true },
  { to: '/sommelier', label: 'Book Sommelier', short: 'Sommelier', Icon: WandSparkles, primary: true },
  { to: '/tracker', label: 'Reading Tracker', short: 'Tracker', Icon: LibraryBig, primary: true },
  { to: '/pending', label: 'On the Way', short: 'On the Way', Icon: PackageCheck },
  { to: '/wishlist', label: 'Wishlist', short: 'Wishlist', Icon: Heart },
  { to: '/friends', label: 'Book Besties', short: 'Besties', Icon: UsersRound },
  { to: '/goodreads-import', label: 'Goodreads Import', short: 'Goodreads', Icon: Download },
  { to: '/profile', label: 'My Profile', short: 'Profile', Icon: Sparkles },
]

const linkClass = extra => ({ isActive }) => `app-nav-link${extra}${isActive ? ' active' : ''}`

export default function Layout() {
  const [moreOpen, setMoreOpen] = useState(false)
  const [starting, setStarting] = useState(false)
  const { pathname } = useLocation()
  const moreItems = navItems.filter(item => !item.primary)
  const onMorePage = moreItems.some(item => pathname === item.to || pathname.startsWith(`${item.to}/`))

  useEffect(() => {
    if (!moreOpen) return undefined
    const onKey = event => { if (event.key === 'Escape') setMoreOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [moreOpen])

  return (
    <div className="app-shell" style={{ background: T.bg, color: T.white }}>
      <aside className="app-sidebar">
        <a className="app-brand" href="/" aria-label="The Book Cellar home">
          <span className="app-brand-mark" aria-hidden="true">B</span>
          <span>
            <span className="app-brand-name">The Book Cellar</span>
            <span className="app-brand-tagline">A private literary hideaway</span>
          </span>
        </a>

        <div className="app-nav-label">Your little corner</div>
        <nav className="app-nav" aria-label="Main navigation">
          {navItems.map(({ to, label, short, Icon, primary }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={() => setMoreOpen(false)}
              className={linkClass(primary ? '' : ' app-nav-secondary')}
            >
              <span className="app-nav-icon" aria-hidden="true">
                <Icon size={16} strokeWidth={1.8} />
              </span>
              <span className="app-nav-text-full">{label}</span>
              <span className="app-nav-text-short" aria-hidden="true">{short}</span>
            </NavLink>
          ))}

          {/* Phone only: opens the rest of the pages */}
          <button
            type="button"
            className={`app-nav-link app-nav-more${moreOpen || onMorePage ? ' active' : ''}`}
            aria-expanded={moreOpen}
            aria-controls="app-more-sheet"
            onClick={() => setMoreOpen(open => !open)}
          >
            <span className="app-nav-icon" aria-hidden="true">
              {moreOpen ? <X size={16} strokeWidth={1.8} /> : <Ellipsis size={16} strokeWidth={1.8} />}
            </span>
            <span className="app-nav-text-short">{moreOpen ? 'Close' : 'More'}</span>
          </button>
        </nav>

        <div className="app-sidebar-footer">
          "Just one more chapter..."
          <span>And then one more book</span>
        </div>
      </aside>

      {moreOpen && (
        <>
          <div className="app-more-backdrop" onClick={() => setMoreOpen(false)} aria-hidden="true" />
          <nav id="app-more-sheet" className="app-more-sheet" aria-label="More pages">
            <button type="button" onClick={() => { setMoreOpen(false); setStarting(true) }} className="app-nav-link app-more-link"
              style={{ background: 'none', border: 'none', width: '100%', textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }}>
              <span className="app-nav-icon" aria-hidden="true"><BookOpen size={18} strokeWidth={1.8} /></span>
              <span>Start a book</span>
            </button>
            {moreItems.map(({ to, label, Icon }) => (
              <NavLink key={to} to={to} onClick={() => setMoreOpen(false)} className={linkClass(' app-more-link')}>
                <span className="app-nav-icon" aria-hidden="true"><Icon size={18} strokeWidth={1.8} /></span>
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </>
      )}

      {starting && (
        <StartBook onClose={() => setStarting(false)}
          onStarted={() => window.dispatchEvent(new Event('bookcellar:reading-changed'))} />
      )}

      <main className="app-main">
        <div className="app-mobile-brand">
          <span className="app-brand-mark" aria-hidden="true">B</span>
          <span>The Book Cellar</span>
        </div>
        <Outlet />
      </main>
    </div>
  )
}
