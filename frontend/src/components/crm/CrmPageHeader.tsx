import type { CSSProperties, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { useInRouterContext, useLocation } from "react-router-dom";
import { resolveCrmPage, type CrmPageMeta } from "@/config/crm-pages";
import { cn } from "@/lib/utils";

type CrmPageHeaderMetaProps = {
  /** Route path or registry key. Defaults to the current location. */
  page?: string;
  title?: string;
  description?: ReactNode;
  /** Kept for API compatibility; the template header has no icon tile. */
  icon?: LucideIcon;
  className?: string;
  /** Hide the section eyebrow above the title. */
  hideBreadcrumb?: boolean;
};

type CrmPageHeaderProps = CrmPageHeaderMetaProps & {
  actions?: ReactNode;
  /** Extra header content rendered under the main row (tabs, filters, stats...). */
  children?: ReactNode;
};

function RoutedCrmPageHeaderMeta(props: CrmPageHeaderMetaProps) {
  const { pathname } = useLocation();
  return <CrmPageHeaderMetaContent {...props} pathname={pathname} inRouter />;
}

/**
 * Left half of the unified CRM header: section eyebrow, title and
 * a page-specific description. Use this when a page needs to keep a bespoke
 * header row but should still look identical to every other module.
 */
export function CrmPageHeaderMeta({
  ...props
}: CrmPageHeaderMetaProps) {
  const inRouter = useInRouterContext();
  return inRouter ? (
    <RoutedCrmPageHeaderMeta {...props} />
  ) : (
    <CrmPageHeaderMetaContent {...props} pathname={window.location.pathname} inRouter={false} />
  );
}

function CrmPageHeaderMetaContent({
  page,
  title,
  description,
  className,
  hideBreadcrumb = false,
  pathname,
}: CrmPageHeaderMetaProps & { pathname: string; inRouter: boolean }) {
  const meta: CrmPageMeta | undefined = resolveCrmPage(page ?? pathname);
  const fullTitle = title ?? meta?.title ?? "Workspace";
  const words = fullTitle.split(" ");
  const copy = description ?? meta?.description;

  return (
    <div className={cn("crm-page-header-meta", className)}>
      <div className="crm-page-header-copy">
        {!hideBreadcrumb && meta?.section ? <span className="crm-page-header-eyebrow">{meta.section}</span> : null}
        <h1 className="crm-page-header-title" aria-label={fullTitle}>
          {words.map((word, i) => (
            <span
              key={`${word}-${i}`}
              className="crm-page-header-word"
              style={{ "--i": i } as CSSProperties}
              aria-hidden="true"
            >
              {word}
              {i < words.length - 1 ? " " : ""}
            </span>
          ))}
        </h1>
        {copy ? (
          <p className="crm-page-header-description" style={{ "--i": words.length } as CSSProperties}>
            {copy}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Canonical CRM page header: Planora `PageHead` (Dashboard 26 components/ui.jsx).
 * Section eyebrow, one-colour title revealed word by word, muted sub, and the
 * page's own create/filter/export controls in the `actions` slot.
 */
export function CrmPageHeader({
  page,
  title,
  description,
  icon,
  actions,
  children,
  className,
  hideBreadcrumb,
}: CrmPageHeaderProps) {
  return (
    <header className={cn("crm-page-header", className)}>
      <div className="crm-page-header-row">
        <CrmPageHeaderMeta
          page={page}
          title={title}
          description={description}
          icon={icon}
          hideBreadcrumb={hideBreadcrumb}
        />
        {actions ? (
          <div className="crm-page-header-actions" style={{ "--i": 4 } as CSSProperties}>
            {actions}
          </div>
        ) : null}
      </div>
      {children ? <div className="crm-page-header-extra">{children}</div> : null}
    </header>
  );
}
