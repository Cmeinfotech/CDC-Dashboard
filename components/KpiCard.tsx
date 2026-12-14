import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import DashboardValue from "./DashboardValue";

type KpiCardProps = {
  title: string;
  count: ReactNode;
  subtitle?: ReactNode;
  className?: string;
  onClick?: () => void;
  href?: string;
  selected?: boolean;
  disabled?: boolean;
};

export default function KpiCard({ title, count, subtitle, className = "", onClick, href, selected = false, disabled = false }: KpiCardProps) {
  const classes = `kpi-card${className ? ` ${className}` : ""}${selected ? " is-active" : ""}`;
  const content = <><span className="kpi-card-title">{title}</span><strong className="kpi-card-count"><DashboardValue value={count} /></strong>{subtitle != null && <span className="kpi-card-subtitle"><DashboardValue value={subtitle} /></span>}{(onClick || href) && <ArrowRight className="kpi-card-link-arrow" size={14} aria-hidden="true" />}</>;

  if (onClick) {
    return <button type="button" className={classes} aria-pressed={selected} disabled={disabled} onClick={onClick}>{content}</button>;
  }

  if (href) return <Link href={href} className={classes}>{content}</Link>;
  return <article className={classes}>{content}</article>;
}
