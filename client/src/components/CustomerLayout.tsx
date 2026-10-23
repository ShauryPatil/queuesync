import type { ReactNode } from "react";
import CustomerNav from "@/components/CustomerNav";

/** Shared entry layout for public and signed-in customer routes. */
export default function CustomerLayout({ children, landing = false }: { children: ReactNode; landing?: boolean }) {
  return (
    <div className={`customer-layout min-h-screen${landing ? " customer-layout-landing" : ""}`}>
      <CustomerNav />
      {children}
    </div>
  );
}
