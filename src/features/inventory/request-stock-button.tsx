"use client";

import { useState } from "react";
import { PackagePlus } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import { tx } from "@/lib/i18n/tx";
import { useRoleScope } from "@/lib/use-role-scope";
import type { Row } from "./model";
import { AddRequestDialog } from "./request-dialogs";
import { stockRequestProblem } from "./requests";

/**
 * "Request stock" on a product's own page: opens "Add request" with that
 * product already chosen. Shown only to someone who may open Inventory, and
 * only for a product a request can be raised for.
 */
export function RequestStockButton({ product, variant = "outline", size, className }: { product: Row | null; variant?: "default" | "outline"; size?: "sm" | "default"; className?: string }) {
  const scope = useRoleScope();
  const { allowed } = useAuth();
  const [open, setOpen] = useState(false);
  if (!product || !allowed("inventory") || stockRequestProblem(scope, product)) return null;
  return (
    <>
      <Button type="button" variant={variant} size={size} className={className} onClick={() => setOpen(true)}>
        <PackagePlus /> {tx("Request stock")}
      </Button>
      <AddRequestDialog open={open} onOpenChange={setOpen} fixedProductId={product.id} />
    </>
  );
}
