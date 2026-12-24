import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  Layers,
  Lock,
  ShieldCheck,
  Truck,
  CreditCard,
  Loader2,
  Tag,
  CheckCircle2,
  X,
  Banknote,
  Zap,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { useCartStore } from "@/stores/cart-store";
import { formatPrice } from "@/lib/catalog";
import {
  placeOrder,
  createOnlineOrder,
  verifyOnlineOrderPayment,
  recordPaymentFailure,
} from "@/lib/orders.functions";
import {
  validateCouponCode,
  getPublicCheckoutOffers,
  type PublicCheckoutOffersResponse,
} from "@/lib/coupons.functions";
import { formatInrAmount, fromPaise, normalizeCouponCode, toPaise } from "@/lib/coupon-engine";
import {
  clearClickedRecommendationAttribution,
  getClickedRecommendationSource,
} from "@/lib/rec-attribution";
import { TierProgressBar } from "@/components/coupons/tier-progress-bar";
import { OffersDrawerModal } from "@/components/coupons/offers-drawer-modal";
import {
  trackCheckoutStarted,
  trackCouponApplied,
  trackPaymentInitiated,
} from "@/lib/visitor-tracker";
import { trackMetaInitiateCheckout, trackMetaPurchase } from "@/lib/meta-pixel";
import { getShippingEstimate } from "@/lib/shipping.functions";
import { useAuth } from "@/hooks/use-auth";
import { usePublishedWebsiteConfig } from "@/hooks/use-website-config";
import { getPublicBundles } from "@/lib/bundles.functions";
import { calculateBundleDiscounts, calculateGstAmount } from "@/lib/promotions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/checkout")({
  component: CheckoutPage,
  head: () => ({
    meta: [
      { title: "Secure Checkout | RIOTOUS Official Streetwear Store" },
      { name: "robots", content: "noindex, nofollow" },
      {
        name: "description",
        content: "Review your bag, enter your shipping address and place your RIOTOUS order.",
      },
      { property: "og:title", content: "Secure Checkout | RIOTOUS Official Streetwear Store" },
      {
        property: "og:description",
        content: "Review your order and place it in a few seconds.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(false);
      return;
    }
    if ((window as any).Razorpay) {
      resolve(true);
      return;
    }
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      if ((window as any).Razorpay) {
        resolve(true);
        return;
      }
      existing.addEventListener("load", () => resolve(true), { once: true });
      existing.addEventListener("error", () => resolve(false), { once: true });
      setTimeout(() => resolve(Boolean((window as any).Razorpay)), 6000);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    const timer = setTimeout(() => {
      resolve(Boolean((window as any).Razorpay));
    }, 8000);
    script.onload = () => {
      clearTimeout(timer);
      resolve(true);
    };
    script.onerror = () => {
      clearTimeout(timer);
      resolve(false);
    };
    document.body.appendChild(script);
  });
}

function CheckoutPage() {
  const navigate = useNavigate();
  const { items, isLoading, isSyncing, clearCart } = useCartStore();
  const { user } = useAuth();
  const { config } = usePublishedWebsiteConfig();
  const { data: activeBundles = [] } = useQuery({
    queryKey: ["public", "active-bundles"],
    queryFn: () => getPublicBundles(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const placeOrderFn = useServerFn(placeOrder);
  const createOnlineOrderFn = useServerFn(createOnlineOrder);
  const verifyPaymentFn = useServerFn(verifyOnlineOrderPayment);
  const recordFailureFn = useServerFn(recordPaymentFailure);
  const validateCouponFn = useServerFn(validateCouponCode);
  const validateCouponFnRef = useRef(validateCouponFn);
  validateCouponFnRef.current = validateCouponFn;
  const getCheckoutOffersFn = useServerFn(getPublicCheckoutOffers);
  const getShippingEstimateFn = useServerFn(getShippingEstimate);

  const [paymentMethod, setPaymentMethod] = useState<"ONLINE" | "COD">("ONLINE");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [pincode, setPincode] = useState("");
  const [shippingQuote, setShippingQuote] = useState<{
    isServiceable: boolean;
    availableCouriers: any[];
    cheapestRate: number;
    fastestDays: number;
    recommendedCourier?: any;
  } | null>(null);
  const [checkingServiceability, setCheckingServiceability] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [placingText, setPlacingText] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  // Coupon state
  const [couponInput, setCouponInput] = useState("");
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [applyingCode, setApplyingCode] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [offersModalOpen, setOffersModalOpen] = useState(false);
  const [manualCouponMode, setManualCouponMode] = useState(false);
  const [optedOutTierCode, setOptedOutTierCode] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    id: string;
    code: string;
    name: string;
    discountType: string;
    discountValue: number;
    discountAmount: number;
    discountPaise?: number;
    eligibleSubtotal: number;
    finalSubtotal: number;
    allowStacking?: boolean;
    message: string;
  } | null>(null);
  const [debouncedEmail, setDebouncedEmail] = useState("");
  const couponRecheckSeqRef = useRef(0);

  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    phone?: string;
    address?: string;
    pincode?: string;
  }>({});
  const clearFieldError = (f: string) =>
    setFieldErrors((prev) => (prev[f as keyof typeof prev] ? { ...prev, [f]: undefined } : prev));

  useEffect(() => {
    setMounted(true);
    // Preload Razorpay Checkout script
    loadRazorpayScript().catch(() => {});

    // Prefill saved address from previous visit if available
    try {
      const saved = localStorage.getItem("riotous_saved_checkout_address");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.name) setName((v) => v || parsed.name);
        if (parsed.email) setEmail((v) => v || parsed.email);
        if (parsed.phone) setPhone((v) => v || parsed.phone);
        if (parsed.address) setAddress((v) => v || parsed.address);
        if (parsed.pincode) setPincode((v) => v || parsed.pincode);
      }
    } catch {
      /* ignore corrupted saved checkout address */
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    setEmail((v) => v || user.email || "");
    setName((v) => v || ((user.user_metadata?.full_name as string | undefined) ?? ""));
  }, [user]);

  const safeItems = Array.isArray(items) ? items : [];
  const displayItems = mounted ? safeItems : [];
  const effectiveCustomerEmail = (email || user?.email || "").trim().toLowerCase() || null;
  const effectiveCustomerId = user?.id || null;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedEmail(effectiveCustomerEmail || "");
    }, 350);
    return () => clearTimeout(timer);
  }, [effectiveCustomerEmail]);

  const cartItemsSignature = displayItems
    .map((i) => `${i.productId || ""}:${i.productHandle || ""}:${i.quantity}:${i.price?.amount || "0"}`)
    .join("|");

  const currency = displayItems[0]?.price?.currencyCode ?? "INR";
  const subtotalPaise = displayItems.reduce(
    (s, i) => s + toPaise(i?.price?.amount || 0) * Math.max(0, Math.floor(Number(i?.quantity) || 0)),
    0,
  );
  const subtotal = fromPaise(subtotalPaise);

  const subtotalAmount = subtotal;
  const bundleRes = calculateBundleDiscounts(displayItems, activeBundles);
  const bundleDiscountPaise = Math.min(subtotalPaise, toPaise(bundleRes?.discountAmount || 0));
  const bundleDiscount = fromPaise(bundleDiscountPaise);
  const remainingAfterPromosPaise = Math.max(0, subtotalPaise - bundleDiscountPaise);
  const remainingAfterPromos = fromPaise(remainingAfterPromosPaise);
  const rawCouponPaise = appliedCoupon
    ? Number.isFinite(Number(appliedCoupon.discountPaise))
      ? Number(appliedCoupon.discountPaise)
      : toPaise(appliedCoupon.discountAmount)
    : 0;
  const couponDiscountPaise = appliedCoupon ? Math.min(remainingAfterPromosPaise, Math.max(0, rawCouponPaise)) : 0;
  const couponDiscount = fromPaise(couponDiscountPaise);
  const safeDiscountPaise = Math.min(subtotalPaise, bundleDiscountPaise + couponDiscountPaise);
  const safeDiscountAmount = fromPaise(safeDiscountPaise);
  const totalDiscount = safeDiscountAmount;

  const finalSubtotalPaise = Math.max(0, subtotalPaise - safeDiscountPaise);
  const finalSubtotal = fromPaise(finalSubtotalPaise);
  const baseShipping = Number.isFinite(Number(shippingQuote?.cheapestRate)) ? Number(shippingQuote?.cheapestRate) : 79;
  const shippingAmount = finalSubtotal >= 1999 || finalSubtotal === 0 ? 0 : baseShipping;
  const shipping = shippingAmount;
  const shippingPaise = toPaise(shippingAmount);
  const taxAmount = calculateGstAmount(finalSubtotal);
  const taxPaise = toPaise(taxAmount);
  const finalAmount = fromPaise(Math.max(0, finalSubtotalPaise + shippingPaise + taxPaise));
  const total = finalAmount;

  const couponCheckItems = displayItems.map((i) => ({
    productId: i.productId,
    productHandle: i.productHandle || null,
    quantity: i.quantity,
    price: parseFloat(i.price.amount),
    productName: i.productTitle,
    variantId: i.variantId,
  }));
  const couponCheckItemsRef = useRef(couponCheckItems);
  couponCheckItemsRef.current = couponCheckItems;

  // Fetch public Available Coupons + Tier Campaign Progress evaluated dynamically against current bag & customer identity
  const {
    data: offersData,
    isLoading: loadingAvailableCoupons,
  } = useQuery<PublicCheckoutOffersResponse>({
    queryKey: [
      "public",
      "checkout-offers",
      cartItemsSignature,
      remainingAfterPromos,
      debouncedEmail,
      effectiveCustomerId || "",
      bundleDiscount > 0,
    ],
    queryFn: () =>
      getCheckoutOffersFn({
        data: {
          subtotal: remainingAfterPromos,
          items: couponCheckItems,
          customerEmail: debouncedEmail || null,
          customerId: effectiveCustomerId,
          surface: "checkout",
          hasIncompatiblePromoActive: bundleDiscount > 0,
        },
      }),
    enabled: mounted && displayItems.length > 0,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!mounted || displayItems.length === 0) return;
    trackCheckoutStarted({
      cartValue: subtotalAmount,
      cartItemsCount: displayItems.reduce((s, i) => s + i.quantity, 0),
      cartItems: displayItems.slice(0, 15).map((i) => ({
        productId: i.productId || i.productHandle,
        title: i.productTitle,
        size: i.selectedOptions.find((o) => o.name.toLowerCase() === "size")?.value ?? null,
        color: i.selectedOptions.find((o) => o.name.toLowerCase() === "color")?.value ?? null,
        qty: i.quantity,
        price: parseFloat(i.price.amount) || 0,
      })),
    });
    trackMetaInitiateCheckout({
      value: finalAmount > 0 ? finalAmount : subtotalAmount,
      currency,
      items: displayItems.map((i) => ({
        id: i.productId || i.productHandle || i.variantId,
        quantity: Math.max(1, Math.floor(Number(i.quantity) || 1)),
        price: parseFloat(i.price.amount) || 0,
      })),
    });
  }, [mounted, displayItems.length, subtotalAmount, finalAmount, currency]);

  const availableCheckoutCoupons = offersData?.coupons ?? [];
  const tierProgress = offersData?.tierProgress ?? null;
  const recommendedTierCode = offersData?.recommendedTierCode ?? null;
  const recommendedTierDiscount = offersData?.recommendedTierDiscount ?? 0;

  // Automatically re-evaluate applied coupon whenever cart contents, quantities, promos, or customer identity change
  const appliedCode = appliedCoupon?.code ?? null;
  const cartItemCount = displayItems.length;
  useEffect(() => {
    if (!mounted) return;
    if (!appliedCode) return;

    if (cartItemCount === 0) {
      setAppliedCoupon(null);
      return;
    }

    const seq = ++couponRecheckSeqRef.current;
    let active = true;

    const recheck = async () => {
      try {
        const res = await validateCouponFnRef.current({
          data: {
            code: appliedCode,
            subtotal: remainingAfterPromos,
            items: couponCheckItemsRef.current,
            customerEmail: debouncedEmail || null,
            customerId: effectiveCustomerId,
            hasIncompatiblePromoActive: bundleDiscount > 0,
          },
        });

        if (!active || seq !== couponRecheckSeqRef.current) return;

        if (!res.ok) {
          const reason = res.error || "No longer eligible for your current bag.";
          setAppliedCoupon(null);
          setManualCouponMode(false);
          setCouponError(`Coupon ${appliedCode} removed: ${reason}`);
          toast.error(`Coupon ${appliedCode} removed: ${reason}`);
          return;
        }

        setAppliedCoupon((prev) => {
          if (!prev || prev.code !== res.coupon.code) return prev;
          if (
            prev.discountAmount === res.coupon.discountAmount &&
            prev.discountPaise === res.coupon.discountPaise &&
            prev.eligibleSubtotal === res.coupon.eligibleSubtotal &&
            prev.finalSubtotal === res.coupon.finalSubtotal &&
            prev.message === res.coupon.message
          ) {
            return prev;
          }
          return res.coupon;
        });
      } catch {
        // Keep previous state on transient network glitch; server order placement still validates authoritatively
      }
    };

    recheck();
    return () => {
      active = false;
    };
  }, [
    mounted,
    appliedCode,
    cartItemCount,
    cartItemsSignature,
    remainingAfterPromos,
    debouncedEmail,
    effectiveCustomerId,
    bundleDiscount,
  ]);

  // Check delivery serviceability & calculate dynamic shipping rates
  useEffect(() => {
    const pin = pincode.trim() || (address.match(/\b([1-9][0-9]{5})\b/)?.[1] ?? "");
    if (!/^[1-9][0-9]{5}$/.test(pin)) {
      setShippingQuote(null);
      return;
    }

    let isMounted = true;
    const fetchQuote = async () => {
      setCheckingServiceability(true);
      try {
        const quote = await getShippingEstimateFn({
          data: {
            pincode: pin,
            weightGrams: Math.max(displayItems.length * 400, 500),
            isCod: paymentMethod === "COD",
            orderValue: finalSubtotal,
          },
        });
        if (isMounted) {
          setShippingQuote(quote);
        }
      } catch (err) {
        console.warn("[Checkout] Serviceability check error:", err);
      } finally {
        if (isMounted) setCheckingServiceability(false);
      }
    };

    const debounceTimer = setTimeout(fetchQuote, 400);
    return () => {
      isMounted = false;
      clearTimeout(debounceTimer);
    };
  }, [pincode, address, paymentMethod, finalSubtotal, displayItems.length]);

  const applyCoupon = async (codeOverride?: string, source: "manual" | "auto" = "manual") => {
    const targetRaw = codeOverride ?? couponInput;
    const clean = normalizeCouponCode(targetRaw);
    if (!clean) {
      setCouponError("Please enter a coupon code.");
      return;
    }

    if (appliedCoupon?.code === clean) {
      setCouponError(null);
      return;
    }

    if (source === "manual") {
      setApplyingCoupon(true);
      setApplyingCode(clean);
      setCouponError(null);
    }

    try {
      const res = await validateCouponFnRef.current({
        data: {
          code: clean,
          subtotal: remainingAfterPromos,
          items: couponCheckItemsRef.current,
          customerEmail: (email || user?.email || "").trim() || null,
          customerId: user?.id || null,
          hasIncompatiblePromoActive: bundleDiscount > 0,
        },
      });

      if (!res.ok) {
        // Replace existing coupon ONLY after new code validates
        if (source === "manual") {
          setCouponError(res.error || "Invalid coupon code.");
          toast.error(res.error || "Invalid coupon code.");
        }
        return;
      }

      const previousCode = appliedCoupon?.code;
      setAppliedCoupon(res.coupon);
      setManualCouponMode(source === "manual");
      if (source === "manual") {
        setOptedOutTierCode(null);
      }
      trackCouponApplied({
        couponCode: res.coupon.code,
        discountAmount: res.coupon.discountAmount,
        cartValue: subtotalAmount,
      });
      if (!codeOverride) setCouponInput("");
      setCouponError(null);
      toast.success(
        source === "auto"
          ? `Tier reward ${res.coupon.code} applied automatically (${res.coupon.message})`
          : previousCode
            ? `Replaced ${previousCode} with ${res.coupon.code} (${res.coupon.message})`
            : res.coupon.message || `Coupon ${res.coupon.code} applied!`,
      );
    } catch (e) {
      if (source === "manual") {
        const msg = (e as Error).message || "Could not apply coupon.";
        setCouponError(msg);
        toast.error(msg);
      }
    } finally {
      if (source === "manual") {
        setApplyingCoupon(false);
        setApplyingCode(null);
      }
    }
  };

  // Auto-apply highest eligible tier when enabled unless user picked a better manual coupon or explicitly removed that tier
  useEffect(() => {
    if (!mounted || displayItems.length === 0) return;
    if (!recommendedTierCode) return;
    if (optedOutTierCode === recommendedTierCode) return;

    const shouldUpgradeToTier =
      !appliedCoupon ||
      (!manualCouponMode && appliedCoupon.code !== recommendedTierCode) ||
      (manualCouponMode && recommendedTierDiscount > couponDiscount);

    if (!shouldUpgradeToTier) return;

    applyCoupon(recommendedTierCode, "auto");
  }, [
    mounted,
    displayItems.length,
    recommendedTierCode,
    recommendedTierDiscount,
    appliedCoupon?.code,
    manualCouponMode,
    optedOutTierCode,
    couponDiscount,
  ]);

  const removeCoupon = () => {
    if (appliedCoupon) {
      setOptedOutTierCode(appliedCoupon.code);
    }
    setAppliedCoupon(null);
    setManualCouponMode(false);
    setCouponInput("");
    setCouponError(null);
    toast.info("Coupon removed");
  };

  const proceed = async () => {
    if (!user) {
      toast.error("Please sign in to place your order");
      navigate({ to: "/auth" });
      return;
    }

    const errors: {
      name?: string;
      email?: string;
      phone?: string;
      address?: string;
      pincode?: string;
    } = {};

    if (!name.trim()) errors.name = "Please enter your full name.";
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = "Please enter a valid email address.";
    }
    if (!phone.trim() || phone.replace(/\D/g, "").length < 10) {
      errors.phone = "Please enter a valid 10-digit mobile number.";
    }
    if (!pincode.trim() || pincode.replace(/\D/g, "").length !== 6) {
      errors.pincode = "Please enter a valid 6-digit PIN code.";
    }
    if (!address.trim()) {
      errors.address = "Please enter your delivery street address.";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      toast.error("Please check the shipping form for errors.");
      return;
    }

    setFieldErrors({});

    try {
      localStorage.setItem(
        "riotous_saved_checkout_address",
        JSON.stringify({ name: name.trim(), email: email.trim(), phone: phone.trim(), address: address.trim(), pincode: pincode.trim() }),
      );
    } catch {
      /* ignore localStorage write restrictions */
    }

    const formattedAddress = pincode && !address.includes(pincode)
      ? `${address.trim()}, PIN: ${pincode.trim()}`
      : address.trim();

    // Validate all financial values defensively before sending order/payment request
    if (
      !Number.isFinite(subtotalAmount) ||
      !Number.isFinite(safeDiscountAmount) ||
      !Number.isFinite(shippingAmount) ||
      !Number.isFinite(taxAmount) ||
      !Number.isFinite(finalAmount) ||
      Number.isNaN(finalAmount) ||
      finalAmount <= 0
    ) {
      toast.error("Invalid order pricing. Please refresh the page and try again.");
      return;
    }

    const orderPayload = {
      shippingName: name.trim(),
      shippingEmail: email.trim(),
      shippingPhone: phone.trim(),
      shippingAddress: formattedAddress,
      currency,
      couponCode: appliedCoupon ? appliedCoupon.code : null,
      subtotal: subtotalAmount,
      discountAmount: safeDiscountAmount,
      shipping: shippingAmount,
      taxAmount: taxAmount,
      finalAmount: finalAmount,
      items: displayItems.map((i) => {
        const existingAttrs = Array.isArray(i.attributes) ? i.attributes : [];
        const hasRecAttr = existingAttrs.some((a) => a.key === "rec_source");
        const clickedSource = !hasRecAttr
          ? getClickedRecommendationSource(i.productId, i.productHandle)
          : null;
        const attrs = clickedSource
          ? [...existingAttrs, { key: "rec_source", value: clickedSource }]
          : existingAttrs;
        return {
          productId: i.productId,
          productHandle: i.productHandle || null,
          designSubmissionId: i.designSubmissionId ?? null,
          productName: i.productTitle,
          productImage: i.imageUrl,
          quantity: i.quantity,
          price: parseFloat(i.price.amount),
          selectedSize:
            i.selectedOptions.find((o) => o.name.toLowerCase() === "size")?.value ?? null,
          selectedColor:
            i.selectedOptions.find((o) => o.name.toLowerCase() === "color")?.value ?? null,
          attributes: attrs,
        };
      }),
    };

    const purchaseItemsSnapshot = displayItems.map((i) => ({
      id: i.productId || i.productHandle || i.variantId,
      quantity: Math.max(1, Math.floor(Number(i.quantity) || 1)),
      price: parseFloat(i.price.amount) || 0,
    }));
    const purchaseCurrency = currency;
    const purchaseExpectedTotal = finalAmount;

    setPlacing(true);
    setPlacingText(paymentMethod === "ONLINE" ? "Initializing Razorpay..." : "Placing Order...");
    trackPaymentInitiated({
      paymentMethod: paymentMethod === "COD" ? "COD" : "ONLINE",
      cartValue: finalAmount,
      cartItemsCount: displayItems.reduce((s, i) => s + i.quantity, 0),
    });

    if (paymentMethod === "COD") {
      // Cash on Delivery flow
      try {
        const res = await placeOrderFn({ data: orderPayload });
        if (res?.ok && res?.orderId) {
          trackMetaPurchase({
            confirmed: true,
            orderId: String(res.orderId),
            orderNumber: String(res.orderNumber || ""),
            paymentMethod: "cod",
            value: Number(res.finalAmount ?? res.total ?? purchaseExpectedTotal),
            currency: purchaseCurrency,
            items: purchaseItemsSnapshot,
          });
        }
        clearClickedRecommendationAttribution();
        clearCart();
        toast.success(`Order ${res.orderNumber} placed successfully via Cash on Delivery!`);
        navigate({ to: "/account/orders" });
      } catch (e) {
        toast.error((e as Error).message || "Could not place your order");
      } finally {
        setPlacing(false);
        setPlacingText(null);
      }
      return;
    }

    // Online Payment (Razorpay) flow
    try {
      const onlineOrderRes = await createOnlineOrderFn({ data: orderPayload });

      if (!onlineOrderRes) {
        throw new Error("No response received from order creation server.");
      }
      if (!onlineOrderRes.razorpayKeyId) {
        throw new Error("Razorpay Key ID is not configured on the server. Please check RAZORPAY_KEY_ID environment variable.");
      }
      if (!onlineOrderRes.razorpayOrderId) {
        throw new Error("Failed to create Razorpay order ID on the server.");
      }
      if (!Number.isFinite(Number(onlineOrderRes.amount)) || Number(onlineOrderRes.amount) <= 0) {
        throw new Error("Invalid payment amount received from order creation server.");
      }

      setPlacingText("Loading Razorpay Checkout...");
      const isScriptLoaded = await loadRazorpayScript();

      if (!isScriptLoaded || !(window as any).Razorpay) {
        throw new Error("Unable to load Razorpay payment SDK. Please check your internet connection or ad-blocker.");
      }

      const options = {
        key: onlineOrderRes.razorpayKeyId,
        amount: onlineOrderRes.amount,
        currency: onlineOrderRes.currency || "INR",
        name: "RIOTOUS",
        description: `Order ${onlineOrderRes.orderNumber}`,
        image: "/favicon.png",
        order_id: onlineOrderRes.razorpayOrderId,
        prefill: {
          name: onlineOrderRes.customerName || name,
          email: onlineOrderRes.customerEmail || email,
          contact: onlineOrderRes.customerPhone || phone || "",
        },
        theme: {
          color: "#f00b11",
          backdrop_color: "#0a0a0a",
        },
        modal: {
          ondismiss: () => {
            setPlacing(false);
            setPlacingText(null);
            toast.info("Payment window was closed. You can retry or choose Cash on Delivery.");
            recordFailureFn({
              data: {
                orderId: onlineOrderRes.orderId,
                reason: "Customer closed Razorpay Checkout modal",
              },
            }).catch(() => {});
          },
          escape: true,
          backdropclose: false,
        },
        handler: async (response: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => {
          try {
            setPlacing(true);
            setPlacingText("Verifying payment security...");
            const verifyRes = await verifyPaymentFn({
              data: {
                orderId: onlineOrderRes.orderId,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              },
            });
            if (verifyRes?.ok && verifyRes?.orderId) {
              trackMetaPurchase({
                confirmed: true,
                orderId: String(verifyRes.orderId),
                orderNumber: String(verifyRes.orderNumber || onlineOrderRes.orderNumber || ""),
                paymentMethod: "online",
                value: Number(verifyRes.total ?? purchaseExpectedTotal),
                currency: purchaseCurrency,
                items: purchaseItemsSnapshot,
              });
            }
            clearClickedRecommendationAttribution();
            clearCart();
            toast.success(`Payment verified! Order ${verifyRes.orderNumber} placed.`);
            navigate({ to: "/account/orders" });
          } catch (verifyErr: any) {
            console.error("[Checkout] Payment verification failed:", verifyErr);
            toast.error(
              verifyErr.message ||
                "Payment verification failed. Please check your orders or contact support.",
            );
            navigate({ to: "/account/orders" });
          } finally {
            setPlacing(false);
            setPlacingText(null);
          }
        },
      };

      try {
        const rzp = new (window as any).Razorpay(options);
        rzp.on("payment.failed", (failedRes: any) => {
          setPlacing(false);
          setPlacingText(null);
          const reason =
            failedRes?.error?.description ||
            failedRes?.error?.reason ||
            "Payment failed. Please try another card, netbanking, or UPI app.";
          toast.error(reason);
          recordFailureFn({
            data: {
              orderId: onlineOrderRes.orderId,
              reason: `Razorpay payment.failed: ${reason}`,
            },
          }).catch(() => {});
        });

        rzp.open();
        // Unfreeze placing button once modal is requested so the page is not stuck
        setTimeout(() => {
          setPlacing(false);
          setPlacingText(null);
        }, 500);
      } catch (rzpOpenErr: any) {
        setPlacing(false);
        setPlacingText(null);
        throw new Error(rzpOpenErr?.message || "Failed to launch Razorpay Checkout popup.");
      }
    } catch (e: any) {
      setPlacing(false);
      setPlacingText(null);
      console.error("[Checkout] Online payment error:", e);
      toast.error(e?.message || "Could not initialize online payment. Please try again.");
    }
  };


  if (displayItems.length === 0) {
    return (
      <main className="mx-auto max-w-3xl px-4 pb-24 pt-16 md:px-6 md:pt-40">
        <div className="rounded-3xl border border-border bg-card p-8 md:p-12 text-center">
          <h1 className="mb-3 text-2xl md:text-3xl font-semibold tracking-tight">Your bag is empty</h1>
          <p className="mb-8 text-sm md:text-base text-muted-foreground">Add something before you check out.</p>
          <Button onClick={() => navigate({ to: "/shop" })} size="lg" className="rounded-full">
            Browse the shop
          </Button>
        </div>
      </main>
    );
  }

  const totalQuantity = displayItems.reduce((s, i) => s + (Number(i?.quantity) || 0), 0);

  return (
    <>
      <main className="mx-auto max-w-[1200px] w-full px-3.5 sm:px-6 md:px-10 pb-32 md:pb-24 pt-4 md:pt-36 overflow-x-hidden md:overflow-x-visible">
        {/* MOBILE HEADING & PROGRESS (md:hidden) */}
        <div className="mb-5 md:hidden">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase text-muted-foreground">
            <span>Checkout</span>
            <span className="text-muted-foreground/40">•</span>
            <span className="text-brand-red">Review &amp; Place Order</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">Checkout</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Review your items and complete your order.
          </p>
        </div>

        {/* DESKTOP HEADING & PROGRESS (hidden md:block — EXACT ORIGINAL DESKTOP) */}
        <div className="mb-10 hidden md:block">
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
            Step 1 of 1 · Review &amp; place order
          </p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight md:text-5xl">Checkout</h1>
        </div>

        <div className="grid gap-6 md:gap-10 lg:grid-cols-[1fr_420px] min-w-0 w-full">
          {/* LEFT — items + info */}
          <div className="space-y-6 md:space-y-8 min-w-0 w-full">
            {/* 1. ORDER ITEMS */}
            <section className="rounded-2xl md:rounded-3xl border border-border bg-card p-4 sm:p-6 md:p-8 min-w-0 overflow-hidden">
              <div className="mb-4 md:mb-6 flex items-center justify-between">
                <h2 className="text-base md:text-lg font-semibold">
                  <span className="md:hidden">Your items · {totalQuantity}</span>
                  <span className="hidden md:inline">Your items</span>
                </h2>
              </div>

              <ul className="divide-y divide-border">
                {displayItems.map((item) => {
                  const pairedCount = bundleRes.pairedCountByVariantId[item.variantId] || 0;
                  const pairedTitle = bundleRes.pairedBundleTitleByVariantId[item.variantId];
                  const itemPrice = parseFloat(item.price.amount) || 0;
                  const itemTotal = itemPrice * item.quantity;
                  const variantText = item.selectedOptions.map((o) => o.value).join(" · ");

                  return (
                    <li key={item.variantId} className="min-w-0">
                      {/* MOBILE ITEM LAYOUT (md:hidden) */}
                      <div className="flex md:hidden gap-3 py-4 first:pt-0 last:pb-0 items-start min-w-0">
                        {/* Mobile Image */}
                        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-secondary border border-border/40">
                          {item.imageUrl && (
                            <img
                              src={item.imageUrl}
                              alt={item.productTitle}
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>

                        {/* Mobile Details */}
                        <div className="flex min-w-0 flex-1 flex-col justify-between self-stretch gap-1">
                          <div className="min-w-0">
                            {/* Product title: wraps naturally, no cutoff */}
                            <h3 className="text-sm font-semibold text-foreground leading-snug break-words">
                              {item.productTitle}
                            </h3>
                            {variantText && (
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {variantText}
                              </p>
                            )}
                            {pairedCount > 0 && (
                              <span className="mt-1 mr-1 inline-flex items-center gap-1 rounded bg-[#ED171F]/10 border border-[#ED171F]/25 px-1.5 py-0.5 text-[10px] font-bold text-[#ED171F]">
                                <Layers className="h-2.5 w-2.5" />
                                {pairedTitle ? `PAIRED · ${pairedTitle}` : "PAIR & SAVE"}
                              </span>
                            )}
                          </div>

                          {/* Mobile Qty & Price Row */}
                          <div className="flex items-baseline justify-between pt-1 mt-auto">
                            <span className="text-xs font-medium text-muted-foreground">
                              Qty {item.quantity}
                            </span>
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-sm font-bold text-foreground">
                                {formatPrice(itemTotal, item.price.currencyCode)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* DESKTOP ITEM LAYOUT (hidden md:flex — EXACT ORIGINAL MARKUP) */}
                      <div className="hidden md:flex gap-4 py-5 first:pt-0 last:pb-0">
                        <div className="relative h-24 w-24 flex-shrink-0 overflow-hidden rounded-2xl bg-secondary">
                          {item.imageUrl && (
                            <img
                              src={item.imageUrl}
                              alt={item.productTitle}
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col justify-between">
                          <div>
                            <p className="truncate text-sm font-medium">{item.productTitle}</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {item.selectedOptions.map((o) => o.value).join(" · ")}
                            </p>
                            {pairedCount > 0 && (
                              <span className="mt-1.5 mr-1 inline-flex items-center gap-1 rounded bg-[#ED171F]/10 border border-[#ED171F]/25 px-1.5 py-0.5 text-[10px] font-bold text-[#ED171F]">
                                <Layers className="h-2.5 w-2.5" />
                                {pairedTitle ? `PAIRED · ${pairedTitle}` : "PAIR & SAVE"}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">Qty {item.quantity}</p>
                        </div>
                        <div className="text-right text-sm">
                          <span className="font-semibold">
                            {formatPrice(
                              parseFloat(item.price.amount) * item.quantity,
                              item.price.currencyCode,
                            )}
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* 2. SHIPPING & ADDRESS */}
            <section className="rounded-2xl md:rounded-3xl border border-border bg-card p-4 sm:p-6 md:p-8 min-w-0">
              <div className="mb-4 flex items-center gap-2.5">
                <Truck className="h-5 w-5 text-brand-red shrink-0" />
                <h2 className="text-base md:text-lg font-semibold">Shipping &amp; address</h2>
              </div>
              <div className="grid gap-3.5 sm:gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-1">
                  <Label htmlFor="ship-name" className="text-xs font-medium text-foreground">
                    Full name <span className="text-brand-red">*</span>
                  </Label>
                  <Input
                    id="ship-name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearFieldError("name");
                    }}
                    placeholder="e.g. Rahul Sharma"
                    className={`h-12 md:h-10 text-sm ${fieldErrors.name ? "border-destructive ring-1 ring-destructive" : ""}`}
                  />
                  {fieldErrors.name && (
                    <p className="text-[11px] font-medium text-destructive mt-1">{fieldErrors.name}</p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-1">
                  <Label htmlFor="ship-phone" className="text-xs font-medium text-foreground">
                    Phone number <span className="text-brand-red">*</span>
                  </Label>
                  <Input
                    id="ship-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value.replace(/\D/g, "").slice(0, 10));
                      clearFieldError("phone");
                    }}
                    placeholder="10-digit mobile number"
                    maxLength={10}
                    className={`h-12 md:h-10 text-sm ${fieldErrors.phone ? "border-destructive ring-1 ring-destructive" : ""}`}
                  />
                  {fieldErrors.phone && (
                    <p className="text-[11px] font-medium text-destructive mt-1">{fieldErrors.phone}</p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="ship-email" className="text-xs font-medium text-foreground">
                    Email address <span className="text-brand-red">*</span>
                  </Label>
                  <Input
                    id="ship-email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearFieldError("email");
                    }}
                    placeholder="you@example.com (for order tracking & updates)"
                    className={`h-12 md:h-10 text-sm ${fieldErrors.email ? "border-destructive ring-1 ring-destructive" : ""}`}
                  />
                  {fieldErrors.email && (
                    <p className="text-[11px] font-medium text-destructive mt-1">{fieldErrors.email}</p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="ship-pincode" className="text-xs font-medium text-foreground">
                      PIN Code <span className="text-brand-red">*</span>
                    </Label>
                    {checkingServiceability && (
                      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Loader2 className="h-3 w-3 animate-spin" /> Checking delivery...
                      </span>
                    )}
                  </div>
                  <Input
                    id="ship-pincode"
                    value={pincode}
                    onChange={(e) => {
                      setPincode(e.target.value.replace(/\D/g, "").slice(0, 6));
                      clearFieldError("pincode");
                    }}
                    placeholder="6-digit PIN code (e.g. 400001)"
                    maxLength={6}
                    className={`h-12 md:h-10 text-sm font-mono ${fieldErrors.pincode ? "border-destructive ring-1 ring-destructive" : ""}`}
                  />
                  {fieldErrors.pincode && (
                    <p className="text-[11px] font-medium text-destructive mt-1">{fieldErrors.pincode}</p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="ship-address" className="text-xs font-medium text-foreground">
                    Shipping address <span className="text-brand-red">*</span>
                  </Label>
                  <Textarea
                    id="ship-address"
                    value={address}
                    onChange={(e) => {
                      setAddress(e.target.value);
                      clearFieldError("address");
                    }}
                    placeholder="House / Flat no., Building, Street, Area, City, State"
                    rows={3}
                    className={`text-sm resize-none ${fieldErrors.address ? "border-destructive ring-1 ring-destructive" : ""}`}
                  />
                  {fieldErrors.address && (
                    <p className="text-[11px] font-medium text-destructive mt-1">{fieldErrors.address}</p>
                  )}
                </div>
              </div>

              {/* Dynamic Serviceability & Courier Rate Indicator */}
              {shippingQuote && shippingQuote.isServiceable && (
                <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-300">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 font-semibold">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span className="break-words">
                        Delivery Serviceable via {shippingQuote.recommendedCourier?.courierName || "Standard Express"}
                      </span>
                    </span>
                    <span className="self-start sm:self-auto shrink-0 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                      Est. {shippingQuote.fastestDays || 3} Business Days
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-emerald-300/80">
                    Real-time shipping rate: {shipping === 0 ? "FREE" : formatPrice(shipping, currency)} (Standard Surface/Air Transit)
                  </p>
                </div>
              )}

              {pincode.length === 6 && shippingQuote && !shippingQuote.isServiceable && (
                <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
                  ⚠️ Pincode {pincode} might have limited delivery serviceability. We will attempt standard postal delivery.
                </div>
              )}

              <p className="mt-3 text-xs text-muted-foreground">
                Free shipping on orders over {formatPrice(1999, currency)}. Instant dispatch within 24 hours.
              </p>
            </section>

            {/* 3. PAYMENT METHOD */}
            <section className="rounded-2xl md:rounded-3xl border border-border bg-card p-4 sm:p-6 md:p-8 min-w-0">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <CreditCard className="h-5 w-5 text-brand-red shrink-0" />
                  <h2 className="text-base md:text-lg font-semibold">Payment Method</h2>
                </div>
                <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-500 shrink-0">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  256-Bit SSL Encrypted
                </span>
              </div>

              <div className="space-y-3">
                {/* Online Payment Option */}
                <div
                  onClick={() => setPaymentMethod("ONLINE")}
                  className={`relative flex cursor-pointer items-start gap-3 sm:gap-4 rounded-xl sm:rounded-2xl border p-3.5 sm:p-4 transition-all ${
                    paymentMethod === "ONLINE"
                      ? "border-brand-red/90 bg-brand-red/5 ring-1 ring-brand-red/50 shadow-sm"
                      : "border-border/80 bg-background/50 hover:border-border hover:bg-background"
                  }`}
                >
                  <div className="mt-0.5 flex items-center shrink-0">
                    <div
                      className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                        paymentMethod === "ONLINE"
                          ? "border-brand-red bg-brand-red"
                          : "border-muted-foreground/40 bg-transparent"
                      }`}
                    >
                      {paymentMethod === "ONLINE" && (
                        <div className="h-1.5 w-1.5 rounded-full bg-white" />
                      )}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-sm font-semibold">Online Payment</span>
                      <span className="rounded-full bg-brand-red/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-red">
                        Instant · Recommended
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground leading-normal">
                      UPI (GPay, PhonePe, Paytm), Cards, NetBanking &amp; Wallets via Razorpay
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {["UPI", "Google Pay", "PhonePe", "Cards", "NetBanking"].map((badge) => (
                        <span
                          key={badge}
                          className="rounded-md border border-border/80 bg-secondary/60 px-2 py-0.5 text-[10px] font-medium text-foreground"
                        >
                          {badge}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Cash on Delivery Option */}
                <div
                  onClick={() => setPaymentMethod("COD")}
                  className={`relative flex cursor-pointer items-start gap-3 sm:gap-4 rounded-xl sm:rounded-2xl border p-3.5 sm:p-4 transition-all ${
                    paymentMethod === "COD"
                      ? "border-brand-red/90 bg-brand-red/5 ring-1 ring-brand-red/50 shadow-sm"
                      : "border-border/80 bg-background/50 hover:border-border hover:bg-background"
                  }`}
                >
                  <div className="mt-0.5 flex items-center shrink-0">
                    <div
                      className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                        paymentMethod === "COD"
                          ? "border-brand-red bg-brand-red"
                          : "border-muted-foreground/40 bg-transparent"
                      }`}
                    >
                      {paymentMethod === "COD" && (
                        <div className="h-1.5 w-1.5 rounded-full bg-white" />
                      )}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">Cash on Delivery (COD)</span>
                      <Banknote className="h-4 w-4 text-muted-foreground shrink-0" />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Pay in cash when your order is delivered to your doorstep.
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 md:mt-6 flex items-center gap-2 text-xs text-muted-foreground">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>Your payment information is handled securely via Razorpay's PCI-DSS compliant infrastructure.</span>
              </div>
            </section>
          </div>

          {/* RIGHT — summary */}
          <aside className="min-w-0 w-full lg:sticky lg:top-28 lg:self-start">
            <div className="rounded-2xl md:rounded-3xl border border-border bg-card p-4 sm:p-6 md:p-8 min-w-0">
              <h2 className="mb-4 md:mb-6 text-base md:text-lg font-semibold">Order summary</h2>

              <dl className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">
                    Subtotal ({totalQuantity} items)
                  </dt>
                  <dd className="font-medium text-foreground">{formatPrice(subtotal, currency)}</dd>
                </div>
                {bundleDiscount > 0 && (
                  <div className="flex justify-between text-[#ED171F] font-semibold">
                    <dt className="flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5" />
                      <span>Pair &amp; Save Bundle</span>
                    </dt>
                    <dd>-{formatPrice(bundleDiscount, currency)}</dd>
                  </div>
                )}
                {appliedCoupon && (
                  <div className="flex justify-between text-[#14532D] font-semibold">
                    <dt className="flex items-center gap-1.5">
                      <Tag className="h-3.5 w-3.5 text-[#16A34A]" />
                      <span>
                        Coupon discount{" "}
                        {appliedCoupon.discountType === "percentage"
                          ? `(${appliedCoupon.discountValue}%)`
                          : ""}
                        {" · "}
                        {appliedCoupon.code}
                      </span>
                    </dt>
                    <dd>-{formatInrAmount(couponDiscount, couponDiscount % 1 !== 0)}</dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Shipping</dt>
                  <dd className="font-medium text-foreground">
                    {shipping === 0 ? "Free" : formatPrice(shipping, currency)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">GST (5%)</dt>
                  <dd className="font-medium text-foreground">{formatPrice(taxAmount, currency)}</dd>
                </div>
              </dl>

              {/* Coupon Code, Tier Progress & Available Coupons Section */}
              <div className="my-5 md:my-6 border-t border-b border-neutral-200 py-4 space-y-4">
                {tierProgress?.enabled && tierProgress.showProgressBar && (
                  <TierProgressBar evaluation={tierProgress} compact />
                )}

                {appliedCoupon && (
                  <div className="rounded-xl border border-[#16A34A]/60 bg-[#F0FDF4] p-3 sm:p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-7 w-7 rounded-full bg-[#DCFCE7] flex items-center justify-center text-[#16A34A] shrink-0">
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-bold text-xs text-[#14532D] tracking-wider">
                              {appliedCoupon.code}
                            </span>
                            <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-[#DCFCE7] text-[#14532D]">
                              Applied
                            </span>
                          </div>
                          <p className="text-[11px] font-medium text-[#14532D]/90 truncate mt-0.5">
                            {appliedCoupon.message}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={removeCoupon}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-xs font-semibold text-neutral-700 hover:border-neutral-900 hover:text-neutral-900 shrink-0 transition-colors cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-neutral-900">
                    <label
                      htmlFor="coupon-code-input"
                      className="flex items-center gap-1.5 cursor-pointer"
                    >
                      <Tag className="h-3.5 w-3.5 text-neutral-800" aria-hidden="true" />
                      <span>{appliedCoupon ? "Switch coupon code" : "Have a coupon?"}</span>
                    </label>
                    {availableCheckoutCoupons.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setOffersModalOpen(true)}
                        className="text-[11px] font-extrabold text-[#16A34A] normal-case tracking-normal hover:underline cursor-pointer"
                      >
                        View all offers →
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      id="coupon-code-input"
                      value={couponInput}
                      onChange={(e) => {
                        setCouponInput(e.target.value.toUpperCase().replace(/\s+/g, ""));
                        setCouponError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          applyCoupon(undefined, "manual");
                        }
                      }}
                      placeholder="Enter coupon code"
                      aria-invalid={Boolean(couponError)}
                      aria-describedby={couponError ? "checkout-coupon-error" : undefined}
                      className="h-11 md:h-10 text-xs font-mono uppercase tracking-wider bg-white text-neutral-900 border-neutral-300 placeholder:normal-case placeholder:font-sans placeholder:text-neutral-400"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => applyCoupon(undefined, "manual")}
                      disabled={!couponInput.trim() || applyingCoupon}
                      className="h-11 md:h-10 px-4 text-xs font-bold uppercase tracking-wider rounded-xl shrink-0 border-neutral-900 bg-neutral-900 text-white hover:bg-neutral-800 hover:text-white disabled:bg-neutral-200 disabled:border-neutral-200 disabled:text-neutral-500 cursor-pointer"
                    >
                      {applyingCoupon && applyingCode !== null && applyingCode === normalizeCouponCode(couponInput) ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        "Apply"
                      )}
                    </Button>
                  </div>
                  {couponError && (
                    <p
                      id="checkout-coupon-error"
                      role="alert"
                      className="text-xs font-medium text-brand-red mt-1.5"
                    >
                      {couponError}
                    </p>
                  )}
                </div>

                {/* Available Public Coupons */}
                {!loadingAvailableCoupons && availableCheckoutCoupons.length > 0 && (
                  <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
                    <div className="flex items-center justify-between border-b border-neutral-200 px-3.5 py-2.5 bg-neutral-50/60">
                      <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-neutral-900">
                        Available Coupons
                      </h3>
                      <span className="text-[11px] font-medium text-neutral-500">
                        {availableCheckoutCoupons.filter((c) => c.eligible).length} eligible
                      </span>
                    </div>
                    <ul className="divide-y divide-neutral-200">
                      {availableCheckoutCoupons.map((c) => {
                        const isCurrentlyApplied = appliedCoupon?.code === c.code;
                        const isApplyingThis = applyingCoupon && applyingCode === c.code;
                        const isBest = c.isBestOffer || c.code === offersData?.bestOfferCode;

                        return (
                          <li
                            key={c.id}
                            className={`flex items-start justify-between gap-3 px-3.5 py-3 ${
                              isBest && c.eligible ? "bg-[#F0FDF4]/50" : "bg-white"
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center rounded border border-dashed border-[#16A34A] bg-[#F0FDF4] px-2 py-0.5 font-mono text-xs font-bold tracking-wider text-[#14532D]">
                                  {c.code}
                                </span>
                                <span className="text-xs font-extrabold text-neutral-900">
                                  {c.discountLabel}
                                </span>
                                {isBest && c.eligible && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-bold uppercase text-[#14532D]">
                                    <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                                    Best Offer
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-neutral-600 leading-snug">
                                {c.conditionText}
                              </p>
                              {c.eligible ? (
                                <p className="text-[11px] font-semibold text-[#14532D]">
                                  Save {formatInrAmount(c.estimatedDiscount)} on this order
                                </p>
                              ) : c.unmetReason ? (
                                <p className="text-[11px] font-medium text-neutral-500">
                                  {c.unmetReason}
                                </p>
                              ) : null}
                            </div>

                            <div className="shrink-0 pt-0.5">
                              {isCurrentlyApplied ? (
                                <span className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#16A34A] bg-[#DCFCE7] px-2.5 py-1 text-xs font-bold text-[#14532D]">
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>Applied</span>
                                </span>
                              ) : c.eligible ? (
                                <button
                                  type="button"
                                  onClick={() => applyCoupon(c.code, "manual")}
                                  disabled={applyingCoupon}
                                  aria-label={`Apply coupon ${c.code}`}
                                  className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-[#16A34A] bg-[#16A34A] px-3 py-1 text-xs font-bold text-white hover:bg-[#15803D] transition-colors disabled:opacity-50 cursor-pointer"
                                >
                                  {isApplyingThis ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    "Apply"
                                  )}
                                </button>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>

              <OffersDrawerModal
                open={offersModalOpen}
                onClose={() => setOffersModalOpen(false)}
                offers={availableCheckoutCoupons}
                subtitle="Tap Apply on any eligible coupon or copy an unlockable offer."
                appliedCode={appliedCoupon?.code}
                onApplyCode={(code) => applyCoupon(code, "manual")}
              />

              <div className="flex items-baseline justify-between">
                <div>
                  <span className="text-sm font-medium text-foreground">Total Payable</span>
                  <p className="text-[11px] text-muted-foreground">Includes 5% GST</p>
                </div>
                <span className="text-2xl md:text-3xl font-bold tracking-tight text-foreground">
                  {formatPrice(total, currency)}
                </span>
              </div>

              {/* Desktop Place Order Button (hidden md:flex — EXACT SAME BUTTON AS BEFORE) */}
              <Button
                onClick={proceed}
                size="lg"
                disabled={isLoading || isSyncing || placing}
                className="hidden md:flex mt-6 h-12 w-full rounded-full text-sm font-semibold shadow-lg shadow-brand-red/20 transition-all hover:scale-[1.01]"
              >
                {isLoading || isSyncing || placing ? (
                  <div className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{placingText || (paymentMethod === "ONLINE" ? "Opening Razorpay..." : "Placing Order...")}</span>
                  </div>
                ) : (
                  <>
                    {paymentMethod === "ONLINE" ? (
                      <span className="flex items-center gap-2">
                        <Zap className="h-4 w-4 fill-current" />
                        Pay {formatPrice(total, currency)} with Razorpay
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        Place Order (COD)
                        <ArrowUpRight className="h-4 w-4" />
                      </span>
                    )}
                  </>
                )}
              </Button>

              <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5" />
                You'll be able to track this order in My Orders
              </p>

              <Link
                to="/shop"
                className="mt-4 md:mt-6 block text-center text-xs text-muted-foreground underline-offset-4 hover:underline"
              >
                Continue shopping
              </Link>
            </div>
          </aside>
        </div>
      </main>

      {/* Sticky Mobile Checkout Bar (approx 68px, mobile-only) */}
      <aside
        aria-label="Mobile Checkout Action"
        className="fixed inset-x-0 bottom-0 z-40 bg-card/95 backdrop-blur-xl border-t border-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.12)] md:hidden"
      >
        <div className="flex items-center justify-between gap-3 max-w-[1200px] mx-auto">
          <div className="min-w-0">
            <p className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Total</p>
            <p className="text-lg font-black tracking-tight text-foreground leading-none mt-0.5">
              {formatPrice(total, currency)}
            </p>
            <p className="text-[9px] text-muted-foreground mt-0.5">Incl. all taxes</p>
          </div>
          <Button
            onClick={proceed}
            disabled={isLoading || isSyncing || placing}
            className="h-12 px-6 rounded-full bg-brand-red hover:bg-brand-red/90 text-white font-bold text-sm shadow-lg shadow-brand-red/25 active:scale-95 transition-all shrink-0"
          >
            {isLoading || isSyncing || placing ? (
              <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span className="text-xs">{placingText || "Placing..."}</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                {paymentMethod === "ONLINE" ? (
                  <>
                    <Zap className="h-4 w-4 fill-current" />
                    <span>Pay {formatPrice(total, currency)}</span>
                  </>
                ) : (
                  <>
                    <span>Place Order (COD)</span>
                    <ArrowUpRight className="h-4 w-4" />
                  </>
                )}
              </div>
            )}
          </Button>
        </div>
      </aside>
    </>
  );
}
