import React from "react";
import { createLazyFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, useRef, useEffect } from "react";
import { toast } from "sonner";
import {
  adminListOrders,
  adminUpdateOrderStatus,
  adminBulkUpdateOrderStatus,
  adminDispatchZippyyShipment,
  adminGetOrderDesignPreview,
  adminExportOrdersCsv,
  adminSoftDeleteOrder,
  adminRestoreOrder,
  adminPermanentlyDeleteOrder,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  type AdminOrder,
} from "@/lib/admin.functions";
import {
  amazonListTemplates,
  amazonExportOrders,
  type AmazonTemplate,
} from "@/lib/amazon-export.functions";
import { money, dateTime, STATUS_TONE } from "@/components/admin/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ChevronDown,
  ChevronUp,
  Printer,
  Download,
  Package,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
  Truck,
  Clock,
  Calendar,
  MapPin,
  Mail,
  Phone,
  User,
  CreditCard,
  ChevronLeft,
  ChevronRight,
  FileText,
  Trash2,
  RotateCcw,
  ShieldCheck,
  ShieldAlert,
  Archive,
  X,
} from "lucide-react";
import { AdminEraseDataButton } from "@/components/admin/admin-erase-dialog";
import { getAdminInvoicePdf, adminRetryGenerateInvoice } from "@/lib/invoice.functions";

type Search = {
  q?: string;
  status?: string;
  payment?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
  view?: "active" | "deleted";
};

export const Route = createLazyFileRoute("/_authenticated/admin/orders")({
  component: OrdersPage,
});

