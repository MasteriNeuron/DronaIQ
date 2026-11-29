import type { Metadata } from "next";
import { ProductTourClient } from "./ProductTourClient";

export const metadata: Metadata = {
  title: "Product Tour — DronaIQ School Operating System",
  description:
    "Explore the complete DronaIQ School OS: 4 role portals, admissions & SIS, academics, ClearPay fees & accounting, HR payroll, Aurora websites, School AI Companion and Ops Intelligence.",
  alternates: { canonical: "/resources/product-tour" },
};

export default function ProductTourPage() {
  return <ProductTourClient />;
}
