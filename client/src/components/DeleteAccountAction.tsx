import { useState } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

export function DeleteAccountAction({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const { logout } = useAuth();
  const deletion = trpc.profile.deleteAccount.useMutation({
    onSuccess: async () => {
      setOpen(false);
      toast.success("Your QueueSync account has been deleted.");
      await logout().catch(() => undefined);
      window.location.replace("/");
    },
    onError: error => toast.error(error.message),
  });

  return (
    <section className={`rounded-2xl border border-destructive/30 bg-destructive/5 p-5 ${className}`}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive">
          <AlertTriangle className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold">Delete QueueSync account</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Remove your account and sign-in access from QueueSync.
          </p>
          <AlertDialog open={open} onOpenChange={next => { setOpen(next); if (!next) setConfirmation(""); }}>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="destructive" size="sm" className="mt-4">
                <Trash2 className="h-4 w-4" /> Delete account
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="!z-[70] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border-border !bg-[var(--popover)] !opacity-100 text-popover-foreground shadow-2xl sm:p-7">
              <AlertDialogHeader>
                <AlertDialogTitle className="text-xl tracking-tight">Delete your QueueSync account?</AlertDialogTitle>
                <AlertDialogDescription className="leading-6">
                  This action is permanent. Here is what will happen:
                </AlertDialogDescription>
              </AlertDialogHeader>
              <ul className="grid gap-2 rounded-xl border border-destructive/20 bg-destructive/5 p-4 pl-8 text-sm leading-5 text-muted-foreground marker:text-destructive">
                <li>Your sign-in and profile details will be removed.</li>
                <li>Businesses you own and their public contact details will be removed from discovery.</li>
                <li>Future bookings and waiting or called queue entries connected to your account will be cancelled.</li>
                <li>Past operational records stay in reports without your name or contact details.</li>
              </ul>
              <label className="grid gap-2 text-sm font-semibold" htmlFor="delete-account-confirmation">
                <span>Type <strong className="font-extrabold">DELETE</strong> to confirm</span>
                <Input
                  id="delete-account-confirmation"
                  autoComplete="off"
                  value={confirmation}
                  onChange={event => setConfirmation(event.target.value)}
                  className="field-polish h-11"
                />
              </label>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={deletion.isPending} className="w-full sm:w-auto">Keep account</AlertDialogCancel>
                <AlertDialogAction
                  disabled={confirmation !== "DELETE" || deletion.isPending}
                  className="w-full bg-destructive text-white hover:bg-destructive/90 sm:w-auto"
                  onClick={event => {
                    event.preventDefault();
                    if (confirmation === "DELETE" && !deletion.isPending) deletion.mutate();
                  }}
                >
                  {deletion.isPending ? "Deleting account…" : "Permanently delete"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>
    </section>
  );
}
