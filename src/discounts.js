/**
 * Store discounts (Marketing → Discounts) for Fluid themes. Shared, unchanged,
 * by every StoreOS Fluid theme: copy this file as is.
 *
 * `Alpine.store("discounts")` keeps:
 * - `offers`: automatic offers from `GET /api/v1/discounts/offers`, for
 *   product badges and the free-delivery bar.
 * - `preview`: `POST /api/v1/orders/discounts/preview` for the current cart,
 *   delivery area and entered code. It runs every automatic discount (amount
 *   off products or the order, buy X get Y, free delivery) plus the code, the
 *   same way the order is created, so cart and checkout totals match the order.
 *
 * Register it after the cart store:
 *   Alpine.store("discounts", createDiscountsStore());
 */

const OFFER_TYPES_ON_PRODUCTS = new Set(["PRODUCT_AMOUNT", "BUY_X_GET_Y"]);

function cartStore() {
  return window.Alpine?.store?.("cart");
}

function selectionMatches(selection, productId, collectionIds) {
  if (!selection || !selection.scope || selection.scope === "ALL") return true;
  if (selection.scope === "PRODUCTS") {
    return (selection.productIds || []).includes(productId);
  }
  return (selection.collectionIds || []).some((id) => collectionIds.includes(id));
}

function asIds(value) {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value === "string") return value.split(",").map((id) => id.trim()).filter(Boolean);
  return [];
}

function regionAllowed(offer, area) {
  const regions = offer.freeShipping?.deliveryRegions || [];
  if (regions.length === 0) return true;
  const wanted = String(area || "").trim().toLowerCase();
  return Boolean(wanted) && regions.some((region) => region.trim().toLowerCase() === wanted);
}

export function createDiscountsStore() {
  return {
    offers: [],
    preview: null,
    /** Code the shopper applied; sent with the order. */
    code: null,
    /** Delivery area and sub-area, set by the checkout. Free delivery depends on them. */
    area: "",
    subArea: "",
    /** The checkout always previews; elsewhere only when the store has offers. */
    checkout: false,
    _request: 0,
    _timer: null,

    init() {
      void this.loadOffers();
      const Alpine = window.Alpine;
      Alpine.effect(() => {
        const cart = cartStore();
        // Read everything the preview depends on, so the effect re-runs on change.
        JSON.stringify([
          (cart?.lineItems || []).map((line) => [line.productId, line.variantId || "", line.quantity]),
          this.code,
          this.area,
          this.subArea,
          this.checkout,
          this.offers.length,
        ]);
        // Outside the effect, so the state the preview writes isn't tracked.
        queueMicrotask(() => this._schedule());
      });
    },

    async loadOffers() {
      try {
        const res = await cartStore().api("/api/v1/discounts/offers");
        if (!res.ok) return;
        const data = await res.json();
        this.offers = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
      } catch {
        this.offers = [];
      }
    },

    _lines() {
      return (cartStore()?.lineItems || []).map((line) => ({
        productId: line.productId,
        variantId: line.variantId || undefined,
        quantity: line.quantity,
      }));
    },

    _body(code) {
      return JSON.stringify({
        lineItems: this._lines(),
        code: code || undefined,
        deliveryArea: this.area || undefined,
        deliverySubArea: this.subArea || undefined,
      });
    },

    async _fetch(code) {
      const res = await cartStore().api("/api/v1/orders/discounts/preview", {
        method: "POST",
        body: this._body(code),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(payload?.message || "Could not check discounts.");
      }
      return payload;
    },

    _schedule() {
      clearTimeout(this._timer);
      const wanted = this._lines().length > 0 && (this.checkout || this.code || this.offers.length > 0);
      if (!wanted) {
        this._request++;
        this.preview = null;
        return;
      }
      const request = ++this._request;
      this._timer = setTimeout(async () => {
        try {
          const result = await this._fetch(this.code);
          if (request === this._request) this.preview = result;
        } catch {
          if (request === this._request) this.preview = null;
        }
      }, 250);
    },

    /** Check a code against the cart; keeps it when it applies. */
    async applyCode(raw) {
      const code = String(raw || "").trim();
      if (!code) return { applied: false, message: "Enter a code." };
      try {
        const result = await this._fetch(code);
        if (!result?.code) {
          return { applied: false, message: result?.codeError || "This code isn't valid." };
        }
        this._request++;
        this.preview = result;
        this.code = result.code;
        return { applied: true, code: result.code };
      } catch (error) {
        return {
          applied: false,
          message: error instanceof Error ? error.message : "Could not check the code.",
        };
      }
    },

    removeCode() {
      this.code = null;
    },

    get applications() {
      return this.preview?.applications || [];
    },

    get hints() {
      return this.preview?.hints || [];
    },

    get discountTotal() {
      return Number(this.preview?.discountTotal) || 0;
    },

    get shippingDiscount() {
      return Number(this.preview?.shippingDiscount) || 0;
    },

    /** The applied code, or null when the cart changed and it no longer applies. */
    get appliedCode() {
      return this.code && this.preview?.code ? this.preview.code : null;
    },

    /** Amount saved by the entered code alone. */
    get codeAmount() {
      return this.applications
        .filter((application) => application.method === "CODE")
        .reduce((sum, application) => sum + (Number(application.amount) || 0), 0);
    },

    /** Why an applied code stopped applying (e.g. the cart changed). */
    get codeError() {
      return this.code && this.preview && !this.preview.code ? this.preview.codeError || null : null;
    },

    /** Savings and nudges for the cart: everything except free delivery. */
    get cartApplications() {
      return this.applications.filter((application) => application.type !== "FREE_SHIPPING");
    },

    get cartHints() {
      return this.hints.filter((hint) => hint.type !== "FREE_SHIPPING");
    },

    /** Automatic offers that include a product: amount off, buy X get Y. */
    productOffers(productId, collectionIds) {
      const id = String(productId || "");
      const collections = asIds(collectionIds);
      return this.offers.filter((offer) => {
        if (!OFFER_TYPES_ON_PRODUCTS.has(offer.type)) return false;
        if (offer.type === "PRODUCT_AMOUNT") return selectionMatches(offer.appliesTo, id, collections);
        const rule = offer.buyXGetY;
        return Boolean(rule) && (selectionMatches(rule.buys, id, collections) || selectionMatches(rule.gets, id, collections));
      });
    },

    /** Badge text for a product card, e.g. "Buy 1 Get 1" or "20% off". */
    badge(productId, collectionIds) {
      return this.productOffers(productId, collectionIds)[0]?.badgeLabel || "";
    },

    /**
     * Free-delivery progress for a cart subtotal: `{ remaining, percent }`, or
     * null when the store has no free-delivery offer for the area.
     */
    freeShipping(subtotal) {
      const amount = Number(subtotal) || 0;
      const thresholds = this.offers
        .filter((offer) => offer.type === "FREE_SHIPPING" && regionAllowed(offer, this.area))
        .map((offer) => {
          const requirement = offer.minimumRequirement;
          if (requirement?.type === "AMOUNT") return Number(requirement.value) || 0;
          return requirement?.type === "QUANTITY" ? null : 0;
        })
        .filter((value) => value != null);
      if (thresholds.length === 0 || amount <= 0) return null;
      const threshold = Math.min(...thresholds);
      const remaining = Math.max(0, threshold - amount);
      const percent = threshold > 0 ? Math.min(100, Math.round((amount / threshold) * 100)) : 100;
      return { remaining, percent };
    },
  };
}
