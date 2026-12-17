/**
 * Server functions for Storefront Shipping Rate & Serviceability Calculation
 * Computes deterministic Indian pincode zone rates using internal store settings
 * (without external third-party shipping aggregator API dependencies).
 */
import { createServerFn } from "@tanstack/react-start";
import { ensureDbSchema, getSql } from "@/lib/db";

export interface ShippingCourierQuote {
  courierId: string;
  courierName: string;
  estimatedDeliveryDays: number;
  freightCharge: number;
  codCharge: number;
  totalCharge: number;
  isSurface: boolean;
  isAir: boolean;
}

export interface ShippingEstimateResponse {
  isServiceable: boolean;
  pickupPincode: string;
  deliveryPincode: string;
  availableCouriers: ShippingCourierQuote[];
  cheapestRate: number;
  fastestDays: number;
  recommendedCourier?: ShippingCourierQuote;
}

export type ShippingEstimateInput = {
  pincode: string;
  weightGrams?: number;
  isCod?: boolean;
  orderValue?: number;
};

const METRO_PREFIXES = new Set(["11", "40", "56", "60", "50", "70", "38", "41"]);

export function calculateInternalShippingQuote(opts: {
  pickupPincode: string;
  deliveryPincode: string;
  weightGrams: number;
  isCod: boolean;
  standardRate: number;
  expressRate: number;
  freeThreshold: number;
  codExtraCharge: number;
  orderValue: number;
}): ShippingEstimateResponse {
  const deliveryPin = String(opts.deliveryPincode || "").trim();
  const pickupPin = String(opts.pickupPincode || "395006").trim() || "395006";

  if (!/^[1-9][0-9]{5}$/.test(deliveryPin)) {
    return {
      isServiceable: false,
      pickupPincode: pickupPin,
      deliveryPincode: deliveryPin,
      availableCouriers: [],
      cheapestRate: opts.standardRate,
      fastestDays: 5,
    };
  }

  const pickupPrefix = pickupPin.slice(0, 2);
  const delPrefix = deliveryPin.slice(0, 2);
  const isLocal = pickupPrefix === delPrefix;
  const isMetro = METRO_PREFIXES.has(delPrefix);

  const qualifiesFreeShipping = opts.orderValue >= opts.freeThreshold;
  const baseStandard = qualifiesFreeShipping
    ? 0
    : Math.max(
        0,
        isLocal ? Math.min(opts.standardRate, 69) : isMetro ? opts.standardRate : opts.standardRate,
      );

  const weightKg = Math.max(opts.weightGrams || 500, 500) / 1000;
  const weightSteps = Math.max(0, Math.ceil(weightKg / 0.5) - 1);
  const weightSurcharge = qualifiesFreeShipping ? 0 : weightSteps * 25;
  const codCharge = opts.isCod ? Math.max(0, opts.codExtraCharge) : 0;

  const standardFreight = baseStandard + weightSurcharge;
  const expressFreight = qualifiesFreeShipping
    ? Math.max(0, opts.expressRate - opts.standardRate)
    : opts.expressRate + weightSurcharge;

  const surfaceDays = isLocal ? 2 : isMetro ? 4 : 6;
  const airDays = isLocal ? 2 : isMetro ? 3 : 4;

  const couriers: ShippingCourierQuote[] = [
    {
      courierId: "delhivery_surface",
      courierName: "Delhivery Surface",
      estimatedDeliveryDays: surfaceDays,
      freightCharge: standardFreight,
      codCharge,
      totalCharge: standardFreight + codCharge,
      isSurface: true,
      isAir: false,
    },
    {
      courierId: "bluedart_air",
      courierName: "Blue Dart Air",
      estimatedDeliveryDays: airDays,
      freightCharge: expressFreight,
      codCharge,
      totalCharge: expressFreight + codCharge,
      isSurface: false,
      isAir: true,
    },
    {
      courierId: "dtdc_express",
      courierName: "DTDC Express",
      estimatedDeliveryDays: airDays + 1,
      freightCharge: standardFreight + 20,
      codCharge,
      totalCharge: standardFreight + 20 + codCharge,
      isSurface: true,
      isAir: false,
    },
  ];

  return {
    isServiceable: true,
    pickupPincode: pickupPin,
    deliveryPincode: deliveryPin,
    availableCouriers: couriers,
    cheapestRate: Math.min(...couriers.map((c) => c.totalCharge)),
    fastestDays: Math.min(...couriers.map((c) => c.estimatedDeliveryDays)),
    recommendedCourier: couriers[0],
  };
}

export const getShippingEstimate = createServerFn({ method: "POST" })
  .validator((d: ShippingEstimateInput) => ({
    pincode: String(d?.pincode || "")
      .trim()
      .slice(0, 10),
    weightGrams: Number(d?.weightGrams || 500),
    isCod: Boolean(d?.isCod),
    orderValue: Number(d?.orderValue || 0),
  }))
  .handler(async ({ data }): Promise<ShippingEstimateResponse> => {
    let pickupPincode = "395006";
    let standardRate = 99;
    let expressRate = 199;
    let freeThreshold = 1499;
    let codExtraCharge = 0;

    try {
      await ensureDbSchema();
      const sql = getSql();
      const rows = await sql`
        SELECT seller_pincode, standard_shipping_charge, express_shipping_charge,
               free_shipping_threshold, cod_extra_charge
        FROM store_settings
        WHERE id = 'default'
        LIMIT 1
      `;
      if (rows && rows.length > 0) {
        const row = rows[0] as Record<string, unknown>;
        if (row.seller_pincode && /^[1-9][0-9]{5}$/.test(String(row.seller_pincode))) {
          pickupPincode = String(row.seller_pincode);
        }
        if (Number.isFinite(Number(row.standard_shipping_charge))) {
          standardRate = Math.max(0, Number(row.standard_shipping_charge));
        }
        if (Number.isFinite(Number(row.express_shipping_charge))) {
          expressRate = Math.max(standardRate, Number(row.express_shipping_charge));
        }
        if (Number.isFinite(Number(row.free_shipping_threshold))) {
          freeThreshold = Math.max(0, Number(row.free_shipping_threshold));
        }
        if (Number.isFinite(Number(row.cod_extra_charge))) {
          codExtraCharge = Math.max(0, Number(row.cod_extra_charge));
        }
      }
    } catch {
      // Safe defaults above
    }

    return calculateInternalShippingQuote({
      pickupPincode,
      deliveryPincode: data.pincode,
      weightGrams: data.weightGrams,
      isCod: data.isCod,
      standardRate,
      expressRate,
      freeThreshold,
      codExtraCharge,
      orderValue: data.orderValue,
    });
  });
