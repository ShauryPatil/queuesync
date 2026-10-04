import { useEffect, useMemo, useState } from "react";
import { ArrowRight, LockKeyhole, Radio } from "lucide-react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";

function safeRedirect(value: string | null) {
  return value?.startsWith("/") && !value.startsWith("//") ? value : "/merchant";
}

export default function Login() {
  const [, setLocation] = useLocation();
  const redirect = useMemo(() => safeRedirect(new URLSearchParams(window.location.search).get("redirect")), []);
  const [email, setEmail] = useState("test@mail.com");
  const [password, setPassword] = useState("12341234");
  const login = trpc.auth.login.useMutation({
    onSuccess: () => {
      toast.success("Signed in to QueueSync demo");
      setLocation(redirect);
    },
    onError: error => toast.error(error.message),
  });

  useEffect(() => {
    document.title = "Sign in · QueueSync";
  }, []);

  return (
    <main className="grid min-h-screen place-items-center mesh-bg p-5">
      <section className="surface-card w-full max-w-md rounded-[2rem] p-7 sm:p-9">
        <div className="flex items-center gap-3">
          <span className="relative grid h-11 w-11 place-items-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
            <span className="absolute inset-1.5 rounded-lg border border-primary-foreground/25" />
            <Radio className="relative h-5 w-5" />
          </span>
          <div>
            <p className="display-font text-xl font-bold tracking-[-.04em]">Queue<span className="text-primary">Sync</span></p>
            <p className="text-xs font-bold text-muted-foreground">Local demo access</p>
          </div>
        </div>
        <div className="mt-9">
          <p className="section-kicker">Temporary sign in</p>
          <h1 className="display-font mt-3 text-4xl font-bold leading-none tracking-[-.06em]">Welcome back.</h1>
          <p className="mt-4 text-sm leading-6 text-muted-foreground">Use the demo account while production authentication is being implemented.</p>
        </div>
        <form className="mt-7 space-y-5" onSubmit={event => { event.preventDefault(); login.mutate({ email, password }); }}>
          <div className="space-y-2">
            <Label htmlFor="login-email">Email</Label>
            <Input id="login-email" type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} className="field-polish h-11" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="login-password">Password</Label>
            <Input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} className="field-polish h-11" />
          </div>
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs leading-5 text-muted-foreground">
            <div className="flex items-center gap-2 font-bold text-primary"><LockKeyhole className="h-3.5 w-3.5" /> Demo credentials prefilled</div>
            <p className="mt-1">Email: test@mail.com · Password: 12341234</p>
          </div>
          <Button type="submit" className="h-11 w-full [&_svg]:animate-[spin_0.7s_linear_infinite]" loading={login.isPending} aria-live="polite">
            {login.isPending ? "Signing in…" : "Sign in to QueueSync"}
            {!login.isPending && <ArrowRight className="h-4 w-4" />}
          </Button>
        </form>
        <p className="mt-6 text-center text-xs leading-5 text-muted-foreground">This is a temporary demo login. Replace it with real account authentication before production launch.</p>
      </section>
    </main>
  );
}
