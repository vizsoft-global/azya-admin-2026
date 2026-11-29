/**
 * The Store Valley link as a timeline: for each delivery activity, every step
 * between the six parties, with the real function, collection and address
 * names. Text between backticks is shown as code. The step texts are a
 * technical reference and are kept in English.
 */

export const LANES = ["Customer app", "Admin panel", "Firestore", "Cloud Functions", "Store Valley API", "Driver"] as const;
export const LANE_LINES = [["Customer", "app"], ["Admin", "panel"], ["Firestore", "database"], ["Cloud", "Functions"], ["Store Valley", "API"], ["Driver"]];

export type StepKind = "db" | "trig" | "api" | "hook" | "phys";
/** `a` and `b` are lane numbers: where the step starts and where it lands. */
export type Step = { a: number; b: number; k: StepKind; t: string; d: string };
export type Activity = { id: string; name: string; about: string; fail: string; steps: Step[] };

export const KIND_COLOR: Record<StepKind, string> = { db: "#8a6be8", trig: "#c99a1e", api: "#2f9be0", hook: "#e0703a", phys: "#1fa776" };

const APP = 0, PANEL = 1, DB = 2, FN = 3, SV = 4, DRV = 5;

export const ACTS: Activity[] = [
    {
      id: "warehouse", name: "Warehouse delivery",
      about: "A paid order holds a ready-made item kept in Store Valley's warehouse. Everything is automatic.",
      fail: "If Store Valley refuses or is unreachable, the job is marked `failed`. `sweepStoreValleyDeliveryJobs` runs every 5 minutes and retries up to 3 times; after that a super admin presses Retry.",
      steps: [
        { a: APP, b: DB, k: "db", t: "Customer pays", d: "The order's `payment_status` becomes `CAPTURED` in `orders`." },
        { a: DB, b: FN, k: "trig", t: "Stock is reserved", d: "The order write fires `reserveWarehouseStockOnOrder`. It reserves the units and sets `inventory_reservation_status` to `reserved`, or `stock_failed` if there are not enough." },
        { a: FN, b: DB, k: "db", t: "A delivery job is queued", d: "A to-do record `store_valley_delivery_jobs/<order>-RM` is written with status `queued`." },
        { a: DB, b: FN, k: "trig", t: "The job is claimed", d: "`onStoreValleyDeliveryJobWrite` picks it up, marks it `processing` and holds it for 120 seconds so no second worker takes it." },
        { a: FN, b: SV, k: "api", t: "Ask first, then create", d: "`GET /orders/<order>-RM` checks whether it already exists, so a retry never books twice. If not, `POST /orders` sends the address, items, pickup location `WH-KWT-MAIN`, and asks for code, photo and signature proof. The key travels in the `x-api-key` header." },
        { a: SV, b: FN, k: "api", t: "Store Valley accepts", d: "The answer carries Store Valley's `order_id`, which becomes the tracking number." },
        { a: FN, b: DB, k: "db", t: "Everything is recorded", d: "A `delivery` record, a `logistics_response` snapshot and an entry in the order's `delivery_info_list`. The 6-digit handover code goes to the private `store_valley_codes` and is emailed to the customer. The job becomes `requested`." },
        { a: SV, b: DRV, k: "phys", t: "A driver is assigned", d: "Store Valley gives the delivery to a driver, who collects the parcel from the warehouse." },
        { a: SV, b: FN, k: "hook", t: "Update: assigned, then out for delivery", d: "Store Valley calls `storeValleyWebhook`. The headers `x-storevalley-signature` and `x-storevalley-signature-timestamp` are checked against the shared secret, and a repeated `event_id` is ignored." },
        { a: DRV, b: SV, k: "phys", t: "Handover at the door", d: "The customer tells the driver the 6-digit code. Store Valley only completes the delivery if it matches, and stores a photo and signature." },
        { a: SV, b: FN, k: "hook", t: "Update: delivered", d: "The webhook carries the code check result and the proof links." },
        { a: FN, b: DB, k: "db", t: "The order shows delivered", d: "The `delivery` record, the order's `delivery_info_list`, `ready_shipping_request_status` and `order_status` are updated. A separate stock update lowers the count in `store_valley_inventory`." },
        { a: DB, b: APP, k: "db", t: "The customer sees it", d: "The app reads the order and shows the new tracking status." }
      ]
    },
    {
      id: "pickup", name: "Designer pickup",
      about: "A paid order holds a custom-made item, or a ready-made item the designer keeps. It starts when the designer marks the item ready.",
      fail: "Store Valley's service has no cancel for a pickup. To cancel one, staff ask Store Valley directly and then record it on the order.",
      steps: [
        { a: APP, b: DB, k: "db", t: "Customer pays", d: "`payment_status` becomes `CAPTURED`. Nothing is sent yet: the item is still with the designer." },
        { a: PANEL, b: DB, k: "phys", t: "Designer marks the item ready", d: "In the admin panel the designer presses Mark ready for pickup. The item's `product_pickup_info.status` becomes `Ready to Pickup`, with the pickup address." },
        { a: DB, b: FN, k: "trig", t: "A pickup job is queued", d: "The order write fires `enqueueStoreValleyDeliveriesOnOrder`, which writes one job per designer: `<order>-CM-<designerUid>`." },
        { a: FN, b: SV, k: "api", t: "Ask first, then create", d: "`GET /pickup-requests/PKP-<order>-CM-<uid>`, then `POST /pickup-requests` with the designer's `DSN-` id and pickup address, the customer's address, the items, and a `pickup_purpose` of `designer_order_fulfillment` or `custom_made_fulfillment`." },
        { a: SV, b: FN, k: "api", t: "Store Valley accepts", d: "The answer carries a `request_id` and the `delivery_order_id` of the delivery linked to it. That id becomes the tracking number." },
        { a: FN, b: DB, k: "db", t: "Everything is recorded", d: "The item becomes `processing` with its tracking number, an entry of type `custom` joins `delivery_info_list`, and the code is stored and emailed to the customer." },
        { a: SV, b: FN, k: "hook", t: "Update: request created, pickup scheduled", d: "Signed webhooks with status `request_created`, then `pickup_scheduled` once a driver is assigned." },
        { a: DRV, b: SV, k: "phys", t: "Driver collects from the designer", d: "The designer hands the item over and signs." },
        { a: SV, b: FN, k: "hook", t: "Update: pickup completed", d: "Status `pickup_completed`. From here the pickup can no longer be cancelled." },
        { a: DRV, b: SV, k: "phys", t: "Handover at the door", d: "The customer gives the 6-digit code to the driver." },
        { a: SV, b: FN, k: "hook", t: "Update: delivered", d: "The webhook carries the code check and proof." },
        { a: FN, b: DB, k: "db", t: "The order is updated", d: "`custom_shipping_request_status` and `order_status` change. An order with both warehouse and designer items shows delivered only when both are finished. Warehouse stock does not change." }
      ]
    },
    {
      id: "restock", name: "Restock into the warehouse",
      about: "New stock is collected from a designer and stored in the warehouse. Staff start it from Inventory, Restock.",
      fail: "If an update is missed, staff press Refresh from warehouse on the request, which asks Store Valley directly.",
      steps: [
        { a: PANEL, b: DB, k: "phys", t: "Staff approve the restock", d: "The restock request in `inventorymovementlog` is approved and the designer marks it ready." },
        { a: PANEL, b: FN, k: "trig", t: "Staff book the pickup", d: "The panel calls the staff-only function `storeValleyProxy`. The browser never holds Store Valley's key." },
        { a: FN, b: SV, k: "api", t: "Create the intake request", d: "`POST /warehouse-intake-requests` with the designer, product, SKU and quantity. Only allow-listed addresses can be called through the proxy." },
        { a: SV, b: FN, k: "api", t: "Store Valley accepts", d: "The answer carries the request id. The back office makes the 6-digit code." },
        { a: FN, b: DB, k: "db", t: "Request and code are saved", d: "The tracking number goes on the restock request and a `delivery` record. The code goes to `store_valley_codes` and is sent to the designer." },
        { a: SV, b: FN, k: "hook", t: "Update: intake created, pickup scheduled", d: "Signed webhooks with status `intake_created`, then `pickup_scheduled`." },
        { a: DRV, b: SV, k: "phys", t: "Driver collects from the designer", d: "The designer gives the code to the driver. A wrong code is refused." },
        { a: SV, b: FN, k: "hook", t: "Update: checked and stored", d: "`pickup_completed`, then `verification_passed` after the warehouse checks the units, then `stored` when they are on the shelf." },
        { a: FN, b: DB, k: "db", t: "The restock is completed", d: "On `stored` the webhook runs `completeRestockOnStored`. A stock update raises the count in `store_valley_inventory`." },
        { a: PANEL, b: DB, k: "phys", t: "Staff add it to sellable stock", d: "Staff press Add to stock once on the stored restock. That raises `inventory.stock`, the number the customer app sells from." }
      ]
    },
    {
      id: "return", name: "Customer return",
      about: "An item is collected back from a customer. Staff start it from Order, Returns.",
      fail: "A return to the wrong location is refused by Store Valley: the item must go back to where it originally came from.",
      steps: [
        { a: APP, b: DB, k: "db", t: "Customer asks to return", d: "A record is written to `return_requests`, linked to the order." },
        { a: PANEL, b: DB, k: "phys", t: "Staff accept the return", d: "A staff member accepts it in Order, Returns, with a reason." },
        { a: PANEL, b: FN, k: "trig", t: "Staff book the collection", d: "The panel calls `storeValleyProxy`, after first checking that the request does not already exist." },
        { a: FN, b: SV, k: "api", t: "Create the return request", d: "`POST /return-requests` with the customer's pickup address. The destination is the original source: the warehouse or the designer." },
        { a: SV, b: FN, k: "api", t: "Store Valley accepts", d: "The answer carries the request id. The back office makes the 6-digit code." },
        { a: FN, b: DB, k: "db", t: "Request and code are saved", d: "The tracking number goes on the return and a `delivery` record. The code is sent to the customer." },
        { a: SV, b: FN, k: "hook", t: "Update: return initiated", d: "Signed webhook with status `return_initiated`, then `pickup_scheduled`." },
        { a: DRV, b: SV, k: "phys", t: "Driver collects from the customer", d: "The customer gives the code. The driver takes a condition photo and a signature." },
        { a: SV, b: FN, k: "hook", t: "Update: verified, then completed", d: "`verification_passed`, or `verification_failed` for a damaged, missing or wrong item, then `return_completed`." },
        { a: FN, b: DB, k: "db", t: "The return is updated", d: "`patchShopperReturnLogistics` writes the status onto `return_requests`. For a warehouse return a stock update adds the unit back to `store_valley_inventory`." }
      ]
    },
    {
      id: "cancel", name: "Cancel a warehouse delivery",
      about: "The only thing Azyaa can cancel through the link, and only before the driver has collected the parcel.",
      fail: "Store Valley refuses the cancel once the delivery is out for delivery. Pickups, restocks and returns cannot be cancelled through the link at all.",
      steps: [
        { a: PANEL, b: FN, k: "trig", t: "Super admin presses Cancel delivery", d: "On the order screen. The panel calls `storeValleyProxy`." },
        { a: FN, b: SV, k: "api", t: "Ask Store Valley to cancel", d: "`DELETE /orders/<tracking>`. Allowed only while the delivery is `pending`, `confirmed`, `ready` or `assigned`." },
        { a: SV, b: FN, k: "api", t: "Store Valley confirms", d: "A success answer means the driver will not collect it. A refusal leaves everything unchanged." },
        { a: PANEL, b: DB, k: "db", t: "The order is marked", d: "The entry in `delivery_info_list` and the `delivery` record become `cancelled`, and `ready_shipping_request_status` becomes `cancelled`. `order_status` is not touched." },
        { a: SV, b: FN, k: "hook", t: "Update: cancelled", d: "Store Valley also sends a signed `cancelled` webhook, which writes the same status." },
        { a: PANEL, b: DB, k: "phys", t: "Staff decide what happens next", d: "The items are not sent again by themselves. Staff release the reserved stock, or use Request shipping by hand to send them again under the next number." }
      ]
    }
  ];
