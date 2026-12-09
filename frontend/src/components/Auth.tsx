import type { FormEvent, ReactNode } from "react";
import { useEffect, useId, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { GoogleLogin } from "@react-oauth/google";
import {
  CheckIcon as Check,
  CircleIcon as Circle,
  EyeIcon as Eye,
  EyeSlashIcon as EyeSlash,
  GoogleLogoIcon as GoogleLogo,
  WarningIcon as Warning,
} from "@phosphor-icons/react";
import { api, getErrorMessage } from "../lib/api";
import { safeRedirectPath } from "../lib/session";
import { useAuthStore } from "../store/auth";
import { HOME_FOR_ROLE } from "../lib/types";
import { Logo } from "./Logo";
import { Quote } from "./Quote";
import { Spinner } from "./Spinner";
import { Captcha } from "./Captcha";
import { CAPTCHA_ENABLED } from "../config";
import { buttonClasses, textLink } from "./ui/button";
import { cn } from "../lib/utils";

const GOOGLE_ENABLED = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);
// In production, hide Google sign-in entirely when it isn't configured. In local
// development, show a disabled button with setup instructions instead.
const SHOW_GOOGLE = GOOGLE_ENABLED || import.meta.env.DEV;

function passwordRules(password: string) {
  return [
    { label: "At least 8 characters", ok: password.length >= 8 },
    {
      label: "Upper and lowercase letters",
      ok: /[a-z]/.test(password) && /[A-Z]/.test(password),
    },
    { label: "A number", ok: /\d/.test(password) },
    { label: "A symbol, like ! or #", ok: /[^A-Za-z0-9]/.test(password) },
  ];
}

/** Everything that differs between the two forms. */
const COPY = {
  signup: {
    title: "Create your account",
    lead: "Start writing and sharing stories in minutes.",
    submit: "Create account",
    google: "Sign up with Google",
    googleText: "signup_with",
    autoComplete: "new-password",
    switchPrompt: "Already have an account?",
    switchLabel: "Sign in",
    switchTo: "/signin",
  },
  signin: {
    title: "Welcome back",
    lead: "Sign in to keep writing and reading.",
    submit: "Sign in",
    google: "Sign in with Google",
    googleText: "signin_with",
    autoComplete: "current-password",
    switchPrompt: "New to BlogNest?",
    switchLabel: "Create an account",
    switchTo: "/signup",
  },
} as const;

type AuthType = keyof typeof COPY;

