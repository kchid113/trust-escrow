import type { PaymentRailProvider } from "@/providers/payments/payment-rail.interface";
import { SimulatedEscrowRailProvider } from "@/providers/payments/simulated.rail";
import { StripeConnectRailProvider } from "@/providers/payments/stripe-connect.rail";
import { LocalDiskStorageProvider } from "@/providers/storage/local-disk.storage";
import { S3StorageProvider } from "@/providers/storage/s3.storage";
import type { StorageProvider } from "@/providers/storage/storage.interface";

let paymentRailSingleton: PaymentRailProvider | null = null;
let storageSingleton: StorageProvider | null = null;

export function getPaymentRailProvider(): PaymentRailProvider {
  if (!paymentRailSingleton) {
    const mode = process.env.PAYMENT_RAIL ?? "simulated";
    switch (mode) {
      case "simulated":
        paymentRailSingleton = new SimulatedEscrowRailProvider();
        break;
      case "stripe_connect":
        paymentRailSingleton = new StripeConnectRailProvider();
        break;
      default:
        throw new Error(
          `Unsupported PAYMENT_RAIL "${mode}". Supported: "simulated" | "stripe_connect"`
        );
    }
  }
  return paymentRailSingleton;
}

export function getStorageProvider(): StorageProvider {
  if (!storageSingleton) {
    const mode = process.env.STORAGE_PROVIDER ?? "local";
    switch (mode) {
      case "local":
        storageSingleton = new LocalDiskStorageProvider();
        break;
      case "s3":
        storageSingleton = new S3StorageProvider();
        break;
      default:
        throw new Error(
          `Unsupported STORAGE_PROVIDER "${mode}". Supported: "local" | "s3"`
        );
    }
  }
  return storageSingleton;
}
