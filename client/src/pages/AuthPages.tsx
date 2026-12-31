import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthProvider';
import { AuctionImage } from '@/components/AuctionImage';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Input';
import { ApiError } from '@/lib/api';
import { useConfig, useDocumentTitle } from '@/lib/hooks';

/** Only allow same-site relative redirects (prevents open redirects via ?next=). */
function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="grid min-h-[calc(100dvh-4rem)] lg:grid-cols-2">
      <div className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="lg:hidden">
            <Logo />
          </div>
          <h1 className="mt-8 text-4xl lg:mt-0">{title}</h1>
          <p className="mt-2 text-ink-muted">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <p className="mt-8 text-center text-sm text-ink-muted">{footer}</p>
        </div>
      </div>
      <div className="relative hidden overflow-hidden border-l border-line lg:block">
        <AuctionImage src="/seed-images/still-life-1.jpg" alt="" eager className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#07100c]/80 via-[#07100c]/10 to-transparent" />
        <blockquote className="absolute inset-x-0 bottom-0 p-10 text-[#f6f3ec]">
          <p className="font-serif text-3xl leading-snug">"The room is never closed. The clock is always fair."</p>
          <p className="mt-3 text-sm opacity-80">Server-timed bidding with anti-sniping protection.</p>
        </blockquote>
      </div>
    </div>
  );
}

const loginSchema = z.object({ email: z.string().trim().email('Enter a valid email'), password: z.string().min(1, 'Enter your password') });
type LoginForm = z.infer<typeof loginSchema>;

export function LoginPage() {
  useDocumentTitle('Sign in');
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const { data: config } = useConfig();
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, setValue, formState } = useForm<LoginForm>({ resolver: zodResolver(loginSchema) });

  if (user) return <Navigate to={next} replace />;

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      await login(v.email, v.password);
      navigate(next, { replace: true });
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'Could not sign in. Please try again.');
    }
  });

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to bid, watch lots and manage your listings." footer={<>New to Lotwise? <Link className="font-medium text-brand-text hover:underline" to={`/register${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`}>Create an account</Link></>}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">{formError}</p>}
        <Field label="Email" error={formState.errors.email?.message}>
          {(f) => <Input {...f} type="email" autoComplete="email" {...register('email')} />}
        </Field>
        <Field label="Password" error={formState.errors.password?.message}>
          {(f) => <Input {...f} type="password" autoComplete="current-password" {...register('password')} />}
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={formState.isSubmitting}>
          Sign in
        </Button>
      </form>

      {config?.demoMode && config.demoAccounts.length > 0 && (
        <div className="mt-8 rounded-2xl border border-dashed border-line-strong p-4">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="h-4 w-4 text-brand-text" aria-hidden /> Demo accounts
          </p>
          <p className="mt-1 text-xs text-ink-subtle">Demo mode is on. Click an account to fill the form.</p>
          <div className="mt-3 grid gap-2">
            {config.demoAccounts.map((d) => (
              <button
                key={d.email}
                type="button"
                onClick={() => {
                  setValue('email', d.email, { shouldValidate: true });
                  setValue('password', d.password, { shouldValidate: true });
                }}
                className="flex items-center justify-between rounded-xl bg-sunken px-3 py-2 text-left text-sm hover:bg-line"
              >
                <span className="font-medium">{d.label}</span>
                <span className="text-xs text-ink-muted">{d.email}</span>
              </button>
            ))}
            <p className="text-xs text-ink-subtle">
              Password for all: <code className="rounded bg-sunken px-1.5 py-0.5 text-ink">{config.demoAccounts[0].password}</code>
            </p>
          </div>
        </div>
      )}
    </AuthShell>
  );
}

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(60),
  email: z.string().trim().email('Enter a valid email'),
  password: z.string().min(8, 'At least 8 characters').regex(/[A-Za-z]/, 'Include a letter').regex(/\d/, 'Include a number'),
});
type RegisterForm = z.infer<typeof registerSchema>;

export function RegisterPage() {
  useDocumentTitle('Create account');
  const { register: signUp, user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<RegisterForm>({ resolver: zodResolver(registerSchema) });

  if (user) return <Navigate to={next} replace />;

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      await signUp(v.name, v.email, v.password);
      navigate(next, { replace: true });
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'Could not create your account.');
    }
  });

  return (
    <AuthShell title="Create your account" subtitle="One account to buy and sell. It takes less than a minute." footer={<>Already have an account? <Link className="font-medium text-brand-text hover:underline" to="/login">Sign in</Link></>}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">{formError}</p>}
        <Field label="Full name" error={formState.errors.name?.message}>
          {(f) => <Input {...f} autoComplete="name" {...register('name')} />}
        </Field>
        <Field label="Email" error={formState.errors.email?.message}>
          {(f) => <Input {...f} type="email" autoComplete="email" {...register('email')} />}
        </Field>
        <Field label="Password" error={formState.errors.password?.message} hint="At least 8 characters with a letter and a number.">
          {(f) => <Input {...f} type="password" autoComplete="new-password" {...register('password')} />}
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={formState.isSubmitting}>
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
