import type { ReactNode } from "react";

export default function DashboardValue({ value }: { value: ReactNode }) {
  if (typeof value === "string" && /^n\/?a$/i.test(value.trim())) {
    return <span className="dashboard-na">N/A</span>;
  }

  return value;
}
