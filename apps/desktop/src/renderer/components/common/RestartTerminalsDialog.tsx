import type { RestartImpact } from "@exegol/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useMountEffect } from "../../hooks/use-mount-effect";
import { autoResumeTakes } from "../../lib/auto-resume";
import { IS_WINDOWS } from "../../lib/keymap";
import {
  RESTART_TERMINALS_EVENT,
  type RestartPlan,
  restartPlan,
} from "../../lib/restart-terminals";
import { trpcInvoke, trpcMutate } from "../../lib/trpc-client";
import { toastError } from "../../stores/toasts";
import { useWatchStore } from "../../stores/watch";
import { ConfirmDialog } from "./ConfirmDialog";

/** The health banner disables its buttons while this runs */
export const RESTART_MUTATION_KEY = ["sidecar", "restart"];

/** App level: the palette, the menu and the health banner open it through the window event */
export function RestartTerminalsHost() {
  const [open, setOpen] = useState(false);
  useMountEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(RESTART_TERMINALS_EVENT, show);
    return () => window.removeEventListener(RESTART_TERMINALS_EVENT, show);
  });
  // Mounted only while open: each opening reads the impact afresh
  return open ? <RestartTerminalsDialog onClose={() => setOpen(false)} /> : null;
}

function RestartTerminalsDialog({ onClose }: { onClose: () => void }) {
  const restart = useMutation({
    mutationKey: RESTART_MUTATION_KEY,
    mutationFn: () => trpcMutate("sidecar.restart"),
    onError: toastError("Could not restart the terminals"),
  });
  const watched = useWatchStore((s) => s.watched);
  const impact = useQuery({
    queryKey: ["sidecar", "restartImpact"],
    queryFn: () => trpcInvoke<RestartImpact>("sidecar.restartImpact"),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const pinned = new Set(watched);
  // A pin is resumed whatever its idle time (`splitLost`), then the pane rule as `resumeLostOnce`
  const plan = impact.data
    ? restartPlan(
        impact.data,
        (s) => (s.recent || pinned.has(s.id)) && autoResumeTakes(s.id, s.projectId, pinned),
        { windows: IS_WINDOWS },
      )
    : null;

  return (
    <ConfirmDialog
      open
      onOpenChange={(next) => !next && onClose()}
      title="Restart terminals?"
      wide
      description={<RestartDescription plan={plan} failed={impact.isError} />}
      confirmLabel="Restart terminals"
      variant="destructive"
      autoFocusCancel
      confirmDisabled={impact.isPending || restart.isPending}
      onConfirm={() => restart.mutate()}
    />
  );
}

function Section({ title, lines }: { title: string; lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <div>
      <div className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>
        {title}
      </div>
      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

function RestartDescription({ plan, failed }: { plan: RestartPlan | null; failed: boolean }) {
  const muted = { color: "var(--text-muted)" };
  return (
    <div className="space-y-3">
      <p>
        Exegol stops its terminal host and relaunches. Every live session ends now and comes back
        through crash recovery on a fresh host.
      </p>
      {plan ? (
        <>
          <div className="text-xs" style={muted}>
            {plan.sidecar.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          <Section title="Sessions that end now" lines={plan.groups} />
          <Section
            title={plan.groups.length === 0 ? "Nothing to lose" : "Comes back by itself"}
            lines={plan.comesBack}
          />
          <Section title="Does not come back" lines={plan.lost} />
        </>
      ) : (
        <p className="text-xs" style={muted}>
          {failed
            ? "Could not read what is running: sessions resume as after a crash, running commands do not."
            : "Reading what is running…"}
        </p>
      )}
    </div>
  );
}