function esc(v: unknown) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function invoiceHtml(o: AdminOrder) {
  const rows = o.items
    .map(
      (i) => `<tr>
        <td>${esc(i.product_name)}${i.selected_size ? ` · ${esc(i.selected_size)}` : ""}${i.selected_color ? ` · ${esc(i.selected_color)}` : ""}</td>
        <td style="text-align:center">${esc(i.quantity)}</td>
        <td style="text-align:right">${esc(money(i.price, o.currency))}</td>
        <td style="text-align:right">${esc(money(i.subtotal, o.currency))}</td>
      </tr>`,
    )
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${esc(o.order_number)}</title>
  <style>
    body{font-family:ui-sans-serif,system-ui,Arial;padding:32px;color:#111}
    h1{letter-spacing:.3em;margin:0 0 4px;font-size:22px}
    table{width:100%;border-collapse:collapse;margin-top:16px;font-size:13px}
    th,td{border-bottom:1px solid #ddd;padding:8px 6px;text-align:left}
    .muted{color:#666;font-size:12px}
    .totals{margin-top:16px;width:260px;margin-left:auto;font-size:13px}
    .totals div{display:flex;justify-content:space-between;padding:4px 0}
    .grand{font-weight:700;border-top:1px solid #111;margin-top:4px;padding-top:6px}
  </style></head><body>
  <h1>RI<span style="color:#f00b11">O</span>T<span style="color:#f00b11">O</span>US</h1>
  <div class="muted">Tax invoice · ${esc(o.order_number)}</div>
  <p class="muted">Date: ${esc(dateTime(o.created_at))}<br/>Payment: ${esc(o.payment_method)} (${esc(o.payment_status)})${o.razorpay_payment_id ? `<br/>Razorpay Txn: ${esc(o.razorpay_payment_id)}` : ""}${o.razorpay_order_id ? `<br/>Razorpay Order: ${esc(o.razorpay_order_id)}` : ""}<br/>Status: ${esc(o.status)}</p>
  <p><strong>Ship to</strong><br/>${esc(o.shipping_name)}<br/>${esc(o.shipping_address).replace(/\n/g, "<br/>")}<br/>${esc(o.shipping_email)}${o.shipping_phone ? `<br/>${esc(o.shipping_phone)}` : ""}</p>
  <table><thead><tr><th>Item</th><th style="text-align:center">Qty</th><th style="text-align:right">Price</th><th style="text-align:right">Amount</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="totals">
    <div><span>Subtotal</span><span>${esc(money(o.subtotal || o.total_amount, o.currency))}</span></div>
    <div><span>Discount${o.discount_code ? ` (${esc(o.discount_code)})` : ""}</span><span>-${esc(money(o.discount_amount, o.currency))}</span></div>
    <div><span>Shipping</span><span>${esc(money(o.shipping_charge, o.currency))}</span></div>
    <div><span>Tax</span><span>${esc(money(o.tax_amount, o.currency))}</span></div>
    <div class="grand"><span>Total</span><span>${esc(money(o.total_amount, o.currency))}</span></div>
  </div>
  <p class="muted" style="margin-top:32px">Thank you for shopping with RIOTOUS.</p>
  <script>window.onload=()=>window.print()</script>
  </body></html>`;
}

function csvExport(orders: AdminOrder[]) {
  const head = [
    "Order",
    "Date",
    "Customer",
    "Email",
    "Phone",
    "Status",
    "Payment",
    "Method",
    "Razorpay Order ID",
    "Razorpay Payment ID",
    "Total",
    "Courier",
    "Tracking",
    "Address",
  ];
  const rows = orders.map((o) => [
    o.order_number,
    new Date(o.created_at).toISOString(),
    o.shipping_name,
    o.shipping_email,
    o.shipping_phone ?? "",
    o.status,
    o.payment_status,
    o.payment_method,
    o.razorpay_order_id ?? "",
    o.razorpay_payment_id ?? "",
    String(o.total_amount),
    o.courier_name ?? "",
    o.tracking_number ?? "",
    o.shipping_address.replace(/\n/g, " "),
  ]);
  const csv = [head, ...rows]
    .map((r) =>
      r
        .map((c) => {
          const s = String(c ?? "");
          const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
          return `"${safe.replace(/"/g, '""')}"`;
        })
        .join(","),
    )
    .join("\n");

  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `riotous-orders-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function OrderLineItemsList({ order, isExpanded }: { order: AdminOrder; isExpanded: boolean }) {
  const getPreviewFn = useServerFn(adminGetOrderDesignPreview);
  const hasCustomItems = useMemo(
    () => (order.items ?? []).some((item) => Boolean(item.design_submission_id)),
    [order.items],
  );

  const previewsQ = useQuery({
    queryKey: ["admin", "order-preview", order.id],
    queryFn: () => getPreviewFn({ data: { orderId: order.id } }),
    enabled: isExpanded && hasCustomItems,
    staleTime: Infinity,
  });

  const previews = previewsQ.data?.previews || {};

  return (
    <div className="space-y-2">
      {(order.items ?? []).map((i) => {
        const itemPreview = previews[String(i.id)];
        const sides = Object.entries(itemPreview?.designPreviewImages ?? {}).filter(
          ([, url]) =>
            typeof url === "string" && (url.startsWith("data:image/") || url.startsWith("http")),
        );
        if (sides.length === 0 && itemPreview?.designPreview) {
          sides.push(["Design", itemPreview.designPreview]);
        }

        // Exact priority: custom design preview → stored order product image / primary image fallback → clean placeholder
        const customPreview = itemPreview?.designPreview || (sides.length > 0 ? sides[0][1] : null);
        const resolvedImage = customPreview || i.product_image || "/placeholder-tee.jpg";

        return (
          <div key={i.id} className="rounded-lg border bg-card p-3 space-y-2">
            <div className="flex items-start gap-3">
              <img
                src={resolvedImage}
                alt={i.product_name || "Product"}
                loading="lazy"
                decoding="async"
                onError={(e) => {
                  const target = e.currentTarget;
                  if (
                    target.src !== window.location.origin + "/placeholder-tee.jpg" &&
                    !target.src.endsWith("/placeholder-tee.jpg")
                  ) {
                    target.src = "/placeholder-tee.jpg";
                  }
                }}
                className="h-14 w-12 rounded object-contain bg-muted border shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-sm truncate">{i.product_name}</div>
                <div className="text-xs text-muted-foreground flex flex-wrap gap-2 mt-0.5">
                  {i.selected_size && (
                    <span>
                      Size: <strong>{i.selected_size}</strong>
                    </span>
                  )}
                  {i.selected_color && (
                    <span>
                      Color: <strong>{i.selected_color}</strong>
                    </span>
                  )}
                  {i.design_submission_id && (
                    <span className="text-brand-red font-medium">Custom Artwork</span>
                  )}
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  Unit Price: {money(i.price, order.currency)} × {i.quantity}
                </div>
              </div>
              <div className="text-right font-bold text-sm">
                {money(i.subtotal, order.currency)}
              </div>
            </div>

            {hasCustomItems && previewsQ.isLoading && (
              <div className="text-xs text-muted-foreground flex items-center gap-2 pt-2 border-t">
                <RefreshCw className="h-3 w-3 animate-spin" /> Loading custom design artwork...
              </div>
            )}

            {sides.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2 pt-2 border-t">
                {sides.map(([side, url]) => (
                  <a
                    key={side}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="relative block overflow-hidden rounded-md border bg-muted group hover:border-brand-red transition-colors"
                    title={`View ${side} design full size`}
                  >
                    <img
                      src={url}
                      alt={`${side} design`}
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = "/placeholder-tee.jpg";
                      }}
                      className="h-16 w-16 object-contain p-1"
                    />
                    <span className="absolute left-1 top-1 rounded bg-background/90 px-1 py-0.5 text-[8px] font-semibold uppercase">
                      {side}
                    </span>
                  </a>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function OrdersPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const qc = useQueryClient();
  const listFn = useServerFn(adminListOrders);
  const updateFn = useServerFn(adminUpdateOrderStatus);
  const bulkFn = useServerFn(adminBulkUpdateOrderStatus);
  const softDeleteFn = useServerFn(adminSoftDeleteOrder);
  const restoreFn = useServerFn(adminRestoreOrder);
  const permanentDeleteFn = useServerFn(adminPermanentlyDeleteOrder);

  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState<string>("Confirmed");
  const [softDeleteTarget, setSoftDeleteTarget] = useState<AdminOrder | null>(null);
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<AdminOrder | null>(null);
  const [restoringOrderId, setRestoringOrderId] = useState<string | null>(null);

  // Amazon Export state
  const listTemplatesFn = useServerFn(amazonListTemplates);
  const exportFn = useServerFn(amazonExportOrders);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [amazonModalOpen, setAmazonModalOpen] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [amazonExporting, setAmazonExporting] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  const templatesQ = useQuery({
    queryKey: ["admin", "amazon-templates"],
    queryFn: () => listTemplatesFn(),
  });
  const amazonTemplates: AmazonTemplate[] = Array.isArray(templatesQ.data) ? templatesQ.data : [];

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleAmazonExport = async () => {
    if (!selectedTemplateId) return toast.error("Select a template.");
    setAmazonExporting(true);
    try {
      const scope = selected.length > 0 ? selected : [];
      const result = await exportFn({
        data: {
          templateId: selectedTemplateId,
          orderIds: scope,
          filters:
            scope.length === 0
              ? {
                  status: search.status,
                  paymentStatus: search.payment,
                  from: search.from,
                  to: search.to,
                }
              : {},
        },
      });
      if (result.warnings.length > 0) {
        toast.warning(
          `Export completed with ${result.warnings.length} missing value(s). Check the file for blank cells.`,
        );
      } else {
        toast.success(`Exported ${result.rowCount} row(s)`);
      }
      // Trigger browser download
      const byteChars = atob(result.base64);
      const byteArr = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) byteArr[i] = byteChars.charCodeAt(i);
      const blob = new Blob([byteArr], { type: result.mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = result.fileName;
      a.click();
      URL.revokeObjectURL(url);
      setAmazonModalOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Export failed.");
    } finally {
      setAmazonExporting(false);
    }
  };

  const exportCsvFn = useServerFn(adminExportOrdersCsv);
  const [exportingCsv, setExportingCsv] = useState(false);

  const adminInvoicePdfFn = useServerFn(getAdminInvoicePdf);
  const adminRetryInvoiceFn = useServerFn(adminRetryGenerateInvoice);
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState<string | null>(null);
  const [retryingInvoiceId, setRetryingInvoiceId] = useState<string | null>(null);

  const handleAdminDownloadPdf = async (orderId: string, orderNumber: string) => {
    if (downloadingInvoiceId) return;
    try {
      setDownloadingInvoiceId(orderId);
      const res = await adminInvoicePdfFn({ data: { orderId } });
      const rawBase64 = res.base64 || res.pdfBase64;
      if (!res.success || !rawBase64) {
        throw new Error((res as any).error || "Failed to generate invoice PDF");
      }
      const byteChars = atob(rawBase64);
      const byteArr = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) byteArr[i] = byteChars.charCodeAt(i);
      const blob = new Blob([byteArr], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.filename || `RIOTOUS-Invoice-${orderNumber}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(`Downloaded invoice ${res.invoiceNumber}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to download invoice");
    } finally {
      setDownloadingInvoiceId(null);
    }
  };

  const handleAdminRetryInvoice = async (orderId: string) => {
    if (retryingInvoiceId) return;
    try {
      setRetryingInvoiceId(orderId);
      const res = await adminRetryInvoiceFn({ data: { orderId } });
      if (!res.success) {
        throw new Error((res as any).error || "Retry failed");
      }
      toast.success(`Invoice ${res.invoiceNumber} generated!`);
      refresh();
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate invoice");
    } finally {
      setRetryingInvoiceId(null);
    }
  };

  const page = search.page || 1;
  const limit = search.limit || 25;
  const view: "active" | "deleted" = search.view === "deleted" ? "deleted" : "active";

  const ordersQ = useQuery({
    queryKey: [
      "admin",
      "orders",
      {
        view,
        page,
        limit,
        q: search.q,
        status: search.status,
        payment: search.payment,
        from: search.from,
        to: search.to,
      },
    ],
    queryFn: () =>
      listFn({
        data: {
          view,
          page,
          limit,
          q: search.q,
          status: search.status,
          paymentStatus: search.payment,
          from: search.from,
          to: search.to,
        },
      }),
    staleTime: 1000 * 30,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin", "orders"] });
    qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    qc.invalidateQueries({ queryKey: ["admin", "variants"] });
    qc.invalidateQueries({ queryKey: ["admin", "products"] });
  };

  const update = useMutation({
    mutationFn: (p: Parameters<typeof updateFn>[0]["data"]) => updateFn({ data: p }),
    onSuccess: () => {
      toast.success("Order updated");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const bulk = useMutation({
    mutationFn: (p: { orderIds: string[]; status: string }) => bulkFn({ data: p }),
    onSuccess: (r) => {
      toast.success(`${r.updated} order(s) updated`);
      setSelected([]);
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const softDeleteMutation = useMutation({
    mutationFn: (p: { orderId: string; reason?: string | null }) => softDeleteFn({ data: p }),
    onSuccess: (res) => {
      toast.success(`Order #${res.orderNumber} moved to Deleted Orders.`);
      setSelected((prev) => prev.filter((id) => id !== res.id));
      if (expanded === res.id) setExpanded(null);
      setSoftDeleteTarget(null);
      refresh();
    },
    onError: (e: Error) => {
      toast.error(e.message || "Failed to delete order.");
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (orderId: string) => {
      setRestoringOrderId(orderId);
      return restoreFn({ data: { orderId } });
    },
    onSuccess: (res) => {
      toast.success(`Order #${res.orderNumber} restored to active orders.`);
      if (expanded === res.id) setExpanded(null);
      refresh();
    },
    onError: (e: Error) => {
      toast.error(e.message || "Failed to restore order.");
    },
    onSettled: () => {
      setRestoringOrderId(null);
    },
  });

  const permanentDeleteMutation = useMutation({
    mutationFn: (p: { orderId: string; confirmOrderNumber: string }) =>
      permanentDeleteFn({ data: p }),
    onSuccess: (res) => {
      toast.success(`Order #${res.orderNumber} permanently deleted.`);
      if (expanded === res.id) setExpanded(null);
      setPermanentDeleteTarget(null);
      refresh();
    },
    onError: (e: Error) => {
      toast.error(e.message || "Failed to permanently delete order.");
    },
  });

  const setSearchKey = (key: keyof Search, value: any) =>
    navigate({
      search: (prev: any) => ({
        ...prev,
        [key]: value || undefined,
        ...(key !== "page" ? { page: 1 } : {}),
      }),
      replace: true,
    });

  const ordersData = ordersQ.data;
  const orders: AdminOrder[] = useMemo(() => {
    if (!ordersData) return [];
    if (Array.isArray(ordersData)) return ordersData;
    return ordersData.orders || [];
  }, [ordersData]);

  const totalCount =
    ordersData && !Array.isArray(ordersData) ? ordersData.totalCount : orders.length;
  const deletedCount =
    ordersData && !Array.isArray(ordersData) ? Number(ordersData.deletedCount || 0) : 0;
  const totalPages = ordersData && !Array.isArray(ordersData) ? ordersData.totalPages : 1;
  const revenue = ordersData && !Array.isArray(ordersData) ? ordersData.totalRevenue : 0;

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const res = await exportCsvFn({
        data: {
          q: search.q,
          status: search.status,
          paymentStatus: search.payment,
          from: search.from,
          to: search.to,
        },
      });
      const blob = new Blob([res.csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `riotous-orders-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${res.rowCount} order(s)`);
    } catch (err: any) {
      toast.error(err?.message || "Export failed.");
    } finally {
      setExportingCsv(false);
    }
  };

  return (
    <React.Fragment>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Orders</h1>
            <p className="text-sm text-muted-foreground">
              {view === "deleted"
                ? `${totalCount} deleted order(s) archived`
                : `${totalCount} order(s) · ${money(revenue)} net revenue`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Active vs Deleted Orders Tabs */}
            <div className="inline-flex rounded-lg border bg-secondary/40 p-1">
              <button
                type="button"
                data-testid="orders-tab-active"
                onClick={() => {
                  setSelected([]);
                  setExpanded(null);
                  setSearchKey("view", "active");
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  view === "active"
                    ? "bg-background text-foreground shadow-xs border border-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Package className="h-3.5 w-3.5" />
                Active Orders
              </button>
              <button
                type="button"
                data-testid="orders-tab-deleted"
                onClick={() => {
                  setSelected([]);
                  setExpanded(null);
                  setSearchKey("view", "deleted");
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  view === "deleted"
                    ? "bg-background text-foreground shadow-xs border border-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Archive className="h-3.5 w-3.5 text-red-500" />
                Deleted Orders ({deletedCount})
              </button>
            </div>
            {/* Export Dropdown */}
            <div className="relative" ref={exportMenuRef}>
              <Button
                variant="outline"
                className="gap-2"
                disabled={exportingCsv}
                onClick={() => setExportMenuOpen((v) => !v)}
              >
                <Download className="h-4 w-4" /> {exportingCsv ? "Exporting..." : "Export"}
                <ChevronDown className="h-3.5 w-3.5 opacity-60" />
              </Button>
              {exportMenuOpen && (
                <div className="absolute right-0 top-full z-50 mt-1 w-56 rounded-lg border bg-popover shadow-lg py-1">
                  <button
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-muted/60 text-left"
                    disabled={exportingCsv}
                    onClick={() => {
                      handleExportCsv();
                      setExportMenuOpen(false);
                    }}
                  >
                    <Download className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <div className="font-medium">
                        {exportingCsv ? "Exporting RIOTOUS CSV..." : "Export RIOTOUS CSV"}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Server-side filtered export
                      </div>
                    </div>
                  </button>
                  <div className="h-px bg-border mx-2 my-1" />
                  {amazonTemplates.length === 0 ? (
                    <Link
                      to="/admin/settings"
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-muted/60 text-left"
                      onClick={() => setExportMenuOpen(false)}
                    >
                      <Package className="h-4 w-4 text-muted-foreground" />
                      <div>
                        <div className="font-medium">Amazon Export</div>
                        <div className="text-[11px] text-muted-foreground">
                          Configure templates first →
                        </div>
                      </div>
                    </Link>
                  ) : (
                    amazonTemplates.map((tmpl) => (
                      <button
                        key={tmpl.id}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-muted/60 text-left"
                        onClick={() => {
                          setSelectedTemplateId(tmpl.id);
                          setAmazonModalOpen(true);
                          setExportMenuOpen(false);
                        }}
                      >
                        <Package className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <div className="font-medium">{tmpl.name}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {tmpl.purpose} · {tmpl.headers.length} cols
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                  <div className="h-px bg-border mx-2 my-1" />
                  <Link
                    to="/admin/settings"
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted/60"
                    onClick={() => setExportMenuOpen(false)}
                  >
                    <ExternalLink className="h-3 w-3" /> Manage Amazon Templates
                  </Link>
                </div>
              )}
            </div>
            <AdminEraseDataButton
              section="orders"
              sectionLabel="Orders"
              onSuccess={() => refresh()}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Input
            placeholder="Search order, invoice #, name, email, tracking…"
            value={search.q ?? ""}
            onChange={(e) => setSearchKey("q", e.target.value)}
            className="h-9 w-full sm:w-72"
          />
          <select
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={search.status ?? ""}
            onChange={(e) => setSearchKey("status", e.target.value)}
          >
            <option value="">All statuses</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={search.payment ?? ""}
            onChange={(e) => setSearchKey("payment", e.target.value)}
          >
            <option value="">All payments</option>
            {PAYMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <Input
            type="date"
            value={search.from ?? ""}
            onChange={(e) => setSearchKey("from", e.target.value)}
            className="h-9 w-auto"
          />
          <Input
            type="date"
            value={search.to ?? ""}
            onChange={(e) => setSearchKey("to", e.target.value)}
            className="h-9 w-auto"
          />
        </div>

        {view === "active" && selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3 text-sm">
            <span>{selected.length} selected</span>
            <select
              className="h-8 rounded-md border bg-background px-2 text-xs"
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value)}
            >
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              disabled={bulk.isPending}
              onClick={() => bulk.mutate({ orderIds: selected, status: bulkStatus })}
            >
              Apply status
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
              Clear
            </Button>
          </div>
        )}

        {ordersQ.isError ? (
          <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-8 text-center space-y-3">
            <AlertTriangle className="h-10 w-10 text-destructive mx-auto" />
            <h3 className="font-semibold text-lg text-destructive">
              Failed to load orders from database
            </h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              {(ordersQ.error as Error)?.message ||
                "A database query or authorization error occurred while fetching orders."}
            </p>
            <Button variant="outline" className="gap-2" onClick={() => ordersQ.refetch()}>
              <RefreshCw className="h-4 w-4" /> Retry loading orders
            </Button>
          </div>
        ) : ordersQ.isLoading ? (
          <div className="space-y-3 animate-pulse">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="rounded-xl border bg-card p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Skeleton className="h-4 w-4 rounded" />
                  <div className="space-y-2 flex-1">
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-5 w-24 rounded" />
                      <Skeleton className="h-5 w-16 rounded-full" />
                      <Skeleton className="h-5 w-16 rounded-full" />
                    </div>
                    <Skeleton className="h-3.5 w-64 max-w-full rounded" />
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <Skeleton className="h-5 w-20 ml-auto rounded" />
                  <Skeleton className="h-3 w-14 ml-auto rounded" />
                </div>
                <div className="flex items-center gap-2">
                  <Skeleton className="h-8 w-20 rounded-md" />
                  <Skeleton className="h-8 w-8 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        ) : orders.length === 0 ? (
          search.q || search.status || search.payment || search.from || search.to ? (
            <div className="rounded-2xl border bg-card p-8 text-center space-y-3">
              <p className="font-medium text-foreground">No orders match these filters.</p>
              <p className="text-xs text-muted-foreground">
                Try clearing your search query or selecting a different status filter.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate({ search: {}, replace: true })}
              >
                Clear all filters
              </Button>
            </div>
          ) : (
            <div className="rounded-2xl border bg-card p-12 text-center space-y-3 shadow-xs">
              <Package className="h-12 w-12 text-muted-foreground/40 mx-auto" />
              <h3 className="font-semibold text-lg">
                {view === "deleted" ? "No deleted orders" : "No orders yet"}
              </h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                {view === "deleted"
                  ? "Soft-deleted unwanted, duplicate, cancelled, or test orders will appear here so you can restore them anytime."
                  : "When customer purchases are made on the live RIOTOUS storefront, orders will be recorded and displayed here in real time."}
              </p>
            </div>
          )
        ) : (
          <div className="space-y-3">
            {orders.map((o) => {
              const d = new Date(o.created_at);
              const dateStr = !isNaN(d.getTime())
                ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
                : o.created_at;
              const timeStr = !isNaN(d.getTime())
                ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
                : "";
              const totalQuantity = (o.items ?? []).reduce(
                (acc, item) => acc + (Number(item.quantity) || 1),
                0,
              );
              const shippingStatusLabel =
                o.courier_name && o.tracking_number
                  ? `${o.courier_name} (${o.tracking_number})`
                  : o.status === "Delivered"
                    ? "Delivered to Customer"
                    : o.status === "Shipped"
                      ? "In Transit / Dispatched"
                      : o.status === "Cancelled"
                        ? "Order Cancelled"
                        : o.status === "Returned"
                          ? "Item Returned"
                          : o.status === "Refunded"
                            ? "Refund Completed"
                            : "Pending Dispatch";

              return (
                <div key={o.id} className="rounded-xl border bg-card overflow-hidden shadow-xs">
                  <div className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        {view === "active" && (
                          <input
                            type="checkbox"
                            aria-label={`Select ${o.order_number}`}
                            checked={selected.includes(o.id)}
                            onChange={(e) =>
                              setSelected((s) =>
                                e.target.checked ? [...s, o.id] : s.filter((x) => x !== o.id),
                              )
                            }
                          />
                        )}
                        <span className="font-mono font-bold text-base tracking-tight">
                          {o.order_number}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_TONE[o.status] ?? "bg-muted text-foreground"}`}
                        >
                          {o.status}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_TONE[o.payment_status] ?? "bg-muted text-foreground"}`}
                        >
                          {o.payment_status}
                        </span>
                        {o.invoice_number && (
                          <span className="hidden sm:inline-flex items-center gap-1 text-xs font-mono font-semibold text-brand-red bg-brand-red/10 border border-brand-red/20 px-2 py-0.5 rounded-md">
                            <FileText className="h-3 w-3" /> {o.invoice_number}
                          </span>
                        )}
                        <span className="hidden sm:inline-flex items-center gap-1 text-xs text-muted-foreground bg-muted/50 px-2 py-0.5 rounded-md">
                          <Truck className="h-3 w-3" /> {shippingStatusLabel}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="text-right mr-2">
                          <div className="font-bold text-base text-foreground">
                            {money(o.total_amount, o.currency)}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {totalQuantity} item(s)
                          </div>
                        </div>

                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1.5 h-8 text-xs font-semibold"
                          disabled={downloadingInvoiceId === o.id}
                          onClick={() => handleAdminDownloadPdf(o.id, o.order_number)}
                          title="Download PDF Tax Invoice"
                        >
                          {downloadingInvoiceId === o.id ? (
                            <>
                              <RefreshCw className="h-3.5 w-3.5 animate-spin" /> PDF...
                            </>
                          ) : (
                            <>
                              <Download className="h-3.5 w-3.5 text-brand-red" />
                              <span>{o.invoice_number ? o.invoice_number : "PDF Invoice"}</span>
                            </>
                          )}
                        </Button>

                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 w-8 p-0"
                          onClick={() => setExpanded(expanded === o.id ? null : o.id)}
                          aria-label={
                            expanded === o.id
                              ? `Collapse order ${o.order_number}`
                              : `Expand order ${o.order_number}`
                          }
                        >
                          {expanded === o.id ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </Button>

                        {view === "active" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            data-testid={`delete-order-btn-${o.order_number}`}
                            aria-label={`Delete order ${o.order_number}`}
                            title={`Delete order #${o.order_number}`}
                            disabled={
                              softDeleteMutation.isPending &&
                              softDeleteTarget?.id === o.id
                            }
                            className="h-8 w-8 p-0 text-red-600 hover:text-red-700 hover:bg-red-500/10"
                            onClick={() => setSoftDeleteTarget(o)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              data-testid={`restore-order-btn-${o.order_number}`}
                              disabled={restoringOrderId === o.id}
                              className="h-8 gap-1.5 text-xs border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10"
                              onClick={() => restoreMutation.mutate(o.id)}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              {restoringOrderId === o.id ? "Restoring…" : "Restore"}
                            </Button>
                            {!o.is_paid_protected && (
                              <Button
                                size="sm"
                                variant="ghost"
                                data-testid={`perm-delete-order-btn-${o.order_number}`}
                                aria-label={`Permanently delete order ${o.order_number}`}
                                title="Permanently delete unpaid/test order"
                                className="h-8 w-8 p-0 text-red-600 hover:text-red-700 hover:bg-red-500/10"
                                onClick={() => setPermanentDeleteTarget(o)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {view === "deleted" && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/25 bg-red-500/5 px-3 py-1.5 text-xs">
                        <span className="text-red-700 font-medium">
                          Soft-deleted{" "}
                          {o.deleted_at ? dateTime(o.deleted_at) : "recently"}
                          {o.deleted_by ? ` by ${o.deleted_by}` : ""}
                          {o.deleted_reason ? ` · Reason: ${o.deleted_reason}` : ""}
                        </span>
                        {o.is_paid_protected && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            <ShieldCheck className="h-3 w-3" />
                            Paid Record Protected
                          </span>
                        )}
                      </div>
                    )}

                    {/* Customer, Date, Time, and Products Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/50 text-xs text-muted-foreground">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-medium text-foreground flex items-center gap-1">
                          <User className="h-3.5 w-3.5 text-muted-foreground" /> {o.shipping_name}
                        </span>
                        <span>·</span>
                        <span className="flex items-center gap-1">
                          <Mail className="h-3 w-3" /> {o.shipping_email}
                        </span>
                        {o.shipping_phone && (
                          <>
                            <span>·</span>
                            <span className="flex items-center gap-1">
                              <Phone className="h-3 w-3" /> {o.shipping_phone}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" /> {dateStr}
                        </span>
                        {timeStr && (
                          <>
                            <span>·</span>
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3" /> {timeStr}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Products, Quantity, Size, Color summary */}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(o.items ?? []).map((item, idx) => (
                        <div
                          key={item.id || idx}
                          className="inline-flex items-center gap-1.5 rounded-lg border bg-muted/30 px-2.5 py-1 text-xs"
                        >
                          <span className="font-medium text-foreground">{item.product_name}</span>
                          <span className="rounded bg-background px-1.5 py-0.5 text-[10px] font-semibold border">
                            Qty: {item.quantity}
                          </span>
                          {item.selected_size && (
                            <span className="rounded bg-background px-1.5 py-0.5 text-[10px] border">
                              Size: {item.selected_size}
                            </span>
                          )}
                          {item.selected_color && (
                            <span className="rounded bg-background px-1.5 py-0.5 text-[10px] border">
                              Color: {item.selected_color}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {expanded === o.id && (
                    <div className="grid gap-6 border-t p-5 lg:grid-cols-2 bg-muted/10">
                      <div className="space-y-4">
                        <div>
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                            Order Line Items
                          </h3>
                          <OrderLineItemsList order={o} isExpanded={expanded === o.id} />
                        </div>

                        {/* Financial Totals */}
                        <div className="rounded-lg border bg-card p-4 space-y-2 text-sm">
                          <Row
                            label="Subtotal"
                            value={money(o.subtotal || o.total_amount, o.currency)}
                          />
                          {o.discount_amount > 0 && (
                            <Row
                              label={`Discount${o.discount_code ? ` (${o.discount_code})` : ""}`}
                              value={`-${money(o.discount_amount, o.currency)}`}
                            />
                          )}
                          <Row
                            label="Shipping"
                            value={
                              o.shipping_charge > 0 ? money(o.shipping_charge, o.currency) : "FREE"
                            }
                          />
                          <Row label="Tax" value={money(o.tax_amount, o.currency)} />
                          <div className="border-t pt-2">
                            <Row
                              label="Grand Total"
                              value={money(o.total_amount, o.currency)}
                              bold
                            />
                          </div>
                        </div>

                        {/* Official Tax Invoice & Compliance Card */}
                        <div className="rounded-lg border bg-card p-4 space-y-3 text-xs">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <FileText className="h-4 w-4 text-brand-red" />
                              <span className="font-bold text-xs uppercase tracking-wider text-foreground">
                                GST Tax Invoice &amp; Receipt
                              </span>
                            </div>
                            {o.invoice_number ? (
                              <span className="font-mono text-xs font-bold text-foreground bg-primary/10 text-primary px-2.5 py-0.5 rounded-full border border-primary/20">
                                {o.invoice_number}
                              </span>
                            ) : (
                              <span className="text-[11px] text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                                Not generated yet
                              </span>
                            )}
                          </div>

                          <div className="space-y-1 text-muted-foreground">
                            {o.invoice_date && (
                              <div>
                                Invoice Date:{" "}
                                <strong className="text-foreground">
                                  {new Date(o.invoice_date).toLocaleDateString("en-IN", {
                                    day: "numeric",
                                    month: "short",
                                    year: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </strong>
                              </div>
                            )}
                            <div>
                              Format:{" "}
                              <strong>
                                A4 PDF (Amazon India standard structure, RIOTOUS branding)
                              </strong>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2 pt-1">
                            <Button
                              size="sm"
                              className="flex-1 gap-1.5 bg-foreground text-background text-xs font-semibold hover:opacity-90"
                              disabled={downloadingInvoiceId === o.id}
                              onClick={() => handleAdminDownloadPdf(o.id, o.order_number)}
                            >
                              {downloadingInvoiceId === o.id ? (
                                <>
                                  <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Generating
                                  PDF...
                                </>
                              ) : (
                                <>
                                  <Download className="h-3.5 w-3.5" /> Download PDF Invoice
                                </>
                              )}
                            </Button>

                            <Button
                              size="sm"
                              variant="outline"
                              className="gap-1.5 text-xs"
                              disabled={retryingInvoiceId === o.id}
                              onClick={() => handleAdminRetryInvoice(o.id)}
                              title="Generate or re-sync invoice snapshot"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 ${retryingInvoiceId === o.id ? "animate-spin" : ""}`}
                              />
                              {retryingInvoiceId === o.id ? "Regenerating..." : "Regenerate / Sync"}
                            </Button>
                          </div>
                        </div>

                        {/* Customer Addresses */}
                        <div className="grid gap-3 sm:grid-cols-2 text-xs">
                          <div className="rounded-lg border bg-card p-3 space-y-1">
                            <div className="font-semibold text-foreground flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 text-brand-red" /> Shipping Address
                            </div>
                            <div className="font-medium text-foreground">{o.shipping_name}</div>
                            <div className="text-muted-foreground whitespace-pre-line leading-relaxed">
                              {o.shipping_address}
                            </div>
                            {o.shipping_phone && (
                              <div className="text-muted-foreground pt-1">{o.shipping_phone}</div>
                            )}
                          </div>

                          <div className="rounded-lg border bg-card p-3 space-y-1">
                            <div className="font-semibold text-foreground flex items-center gap-1">
                              <CreditCard className="h-3.5 w-3.5 text-brand-red" /> Billing Address
                            </div>
                            <div className="text-muted-foreground whitespace-pre-line leading-relaxed">
                              {o.billing_address || o.shipping_address}
                            </div>
                            <div className="pt-1 text-muted-foreground space-y-0.5">
                              <div>
                                Payment Method: <strong>{o.payment_method}</strong>
                              </div>
                              <div>
                                Payment Status:{" "}
                                <strong
                                  className={o.payment_status === "Paid" ? "text-emerald-500" : ""}
                                >
                                  {o.payment_status}
                                </strong>
                              </div>
                              {o.razorpay_order_id && (
                                <div className="font-mono text-[11px] text-muted-foreground">
                                  Razorpay Order:{" "}
                                  <span className="text-foreground">{o.razorpay_order_id}</span>
                                </div>
                              )}
                              {o.razorpay_payment_id && (
                                <div className="font-mono text-[11px] text-muted-foreground">
                                  Razorpay Txn:{" "}
                                  <span className="text-foreground font-semibold">
                                    {o.razorpay_payment_id}
                                  </span>
                                </div>
                              )}
                              {o.paid_at && (
                                <div className="text-[11px] text-emerald-500">
                                  Paid At: {new Date(o.paid_at).toLocaleString("en-IN")}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {view === "active" ? (
                        <OrderControls
                          order={o}
                          onSave={(p) => update.mutate(p)}
                          onDeleteOrder={() => setSoftDeleteTarget(o)}
                          deleting={
                            softDeleteMutation.isPending && softDeleteTarget?.id === o.id
                          }
                          busy={update.isPending}
                        />
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
                          <div className="text-xs text-muted-foreground space-y-1">
                            <p className="font-semibold text-foreground">
                              Order #{o.order_number} is currently in Deleted Orders
                            </p>
                            <p>
                              Restoring puts it back into Active Orders with its original items, payment, and tracking intact.
                            </p>
                            {o.is_paid_protected && (
                              <p className="text-emerald-700 font-medium">
                                Permanent deletion is disabled because this order has a Paid financial record.
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={restoringOrderId === o.id}
                              className="gap-1.5 border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10"
                              onClick={() => restoreMutation.mutate(o.id)}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              {restoringOrderId === o.id ? "Restoring…" : "Restore Order"}
                            </Button>
                            {!o.is_paid_protected && (
                              <Button
                                size="sm"
                                variant="destructive"
                                className="gap-1.5"
                                onClick={() => setPermanentDeleteTarget(o)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Permanently Delete
                              </Button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t text-sm">
                <div className="text-xs text-muted-foreground">
                  Showing {Math.min((page - 1) * limit + 1, totalCount)}–
                  {Math.min(page * limit, totalCount)} of {totalCount} order(s)
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1"
                    disabled={page <= 1}
                    onClick={() => setSearchKey("page", Math.max(1, page - 1))}
                  >
                    <ChevronLeft className="h-4 w-4" /> Previous
                  </Button>
                  <div className="text-xs font-medium px-2">
                    Page {page} of {totalPages}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1"
                    disabled={page >= totalPages}
                    onClick={() => setSearchKey("page", Math.min(totalPages, page + 1))}
                  >
                    Next <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <span>Per page:</span>
                  {[25, 50, 100].map((sz) => (
                    <button
                      key={sz}
                      className={`px-2 py-1 rounded border text-xs ${
                        limit === sz
                          ? "bg-primary text-primary-foreground font-semibold border-primary"
                          : "bg-background hover:bg-muted text-foreground"
                      }`}
                      onClick={() => {
                        navigate({
                          search: (prev: any) => ({ ...prev, limit: sz, page: 1 }),
                          replace: true,
                        });
                      }}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Amazon Export Confirmation Modal */}
      {amazonModalOpen && (
        <AmazonExportModal
          template={amazonTemplates.find((t) => t.id === selectedTemplateId) ?? null}
          exportScope={
            selected.length > 0 ? `${selected.length} selected order(s)` : `${totalCount} order(s)`
          }
          exporting={amazonExporting}
          onClose={() => setAmazonModalOpen(false)}
          onConfirm={handleAmazonExport}
        />
      )}

      {/* Soft Delete Order Confirmation Modal */}
      <SoftDeleteOrderDialog
        order={softDeleteTarget}
        isPending={softDeleteMutation.isPending}
        onClose={() => {
          if (!softDeleteMutation.isPending) setSoftDeleteTarget(null);
        }}
        onConfirm={(reason) => {
          if (!softDeleteTarget || softDeleteMutation.isPending) return;
          softDeleteMutation.mutate({
            orderId: softDeleteTarget.id,
            reason: reason || null,
          });
        }}
      />

      {/* Secondary Confirmation Modal for Permanent Deletion (Eligible Unpaid/Test Orders Only) */}
      <PermanentDeleteOrderDialog
        order={permanentDeleteTarget}
        isPending={permanentDeleteMutation.isPending}
        onClose={() => {
          if (!permanentDeleteMutation.isPending) setPermanentDeleteTarget(null);
        }}
        onConfirm={(confirmOrderNumber) => {
          if (!permanentDeleteTarget || permanentDeleteMutation.isPending) return;
          permanentDeleteMutation.mutate({
            orderId: permanentDeleteTarget.id,
            confirmOrderNumber,
          });
        }}
      />
    </React.Fragment>
  );
}

function AmazonExportModal({
  template,
  exportScope,
  exporting,
  onClose,
  onConfirm,
}: {
  template: import("@/lib/amazon-export.functions").AmazonTemplate | null;
  exportScope: string;
  exporting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const unmappedCount = template ? template.headers.filter((h) => !template.mapping[h]).length : 0;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md rounded-2xl border bg-card shadow-2xl">
        <div className="p-6 space-y-4">
          <div className="flex items-center gap-3">
            <Package className="h-6 w-6 text-brand-red" />
            <div>
              <h2 className="font-bold text-base">Amazon Export</h2>
              <p className="text-xs text-muted-foreground">{template?.name}</p>
            </div>
          </div>

          <div className="rounded-lg border bg-muted/30 p-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Template</span>
              <span className="font-medium">{template?.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Purpose</span>
              <span>{template?.purpose}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Scope</span>
              <span>{exportScope}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Columns</span>
              <span>{template?.headers.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Mapped</span>
              <span>{(template?.headers.length ?? 0) - unmappedCount}</span>
            </div>
          </div>

          {unmappedCount > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                {unmappedCount} column{unmappedCount > 1 ? "s" : ""} are not mapped and will be
                blank in the output. Go to{" "}
                <Link to="/admin/settings" className="underline">
                  Settings → Amazon Export
                </Link>{" "}
                to complete the mapping.
              </span>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            Orders with multiple items generate <strong>one row per item</strong>. The output file
            will exactly match your uploaded Amazon template structure.
          </p>

          <div className="flex gap-2 pt-1">
            <Button variant="outline" className="flex-1" onClick={onClose} disabled={exporting}>
              Cancel
            </Button>
            <Button
              className="flex-1 bg-brand-red text-white hover:bg-brand-red/90"
              disabled={exporting}
              onClick={onConfirm}
            >
              {exporting ? "Generating…" : "Generate & Download"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-semibold" : ""}`}>
      <span className={bold ? "" : "text-muted-foreground"}>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function OrderControls({
  order,
  onSave,
  onDeleteOrder,
  deleting = false,
  busy,
}: {
  order: AdminOrder;
  onSave: (p: {
    orderId: string;
    status?: string;
    paymentStatus?: string;
    courierName?: string | null;
    trackingNumber?: string | null;
    trackingUrl?: string | null;
    adminNotes?: string | null;
  }) => void;
  onDeleteOrder?: () => void;
  deleting?: boolean;
  busy: boolean;
}) {
  const qc = useQueryClient();
  const dispatchZippyyFn = useServerFn(adminDispatchZippyyShipment);

  const [status, setStatus] = useState(order.status);
  const [payment, setPayment] = useState(order.payment_status);
  const [courier, setCourier] = useState(order.courier_name ?? "");
  const [tracking, setTracking] = useState(order.tracking_number ?? "");
  const [trackingUrl, setTrackingUrl] = useState(order.tracking_url ?? "");
  const [notes, setNotes] = useState(order.admin_notes ?? "");

  const dispatchMutation = useMutation({
    mutationFn: async () => {
      return await dispatchZippyyFn({ data: { orderId: order.id } });
    },
    onSuccess: (res) => {
      toast.success(`Dispatched via ${res.courierName}! AWB: ${res.awbNumber}`);
      setCourier(res.courierName);
      setTracking(res.awbNumber);
      if (res.trackingUrl) {
        setTrackingUrl(res.trackingUrl);
      }
      setStatus("Shipped");
      qc.invalidateQueries({ queryKey: ["admin", "orders"] });
      qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to dispatch with Zippyy.");
    },
  });

  const isZippyyAllocated = Boolean(
    order.tracking_number || order.zippyy_order_id || dispatchMutation.data?.awbNumber,
  );

  return (
    <div className="space-y-4">
      {/* 🚀 Zippyy Automated Dispatch Card */}
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Truck className="h-4 w-4 text-primary" />
            <span className="font-bold text-xs uppercase tracking-wider text-foreground">
              Zippyy Logistics Fulfillment
            </span>
          </div>
          {isZippyyAllocated ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
              ● AWB Allocated
            </span>
          ) : (
            <span className="text-[11px] text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
              Ready for Dispatch
            </span>
          )}
        </div>

        {isZippyyAllocated ? (
          <div className="space-y-2 text-xs">
            <div className="flex justify-between items-center bg-card p-2.5 rounded-lg border">
              <span className="text-muted-foreground">
                Courier:{" "}
                <strong className="text-foreground">
                  {order.courier_name || dispatchMutation.data?.courierName || "Assigned Carrier"}
                </strong>
              </span>
              <span className="font-mono font-medium text-foreground">
                AWB:{" "}
                {order.tracking_number || dispatchMutation.data?.awbNumber || order.zippyy_order_id}
              </span>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {order.shipping_label_url || dispatchMutation.data?.shippingLabelUrl ? (
                <a
                  href={order.shipping_label_url || dispatchMutation.data?.shippingLabelUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-foreground text-background px-3 py-2 text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  <Printer className="h-3.5 w-3.5" /> Print Zippyy Label
                </a>
              ) : null}
              {(order.tracking_url || trackingUrl || dispatchMutation.data?.trackingUrl) && (
                <a
                  href={order.tracking_url || trackingUrl || dispatchMutation.data?.trackingUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Live Tracking
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2 pt-1">
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Instantly book forward shipment with Zippyy, assign courier
              (Delhivery/DTDC/Xpressbees), and generate printable shipping label.
            </p>
            <Button
              size="sm"
              className="w-full gap-2 bg-primary text-primary-foreground font-semibold shadow-sm hover:opacity-95"
              disabled={dispatchMutation.isPending || busy}
              onClick={() => dispatchMutation.mutate()}
            >
              <Truck className="h-4 w-4" />
              {dispatchMutation.isPending ? "Booking with Zippyy..." : "Dispatch via Zippyy"}
            </Button>
          </div>
        )}
      </div>

      <div className="border-t pt-3 space-y-3">
        <h3 className="text-xs font-semibold uppercase text-muted-foreground">
          Manual Override Controls
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label className="text-xs">Order status</Label>
            <select
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs">Payment status</Label>
            <select
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={payment}
              onChange={(e) => setPayment(e.target.value)}
            >
              {PAYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs">Courier</Label>
            <Input value={courier} onChange={(e) => setCourier(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Tracking number</Label>
            <Input value={tracking} onChange={(e) => setTracking(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Label className="text-xs">Tracking URL</Label>
            <Input value={trackingUrl} onChange={(e) => setTrackingUrl(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Label className="text-xs">Internal notes</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Marking an order Shipped deducts reserved stock. Cancelling, returning or refunding it
          restores inventory.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button
            variant="outline"
            disabled={busy || deleting}
            onClick={() =>
              onSave({
                orderId: order.id,
                status,
                paymentStatus: payment,
                courierName: courier.trim() || null,
                trackingNumber: tracking.trim() || null,
                trackingUrl: trackingUrl.trim() || null,
                adminNotes: notes.trim() || null,
              })
            }
          >
            {busy ? "Saving…" : "Save order"}
          </Button>

          {onDeleteOrder && (
            <Button
              type="button"
              variant="outline"
              data-testid={`detail-delete-order-btn-${order.order_number}`}
              disabled={busy || deleting}
              onClick={onDeleteOrder}
              className="gap-1.5 border-red-500/40 text-red-600 hover:bg-red-500/10 hover:text-red-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {deleting ? "Deleting…" : "Delete Order"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function SoftDeleteOrderDialog({
  order,
  isPending,
  onClose,
  onConfirm,
}: {
  order: AdminOrder | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (order) {
      setReason("");
      if (!dialog.open) {
        dialog.returnValue = "";
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.returnValue = "";
      dialog.close();
    }
  }, [order]);

  const orderIdLabel = order?.order_number || order?.id || "";

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "closerequest" } as any)}
      aria-labelledby="soft-delete-order-title"
      className="riotous-confirm-dialog"
      onCancel={(e) => {
        if (isPending) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onClose();
      }}
    >
      {order && (
        <div className="rounded-2xl border border-border bg-card text-foreground shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-red-500/10 text-red-600">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <h1 id="soft-delete-order-title" className="text-base font-bold tracking-tight">
                Delete Order
              </h1>
            </div>
            <button
              type="button"
              disabled={isPending}
              onClick={onClose}
              aria-label="Close delete confirmation"
              className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors disabled:opacity-50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="p-5 space-y-4 text-sm">
            <div className="rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Order ID</span>
                <span className="font-mono font-bold text-foreground">#{orderIdLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Customer</span>
                <span className="font-semibold text-foreground">
                  {order.shipping_name || "Customer"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Total · Payment</span>
                <span className="font-medium text-foreground">
                  {money(order.total_amount, order.currency)} · {order.payment_status}
                </span>
              </div>
            </div>

            <p className="font-medium text-foreground leading-relaxed" data-testid="soft-delete-confirm-message">
              Are you sure you want to delete order #{orderIdLabel}? This order will be removed from the active orders list.
            </p>

            {order.is_paid_protected ? (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                <span>
                  This order has a <strong>Paid</strong> financial record. Deleting moves it to Deleted Orders for archival without triggering a refund, cancelling shipments, or changing stock. Permanent deletion remains disabled.
                </span>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Deleting removes the order from Active Orders without modifying stock quantities, shipments, or refunds. You can restore it anytime from the Deleted Orders tab.
              </p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="soft-delete-reason" className="text-xs font-medium text-muted-foreground">
                Deletion Note (optional)
              </Label>
              <Input
                id="soft-delete-reason"
                value={reason}
                maxLength={250}
                disabled={isPending}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Duplicate, cancelled, or test order"
                className="h-9 text-xs"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                autoFocus
                disabled={isPending}
                onClick={onClose}
                data-testid="soft-delete-cancel-btn"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={isPending}
                onClick={() => onConfirm(reason)}
                data-testid="soft-delete-confirm-btn"
                className="gap-1.5"
              >
                {isPending && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                {isPending ? "Deleting Order…" : "Delete Order"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}

function PermanentDeleteOrderDialog({
  order,
  isPending,
  onClose,
  onConfirm,
}: {
  order: AdminOrder | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (confirmOrderNumber: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [typedNumber, setTypedNumber] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (order) {
      setTypedNumber("");
      setAcknowledged(false);
      if (!dialog.open) {
        dialog.returnValue = "";
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.returnValue = "";
      dialog.close();
    }
  }, [order]);

  const expectedCode = String(order?.order_number || order?.id || "").trim();
  const isReady =
    Boolean(order) &&
    acknowledged &&
    typedNumber.trim().toUpperCase() === expectedCode.toUpperCase();

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "closerequest" } as any)}
      aria-labelledby="perm-delete-order-title"
      className="riotous-confirm-dialog"
      onCancel={(e) => {
        if (isPending) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onClose();
      }}
    >
      {order && (
        <div className="rounded-2xl border border-red-500/40 bg-card text-foreground shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-5 py-4 bg-red-500/5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-red-500/15 text-red-600">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              </span>
              <h1 id="perm-delete-order-title" className="text-base font-bold tracking-tight text-red-600">
                Permanent Order Deletion
              </h1>
            </div>
            <button
              type="button"
              disabled={isPending}
              onClick={onClose}
              aria-label="Close permanent delete modal"
              className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors disabled:opacity-50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="p-5 space-y-4 text-sm">
            <p className="text-xs leading-relaxed text-muted-foreground">
              You are permanently removing unpaid/test order{" "}
              <strong className="text-foreground font-mono">#{expectedCode}</strong> (
              {order.shipping_name || "Customer"}). This action cannot be undone. Stock quantities and customer profiles will not be modified.
            </p>

            <label className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary/40 p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={acknowledged}
                disabled={isPending}
                onChange={(e) => setAcknowledged(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I understand permanent deletion cannot be undone and have verified this is an eligible non-paid/test order.
              </span>
            </label>

            <div className="space-y-1.5">
              <Label htmlFor="perm-delete-confirm-code" className="text-xs font-medium">
                Type <span className="font-mono font-bold text-foreground">{expectedCode}</span> to confirm:
              </Label>
              <Input
                id="perm-delete-confirm-code"
                value={typedNumber}
                disabled={isPending}
                onChange={(e) => setTypedNumber(e.target.value)}
                placeholder={expectedCode}
                className="h-9 font-mono text-xs"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                autoFocus
                disabled={isPending}
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={!isReady || isPending}
                onClick={() => onConfirm(typedNumber.trim())}
                className="gap-1.5"
              >
                {isPending && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                {isPending ? "Deleting…" : "Permanently Delete"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
