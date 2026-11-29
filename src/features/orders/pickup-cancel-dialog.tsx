"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { TextareaField } from "@/components/shared/fields";
import { Spinner } from "@/components/ui/spinner";
import { tx } from "@/lib/i18n/tx";
import { useRoleScope } from "@/lib/use-role-scope";
import { cn } from "@/lib/utils";
import { cancelPickup, pickupAtStoreValley } from "./data";
import { statusLabel } from "./model";
import { PICKUP_OUTCOMES, canConfirmPickupCancel, type PickupOutcome, type PickupStateAt, type PickupTarget } from "./pickup-cancel";

type Found = { state: PickupStateAt; status: string };
const NOTHING_BOOKED: Found = { state: "unknown", status: "" };

/**
 * Cancels a pickup from a designer. A booked one (`trackingId`) is first looked
 * up at Store Valley: a collected pickup cannot be cancelled, and an open one
 * needs the person to say Store Valley agreed, because the panel cannot cancel
 * it there. An item that is only marked ready (`lineKey`) needs neither.
 */
/** `cancelledHere`: the order already shows this pickup as cancelled (Store Valley said so), and only its items are left to free. */
export function PickupCancelDialog({ orderId, target, cancelledHere = false, itemName, onClose }: { orderId: string; target: PickupTarget; cancelledHere?: boolean; itemName?: string; onClose: () => void }) {
  const scope = useRoleScope();
  const trackingId = "trackingId" in target ? target.trackingId : "";
  // Nothing is booked for an item that is only marked ready, so there is nothing to look up.
  const [found, setFound] = useState<Found | null>(trackingId ? null : NOTHING_BOOKED);
  const [outcome, setOutcome] = useState<PickupOutcome | "">("");
  const [reason, setReason] = useState("");
  const [agreed, setAgreed] = useState(false);

  useEffect(() => {
    if (!trackingId) return;
    let live = true;
    void pickupAtStoreValley(trackingId).then((answer) => live && setFound(answer));
    return () => {
      live = false;
    };
  }, [trackingId]);

  const collected = found?.state === "collected";
  const needsAgreement = Boolean(trackingId) && !cancelledHere && (found?.state === "open" || found?.state === "unknown");
  const ready = canConfirmPickupCancel({ booked: Boolean(trackingId), found, outcome, reason, agreed, cancelledHere });

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={trackingId ? tx("Cancel this pickup?") : tx("Cancel the pickup of “{item}”?", { item: itemName ?? "" })}
      description={
        trackingId
          ? tx("The panel cannot cancel a pickup at Store Valley: their service has no cancel for pickups. Ask Store Valley to cancel pickup {tracking} first, then record it here.", { tracking: trackingId })
          : tx("No pickup is booked for this item yet, so nothing needs cancelling at Store Valley. The ready mark is taken off.")
      }
      confirmLabel={trackingId ? tx("Record the cancellation") : tx("Cancel pickup")}
      cancelLabel={tx("Keep the pickup")}
      destructive
      confirmDisabled={!ready}
      onConfirm={async () => {
        if (!outcome) return;
        await cancelPickup(orderId, target, { outcome, reason }, scope);
        toast.success(trackingId ? tx("Pickup cancellation recorded.") : tx("Pickup cancelled."));
      }}
    >
      <div className="grid gap-3">
        {trackingId ? <StoreValleyAnswer found={cancelledHere && found && found.state !== "collected" ? { state: "cancelled", status: found.status } : found} /> : null}
        {collected ? null : (
          <>
            <div className="grid gap-2">
              {PICKUP_OUTCOMES.map((choice) => (
                <label key={choice.value} className={cn("flex cursor-pointer gap-2 rounded-lg border border-border p-3", outcome === choice.value && "border-foreground")}>
                  <input type="radio" name="pickup-outcome" className="mt-0.5" checked={outcome === choice.value} onChange={() => setOutcome(choice.value)} />
                  <span>
                    <span className="block text-[13px] font-medium text-foreground">{tx(choice.label)}</span>
                    <span className="mt-0.5 block text-[12px] text-muted-foreground">{tx(choice.effect)}</span>
                  </span>
                </label>
              ))}
            </div>
            <TextareaField label={tx("Reason")} value={reason} onChange={setReason} rows={2} maxLength={300} placeholder={tx("Why the pickup is cancelled")} />
            {needsAgreement ? (
              <label className="flex cursor-pointer gap-2 text-[13px] text-foreground">
                <input type="checkbox" className="mt-0.5" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
                <span>{tx("Store Valley has confirmed that this pickup is cancelled and no driver will collect it.")}</span>
              </label>
            ) : null}
          </>
        )}
      </div>
    </ConfirmDialog>
  );
}

function StoreValleyAnswer({ found }: { found: Found | null }) {
  if (!found) {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-[12px] text-muted-foreground">
        <Spinner size="sm" /> {tx("Asking Store Valley where this pickup stands…")}
      </p>
    );
  }
  const status = statusLabel(found.status);
  if (found.state === "collected") {
    return <p className="rounded-lg bg-tint-danger px-3 py-2 text-[12px] text-destructive">{tx("Store Valley says the driver has already collected these items ({status}). The pickup can no longer be cancelled.", { status })}</p>;
  }
  if (found.state === "cancelled") {
    return <p className="rounded-lg bg-tint-success px-3 py-2 text-[12px] text-foreground">{tx("Store Valley shows this pickup as cancelled. Recording it here frees the items.")}</p>;
  }
  if (found.state === "open") {
    return <p className="rounded-lg bg-tint-warning px-3 py-2 text-[12px] text-foreground">{tx("Store Valley still shows this pickup as open ({status}). A driver may collect it unless Store Valley cancels it.", { status })}</p>;
  }
  return (
    <p className="rounded-lg bg-tint-warning px-3 py-2 text-[12px] text-foreground">
      {found.status ? tx("Store Valley reports the status “{status}”, which this panel cannot read as open or collected. Check with Store Valley before recording.", { status }) : tx("Store Valley gave no answer about this pickup. Check with Store Valley before recording.")}
    </p>
  );
}
