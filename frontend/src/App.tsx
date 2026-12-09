import "./App.css";
import type { ReactNode } from "react";
import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { ToastContainer } from "react-toastify";
import { useAuthStore } from "./store/auth";
import { HOME_FOR_ROLE, type User } from "./lib/types";
import Home from "./pages/Home";
import { Blogs } from "./pages/Blogs";
import { Unauthorized } from "./components/Unauthorized";
import { Spinner } from "./components/Spinner";
import { Wordmark } from "./components/Logo";
import { ErrorBoundary } from "./components/ErrorBoundary";

const named = <T extends Record<string, unknown>>(load: () => Promise<T>, key: keyof T) =>
  lazy(() => load().then((m) => ({ default: m[key] as React.ComponentType })));

const Blog = named(() => import("./pages/Blog"), "Blog");
const Signin = named(() => import("./pages/Signin"), "Signin");
const Signup = named(() => import("./pages/Signup"), "Signup");
const Publish = named(() => import("./pages/Publish"), "Publish");
const Drafts = named(() => import("./pages/Drafts"), "Drafts");
const ProfilePage = named(() => import("./pages/Profile"), "ProfilePage");
const AdminDashboard = named(() => import("./pages/AdminDashboard"), "AdminDashboard");
const NotFound = named(() => import("./pages/NotFound"), "NotFound");

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function FullPageLoader() {
  // The backend host can take a while to wake up; say so instead of spinning silently.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div role="status" className="flex min-h-[100dvh] flex-col items-center justify-center gap-5 px-6 text-center">
      <Wordmark className="text-2xl" />
      <Spinner className="text-muted" />
      <p className="font-mono text-xs text-muted">{slow ? "Waking up the server. This can take a few seconds." : "Loading"}</p>
    </div>
  );
}

/**
 * Who may open a group of routes. Guests get a sign-in prompt (or the page, with
 * `guests`), and a signed-in user with the other role is sent to their own home.
 */
function Only({ role, guests = false }: { role: User["role"]; guests?: boolean }) {
  const user = useAuthStore((s) => s.user);
  if (!user) return guests ? <Outlet /> : <Unauthorized />;
  if (user.role !== role) return <Navigate to={HOME_FOR_ROLE[user.role]} replace />;
  return <Outlet />;
}

/** A crash on one page shouldn't follow the reader to the next one. */
function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <ErrorBoundary key={pathname}>{children}</ErrorBoundary>;
}

function App() {
  const { signedIn, user, isLoading, fetchUserData } = useAuthStore();

  useEffect(() => {
    if (signedIn) void fetchUserData();
  }, [signedIn, fetchUserData]);

  // Block only the first load. Later refreshes keep the page mounted.
  if (isLoading && !user) return <FullPageLoader />;

  return (
    <BrowserRouter>
      <ScrollToTop />
      <RouteErrorBoundary>
        <Suspense fallback={<FullPageLoader />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/signin" element={<Signin />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/blog/:id" element={<Blog />} />
            <Route element={<Only role="user" guests />}>
              <Route path="/blogs" element={<Blogs />} />
            </Route>
            <Route element={<Only role="user" />}>
              <Route path="/publish/:id?" element={<Publish />} />
              <Route path="/drafts" element={<Drafts />} />
              <Route path="/profile" element={<ProfilePage />} />
            </Route>
            <Route element={<Only role="admin" />}>
              <Route path="/admin-dashboard" element={<AdminDashboard />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>

      <ToastContainer
        position="bottom-right"
        autoClose={3500}
        hideProgressBar
        newestOnTop
        closeOnClick
        pauseOnFocusLoss
        pauseOnHover
        theme="light"
        className="!px-4 !pb-4 sm:!p-0"
      />
    </BrowserRouter>
  );
}

export default App;