export const Auth = ({ type }: { type: AuthType }) => {
  const isSignup = type === "signup";
  const copy = COPY[type];
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeRedirectPath(params.get("next"));
  const { user, markSignedIn, fetchUserData } = useAuthStore();

  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<"form" | "google" | null>(null);
  const [error, setError] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);

  useEffect(() => {
    if (user) void navigate(user.role === "admin" ? HOME_FOR_ROLE.admin : (next ?? HOME_FOR_ROLE.user), { replace: true });
  }, [user, navigate, next]);

  const rules = passwordRules(form.password);

  const update = (field: keyof typeof form, value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    setError("");
  };

  /**
   * Exchange credentials for a session. The API sets it as an httpOnly cookie, so nothing
   * here touches a token. The effect above redirects once the user loads.
   */
  const signIn = async (kind: "form" | "google", request: () => Promise<unknown>, fallback?: string) => {
    setBusy(kind);
    setError("");
    try {
      await request();
      markSignedIn();
      await fetchUserData();
    } catch (err) {
      setError(getErrorMessage(err, fallback));
      // The server used up the captcha token, so get a new one for the next try.
      if (kind === "form" && CAPTCHA_ENABLED) setCaptchaReset((n) => n + 1);
    } finally {
      setBusy(null);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isSignup && !rules.every((r) => r.ok)) {
      setError("Your password doesn't meet all the requirements yet.");
      return;
    }
    if (CAPTCHA_ENABLED && !captchaToken) {
      setError("Please finish the security check first.");
      return;
    }
    const credentials = isSignup ? form : { email: form.email, password: form.password };
    const body = CAPTCHA_ENABLED ? { ...credentials, captchaToken } : credentials;
    void signIn("form", () => api.post(`/user/${type}`, body));
  };

  const handleGoogle = (credential: string | undefined) => {
    if (credential === undefined) {
      setError("Google sign-in didn't complete. Please try again.");
      return;
    }
    void signIn(
      "google",
      () => api.post("/user/google-auth", { credential }),
      "Google sign-in failed. Please try again.",
    );
  };

  const switchHref = next === null ? copy.switchTo : `${copy.switchTo}?next=${encodeURIComponent(next)}`;

  return (
    <div className="grid min-h-[100dvh] bg-paper lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-5 py-5 sm:px-10">
        <div className="flex items-center justify-between">
          <Logo />
          <Link to="/blogs" className={buttonClasses({ variant: "ghost", size: "sm" })}>
            Browse as guest
          </Link>
        </div>

        <main id="main" className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm">
            <h1 className="font-serif text-[2.5rem] font-medium leading-[1.1] tracking-[-0.025em] text-ink">{copy.title}</h1>
            <p className="mt-3 text-[15px] text-muted">{copy.lead}</p>

            {SHOW_GOOGLE && (
              <>
                <div className="mt-8 flex min-h-11 flex-col items-center gap-2">
                  <GoogleSignIn
                    type={type}
                    busy={busy === "google"}
                    onCredential={handleGoogle}
                    onError={() => setError("Google sign-in failed. Please try again.")}
                  />
                </div>
                <div className="my-7 flex items-center gap-3 font-mono text-[11px] tracking-[0.12em] text-muted uppercase">
                  <span className="h-px flex-1 bg-line" />
                  or with email
                  <span className="h-px flex-1 bg-line" />
                </div>
              </>
            )}

            <form onSubmit={handleSubmit} className={cn("space-y-4", !SHOW_GOOGLE && "mt-8")}>
              {isSignup && (
                <Field label="Name" optional>
                  {(id) => (
                    <input
                      id={id}
                      type="text"
                      autoComplete="name"
                      maxLength={60}
                      value={form.name}
                      onChange={(e) => update("name", e.target.value)}
                      placeholder="How readers will see you"
                      className={inputClass}
                    />
                  )}
                </Field>
              )}

              <Field label="Email">
                {(id) => (
                  <input
                    id={id}
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    required
                    value={form.email}
                    onChange={(e) => update("email", e.target.value)}
                    placeholder="you@example.com"
                    className={inputClass}
                  />
                )}
              </Field>

              <Field label="Password">
                {(id) => (
                  <div>
                    <div className="relative">
                      <input
                        id={id}
                        type={showPassword ? "text" : "password"}
                        autoComplete={copy.autoComplete}
                        required
                        maxLength={128}
                        value={form.password}
                        onChange={(e) => update("password", e.target.value)}
                        aria-describedby={isSignup ? `${id}-rules` : undefined}
                        className={cn(inputClass, "pr-11")}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        aria-pressed={showPassword}
                        className="focus-ring absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center rounded-r-md text-faint transition-colors hover:text-ink"
                      >
                        {showPassword ? <EyeSlash size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                      </button>
                    </div>
                    {isSignup && <PasswordRules id={`${id}-rules`} rules={rules} />}
                  </div>
                )}
              </Field>

              {CAPTCHA_ENABLED && <Captcha action={type} onToken={setCaptchaToken} resetKey={captchaReset} />}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border border-[#f3d3d3] bg-tag-red-bg px-3 py-2.5 text-sm text-tag-red"
                >
                  <Warning size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button type="submit" disabled={busy !== null} className={buttonClasses({ size: "lg", className: "w-full" })}>
                {busy === "form" && <Spinner />}
                {copy.submit}
              </button>
            </form>

            <p className="mt-8 text-sm text-muted">
              {copy.switchPrompt}{" "}
              <Link to={switchHref} className={textLink}>
                {copy.switchLabel}
              </Link>
            </p>
          </div>
        </main>
      </div>

      <Quote />
    </div>
  );
};

/** Google's button. In local development without a client id, a disabled stand-in that explains the setup. */
function GoogleSignIn({
  type,
  busy,
  onCredential,
  onError,
}: {
  type: AuthType;
  busy: boolean;
  onCredential: (credential: string | undefined) => void;
  onError: () => void;
}) {
  if (!GOOGLE_ENABLED) {
    return (
      <>
        <button
          type="button"
          disabled
          className={buttonClasses({
            variant: "secondary",
            className: "h-11 w-full max-w-[320px]",
          })}
        >
          <GoogleLogo size={18} weight="bold" aria-hidden="true" />
          {COPY[type].google}
        </button>
        <p className="text-center text-xs text-muted">
          Add <code className="font-mono">VITE_GOOGLE_CLIENT_ID</code> to <code className="font-mono">frontend/.env</code> and
          restart <code className="font-mono">npm run dev</code> to turn this on.
        </p>
      </>
    );
  }
  if (busy) {
    return (
      <span className="inline-flex items-center gap-2 text-sm text-muted">
        <Spinner /> Signing you in...
      </span>
    );
  }
  return (
    <GoogleLogin
      onSuccess={(res) => onCredential(res.credential)}
      onError={onError}
      text={COPY[type].googleText}
      shape="rectangular"
      width="320"
    />
  );
}

function PasswordRules({ id, rules }: { id: string; rules: { label: string; ok: boolean }[] }) {
  return (
    <ul id={id} className="mt-3 grid grid-cols-1 gap-1.5 text-[13px] sm:grid-cols-2">
      {rules.map((rule) => (
        <li key={rule.label} className={cn("flex items-center gap-1.5", rule.ok ? "text-tag-green" : "text-muted")}>
          {rule.ok ? <Check size={13} weight="bold" aria-hidden="true" /> : <Circle size={11} aria-hidden="true" />}
          {rule.label}
          <span className="sr-only">{rule.ok ? "(met)" : "(not met)"}</span>
        </li>
      ))}
    </ul>
  );
}

const inputClass =
  "block h-11 w-full rounded-md border border-line-strong bg-surface px-3.5 text-[15px] text-ink placeholder:text-faint " +
  "transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";

function Field({ label, optional, children }: { label: string; optional?: boolean; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">
        {label}
        {optional === true && <span className="ml-1 font-normal text-faint">(optional)</span>}
      </label>
      {children(id)}
    </div>
  );
}
