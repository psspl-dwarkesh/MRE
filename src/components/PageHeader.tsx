import type { ReactNode } from "react";
import { Icon } from "./ui";

/** Standardised portal page header: eyebrow, gradient title, subtitle and a
 *  right-aligned slot (usually the sample-data tag). */
export function PageHeader({
  eyebrow,
  icon,
  title,
  subtitle,
  right,
}: {
  eyebrow?: string;
  icon?: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <div className="page-head reveal">
      <div className="col" style={{ gap: 4 }}>
        {eyebrow && (
          <span className="eyebrow">
            {icon && <Icon name={icon} size={14} />}
            {eyebrow}
          </span>
        )}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="muted t-body" style={{ maxWidth: "62ch" }}>{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}
