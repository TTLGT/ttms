'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import {
  LayoutDashboard,
  ClipboardList,
  Truck,
  Building2,
  Contact,
  MessageCircle,
  PackageCheck,
  HardHat,
  ShieldCheck,
  Users,
  Folder,
  BarChart2,
  Settings,
  BookOpen,
  CalendarClock,
  GraduationCap,
  ListTodo,
  CalendarDays,
  CalendarCheck,
  Calculator,
  History,
  LifeBuoy,
  Trophy,
  Menu,
  X,
  PanelLeftOpen,
  LucideIcon,
} from 'lucide-react';
import { useSidebarMode } from '@/lib/sidebarMode';
import { useAuth } from '@/context/AuthContext';
import type { Permission } from '@/types/permission';
import { ChatProvider, useChat } from '@/context/ChatContext';
import { UserAvatar } from '@/components/settings/UserAvatar';
import { ApprovalsProvider, useApprovals } from '@/context/ApprovalsContext';
import ChatPopup from '@/components/chat/ChatPopup';
import AccountMenu from '@/components/dashboard/AccountMenu';
import PreferenceSync from '@/components/dashboard/PreferenceSync';
import LearnLayer from '@/components/learn/LearnLayer';
import PlanningPrompt from '@/components/planning/PlanningPrompt';
import PlanningPopup from '@/components/planner/PlanningPopup';
import PeriodPlanHost from '@/components/planner/PeriodPlanFlow';
import { SalesCounter } from '@/components/planner/SalesTargets';
import { GameEventsLayer } from '@/components/tasks/TaskGame';
import DayPlanSharedNotice from '@/components/planning/DayPlanSharedNotice';
import ChangeOrderPrompt from '@/components/orders/ChangeOrderPrompt';
import BreakReminder from '@/components/attendance/BreakReminder';
import CelebrationHeadsUp from '@/components/dashboard/CelebrationHeadsUp';
import SessionGuard from '@/components/dashboard/SessionGuard';
import { LearnProvider } from '@/context/LearnContext';
import { SpanishProvider } from '@/context/SpanishContext';
import SpanishTips from '@/components/spanish/SpanishTips';
import { AttendanceProvider, useAttendance } from '@/context/AttendanceContext';
import ClockWidget from '@/components/attendance/ClockWidget';
import { canSeeChangelog } from '@/types/changelog';
import { canOpenSettings } from '@/components/settings/settingsSections';
import { IT_TICKETS_CHANGED, itTicketBadge, rememberPage } from '@/lib/itTickets';
import { isItDesk } from '@/types/itTicket';
import { usePlanner } from '@/lib/planner';

/**
 * The sidebar, and the permission each entry needs.
 *
 * Naming a permission rather than a role is what makes the sections divisible:
 * somebody given `analytics.view` and nothing else gets Analytics and no other
 * admin screen, and an intern — who holds only the directory, chat and their
 * own area — gets a sidebar with three things on it.
 *
 * `anyOf` for the two screens that are a doorway to several things: Settings
 * opens to a people manager or to HR, and Approvals is worth showing to
 * anybody who can own a record somebody might ask about.
 *
 * This list is a courtesy, not a boundary. Every page behind it is enforced by
 * the API routes it calls and by the Firestore rules underneath those; hiding a
 * link stops somebody wandering in, not somebody trying.
 */
