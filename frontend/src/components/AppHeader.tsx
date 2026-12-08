'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { User } from '@/types';
import ChangelogSidebar from './ChangelogSidebar';
import DictionarySidebar from './DictionarySidebar';
import InitiativesSidebar from './InitiativesSidebar';
import PersonasPanel from './PersonasPanel';
import NotificationBell from './NotificationBell';
import ProfileModal from './ProfileModal';
import Avatar from './Avatar';
import api from '@/lib/api';
import { avatarColor } from '@/lib/avatar';
import { DotFeature, markSeen, useBoardBadges } from '@/lib/boardBadges';
import { CountBadge, DotBadge, badgeDescription } from './Badge';

type Section = 'boards' | 'admin';

/** The panels that open beside the page rather than replacing it. */
type Panel = 'dictionary' | 'personas' | 'initiatives' | 'changelog';

/**
 * The panel toggles, as data.
 *
 * Rendered twice — as a row of icons on a wide screen, as labelled rows inside
 * the mobile menu — and they were four near-identical buttons before, so the
 * two renderings could disagree about which panels exist. The accessible name
 * is the only name an icon button has, which is why it is spelled out here
 * rather than left to the hidden label.
 */
const PANELS: { key: Panel; label: string; icon: ReactNode }[] = [
  {
    key: 'personas',
    label: 'Personas',
    icon: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      </>
    ),
  },
  {
    key: 'initiatives',
    label: 'Initiatives',
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="4.5" />
        <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
      </>
    ),
  },
  {
    key: 'dictionary',
    label: 'Riverly Dictionary',
    icon: (
      <>
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </>
    ),
  },
  {
    key: 'changelog',
    label: 'Changelog',
    icon: (
      <>
        <path d="M12 8v4l3 2" />
        <path d="M3.05 11a9 9 0 1 1 .5 4" />
        <polyline points="3 20 3 15 8 15" />
      </>
    ),
  },
];

/** One 15px line-art glyph, the shape every header control shares. */
function PanelIcon({ children }: { children: ReactNode }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      {children}
    </svg>
  );
}

interface Props {
  user: User | null;
  /** Marks the current page in the nav. */
  current?: Section;
  /** Page context after the brand, e.g. a board name. Truncates when tight. */
  breadcrumb?: ReactNode;
  /** Page-specific controls, placed before the global actions. */
  actions?: ReactNode;
  /**
   * The board the page is showing, if it is showing one.
   *
   * The panels live in the header but their contents belong to a board, so the
   * header is the only thing that knows which board to scope them to. Left
   * undefined — on the dashboard, the admin screens — the panels show every
   * board the user can see and ask which board a new entry is for.
   */
  boardId?: string;
  /**
   * Page controls to fold into the mobile menu as labelled rows.
   *
   * A phone header holds about four controls. Anything a page wants beyond that
   * has to go somewhere, and an icon pushed off the right edge is worse than one
   * behind a menu — so a page passes the overflow here and hides it from
   * `actions` below `sm`, rather than every page inventing its own answer.
   */
  menuExtras?: ReactNode;
}

