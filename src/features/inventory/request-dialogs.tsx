"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { Copy, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/shared/confirm-dialog";
import { DateField, Field, NumberField, SelectField, TextareaField } from "@/components/shared/fields";
import { FormModal } from "@/components/shared/form-modal";
import { RefField, type RefLoader } from "@/components/shared/ref-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getFirebase } from "@/lib/firebase";
import { useDocRow } from "@/lib/firestore-ui";
import { formatDate, toNumber } from "@/lib/format";
import { InventoryRequestType, isReturnToDesigner } from "@/lib/store-valley/request-type";
import { mergeSelectedReady } from "@/lib/store-valley/restock";
import { uploadFile } from "@/lib/upload";
import { useRoleScope } from "@/lib/use-role-scope";
import { cn } from "@/lib/utils";
import { createPickup, INVENTORY, patchRequest, raiseEnquiry, raiseRequest, receiveIntoStock, requestProductOf } from "./data";
import { ENQUIRY_ISSUES, enquiryProblem, MAX_ENQUIRY_IMAGES } from "./enquiry";
import { readProduct, type RequestView, type Row } from "./model";
import { pickupBatchProblem, pickupCreatedMessage } from "./pickup";
import { acceptPatch, archivePatch, editPatch, newRequestProblem, REQUEST_TYPE_OPTIONS, requestTitle, stockRequestProblem, stockTakesRequests } from "./requests";
import { mayAlreadyBeCounted, olderRestockNote, receiveChoiceProblem, type ReceiveChoice } from "./stock-moves";
import { tx } from "@/lib/i18n/tx";

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const today = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

/**
 * Products a request can be raised for: stock managed by Azyaa, and for a
 * designer only their own. Who manages the stock is read from the stock
 * records, because most product records do not say.
 */
function productLoader(designerUid: string): RefLoader {
  return async () => {
    const { db } = getFirebase();
    const own = designerUid ? [where("designer_uid", "==", designerUid)] : [];
    const ownProducts = designerUid ? [where("product_authorizer.product_designer_id", "==", designerUid)] : [];
    const [stockSnap, snap] = await Promise.all([getDocs(query(collection(db, INVENTORY), ...own, limit(1000))), getDocs(query(collection(db, "products"), ...ownProducts, limit(1000)))]);
    const managed = new Set(stockSnap.docs.filter((item) => stockTakesRequests(item.data())).map((item) => item.id));
    return snap.docs
      .map((item) => readProduct({ id: item.id, data: item.data() }))
      .filter((product) => product.productId && managed.has(product.inventoryDocId))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((product) => ({ value: product.id, label: product.name || product.productId, sublabel: product.productId, keywords: `${product.productId} ${product.nameAr}` }));
  };
}

/**
 * Raise a restock or a return to designer. With `fixedProductId` the dialog is
 * opened from a product's own page: the product is already chosen and cannot be
 * changed.
 */