const NAV_ITEMS: {
  href: string;
  label: string;
  Icon: LucideIcon;
  /** Shown when the viewer holds this permission. */
  needs?: Permission;
  /** ...or any one of these. */
  anyOf?: Permission[];
}[] = [
  { href: '/dashboard',           label: 'Dashboard', Icon: LayoutDashboard },
  { href: '/dashboard/orders',    label: 'Orders',    Icon: ClipboardList, needs: 'orders.view' },
  // Beside Orders because pricing is the first step of one. Also opens from
  // Price and Terms on the order form; this is for a price asked for before
  // there is an order. See src/types/quoteRates.ts.
  { href: '/dashboard/quote-calculator', label: 'Quote calculator', Icon: Calculator,
    anyOf: ['orders.create', 'quoteRates.manage'] },
  { href: '/dashboard/carriers',  label: 'Carriers',  Icon: Truck,         needs: 'carriers.view' },
  { href: '/dashboard/clients',   label: 'Clients',   Icon: Users,         needs: 'clients.view' },
  { href: '/dashboard/shippers',  label: 'Shippers',  Icon: Building2,     needs: 'shippers.view' },
  { href: '/dashboard/consignees', label: 'Consignees', Icon: PackageCheck, needs: 'consignees.view' },
  // Everybody, interns included, so no permission: a company phone book of
  // lumpers, cranes and the rest, owned by nobody. Adding, editing and
  // payments are gated in its routes — see src/types/provider.ts.
  { href: '/dashboard/providers', label: '3rd Party Providers', Icon: HardHat },
  // `directory.view` is in this list so an intern gets it too. They own no
  // records and can decide nothing, but they have their own profile — and the
  // request to correct their own phone number lands in this screen's
  // "Your requests" tab like anybody else's.
  { href: '/dashboard/approvals', label: 'Approvals', Icon: ShieldCheck,
    anyOf: ['orders.view', 'clients.view', 'shippers.view', 'consignees.view', 'directory.view'] },
  { href: '/dashboard/documents', label: 'Documents', Icon: Folder,        needs: 'documents.view' },
  // Open to everyone: it is the company phone book, not the access list.
  // What each person is shown depends on their role — see src/lib/directory.ts.
  { href: '/dashboard/directory', label: 'Directory', Icon: Contact,       needs: 'directory.view' },
  // Next to the Directory on purpose: that page is who your colleagues are,
  // this one is talking to them. Open to everyone — chat crosses none of the
  // ownership boundaries the record pages are gated by.
  { href: '/dashboard/chat',      label: 'Chat',      Icon: MessageCircle, needs: 'chat.use' },
  // Everybody's own to-do list and the calendar, interns included, so no
  // permission: each shows only the caller's own items. The calendar also
  // carries birthdays and anniversaries for admin and HR — it absorbed the
  // Celebrations page — but that layer is gated by its own API route, not
  // by this list. See src/types/task.ts and CelebrationPanels.tsx.
  { href: '/dashboard/tasks',     label: 'My tasks',  Icon: ListTodo },
  { href: '/dashboard/calendar',  label: 'Calendar',  Icon: CalendarDays },
  // Everybody's 90-day programme and the Learn library — interns included,
  // so no permission: each person sees their own. It replaced the intern-only
  // area on 2026-11-05. Team progress inside it is gated by its own routes.
  // See src/types/onboarding.ts.
  { href: '/dashboard/onboarding', label: 'My onboarding', Icon: GraduationCap },
  // Everybody, so no permission: the office asked for a public scoreboard,
  // and a broker reads their own cards here. Recording and setting a month up
  // are gated in /api/incentives. See src/types/incentive.ts.
  { href: '/dashboard/incentives', label: 'Incentives', Icon: Trophy },
  { href: '/dashboard/analytics', label: 'Analytics', Icon: BarChart2,     needs: 'analytics.view' },
  // Also open to HR, who read the people directory there and nothing else —
  // the page itself renders read-only for them — and to dispatch and finance
  // for their own panels on the Operations tab.
  // Who sees it is worked out by canOpenSettings() below, from the same page
  // list the Settings menu draws — see src/components/settings/settingsSections.ts.
  // This list is only the fallback the type wants; the filter never reads it.
  { href: '/dashboard/settings',  label: 'Settings',  Icon: Settings,
    anyOf: ['people.manage', 'people.view', 'settings.manage'] },
  { href: '/dashboard/handbook',  label: 'Handbook',  Icon: BookOpen,      needs: 'handbook.view' },
  // Everybody, interns included, so no permission: anyone can be stuck. The
  // same page is the IT account's desk — see src/types/itTicket.ts.
  { href: '/dashboard/it-support', label: 'IT support', Icon: LifeBuoy },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router            = useRouter();

  // The shell is exactly the viewport, so the window itself has no business
  // scrolling here. See .app-shell-locked in globals.css for what makes it try.
  useEffect(() => {
    document.documentElement.classList.add('app-shell-locked');
    return () => document.documentElement.classList.remove('app-shell-locked');
  }, []);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="w-8 h-8 border-4 border-brand-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Below the auth gate, never above it: the chat listeners must not attach for
  // an account that has not been through the allowlist check.
  return (
    <ChatProvider>
      <ApprovalsProvider>
        <LearnProvider>
          <SpanishProvider>
          {/* Puts the theme, wallpaper, Learn English and Spanish back from
              the account on a browser that forgot them. Inside both
              providers only so the switches it flips are already mounted. */}
          <PreferenceSync />
          {/* Also runs the heartbeat behind "Online" in chat and the day's
              active minutes — here rather than on the chat page, because
              somebody working an order with chat closed is still at work. */}
          <AttendanceProvider>
            <DashboardShell>{children}</DashboardShell>
          </AttendanceProvider>
          </SpanishProvider>
        </LearnProvider>
      </ApprovalsProvider>
    </ChatProvider>
  );
}