// The header every page shares. Each page used to build its own: the changelog
// page showed "Boards" where the dashboard showed "Changelog", the admin page had
// neither and put Logout in the nav, and the board page had an unlabelled
// document icon. Opening the changelog meant losing your place and landing on a
// top bar that had rearranged itself.
export default function AppHeader({ user, current, breadcrumb, actions, boardId, menuExtras }: Props) {
  const router = useRouter();
  const [showProfile, setShowProfile] = useState(false);
  // Below `sm` the nav and the panel toggles collapse behind one button. Eight
  // controls plus whatever the page adds does not fit across a phone, and with
  // `flex-shrink-0` holding their width they did not wrap or compress — they
  // simply ran off the edge, taking Admin and the account menu with them.
  const [showMenu, setShowMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  // The personas, the initiatives, the dictionary and the changelog all live in
  // the header rather than on a page, so each is reachable from the workspace
  // and from inside every board alike. One slot, because they would otherwise
  // render on top of each other.
  //
  // What they show depends on `boardId`: that board's entries inside a board,
  // everything you can see outside one.
  //
  // They are panels for the same reason: each answers a question you ask *while*
  // looking at the work. "Who is this for", "what goal does this serve", "what
  // does that word mean", "did that already ship" — reading any of them used to
  // cost you the board or the sprint you had open.
  const [panel, setPanel] = useState<Panel | null>(null);
  const togglePanel = (next: Panel) => setPanel((open) => (open === next ? null : next));

  // Badges on the panels, inside a board only: outside one the panels span
  // every board, and a badge would not say which board needs you.
  const badges = useBoardBadges(boardId);
  const badgeFor = (key: Panel) => {
    if (!badges) return { count: 0, dot: false };
    if (key === 'initiatives') return { count: badges.initiativesAwaitingMe, dot: badges.dots.initiatives };
    if (key === 'personas' || key === 'dictionary') return { count: 0, dot: badges.dots[key] };
    return { count: 0, dot: false };
  };
  const panelLabel = (p: { key: Panel; label: string }) => {
    const { count, dot } = badgeFor(p.key);
    return p.label + badgeDescription(count, dot, 'waiting for your approval');
  };
  const panelBadge = (key: Panel) => {
    const { count, dot } = badgeFor(key);
    if (count > 0) return <CountBadge count={count} className="ml-auto" />;
    if (dot) return <DotBadge className="ml-auto" />;
    return null;
  };

  // Opening a panel is looking at it: its dot goes. The count on Initiatives
  // stays, because that is work still owed.
  useEffect(() => {
    if (!boardId || !panel || panel === 'changelog') return;
    markSeen(boardId, panel as DotFeature);
  }, [boardId, panel]);

  // A notification about an initiative opens it. Arriving on a page with
  // `?initiative=` covers a fresh load and an emailed link; the window event
  // covers the bell, which may navigate within a page that is already mounted.
  const [focusInitiative, setFocusInitiative] = useState<string | undefined>(undefined);
  useEffect(() => {
    const open = (id: string) => {
      setFocusInitiative(id);
      setPanel('initiatives');
    };
    const fromUrl = new URLSearchParams(window.location.search).get('initiative');
    if (fromUrl) open(fromUrl);
    const onEvent = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id) open(id);
    };
    window.addEventListener('open-initiative', onEvent);
    return () => window.removeEventListener('open-initiative', onEvent);
  }, []);

  useEffect(() => {
    if (!showMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setShowMenu(false);
    };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowMenu(false); };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showMenu]);

  // Opening a panel from the menu closes the menu: the panel it opens covers
  // the same corner of the screen the menu was occupying.
  const openPanelFromMenu = (next: Panel) => {
    setShowMenu(false);
    togglePanel(next);
  };

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    router.push('/');
  };

  // The boards listed in the sidebar. Fetched here rather than passed in so that
  // every page shows the same list without each one loading it.
  const [boards, setBoards] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!user) return;
    let live = true;
    api
      .get('/boards')
      .then(({ data }) => {
        if (live && Array.isArray(data)) setBoards(data.map((b: { id: string; name: string }) => ({ id: b.id, name: b.name })));
      })
      .catch(() => {});
    return () => { live = false; };
  }, [user]);

  const sideRow = (active: boolean) =>
    `w-full flex items-center gap-2.5 px-2 min-h-[34px] rounded-md text-sm text-left transition-colors ${
      active ? 'bg-[#EBEBE8] text-ink font-semibold' : 'text-ink hover:bg-hover'
    }`;

  const sideLink = (section: Section, href: string, label: string, icon: ReactNode) => (
    <Link href={href} aria-current={current === section && !boardId ? 'page' : undefined} className={sideRow(current === section && !boardId)}>
      <span className="text-muted flex-shrink-0"><PanelIcon>{icon}</PanelIcon></span>
      {label}
    </Link>
  );

  return (
    <>
      {/* Wide screens: a quiet workspace sidebar, Notion-style, so the top bar
          is left to the page you are on. */}
      {user && (
        <div
          className="app-sidebar hidden md:flex fixed inset-y-0 left-0 z-20 w-60 flex-col gap-5 bg-canvas border-r border-line px-2.5 py-3 overflow-y-auto"
        >
          <Link href="/dashboard" className="flex items-center gap-2.5 px-2 py-1.5" aria-label="FluxusTeam home">
            <Image src="/logo.png" width={22} height={22} alt="" className="rounded-md" />
            <span className="font-semibold text-[15px] text-ink">FluxusTeam</span>
          </Link>

          <nav aria-label="Main" className="flex flex-col gap-0.5">
            {sideLink('boards', '/dashboard', 'Home', <path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z" />)}
          </nav>

          {boards.length > 0 && (
            <div className="flex flex-col gap-0.5">
              <p className="px-2 pb-1 text-xs font-semibold text-muted">Boards</p>
              {boards.map((b) => (
                <Link
                  key={b.id}
                  href={`/board/${b.id}`}
                  aria-current={boardId === b.id ? 'page' : undefined}
                  className={sideRow(boardId === b.id)}
                >
                  <span aria-hidden="true" className="w-2.5 h-2.5 rounded-[3px] flex-shrink-0" style={{ background: avatarColor(b.name) }} />
                  <span className="truncate">{b.name}</span>
                </Link>
              ))}
            </div>
          )}

          <nav aria-label="Workspace tools" className="mt-auto flex flex-col gap-0.5">
            {PANELS.map((p) => (
              <button
                key={p.key}
                onClick={() => togglePanel(p.key)}
                aria-expanded={panel === p.key}
                aria-label={panelLabel(p)}
                className={sideRow(panel === p.key)}
              >
                <span className="text-muted flex-shrink-0"><PanelIcon>{p.icon}</PanelIcon></span>
                {p.label === 'Riverly Dictionary' ? 'Dictionary' : p.label}
                {panelBadge(p.key)}
              </button>
            ))}
            {user.role === 'admin' &&
              sideLink('admin', '/admin', 'Admin', <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />)}
            <button
              onClick={() => setShowProfile(true)}
              aria-label={`Account menu for ${user.name}`}
              className="mt-2 pt-3 border-t border-line flex items-center gap-2.5 px-2 min-h-[44px] rounded-md text-left hover:bg-hover transition-colors"
            >
              <Avatar name={user.name} className="w-7 h-7 text-[11px]" decorative />
              <span className="min-w-0 flex flex-col">
                <span className="text-sm font-medium text-ink truncate">{user.name}</span>
                <span className="text-xs text-muted truncate">{user.email}</span>
              </span>
            </button>
          </nav>
        </div>
      )}

      <nav className="bg-white/95 backdrop-blur border-b border-line px-4 sm:px-6 flex items-center justify-between sticky top-0 z-10 h-12 flex-shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Link href="/dashboard" className={`flex items-center gap-2.5 flex-shrink-0 ${user ? 'md:hidden' : ''}`} aria-label="FluxusTeam home">
            <Image src="/logo.png" width={24} height={24} alt="" className="rounded-md" />
            <span className="font-semibold text-[15px] text-ink hidden sm:inline">FluxusTeam</span>
          </Link>
          {breadcrumb && (
            <>
              <span className={`text-gray-300 hidden sm:inline ${user ? 'md:hidden' : ''}`} aria-hidden="true">/</span>
              <div className="min-w-0">{breadcrumb}</div>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
          {actions}

          {/* Kept visible at every width: a notification you cannot see is a
              notification you do not get. */}
          {user && <NotificationBell userId={user.id} />}

          {/* Below `md` there is no sidebar, so the account and the rest of the
              nav live up here. */}
          {user && (
            <button
              onClick={() => setShowProfile(true)}
              className="md:hidden flex items-center gap-2 min-h-[44px] px-1 rounded-lg hover:bg-hover transition-colors"
              aria-label={`Account menu for ${user.name}`}
            >
              <Avatar name={user.name} className="w-8 h-8 text-xs" decorative />
            </button>
          )}

          {user && (
            <div className="md:hidden relative" ref={menuRef}>
              <button
                onClick={() => setShowMenu((open) => !open)}
                aria-expanded={showMenu}
                aria-haspopup="menu"
                aria-label="More"
                className={`w-11 h-11 flex items-center justify-center rounded-lg transition-colors ${
                  showMenu ? 'text-ink bg-hover' : 'text-muted hover:bg-hover'
                }`}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <line x1="3" y1="12" x2="21" y2="12" />
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <line x1="3" y1="18" x2="21" y2="18" />
                </svg>
              </button>

              {showMenu && (
                <div
                  role="menu"
                  aria-label="More"
                  className="absolute right-0 top-full mt-2 min-w-[220px] max-w-[calc(100vw-2rem)] bg-white border border-line rounded-xl shadow-lg py-1.5 z-30"
                >
                  {menuExtras && (
                    <>
                      <div onClick={() => setShowMenu(false)}>{menuExtras}</div>
                      <div className="my-1.5 border-t border-line" />
                    </>
                  )}

                  {PANELS.map((p) => (
                    <button
                      key={p.key}
                      role="menuitem"
                      onClick={() => openPanelFromMenu(p.key)}
                      className={`w-full flex items-center gap-2.5 px-4 py-2.5 min-h-[44px] text-sm font-medium text-left transition-colors ${
                        panel === p.key ? 'text-ink bg-canvas' : 'text-ink hover:bg-canvas'
                      }`}
                    >
                      <span className="text-muted flex-shrink-0"><PanelIcon>{p.icon}</PanelIcon></span>
                      {p.label}
                      {panelBadge(p.key)}
                      {badgeFor(p.key).count > 0 || badgeFor(p.key).dot ? (
                        <span className="sr-only">{badgeDescription(badgeFor(p.key).count, badgeFor(p.key).dot, 'waiting for your approval')}</span>
                      ) : null}
                    </button>
                  ))}

                  <div className="my-1.5 border-t border-line" />

                  <Link
                    href="/dashboard"
                    role="menuitem"
                    onClick={() => setShowMenu(false)}
                    aria-current={current === 'boards' ? 'page' : undefined}
                    className={`w-full flex items-center gap-2.5 px-4 py-2.5 min-h-[44px] text-sm font-medium transition-colors ${
                      current === 'boards' ? 'text-ink bg-canvas' : 'text-ink hover:bg-canvas'
                    }`}
                  >
                    <span className="text-muted flex-shrink-0">
                      <PanelIcon><path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z" /></PanelIcon>
                    </span>
                    Boards
                  </Link>

                  {user.role === 'admin' && (
                    <Link
                      href="/admin"
                      role="menuitem"
                      onClick={() => setShowMenu(false)}
                      aria-current={current === 'admin' ? 'page' : undefined}
                      className="w-full flex items-center gap-2.5 px-4 py-2.5 min-h-[44px] text-sm font-medium text-ink transition-colors hover:bg-canvas"
                    >
                      <span className="text-muted flex-shrink-0">
                        <PanelIcon><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /></PanelIcon>
                      </span>
                      Admin
                    </Link>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </nav>

      {showProfile && user && (
        <ProfileModal user={user} onClose={() => setShowProfile(false)} onLogout={logout} />
      )}

      {panel === 'dictionary' && user && (
        <DictionarySidebar user={user} boardId={boardId} onClose={() => setPanel(null)} />
      )}

      {panel === 'personas' && user && (
        <PersonasPanel user={user} boardId={boardId} onClose={() => setPanel(null)} />
      )}

      {panel === 'initiatives' && user && (
        <InitiativesSidebar
          user={user}
          boardId={boardId}
          focusId={focusInitiative}
          onClose={() => { setPanel(null); setFocusInitiative(undefined); }}
        />
      )}

      {panel === 'changelog' && user && (
        <ChangelogSidebar user={user} boardId={boardId} onClose={() => setPanel(null)} />
      )}
    </>
  );
}
