import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Brand } from "@/components/CustomerNav";
import { ThemeControl } from "@/components/ThemeControl";
import { exchangeSupabaseSession, getSupabaseClient, isEmailConfirmationDisabled } from "@/lib/supabase";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { toast } from "sonner";

export default function SignIn() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmationRequired, setConfirmationRequired] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSubmitting(true);
    setConfirmationRequired(false);
    setSubmitError("");
    try {
      if (mode === "signup" && !(await isEmailConfirmationDisabled())) {
        setConfirmationRequired(true);
        return;
      }
      const supabase = getSupabaseClient();
      const result = mode === "signin"
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({ email: email.trim(), password });
      if (result.error) throw result.error;
      if (result.data.session?.access_token) {
        await exchangeSupabaseSession(result.data.session.access_token);
        window.location.assign(window.QueueSyncDesktop?.isDesktop ? "/merchant" : "/");
        return;
      }
      setConfirmationRequired(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not authenticate with Supabase.";
      setSubmitError(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return <main className="mesh-bg grid min-h-screen place-items-center p-5">
    <section className="surface-card w-full max-w-md rounded-[1.8rem] p-7 sm:p-9">
      <div className="flex items-start justify-between gap-3"><Brand /><ThemeControl /></div>
      <span className="signal-orb mt-9 h-12 w-12"><ShieldCheck className="h-5 w-5" /></span>
      <h1 className="display-font mt-5 text-3xl font-bold tracking-[-.05em]">{mode === "signin" ? "Sign in to QueueSync." : "Create your account."}</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">Use your email address and password to {mode === "signin" ? "sign in" : "create an account"}.</p>
      <form className="mt-7 space-y-4" onSubmit={submit}>
        <label className="block space-y-2 text-sm font-semibold" htmlFor="signin-email">Email address
          <Input id="signin-email" type="email" autoComplete="email" required maxLength={320} value={email} onChange={event => { setEmail(event.target.value); setSubmitError(""); }} placeholder="you@example.com" />
        </label>
        <label className="block space-y-2 text-sm font-semibold" htmlFor="signin-password">Password
          <Input id="signin-password" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required minLength={8} maxLength={72} value={password} onChange={event => { setPassword(event.target.value); setSubmitError(""); }} placeholder="At least 8 characters" />
        </label>
        {submitError ? <p role="alert" className="rounded-xl border border-destructive/35 bg-destructive/10 p-3 text-sm leading-5 text-foreground">{submitError}</p> : null}
        {confirmationRequired ? <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm leading-5 text-foreground">Supabase is still requiring email confirmation. Turn off <strong>Confirm email</strong> in Authentication → Providers to defer verification until later.</p> : null}
        <Button className="w-full" type="submit" loading={isSubmitting}>{isSubmitting ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}</Button>
      </form>
      <p className="mt-5 text-center text-sm text-muted-foreground">{mode === "signin" ? "New to QueueSync?" : "Already have an account?"}{" "}
        <button type="button" className="font-bold text-primary hover:underline" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setConfirmationRequired(false); setSubmitError(""); }}>{mode === "signin" ? "Create an account" : "Sign in"}</button>
      </p>
      <Link href="/" className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Back to QueueSync</Link>
    </section>
  </main>;
}