/**
 * The sidebar and the page beside it.
 *
 * Split out from the gate above so that it sits inside ChatProvider — the
 * unread badge in the nav reads the same conversations the chat panel does,
 * rather than opening a second set of listeners to count the same thing.
 */
function DashboardShell({ children }: { children: React.ReactNode }) {
  const { user, profile, can } = useAuth();
  const pathname              = usePathname();
  const router                = useRouter();
  const { unreadBadge }                 = useChat();
  const { incoming, outgoing }          = useApprovals();

  const { seesOthers: seesAttendance }  = useAttendance();
  const { state: planner, loaded: plannerLoaded } = usePlanner();

  /**
   * The IT support badge: tickets waiting on IT for the IT account, answers
   * not yet read for anybody else. One count aggregation per check — on
   * load, every five minutes while the tab is visible, and straight after
   * anything on the IT support page that changes it.
   */
  const [itBadge, setItBadge] = useState(0);
  useEffect(() => {
    let live = true;
    const check = () => {
      if (document.visibilityState === 'hidden') return;
      itTicketBadge().then((n) => { if (live) setItBadge(n); }).catch(() => {});
    };
    check();
    const timer = setInterval(check, 5 * 60 * 1000);
    window.addEventListener(IT_TICKETS_CHANGED, check);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener(IT_TICKETS_CHANGED, check);
    };
  }, []);

  // Where somebody was before opening IT support, offered on the report
  // form as "where did it happen". Per tab, so two tabs do not cross.
  useEffect(() => {
    if (!pathname.startsWith('/dashboard/it-support')) {
      rememberPage(`${pathname}${window.location.search}`);
    }
  }, [pathname]);

  /**
   * The sidebar is a drawer on a phone and a column on a desktop.
   *
   * Below `lg` there is not room for both a 240px nav and a readable page, so
   * the same <aside> slides in over the content instead of sitting beside it.
   * It is one element in both cases rather than two rendered copies: a second
   * copy would mean the badge counts, the permission filter and the "which
   * item is lit" test all existing twice, and the two drifting apart.
   *
   * This state does nothing at `lg` and up — the drawer classes are all
   * `lg:`-reset, so the desktop layout is exactly what it was.
   */
  const [navOpen, setNavOpen] = useState(false);

  // Tapping a link should leave you looking at the page, not at the menu you
  // opened it from. Keyed on the path so it also closes on a back gesture.
  useEffect(() => { setNavOpen(false); }, [pathname]);

  // Escape closes it, the same as any other thing that covers the screen.
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setNavOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navOpen]);

  /**
   * How the sidebar sits on a desktop — open, a rail of icons, or a rail that
   * opens under the pointer. See src/lib/sidebarMode.ts.
   *
   * `rail` is the one question everything below asks: is it narrow right now?
   * In `auto` that changes with the pointer, and the widened sidebar floats
   * over the page rather than pushing it, so the page does not reflow every
   * time somebody's mouse crosses the left edge on the way to something else.
   *
   * Every class that depends on it is `lg:`-prefixed. Below `lg` the drawer
   * always shows the full menu, whatever this says.
   */
  const { mode: sidebarMode, setMode: setSidebarMode, ready: sidebarReady } = useSidebarMode();
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The account menu holds an `auto` sidebar open while it is up — it sits
  // outside the sidebar on screen, so reaching it would otherwise fold the
  // sidebar away under the pointer. See AccountMenu.
  const [accountOpen, setAccountOpen] = useState(false);
  const rail = sidebarMode === 'collapsed' || (sidebarMode === 'auto' && !peek && !accountOpen);

  // A short delay both ways. Opening at once would fire on every pass to the
  // browser's back button; closing at once would snap shut when the pointer
  // grazes the edge on its way down the list.
  const schedulePeek = (open: boolean) => {
    if (sidebarMode !== 'auto') return;
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(open), open ? 150 : 250);
  };

  // Leaving auto — or arriving in it — starts from closed.
  useEffect(() => {
    setPeek(false);
    if (peekTimer.current) clearTimeout(peekTimer.current);
  }, [sidebarMode]);

  useEffect(() => () => { if (peekTimer.current) clearTimeout(peekTimer.current); }, []);

  /**
   * Which nav item to light up. Dashboard is matched exactly — every other
   * page lives under /dashboard, so a prefix test would leave it lit
   * everywhere. The rest match their own subtree, so an order's detail page
   * keeps Orders highlighted.
   */
  const isCurrent = (href: string) =>
    href === '/dashboard' ? pathname === href : pathname.startsWith(href);

  /** The sidebar this viewer actually gets. */
  const visible = useMemo(
    () => NAV_ITEMS.filter((item) => {
      // Settings is a doorway to twenty-odd pages, each with its own test,
      // and a Sales Manager reaches it by leading a team rather than by any
      // permission — so it asks the Settings page list itself. A hand-kept
      // list here had drifted: it left out agreement terms, attendance and
      // Sales Managers, who were bounced off the People page that is theirs.
      if (item.href === '/dashboard/settings') {
        return canOpenSettings({ can, isSalesManager: profile?.isSalesManager === true });
      }
      if (item.needs) return can(item.needs);
      if (item.anyOf) return item.anyOf.some((p) => can(p));
      return true;
    }),
    [can, profile?.isSalesManager],
  );

  /**
   * The sidebar as drawn: the list above, plus Attendance for anybody who can
   * see somebody else's — the whole company with `attendance.view`, or a Sales
   * Manager their own team. That second case is a role and a team rather than
   * a permission, which is why it is added here and not in NAV_ITEMS. Being
   * outside NAV_ITEMS also keeps it out of the bounce below, which would fire
   * before the answer had loaded. Everybody's own attendance is on their
   * profile page.
   */
  const shown = useMemo(() => {
    let list = visible;
    // The Planner replaces My tasks and the Calendar for whoever has it —
    // one item where My tasks was. Added here rather than in NAV_ITEMS, like
    // Attendance: who has it is a rollout setting, not a permission, and the
    // bounce below must not send anybody off either old page while it loads.
    // The old pages send a Planner user to the matching tab by themselves.
    if (planner.on) {
      const at = list.findIndex((i) => i.href === '/dashboard/tasks');
      const rest = list.filter((i) => i.href !== '/dashboard/tasks' && i.href !== '/dashboard/calendar');
      const item = { href: '/dashboard/planner', label: 'Planner', Icon: CalendarCheck };
      list = at < 0 ? [...rest, item] : [...rest.slice(0, at), item, ...rest.slice(at)];
    }
    if (seesAttendance) {
      const item = { href: '/dashboard/attendance', label: 'Attendance', Icon: CalendarClock };
      const at = list.findIndex((i) => i.href === '/dashboard/analytics' || i.href === '/dashboard/settings');
      list = at < 0 ? [...list, item] : [...list.slice(0, at), item, ...list.slice(at)];
    }
    // One account by address rather than a permission — see
    // src/types/changelog.ts. Outside NAV_ITEMS for the same reason as
    // Attendance: it is not a permission, so the bounce has nothing to test.
    if (canSeeChangelog(user?.email)) {
      list = [...list, { href: '/dashboard/changes', label: 'Change history', Icon: History }];
    }
    return list;
  }, [visible, seesAttendance, user?.email, planner.on]);

  /**
   * Somebody who typed, bookmarked or was sent the address of a section they
   * cannot open lands on the first one they can.
   *
   * Not a security measure — the data behind these pages is gated server-side,
   * and an intern who reaches /dashboard/orders is served an empty list rather
   * than somebody else's loads. This is about not leaving them on a screen with
   * nothing on it and no way out: the sidebar has no entry for the page they
   * are on, so there is nothing to click.
   *
   * Dashboard is deliberately exempt. It is everybody's landing page and shows
   * each person only what they can already see.
   */
  useEffect(() => {
    if (pathname === '/dashboard') return;

    const item = NAV_ITEMS.find(
      (i) => i.href !== '/dashboard' && pathname.startsWith(i.href),
    );
    // A page with no nav entry of its own — an order's detail view, say — is
    // left alone: it was reached from a list that had already been gated.
    if (!item) return;
    if (visible.some((i) => i.href === item.href)) return;

    router.replace(visible[0]?.href ?? '/dashboard');
  }, [pathname, visible, router]);

  /**
   * The badges on a nav item. Most carry none; Approvals can carry two.
   *
   * Red is work waiting on you — a request you have to decide, which is
   * blocking whoever raised it. Amber is you waiting on somebody else: worth
   * knowing, nothing to do about it. Two colours rather than one number
   * because those are different pieces of news, and summing them would tell
   * you neither.
   *
   * Counted in ApprovalsContext, so this and the Approvals screen cannot end
   * up disagreeing about the same queue.
   */
  const badgesFor = (href: string): { key: string; text: string; className: string }[] => {
    if (href === '/dashboard/approvals') {
      return [
        incoming > 0 && { key: 'in',  text: String(incoming), className: 'bg-red-500 text-white' },
        outgoing > 0 && { key: 'out', text: String(outgoing), className: 'bg-amber-400 text-brand-900' },
      ].filter(Boolean) as { key: string; text: string; className: string }[];
    }
    // Messages waiting, built once in ChatContext so this and the popup bubble
    // cannot end up showing different numbers for the same thing.
    if (href === '/dashboard/chat' && unreadBadge !== '') {
      return [{ key: 'chat', text: unreadBadge, className: 'bg-amber-400 text-brand-900' }];
    }
    // Red for the IT account (people are waiting on it), amber for anybody
    // else (an answer is waiting for them) — the same split as Approvals.
    if (href === '/dashboard/it-support' && itBadge > 0) {
      return [{
        key: 'it',
        text: String(itBadge),
        className: isItDesk(user?.email) ? 'bg-red-500 text-white' : 'bg-amber-400 text-brand-900',
      }];
    }
    return [];
  };

  return (
    /* h-screen + overflow-hidden, not min-h-screen: the shell is exactly the
       viewport, so a long page scrolls inside <main> instead of scrolling the
       window and carrying the nav off the top of the screen with it.

       `app-shell` is what globals.css hangs the mobile-browser height fix on —
       see the comment there. It carries no styles of its own, so h-screen is
       still what sizes this on anything that does not support dvh. */
    <div className="app-shell h-screen flex overflow-hidden">
      {/*
        The drawer's backdrop. Rendered only while it is open and only below
        `lg`, so on a desktop there is never an invisible layer over the page.
      */}
      {navOpen && (
        <div
          onClick={() => setNavOpen(false)}
          aria-hidden
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
        />
      )}

      {/* Sidebar — a column on a desktop, a drawer over the page on a phone.
          Only its nav list scrolls, in both cases.

          On a desktop the wrapper is what holds the page off to the right,
          and the <aside> is positioned inside it. The two widths differ only
          in `auto`: the wrapper keeps the rail's width while the sidebar
          opens over the page. Below `lg` the wrapper has no width at all —
          its only child is `fixed`. */}
      <div
        className={`flex-shrink-0 lg:relative ${sidebarMode === 'expanded' ? 'lg:w-60' : 'lg:w-[4.5rem]'} ${
          sidebarReady ? 'transition-[width] duration-200 ease-out' : ''
        }`}
      >
      <aside
        onMouseEnter={() => schedulePeek(true)}
        onMouseLeave={() => schedulePeek(false)}
        // Keyboard users get the same as the pointer: tabbing into the rail
        // opens it, tabbing out of it closes it.
        onFocus={() => {
          if (sidebarMode !== 'auto') return;
          if (peekTimer.current) clearTimeout(peekTimer.current);
          setPeek(true);
        }}
        onBlur={(e) => {
          if (sidebarMode !== 'auto') return;
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPeek(false);
        }}
        className={`fixed inset-y-0 left-0 z-50 w-60 flex-shrink-0 overflow-hidden bg-brand-900 text-white flex flex-col ${
          sidebarReady ? 'transition-[transform,width] duration-200 ease-out' : 'transition-transform duration-200 ease-out'
        } lg:absolute lg:z-30 lg:translate-x-0 ${
          rail ? 'lg:w-[4.5rem]' : 'lg:w-60'
        } ${sidebarMode === 'auto' && peek ? 'lg:shadow-2xl' : ''} ${
          navOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className={`flex-shrink-0 px-4 py-4 border-b border-brand-700 flex items-center gap-3 ${rail ? 'lg:justify-center lg:px-0' : ''}`}>
          <Image src="/logo-circle.png" alt="TTL" width={44} height={44} className="flex-shrink-0" />
          {/* A fixed width on a desktop so the subtitle does not re-wrap
              line by line while the sidebar is opening. 152px is exactly
              what is left of 240 beside the logo. */}
          <div className={`min-w-0 lg:w-[152px] lg:flex-shrink-0 ${rail ? 'lg:hidden' : ''}`}>
            <p className="font-[family-name:var(--font-rajdhani)] text-3xl font-bold tracking-[0.2em] pl-[0.2em] leading-tight text-white">TTMS</p>
            <p data-es className="text-[10px] font-medium uppercase tracking-widest text-blue-300 mt-0.5">Total Transportation Management System</p>
          </div>
          {/* A way out that is not "tap the sliver of page still showing" —
              on a narrow phone the drawer covers nearly all of it. */}
          <button
            type="button"
            onClick={() => setNavOpen(false)}
            aria-label="Close menu"
            className="-mr-1 ml-auto flex-shrink-0 rounded-lg p-1.5 text-blue-200 transition hover:bg-brand-700 hover:text-white lg:hidden"
          >
            <X size={20} />
          </button>
        </div>

        {/* min-h-0 is load-bearing: a flex child defaults to min-height:auto and
            would refuse to shrink below its content, so the list would push the
            sign-out block off-screen instead of scrolling. */}
        <nav className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden sidebar-scroll px-3 py-4 space-y-1">
          {shown.map(({ href, label, Icon }) => {
            const current = isCurrent(href);
            const badges  = badgesFor(href);
            return (
            <Link
              key={href}
              href={href}
              aria-current={current ? 'page' : undefined}
              // On the rail the label is display:none, which takes it out of
              // what a screen reader announces too — so it is put back here,
              // and as a tooltip for everybody else.
              aria-label={rail ? label : undefined}
              title={rail ? label : undefined}
              data-es={label}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                rail ? 'lg:justify-center lg:px-0' : ''
              } ${
                current
                  ? 'bg-brand-700 text-white'
                  : 'text-blue-100 hover:bg-brand-700 hover:text-white'
              }`}
            >
              <span className="relative flex-shrink-0">
                <Icon size={16} />
                {/* The rail has no room for the counts, but "something is
                    waiting" must not vanish with them. One dot, in the colour
                    of the more urgent badge — red before amber. */}
                {rail && badges.length > 0 && (
                  <span
                    aria-hidden
                    className={`absolute -right-1.5 -top-1.5 hidden h-2.5 w-2.5 rounded-full ring-2 ring-brand-900 lg:block ${badges[0].className}`}
                  />
                )}
              </span>
              <span className={`flex-1 whitespace-nowrap ${rail ? 'lg:hidden' : ''}`}>{label}</span>
              {badges.map((b) => (
                <span
                  key={b.key}
                  title={b.key === 'in'
                    ? 'Waiting on you'
                    : b.key === 'out' ? 'Your requests, still undecided' : undefined}
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${b.className} ${rail ? 'lg:hidden' : ''}`}
                >
                  {b.text}
                </span>
              ))}
            </Link>
            );
          })}
        </nav>

        {/*
          Who you are signed in as — a button that opens the account menu:
          your profile, theme, sidebar layout, the language aids, sign out.
          See AccountMenu for why it replaced the row of bare switches.

          The picture and the name come off `users/{uid}` — the photo an admin
          uploaded in Settings → People, mirrored onto the profile — and not
          off the Google account. Those are two different pictures: Google's is
          whatever the person set on their personal account years ago, while
          the one here is the one their colleagues see beside them in the
          directory and in chat. Both update without a sign-out, because
          AuthContext keeps a live watch on that document.
        */}
        <div className="flex-shrink-0 px-4 py-3 border-t border-brand-700">
          <ClockWidget rail={rail} />

          {/* A folded menu needs a way back open that is not "open the
              account menu and find the setting". `auto` has no button:
              pointing at the rail is the button. */}
          {rail && sidebarMode === 'collapsed' && (
            <div className="mb-1 hidden justify-center lg:flex">
              <button
                type="button"
                onClick={() => setSidebarMode('expanded')}
                aria-label="Open the menu"
                title="Open the menu"
                className="rounded-lg p-1.5 text-blue-300 transition hover:bg-brand-700 hover:text-white"
              >
                <PanelLeftOpen size={16} />
              </button>
            </div>
          )}

          <AccountMenu
            rail={rail}
            sidebarMode={sidebarMode}
            onSidebarMode={setSidebarMode}
            onOpenChange={setAccountOpen}
          />
        </div>
      </aside>
      </div>

      {/* min-w-0 is load-bearing here for the same reason min-h-0 is on the
          nav: a flex child will not shrink below its content, so a wide table
          inside <main> would stretch this column and push the page off the
          right of a phone screen instead of scrolling inside its own box. */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/*
          The phone's title bar. It exists because the sidebar — which is the
          only way between sections — is off-screen below `lg`, so without it
          there is no way to open the menu. Hidden at `lg` and up, where the
          sidebar is its own header.
        */}
        <header className="flex flex-shrink-0 items-center gap-3 border-b border-brand-700 bg-brand-900 px-3 py-2.5 text-white lg:hidden">
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            aria-label="Open menu"
            aria-expanded={navOpen}
            className="rounded-lg p-1.5 text-blue-100 transition hover:bg-brand-700 hover:text-white"
          >
            <Menu size={22} />
          </button>
          <Link href="/dashboard" className="flex min-w-0 items-center gap-2">
            <Image src="/logo-circle.png" alt="TTL" width={28} height={28} className="flex-shrink-0" />
            <span className="font-[family-name:var(--font-rajdhani)] text-2xl font-bold tracking-[0.2em] pl-[0.2em] leading-none text-white">
              TTMS
            </span>
          </Link>
          {/* The same destination as the block at the foot of the sidebar, so
              your own record stays one tap away without opening the menu. */}
          <Link
            href="/dashboard/profile"
            aria-current={isCurrent('/dashboard/profile') ? 'page' : undefined}
            title="Your details, and how to ask for a change"
            className="ml-auto flex-shrink-0 rounded-full"
          >
            <UserAvatar
              photoPath={profile?.photoPath}
              fallback={(profile?.displayName || user?.email || '?').charAt(0).toUpperCase()}
              size={30}
            />
          </Link>
        </header>

        <main className="flex-1 overflow-y-auto bg-gray-50">
          {children}
        </main>
      </div>

      {/* Over every page but the chat page itself, so a quick word does not
          cost you the order you were in the middle of. */}
      <ChatPopup />

      {/* Learn English: nothing at all unless this browser has it turned on. */}
      <LearnLayer />

      {/* The Spanish bubbles on hover — nothing unless the Spanish switch is on. */}
      <SpanishTips />

      {/* Planning. People on the new Planner get the planning pop-up; everybody
          else keeps "Pick a time for your daily planning". Never both: the old
          card only asks by itself once the rollout has been read and says this
          person is not on the Planner. It stays mounted for both, because the
          Calendar's "Set a time" opens it on purpose. */}
      <PlanningPrompt auto={plannerLoaded && !planner.on} />
      {plannerLoaded && planner.on && <PlanningPopup />}
      {/* Guided weekly and monthly planning: opens only when asked (src/types/periodPlan.ts). */}
      {plannerLoaded && planner.on && <PeriodPlanHost />}
      {/* Today's calls, emails and referrals, one tap from any page — Planner
          users who sell only; it draws nothing for anybody else. */}
      {plannerLoaded && planner.on && <SalesCounter />}
      {/* Game mode's XP for planning, closing the day and taps — nothing
          unless one of those just paid something. */}
      <GameEventsLayer />
      <DayPlanSharedNotice />

      {/* Break, lunch and active-pause reminders — nothing unless clocked in and one is due. */}
      <BreakReminder />

      {/* "Celebrations today" for admin and HR — nothing unless somebody is being congratulated today. */}
      <CelebrationHeadsUp />

      {/* "Submit a change order" — nothing until an order save needs one. */}
      <ChangeOrderPrompt />

      {/* Signs out after the company's idle limit and maximum sign-in age —
          nothing on screen until a warning is due. See src/types/sessionPolicy.ts. */}
      <SessionGuard />
    </div>
  );
}