export function AddRequestDialog({ open, onOpenChange, presetType, fixedProductId, intro }: { open: boolean; onOpenChange: (open: boolean) => void; presetType?: string; fixedProductId?: string; /** Said instead of the usual description, e.g. right after the product was created. */ intro?: string }) {
  const scope = useRoleScope();
  const loader = useMemo(() => productLoader(scope.isDesigner ? scope.uid : ""), [scope.isDesigner, scope.uid]);
  const [productDocId, setProductDocId] = useState<string | null>(null);
  const [product, setProduct] = useState<Row | null>(null);
  const [stock, setStock] = useState<{ inHand: number; availableForOrder: number } | null>(null);
  const [requestType, setRequestType] = useState<string>(presetType ?? InventoryRequestType.restock);
  const [quantity, setQuantity] = useState<number | null>(null);
  const [preferredDate, setPreferredDate] = useState<Date | null>(null);
  const [notes, setNotes] = useState("");
  const [problem, setProblem] = useState("");
  const [blocked, setBlocked] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProductDocId(null);
    setProduct(null);
    setStock(null);
    setRequestType(presetType ?? InventoryRequestType.restock);
    setQuantity(null);
    setPreferredDate(null);
    setNotes("");
    setProblem("");
    setBlocked("");
    if (fixedProductId) void pick(fixedProductId);
    // `pick` only reads `scope`, which does not change while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, presetType, fixedProductId]);

  async function pick(id: string | null) {
    setProductDocId(id);
    setProduct(null);
    setStock(null);
    setProblem("");
    setBlocked("");
    if (!id) return;
    try {
      const { db } = getFirebase();
      const snap = await getDoc(doc(db, "products", id));
      if (!snap.exists()) throw new Error(tx("That product no longer exists."));
      const row = { id: snap.id, data: snap.data() };
      const stockRef = row.data.product?.inventory_ref;
      const stockSnap = stockRef ? await getDoc(stockRef) : null;
      const stockData = (stockSnap?.data() ?? {}) as Record<string, unknown>;
      const refused = stockRequestProblem(scope, row, stockSnap?.exists() ? stockData : null);
      if (refused) {
        setBlocked(refused);
        return;
      }
      setProduct(row);
      setStock({ inHand: Math.trunc(toNumber(stockData.stock_on_hand) ?? 0), availableForOrder: Math.trunc(toNumber(stockData.available_for_order) ?? 0) });
    } catch (error) {
      setProblem(tx("The product could not be loaded: {reason}", { reason: message(error) }));
    }
  }

  async function submit() {
    if (blocked) return;
    const found = newRequestProblem({
      productId: product ? String(product.data.product_id ?? "") : "",
      quantity,
      requestType,
      isDesigner: scope.isDesigner,
      preferredDate,
      availableForOrder: stock?.availableForOrder ?? 0,
    });
    if (found || !product || quantity == null) {
      setProblem(found ?? tx("Choose the product."));
      return;
    }
    const details = requestProductOf(product);
    if (!details.inventoryRef) {
      setProblem(tx("This product has no stock record, so a request cannot be raised for it. Open the product and save it first."));
      return;
    }
    setSaving(true);
    try {
      await raiseRequest({ product: details, quantity, requestType, isDesigner: scope.isDesigner, preferredDate, notes: notes.trim() });
      toast.success(scope.isDesigner ? tx("Request raised. An administrator will review it.") : tx("Request raised. It is waiting under Pending."));
      onOpenChange(false);
    } catch (error) {
      toast.error(tx("The request was not raised: {reason}", { reason: message(error) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal open={open} onOpenChange={onOpenChange} title={tx("Add request")} description={intro ?? tx("Ask for stock to be sent to the warehouse, or for warehouse stock to go back to the designer.")} onSubmit={submit} submitting={saving} submitDisabled={blocked !== ""} submitLabel={tx("Submit request")}>
      {fixedProductId ? (
        <Field label={tx("Product")}>
          <p className="text-[14px] font-medium text-foreground">{product ? readProduct(product).name || String(product.data.product_id ?? "") : blocked || problem ? "—" : tx("Loading…")}</p>
        </Field>
      ) : (
        <RefField
          label={tx("Product")}
          required
          collection="products"
          value={productDocId}
          onChange={(value) => void pick(value)}
          loadOptions={loader}
          placeholder={tx("Select a product")}
          searchPlaceholder={tx("Search by name or product ID")}
          hint={tx("Only products whose stock is managed by Azyaa are listed.")}
        />
      )}
      {blocked ? <p role="alert" className="rounded-lg bg-tint-warning px-3 py-2 text-[13px] text-foreground">{blocked}</p> : null}
      {product && stock ? (
        <p className="rounded-lg bg-muted px-3 py-2 text-[12px] text-muted-foreground">
          Product ID <span className="font-mono text-foreground">{String(product.data.product_id ?? "")}</span> · in hand {stock.inHand} · warehouse available for order {stock.availableForOrder}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label={tx("Request type")} required value={requestType} onChange={setRequestType} options={REQUEST_TYPE_OPTIONS.map((value) => ({ value, label: tx(value) }))} />
        <NumberField label={tx("Quantity")} required integer min={1} value={quantity} onChange={setQuantity} />
      </div>
      {isReturnToDesigner(requestType) ? (
        <p className="text-[12px] text-muted-foreground">{tx("A return takes stock out of the warehouse. It waits under Pending for a super admin; approving it books the delivery back to the designer.")}</p>
      ) : null}
      {!scope.isDesigner ? <DateField label={tx("Preferred arrival date")} required min={today()} value={preferredDate} onChange={setPreferredDate} /> : null}
      <TextareaField label={tx("Notes")} rows={3} maxLength={300} value={notes} onChange={setNotes} />
      {problem ? <p role="alert" className="text-[12px] text-destructive">{problem}</p> : null}
    </FormModal>
  );
}

/** The designer accepts a request and says when the stock will be ready. */
export function AcceptDialog({ view, onClose }: { view: RequestView | null; onClose: () => void }) {
  const [date, setDate] = useState<Date | null>(null);
  const [notes, setNotes] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setDate(null);
    setNotes("");
    setProblem("");
  }, [view?.id]);

  async function submit() {
    if (!view) return;
    if (!date) {
      setProblem(tx("Choose the date the stock will be ready."));
      return;
    }
    setSaving(true);
    try {
      await patchRequest(view.id, acceptPatch({ date, notes: notes.trim() }));
      toast.success(tx("Request accepted. Mark it ready to pick up when the stock is packed."));
      onClose();
    } catch (error) {
      toast.error(tx("The request was not accepted: {reason}", { reason: message(error) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      open={view != null}
      onOpenChange={(open) => !open && onClose()}
      title={view ? tx("Accept {id}", { id: requestTitle(view) }) : tx("Accept request")}
      description={
        view
          ? view.adminPreferredDate
            ? tx("{count} × {product} · wanted by {date}", { count: view.quantity, product: view.productName || view.productId, date: formatDate(view.adminPreferredDate) })
            : `${view.quantity} × ${view.productName || view.productId}`
          : undefined
      }
      onSubmit={submit}
      submitting={saving}
      submitLabel={tx("Accept")}
      size="sm"
    >
      <DateField label={tx("Ready date")} required min={today()} value={date} onChange={setDate} error={problem || undefined} />
      <TextareaField label={tx("Notes")} rows={3} maxLength={300} value={notes} onChange={setNotes} />
    </FormModal>
  );
}

/** A super admin changes the quantity, date or notes of a pending request, or deletes it. */
export function EditRequestDialog({ view, onClose }: { view: RequestView | null; onClose: () => void }) {
  const confirm = useConfirm();
  const [quantity, setQuantity] = useState<number | null>(null);
  const [preferredDate, setPreferredDate] = useState<Date | null>(null);
  const [notes, setNotes] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setQuantity(view?.quantity ?? null);
    setPreferredDate(view?.adminPreferredDate ?? null);
    setNotes(view?.adminNotes ?? "");
    setProblem("");
  }, [view]);

  async function submit() {
    if (!view) return;
    if (quantity == null || !Number.isInteger(quantity) || quantity < 1) {
      setProblem(tx("Enter a quantity of 1 or more."));
      return;
    }
    setSaving(true);
    try {
      await patchRequest(view.id, editPatch({ quantity, preferredDate, notes: notes.trim() }));
      toast.success(tx("Request updated."));
      onClose();
    } catch (error) {
      toast.error(tx("The request was not updated: {reason}", { reason: message(error) }));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!view) return;
    const ok = await confirm({
      title: tx("Delete {id}?", { id: requestTitle(view) }),
      description: tx("The request is moved to Archived and can no longer be approved or accepted. The record is kept."),
      confirmLabel: tx("Delete"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await patchRequest(view.id, archivePatch());
      toast.success(tx("Request moved to Archived."));
      onClose();
    } catch (error) {
      toast.error(tx("The request was not deleted: {reason}", { reason: message(error) }));
    }
  }

  return (
    <FormModal
      open={view != null}
      onOpenChange={(open) => !open && onClose()}
      title={view ? tx("Edit {id}", { id: requestTitle(view) }) : tx("Edit request")}
      description={view ? `${tx(view.requestType || "Request")} · ${view.productName || view.productId}` : undefined}
      onSubmit={submit}
      submitting={saving}
      submitLabel={tx("Update request")}
      footerStart={
        <Button type="button" variant="destructive" onClick={() => void remove()} disabled={saving}>
          <Trash2 /> {tx("Delete")}
        </Button>
      }
    >
      <NumberField label={tx("Quantity")} required integer min={1} value={quantity} onChange={setQuantity} error={problem || undefined} />
      <DateField label={tx("Preferred arrival date")} value={preferredDate} onChange={setPreferredDate} />
      <TextareaField label={tx("Notes")} rows={3} maxLength={300} value={notes} onChange={setNotes} />
    </FormModal>
  );
}

/**
 * One warehouse pickup for the restocks the designer ticks. After the
 * warehouse accepts it, the OTP for the driver is shown once, with a copy button.
 */
export function PickupDialog({ ready, selectedId, open, onClose }: { ready: RequestView[]; selectedId: string | null; open: boolean; onClose: () => void }) {
  const scope = useRoleScope();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [result, setResult] = useState<{ otp: string; trackingId: string } | null>(null);

  const ordered = useMemo(() => {
    const ids = mergeSelectedReady({ readyIds: ready.map((view) => view.id), selectedId: selectedId ?? "", selectedIsReady: ready.some((view) => view.id === selectedId) });
    const byId = new Map(ready.map((view) => [view.id, view]));
    return ids.map((id) => byId.get(id)).filter((view): view is RequestView => Boolean(view));
    // The list is fixed while the dialog is open, so a live update cannot untick a row mid-way.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedId]);

  useEffect(() => {
    if (!open) return;
    setPicked(new Set(selectedId ? [selectedId] : ordered.map((view) => view.id)));
    setProblem("");
    setResult(null);
  }, [open, selectedId, ordered]);

  async function submit() {
    const chosen = ordered.filter((view) => picked.has(view.id));
    const found = pickupBatchProblem(chosen);
    if (found) {
      setProblem(found);
      return;
    }
    setSaving(true);
    setProblem("");
    try {
      const answer = await createPickup(chosen, scope);
      setResult({ otp: answer.pickupOtp.trim(), trackingId: answer.trackingId });
      toast.success(tx("Pickup request created."));
    } catch (error) {
      setProblem(message(error));
    } finally {
      setSaving(false);
    }
  }

  if (result) {
    return (
      <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{tx("Pickup request created")}</DialogTitle>
            <DialogDescription>{pickupCreatedMessage(result.otp)}</DialogDescription>
          </DialogHeader>
          {result.otp ? (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-muted px-4 py-3">
              <span dir="ltr" lang="en" className="font-mono text-2xl font-semibold tracking-[0.2em] text-heading">{result.otp}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => void navigator.clipboard.writeText(result.otp).then(() => toast.success(tx("OTP copied.")))}>
                <Copy /> {tx("Copy")}
              </Button>
            </div>
          ) : null}
          <p className="text-[12px] text-muted-foreground">
            {tx("The code was also sent to you by notification and email, and stays on the request until the driver confirms it.")}
            {result.trackingId ? <> {tx("Tracking ID {id}.", { id: result.trackingId })}</> : null}
          </p>
          <DialogFooter>
            <Button type="button" onClick={onClose}>{tx("Done")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <FormModal
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={tx("Create pickup request")}
      description={tx("One request is sent to the warehouse for everything you tick. The driver collects from the pickup address on your profile and asks you for a one-time code.")}
      onSubmit={submit}
      submitting={saving}
      submitDisabled={picked.size === 0}
      submitLabel={picked.size > 1 ? tx("Request pickup for {count} products", { count: picked.size }) : tx("Request pickup")}
    >
      {ordered.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">{tx("No restock is marked ready to pick up yet. Mark an accepted restock as ready first.")}</p>
      ) : (
        <ul className="grid gap-2">
          {ordered.map((view) => (
            <li key={view.id}>
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3">
                <Checkbox
                  className="mt-0.5"
                  checked={picked.has(view.id)}
                  onCheckedChange={(checked) =>
                    setPicked((current) => {
                      const next = new Set(current);
                      if (checked === true) next.add(view.id);
                      else next.delete(view.id);
                      return next;
                    })
                  }
                />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-foreground">{view.productName || view.productId}</span>
                  <span className="block text-[12px] text-muted-foreground">
                    <span dir="ltr">{requestTitle(view)}</span> · {view.quantity === 1 ? tx("1 piece") : tx("{count} pieces", { count: view.quantity })}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {problem ? <p role="alert" className="text-[12px] text-destructive">{problem}</p> : null}
    </FormModal>
  );
}

/** Raise an enquiry on a completed restock: short or damaged pieces. */
export function EnquiryDialog({ view, onClose }: { view: RequestView | null; onClose: () => void }) {
  const [issueType, setIssueType] = useState("");
  const [affected, setAffected] = useState<number | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setIssueType("");
    setAffected(null);
    setImages([]);
    setProblem("");
  }, [view?.id]);

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const room = MAX_ENQUIRY_IMAGES - images.length;
    const chosen = Array.from(files).slice(0, room);
    if (files.length > room) toast.error(tx("Only {count} photos can be attached; the extra ones were left out.", { count: MAX_ENQUIRY_IMAGES }));
    setUploading(true);
    try {
      const urls: string[] = [];
      for (const file of chosen) urls.push(await uploadFile(file, "enquiries"));
      setImages((current) => [...current, ...urls]);
    } catch (error) {
      toast.error(tx("A photo was not uploaded: {reason}", { reason: message(error) }));
    } finally {
      setUploading(false);
    }
  }

  async function submit() {
    if (!view) return;
    const found = enquiryProblem({ issueType, affectedQty: affected, requestedQty: view.quantity });
    if (found || affected == null) {
      setProblem(found ?? tx("Enter the affected quantity."));
      return;
    }
    setSaving(true);
    try {
      await raiseEnquiry(view, { issueType, affectedQty: affected, images });
      toast.success(tx("Enquiry raised. Pieces now held as unavailable: {count}.", { count: affected }));
      onClose();
    } catch (error) {
      toast.error(tx("The enquiry was not raised: {reason}", { reason: message(error) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      open={view != null}
      onOpenChange={(open) => !open && onClose()}
      title={tx("Raise enquiry")}
      description={
        view
          ? tx("{id} · {product} · {count} requested. The affected pieces are taken out of stock and held as unavailable until the enquiry is closed.", { id: requestTitle(view), product: view.productName || view.productId, count: view.quantity })
          : undefined
      }
      onSubmit={submit}
      submitting={saving}
      submitDisabled={uploading}
      submitLabel={tx("Submit enquiry")}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label={tx("Issue type")} required value={issueType} onChange={setIssueType} options={ENQUIRY_ISSUES.map((value) => ({ value, label: tx(value) }))} />
        <NumberField label={tx("Affected quantity")} required integer min={1} max={view?.quantity || undefined} value={affected} onChange={setAffected} />
      </div>
      <Field label={tx("Photos")} hint={tx("Up to {count} photos (JPG or PNG).", { count: MAX_ENQUIRY_IMAGES })}>
        <div className="flex flex-wrap gap-2">
          {images.map((url) => (
            <span key={url} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={tx("Enquiry photo")} className="size-16 rounded-lg object-cover" />
              <button
                type="button"
                aria-label={tx("Remove photo")}
                className="absolute -end-1.5 -top-1.5 rounded-full bg-card p-0.5 text-muted-foreground shadow hover:text-destructive"
                onClick={() => setImages((current) => current.filter((item) => item !== url))}
              >
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          {images.length < MAX_ENQUIRY_IMAGES ? (
            <label className="flex size-16 cursor-pointer items-center justify-center rounded-lg border border-dashed border-border text-[12px] text-muted-foreground hover:bg-muted">
              {uploading ? "…" : tx("Add")}
              <input type="file" accept="image/png,image/jpeg" multiple className="sr-only" disabled={uploading} onChange={(event) => { void addPhotos(event.target.files); event.target.value = ""; }} />
            </label>
          ) : null}
        </div>
      </Field>
      {problem ? <p role="alert" className="text-[12px] text-destructive">{problem}</p> : null}
    </FormModal>
  );
}

/**
 * A super admin confirms a completed restock into stock. There are two answers
 * and no default: add the full requested quantity, or say it is already counted.
 * Damaged or missing pieces are not deducted here; an enquiry does that afterwards.
 */
export function ReceiveDialog({ view, onClose }: { view: RequestView | null; onClose: () => void }) {
  const [choice, setChoice] = useState<ReceiveChoice | null>(null);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const stockRow = useDocRow(INVENTORY, view?.inventoryDocId || null);
  const stockNow = stockRow.row ? Math.trunc(toNumber(stockRow.row.data.stock) ?? 0) : null;
  useEffect(() => {
    setChoice(null);
    setProblem("");
  }, [view?.id]);

  async function submit() {
    if (!view) return;
    const found = receiveChoiceProblem(choice);
    if (found || !choice) {
      setProblem(found ?? "");
      return;
    }
    setSaving(true);
    try {
      const added = await receiveIntoStock(view, choice);
      toast.success(added > 0 ? tx("Added {count} to stock. The app can sell them now.", { count: added }) : tx("Marked as already counted. Stock was not changed."));
      onClose();
    } catch (error) {
      toast.error(tx("Stock was not changed: {reason}", { reason: message(error) }));
    } finally {
      setSaving(false);
    }
  }

  const options: { value: ReceiveChoice; title: string; text: string }[] = view
    ? [
        { value: "add", title: tx("Add {count} to stock", { count: view.quantity }), text: tx("The full requested quantity is added to the stock the app sells from.") },
        { value: "counted", title: tx("Already counted, add nothing"), text: tx("These pieces are already included in the stock figure. Only the restock is marked as done.") },
      ]
    : [];

  return (
    <FormModal
      open={view != null}
      onOpenChange={(open) => !open && onClose()}
      title={tx("Add to stock")}
      description={
        view
          ? tx("{id} · {product}. The warehouse has stored this restock. This is done once and cannot be repeated.", { id: requestTitle(view), product: view.productName || view.productId })
          : undefined
      }
      onSubmit={submit}
      submitting={saving}
      submitDisabled={!choice}
      submitLabel={tx("Confirm")}
    >
      {view && mayAlreadyBeCounted(view) ? <p className="rounded-lg bg-tint-warning px-3 py-2 text-[12px] text-foreground">{olderRestockNote(stockNow)}</p> : null}
      {view && stockNow != null && !mayAlreadyBeCounted(view) ? <p className="text-[12px] text-muted-foreground">{tx("Stock the app sells from now: {count}.", { count: stockNow })}</p> : null}
      <div role="radiogroup" aria-label={tx("Add to stock")} className="grid gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={choice === option.value}
            onClick={() => {
              setChoice(option.value);
              setProblem("");
            }}
            className={cn("rounded-lg border p-3 text-start transition-colors", choice === option.value ? "border-primary bg-muted" : "border-border hover:bg-muted")}
          >
            <span className="block text-[13px] font-medium text-foreground">{option.title}</span>
            <span className="mt-0.5 block text-[12px] text-muted-foreground">{option.text}</span>
          </button>
        ))}
      </div>
      <p className="text-[12px] text-muted-foreground">{tx("If some pieces were damaged or missing, record them afterwards with an enquiry on this restock: the enquiry takes them out of stock again.")}</p>
      {problem ? <p role="alert" className="text-[12px] text-destructive">{problem}</p> : null}
    </FormModal>
  );
}
