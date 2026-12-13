import {
  Activity,
  AppWindow,
  Bell,
  Bot,
  ChevronDown,
  ChevronRight,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Menu,
  ScanLine,
  Settings as SettingsIcon,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  ScrollText,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { authenticate, errorMessage, refresh, signOut, subscribe } from "./api";
import { useLive } from "./hooks";
import { Audit, Incidents, Lab, SettingsPage } from "./SecurityPages";
import { Agents, Playground, ActivityPage } from "./AgentPages";
import { Policies } from "./Policies";
import { Field, State, name } from "./ui";
import type { User } from "./types";

const Overview = lazy(async () => ({
  default: (await import("./Overview")).Overview,
}));

const navigation = [
  {
    group: "Workspace",
    entries: [
      { to: "/", label: "Overview", icon: LayoutDashboard },
      { to: "/agents", label: "AI agents", icon: Bot },
      { to: "/playground", label: "Playground", icon: AppWindow },
      { to: "/activity", label: "Execution traces", icon: Activity },
    ],
  },
  {
    group: "Security",
    entries: [
      { to: "/incidents", label: "Incidents", icon: ShieldAlert, staff: true },
      {
        to: "/policies",
        label: "Policies",
        icon: SlidersHorizontal,
        admin: true,
      },
      { to: "/audit", label: "Audit logs", icon: ScrollText, staff: true },
      { to: "/lab", label: "Testing lab", icon: FlaskConical, staff: true },
    ],
  },
  {
    group: "Administration",
    entries: [
      { to: "/settings", label: "Settings", icon: SettingsIcon, staff: true },
    ],
  },
];

function Brand() {
  return (
    <div className="brand">
      <span className="brand-icon">
        <ShieldCheck size={22} strokeWidth={2.25} />
      </span>
      <span>
        AgentGuard <strong>AI</strong>
      </span>
    </div>
  );
}

export function SignIn({
  initial = "login",
}: {
  initial?: "login" | "register";
}) {
  const [mode, setMode] = useState(initial);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="auth-layout">
      <section className="auth-visual">
        <Brand />
        <div>
          <div className="auth-emblem">
            <Shield size={66} strokeWidth={1.3} />
          </div>
          <h1>
            Security and governance
            <br />
            for AI agents
          </h1>
          <p>
            Inspect requests, enforce runtime policies, and investigate activity
            across your AI workspace.
          </p>
        </div>
        <div className="auth-visual-footer">
          <ScanLine size={16} /> AgentGuard AI workspace
        </div>
      </section>
      <section className="auth-content">
        <div className="auth-card">
          <h2>{mode === "login" ? "Sign in" : "Create an account"}</h2>
          <p className="muted">
            {mode === "login"
              ? "Access your AgentGuard workspace."
              : "New accounts receive the User role."}
          </p>
          <form
            className="form"
            onSubmit={async (event) => {
              event.preventDefault();
              setBusy(true);
              setError("");
              try {
                await authenticate(mode, email, password);
              } catch (failure) {
                setError(errorMessage(failure));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field label="Email address">
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </Field>
            <Field label="Password">
              <input
                type="password"
                required
                minLength={mode === "register" ? 12 : undefined}
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            {error && <State error={error} />}
            <button className="button primary auth-submit" disabled={busy}>
              {busy
                ? "Please wait…"
                : mode === "login"
                  ? "Sign in"
                  : "Register"}
            </button>
          </form>
          <button
            className="text-button"
            onClick={() => {
              setError("");
              setMode(mode === "login" ? "register" : "login");
            }}
          >
            {mode === "login" ? "Create an account" : "Back to sign in"}
          </button>
        </div>
      </section>
    </main>
  );
}

function Workspace({ user, token }: { user: User; token: string }) {
  const { state, revision } = useLive(token);
  const [menu, setMenu] = useState(false);
  const [account, setAccount] = useState(false);
  const [error, setError] = useState("");
  const location = useLocation();
  const canStaff = user.role !== "USER";
  const canAdmin = user.role === "ADMIN";
  const label =
    navigation
      .flatMap(({ entries }) => entries)
      .find(({ to }) =>
        to === "/"
          ? location.pathname === "/"
          : location.pathname.startsWith(to),
      )?.label ?? "Workspace";
  const display = name(user.email.split("@")[0]);
  return (
    <div className="shell">
      {menu && (
        <button
          className="nav-shade"
          aria-label="Close navigation"
          onClick={() => setMenu(false)}
        />
      )}
      <aside className={"sidebar " + (menu ? "open" : "")}>
        <div className="sidebar-brand">
          <Link to="/" onClick={() => setMenu(false)}>
            <Brand />
          </Link>
          <button
            className="icon-button mobile-only"
            onClick={() => setMenu(false)}
            aria-label="Close menu"
          >
            <X size={20} />
          </button>
        </div>
        <nav aria-label="Main navigation">
          {navigation.map(({ group, entries }) => {
            const visible = entries.filter(
              (entry) =>
                (!("staff" in entry) || canStaff) &&
                (!("admin" in entry) || canAdmin),
            );
            return visible.length ? (
              <div className="nav-group" key={group}>
                <span>{group}</span>
                {visible.map(({ to, label: text, icon: Icon }) => (
                  <NavLink
                    end={to === "/"}
                    key={to}
                    to={to}
                    onClick={() => setMenu(false)}
                  >
                    <Icon size={17} />
                    {text}
                  </NavLink>
                ))}
              </div>
            ) : null;
          })}
        </nav>
        <div className="sidebar-bottom">
          <span className="avatar">{display.slice(0, 2).toUpperCase()}</span>
          <div>
            <strong>{display}</strong>
            <small>{name(user.role.toLowerCase())}</small>
          </div>
        </div>
      </aside>
      <div className="main-area">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-button mobile-only"
              aria-label="Open menu"
              onClick={() => setMenu(!menu)}
            >
              <Menu size={20} />
            </button>
            <Link to="/">Workspace</Link>
            <ChevronRight size={14} />
            <strong>{label}</strong>
          </div>
          <div className="top-actions">
            <span className={"live " + (state === "Live" ? "connected" : "")}>
              <span />
              {state}
            </span>
            {canStaff && (
              <Link
                to="/incidents"
                className="icon-button"
                aria-label="Security incidents"
              >
                <Bell size={18} />
              </Link>
            )}
            <button
              className="account-button"
              aria-label="Account menu"
              aria-expanded={account}
              onClick={() => setAccount(!account)}
            >
              <span className="avatar small">
                {display.slice(0, 2).toUpperCase()}
              </span>
              <ChevronDown size={14} />
            </button>
            {account && (
              <div className="account-menu">
                <div className="muted">{user.email}</div>
                <button
                  className="text-button"
                  onClick={async () => {
                    try {
                      await signOut();
                    } catch (failure) {
                      setError(errorMessage(failure));
                    }
                  }}
                >
                  <LogOut size={15} /> Sign out
                </button>
                {error && <State error={error} />}
              </div>
            )}
          </div>
        </header>
        <main className="content">
          <Suspense fallback={<State loading />}>
            <Routes>
              <Route
                path="/"
                element={<Overview revision={revision} staff={canStaff} />}
              />
              <Route path="/agents" element={<Agents admin={canAdmin} />} />
              <Route path="/playground" element={<Playground />} />
              <Route
                path="/activity/*"
                element={<ActivityPage revision={revision} />}
              />
              <Route
                path="/incidents"
                element={
                  canStaff ? <Incidents revision={revision} /> : <Denied />
                }
              />
              <Route
                path="/policies"
                element={canAdmin ? <Policies /> : <Denied />}
              />
              <Route
                path="/audit"
                element={canStaff ? <Audit revision={revision} /> : <Denied />}
              />
              <Route path="/lab" element={canStaff ? <Lab /> : <Denied />} />
              <Route
                path="/settings"
                element={
                  canStaff ? (
                    <SettingsPage admin={canAdmin} user={user} />
                  ) : (
                    <Denied />
                  )
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
function Denied() {
  return <State error="Your role does not have access to this page." />;
}
export function App() {
  const [auth, setAuth] = useState<{ user: User; access_token: string } | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const unsubscribe = subscribe(setAuth);
    void refresh().finally(() => setLoading(false));
    return unsubscribe;
  }, []);
  if (loading)
    return (
      <div className="app-loading">
        <Brand />
        <State loading />
      </div>
    );
  return auth ? (
    <Workspace user={auth.user} token={auth.access_token} />
  ) : (
    <SignIn />
  );
}
