/**
 * Meta Pixel shop events through `window.StoreOS.track`, the helper StoreOS
 * puts in `content_for_header` when the store has the Meta Pixel plugin.
 * Without the plugin it isn't there, and these calls do nothing.
 *
 * StoreOS already sends PageView, ViewContent, AddToCart, InitiateCheckout and
 * Purchase. This theme adds the events only it knows about: Search,
 * AddToWishlist, AddPaymentInfo and CompleteRegistration.
 * Docs: https://storeos.dev/docs/themes/contexts/shopper#meta-pixel-shop-events
 */
export function track(name, data) {
  try {
    const send = window.StoreOS?.track;
    return typeof send === "function" ? send(name, data) : "";
  } catch {
    return ""; // tracking must never break the shop
  }
}

/** Search, once, on `/search?q=…`. */
export function trackSearchPage() {
  if (!/^\/search\/?$/.test(location.pathname)) return;
  const q = new URLSearchParams(location.search).get("q")?.trim();
  if (q) track("search", { searchString: q });
}

/** AddToWishlist for a product the shopper just saved. */
export function trackAddToWishlist(product) {
  if (!product?._id) return;
  const id = String(product._id);
  const price = typeof product.price === "number" && !Number.isNaN(product.price) ? product.price : undefined;
  track("add_to_wishlist", {
    value: price,
    contentType: "product",
    contentName: product.title || undefined,
    contentIds: [id],
    contents: [{ id, quantity: 1, item_price: price }],
  });
}

/** AddPaymentInfo when the shopper places the order, before the request. */
export function trackAddPaymentInfo(cart) {
  const contents = (cart?.lineItems || [])
    .filter((item) => item && item.productId && !item.offerId)
    .map((item) => ({
      id: item.variantId ? `${item.productId}:${item.variantId}` : item.productId,
      quantity: item.quantity || 1,
      item_price: typeof item.product?.unitPrice === "number" ? item.product.unitPrice : undefined,
    }));
  if (!contents.length) return;
  track("add_payment_info", {
    value: typeof cart.subTotalAmount === "number" ? cart.subTotalAmount : undefined,
    contentType: "product",
    contents,
  });
}
