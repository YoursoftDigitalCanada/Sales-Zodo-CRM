import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import { Link, useInRouterContext, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import { resolveCrmPage, type CrmPageMeta } from "@/config/crm-pages";
import { cn } from "@/lib/utils";

type CrmPageHeaderMetaProps = {
  /** Route path or registry key. Defaults to the current location. */
  page?: string;
  title?: string;
  description?: ReactNode;
  icon?: LucideIcon;
  className?: string;
  /** Hide the Dashboard / Section / Page breadcrumb row. */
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
 * Left half of the unified CRM header: breadcrumb, icon tile, two-tone title and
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
  icon,
  className,
  hideBreadcrumb = false,
  pathname,
  inRouter,
}: CrmPageHeaderMetaProps & { pathname: string; inRouter: boolean }) {
  const meta: CrmPageMeta | undefined = resolveCrmPage(page ?? pathname);
  const Icon = icon ?? meta?.icon;
  const fullTitle = title ?? meta?.title ?? "Workspace";
  const space = fullTitle.indexOf(" ");
  const first = space === -1 ? fullTitle : fullTitle.slice(0, space);
  const accent = space === -1 ? "" : fullTitle.slice(space + 1);
  const copy = description ?? meta?.description;

  return (
    <div className={cn("crm-page-header-meta", className)}>
      {Icon ? (
        <div className="crm-page-header-mark">
          <Icon size={20} strokeWidth={2.1} />
        </div>
      ) : null}
      <div className="crm-page-header-copy">
        {!hideBreadcrumb ? (
          <nav className="crm-page-header-crumbs" aria-label="Breadcrumb">
            {inRouter ? <Link to="/dashboard">Dashboard</Link> : <span>Dashboard</span>}
            <ChevronRight size={12} className="shrink-0 opacity-70" />
            <span>{meta?.section ?? "Workspace"}</span>
            <ChevronRight size={12} className="shrink-0 opacity-70" />
            <span className="crm-page-header-crumb-current">{fullTitle}</span>
          </nav>
        ) : null}
        <h1 className="crm-page-header-title">
          {first}
          {accent ? <span className="crm-page-header-accent"> {accent}</span> : null}
        </h1>
        {copy ? <p className="crm-page-header-description">{copy}</p> : null}
      </div>
    </div>
  );
}

/**
 * Canonical CRM page header. Every sidebar module renders this so the title,
 * accent colour, icon, breadcrumb and spacing stay consistent, while the
 * `actions` slot keeps each page's own create/filter/export controls.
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
    <motion.header
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      className={cn("crm-page-header", className)}
    >
      <div className="crm-page-header-row">
        <CrmPageHeaderMeta
          page={page}
          title={title}
          description={description}
          icon={icon}
          hideBreadcrumb={hideBreadcrumb}
        />
        {actions ? <div className="crm-page-header-actions">{actions}</div> : null}
      </div>
      {children ? <div className="crm-page-header-extra">{children}</div> : null}
    </motion.header>
  );
}
