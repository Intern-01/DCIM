import { mdiEyeOffOutline, mdiEyeOutline } from "@mdi/js";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";

import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import { Brand } from "@/app/layout/Brand";
import { appVersion } from "@/shared/api/config";
import { setSession, useSession } from "@/shared/api/session";
import { Button } from "@/shared/ui/Button";
import { Field, TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";

import cover from "@/assets/login-cover.webp";

import { changePassword, getLoginPage, login } from "../api";

const LABELS = { "--label-width": "120px" } as CSSProperties;

/** Where to go after signing in: the page that sent the user here, else the landing page. */
function useNext(): string {
  const state = useLocation().state as { from?: string } | null;
  return state?.from && !state.from.startsWith("/login") ? state.from : "/";
}

/** Sign-in and first password change: product bar on top, data hall picture on the left, the form on the right. */
function AuthFrame({ title, subtitle, banner, children }: { title: string; subtitle?: string; banner?: string | null; children: React.ReactNode }) {
  return (
    <div className="auth-page">
      <header className="topbar">
        <Brand wrap={(logo) => <span className="topbar-logo">{logo}</span>} />
      </header>
      <div className="auth-main">
        <div className="auth-cover">
          <img src={cover} alt="" />
        </div>
        <main className="auth-panel">
          <div className="auth-form-wrap">
            <h1 className="auth-title">{title}</h1>
            {subtitle ? <p className="auth-sub">{subtitle}</p> : <div className="auth-sub-gap" />}
            {children}
            {banner ? (
              <div className="auth-banner" role="note">
                {banner}
              </div>
            ) : null}
            <div className="auth-version">v{appVersion}</div>
          </div>
        </main>
      </div>
    </div>
  );
}

/** Label above a full-width control (the sign-in form only; other forms keep the label column). */
function StackedField({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}

/** Sign-in page with the login banner from Settings › System. */
export function LoginPage() {
  const session = useSession();
  const next = useNext();
  const navigate = useNavigate();
  const page = useQuery({ queryKey: ["auth", "login-page"], queryFn: ({ signal }) => getLoginPage(signal), staleTime: 300_000, meta: { silent: true } });
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = useMutation({
    mutationFn: () => login(username.trim(), password),
    onMutate: () => setError(null),
    onSuccess: (s) => {
      setSession(s);
      void navigate(s.user.mustChangePassword ? "/change-password" : next, { replace: true, state: { from: next } });
    },
    onError: (e) => {
      setError(e instanceof ApiError && e.status === 0 ? "The DCIM API is not reachable." : errorMessage(e));
      setPassword("");
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!signIn.isPending && username.trim() && password) signIn.mutate();
  };

  if (session && !signIn.isPending) return <Navigate to={session.user.mustChangePassword ? "/change-password" : next} replace />;

  return (
    <AuthFrame title="Sign in" subtitle="Access your RoyceDC workspace" banner={page.data?.banner}>
      <form onSubmit={submit} aria-label="Sign in">
        <StackedField label="User name">
          {(id) => <TextInput id={id} autoFocus autoComplete="username" placeholder="Enter user name" value={username} onChange={(e) => setUsername(e.target.value)} />}
        </StackedField>
        <StackedField label="Password">
          {(id) => (
            <div className="auth-password">
              <TextInput
                id={id}
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="auth-eye"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((v) => !v)}
              >
                <Icon path={showPassword ? mdiEyeOffOutline : mdiEyeOutline} size={18} />
              </button>
            </div>
          )}
        </StackedField>
        {error ? (
          <div className="help-error auth-error" role="alert">
            {error}
          </div>
        ) : null}
        <Button type="submit" variant="primary" className="auth-submit" busy={signIn.isPending} disabled={!username.trim() || !password}>
          Sign in
        </Button>
      </form>
    </AuthFrame>
  );
}

/** Current / new / repeat password with the server's field errors. Used on the first sign-in and from the user menu. */
export function ChangePasswordForm({ minLength, onDone, onCancel }: { minLength: number; onDone: () => void; onCancel?: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => changePassword(current, next),
    onMutate: () => setErrors({}),
    onSuccess: (s) => {
      setSession(s);
      onDone();
    },
    onError: (e) => {
      const fields = e instanceof ApiError ? e.fieldErrors : {};
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(fields)) out[k.charAt(0).toLowerCase() + k.slice(1)] = v[0] ?? "";
      if (Object.keys(out).length === 0) out.form = errorMessage(e);
      setErrors(out);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (next !== repeat) {
      setErrors({ repeat: "The two new passwords differ." });
      return;
    }
    if (!save.isPending) save.mutate();
  };

  return (
    <form className="form-horizontal" style={LABELS} onSubmit={submit} aria-label="Change password">
      <Field label="Current password" error={errors.currentPassword}>
        {(id) => <TextInput id={id} type="password" autoFocus autoComplete="current-password" value={current} invalid={Boolean(errors.currentPassword)} onChange={(e) => setCurrent(e.target.value)} />}
      </Field>
      <Field label="New password" error={errors.newPassword}>
        {(id) => (
          <TextInput id={id} type="password" autoComplete="new-password" minLength={minLength} value={next} invalid={Boolean(errors.newPassword)} onChange={(e) => setNext(e.target.value)} />
        )}
      </Field>
      <Field label="Repeat" error={errors.repeat}>
        {(id) => <TextInput id={id} type="password" autoComplete="new-password" value={repeat} invalid={Boolean(errors.repeat)} onChange={(e) => setRepeat(e.target.value)} />}
      </Field>
      <Field label="Rule">
        {() => <div className="pt-[6px] text-muted">{`${minLength}+ characters, letters and a digit, not the user name`}</div>}
      </Field>
      <Field label="">
        {() => (
          <>
            {errors.form ? (
              <div className="help-error !mt-0 mb-[8px]" role="alert">
                {errors.form}
              </div>
            ) : null}
            <span className="flex gap-2">
              <Button type="submit" variant="primary" busy={save.isPending} disabled={!current || !next || !repeat}>
                Change password
              </Button>
              {onCancel ? <Button onClick={onCancel}>Cancel</Button> : null}
            </span>
          </>
        )}
      </Field>
    </form>
  );
}

/** First sign-in (or after a reset): the password must be changed before anything else opens. */
export function ChangePasswordPage() {
  const session = useSession();
  const navigate = useNavigate();
  const next = useNext();
  const page = useQuery({ queryKey: ["auth", "login-page"], queryFn: ({ signal }) => getLoginPage(signal), staleTime: 300_000, meta: { silent: true } });
  if (!session) return <Navigate to="/login" replace />;
  if (!session.user.mustChangePassword) return <Navigate to={next} replace />;
  return (
    <AuthFrame title={`New password for ${session.user.username}`}>
      <ChangePasswordForm minLength={page.data?.passwordMinLength ?? 10} onDone={() => void navigate(next, { replace: true })} />
    </AuthFrame>
  );
}
