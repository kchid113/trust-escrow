import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TrustEscrow — B2C Vendor-Contractor Escrow Platform",
  description:
    "Pre-funded contractual escrow bound to structured evidentiary checklists, dual-party acceptance, and tamper-evident audit trails.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
