// Ported from the Planora template (modals/Drawers.jsx → ContactDrawer), filled with a CRM contact.
import Icon from "@/components/planora/tpl/Icon";
import { Avatar, Chip, CountUp, Drawer, Ring, Segmented } from "@/components/planora/tpl/ui";
import { hueOf, usd } from "@/components/planora/tpl/format";
import { copyText } from "@/components/planora/tpl/files";
import { ActivityTimeline } from "@/components/ActivityTimeline";
import { type Contact, type DealLite, STATUSES, STATUS_LABEL, STATUS_TONE, authorityColor, authorityOf, buyingRoleOptions } from "./constants";

const STATUS_ITEMS = STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }));

const authorityNote = (score: number, contact: Contact) => {
  const role = contact.roleInBuyingProcess ? `${contact.roleInBuyingProcess}` : "";
  const seniority = contact.seniorityLevel ? `${contact.seniorityLevel}` : "";
  const who = [role, seniority].filter(Boolean).join(" · ");
  if (!score) return who ? `${who} — buying authority not scored yet.` : "Buying authority not scored yet. Add it from Edit.";
  const level = score >= 4 ? "Strong say in the purchase" : score >= 3 ? "Shapes the decision" : "Limited say in the purchase";
  return who ? `${level} — ${who}.` : `${level}.`;
};

export interface ContactDrawerProps {
  open: boolean;
  contact: Contact;
  dealsById: Map<string, DealLite>;
  lastContactedLabel: string;
  canUpdate: boolean;
  canDelete: boolean;
  canSendEmail: boolean;
  canViewEmails: boolean;
  canViewDeals: boolean;
  canCreateDeals: boolean;
  onClose: () => void;
  onEmail: () => void;
  onCall: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSetType: (type: string) => void;
  onNotify: (title: string, body?: string) => void;
  go: (path: string) => void;
}

export default function ContactDrawer({
  open,
  contact: c,
  dealsById,
  lastContactedLabel,
  canUpdate,
  canDelete,
  canSendEmail,
  canViewEmails,
  canViewDeals,
  canCreateDeals,
  onClose,
  onEmail,
  onCall,
  onEdit,
  onDelete,
  onSetType,
  onNotify,
  go,
}: ContactDrawerProps) {
  const score = authorityOf(c);
  const theirDeals = (c.deals || []).map((d) => ({ ...d, info: dealsById.get(String(d.dealId)) }));
  const createDealPath = `/deals?create=1&contactId=${c.id}${c.clientId ? `&clientId=${c.clientId}` : ""}`;

  const copy = async () => {
    if (!c.contactEmail) return;
    const ok = await copyText(c.contactEmail);
    onNotify(ok ? "Email copied" : "Copy blocked by the browser", c.contactEmail);
  };

  const links: { label: string; value: string; run?: () => void }[] = [
    { label: "Organization", value: c.clientName || "Not linked", run: c.clientId ? () => go(`/client-list/${c.clientId}`) : undefined },
    { label: "Tasks", value: "Create / view tasks", run: () => go(`/tasks?contactId=${c.id}`) },
    { label: "Meetings", value: "Calendar", run: () => go("/calendar") },
    { label: "Emails", value: c.contactEmail || "Mailbox", run: canViewEmails ? () => go("/mail") : undefined },
    { label: "Documents", value: "Contact documents", run: () => go(`/documents?linkedEntityType=Contact&linkedEntityId=${c.id}`) },
    { label: "Proposals", value: "Related proposals", run: () => go(`/proposals?contactId=${c.id}`) },
    { label: "Invoices & payments", value: "Billing history", run: () => go(`/invoice/list?contactId=${c.id}`) },
  ];

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={c.contactPerson || "Contact"}
      width={460}
      head={
        <div className="dr-head">
          <Avatar name={c.contactPerson || "?"} hue={hueOf(c.contactPerson || "?")} size={54} />
          <div>
            <small>{[c.designation, c.clientName].filter(Boolean).join(" · ") || "Contact"}</small>
            <h3>{c.contactPerson || "Unknown"}</h3>
          </div>
        </div>
      }
      footer={
        canDelete || canCreateDeals ? (
          <>
            {canDelete ? (
              <button type="button" className="btn soft" onClick={onDelete}>
                <Icon name="trash" size={17} /> Delete
              </button>
            ) : null}
            {canCreateDeals ? (
              <button type="button" className="btn accent" onClick={() => go(createDealPath)}>
                <Icon name="plus" size={17} stroke={2.4} /> Create deal
              </button>
            ) : null}
          </>
        ) : null
      }
    >
      <div className="dr-actions">
        {canSendEmail ? (
          <button type="button" className="btn outline sm" onClick={onEmail} disabled={!c.contactEmail}>
            <Icon name="mail" size={16} /> Email
          </button>
        ) : null}
        <button type="button" className="btn outline sm" onClick={onCall} disabled={!(c.contactNo || c.mobile)}>
          <Icon name="phone" size={16} /> Call
        </button>
        <button type="button" className="btn outline sm" onClick={() => {
          // Carry the contact (and its account) so the meeting form can be prefilled.
          const q = new URLSearchParams({ create: "1", contactId: String(c.id) });
          if (c.clientId) q.set("clientId", String(c.clientId));
          if (c.contactPerson) q.set("title", `Meeting with ${c.contactPerson}`);
          go(`/calendar?${q.toString()}`);
        }}>
          <Icon name="calendar" size={16} /> Meeting
        </button>
        {canUpdate ? (
          <button type="button" className="btn outline sm" onClick={onEdit}>
            <Icon name="pencil" size={16} /> Edit
          </button>
        ) : null}
      </div>

      <div className="dr-score">
        <Ring className="" value={score / 5} size={74} stroke={8} color={authorityColor(score)}>
          <strong>{score ? <CountUp value={score} duration={900} /> : "—"}</strong>
        </Ring>
        <div>
          <strong>Buying authority{score ? ` · ${score} of 5` : ""}</strong>
          <p>{authorityNote(score, c)}</p>
        </div>
      </div>

      <h4 className="dr-title">Type</h4>
      {canUpdate ? (
        <Segmented size="sm" label="Contact type" items={STATUS_ITEMS} value={c.type} onChange={(v: string) => v !== c.type && onSetType(v)} />
      ) : (
        <Chip tone={STATUS_TONE[c.type]} dot>
          {STATUS_LABEL[c.type] ?? c.type}
        </Chip>
      )}

      <div className="dr-tags">
        {c.relationshipStatus ? (
          <Chip tone={c.relationshipStatus === "Active" ? "green" : "muted"} dot>
            {c.relationshipStatus}
          </Chip>
        ) : null}
        {c.isPrimary ? <Chip tone="accent">Primary contact</Chip> : null}
      </div>

      <dl className="dr-grid">
        <div className="wide">
          <dt>Email</dt>
          <dd>
            {c.contactEmail ? (
              <button type="button" className="copy-line" onClick={copy}>
                {c.contactEmail} <Icon name="copy" size={14} />
              </button>
            ) : (
              "—"
            )}
          </dd>
        </div>
        <div>
          <dt>Phone</dt>
          <dd>{c.contactNo || c.mobile || "—"}</dd>
        </div>
        <div>
          <dt>Mobile</dt>
          <dd>{c.mobile || "—"}</dd>
        </div>
        <div>
          <dt>Job title</dt>
          <dd>{c.designation || "—"}</dd>
        </div>
        <div>
          <dt>Department</dt>
          <dd>{c.department || "—"}</dd>
        </div>
        <div>
          <dt>Owner</dt>
          <dd>{c.assignedToName || "—"}</dd>
        </div>
        <div>
          <dt>Last contacted</dt>
          <dd>{lastContactedLabel}</dd>
        </div>
        <div>
          <dt>Preferred method</dt>
          <dd>{c.preferredContactMethod || "—"}</dd>
        </div>
        <div>
          <dt>Time zone</dt>
          <dd>{c.timeZone || "—"}</dd>
        </div>
        {c.secondaryEmail ? (
          <div>
            <dt>Secondary email</dt>
            <dd>{c.secondaryEmail}</dd>
          </div>
        ) : null}
        {c.alternatePhone ? (
          <div>
            <dt>Alternate phone</dt>
            <dd>{c.alternatePhone}</dd>
          </div>
        ) : null}
        {c.linkedin ? (
          <div className="wide">
            <dt>LinkedIn</dt>
            <dd>
              <a className="copy-line" href={c.linkedin} target="_blank" rel="noreferrer">
                {c.linkedin.replace(/^https?:\/\/(www\.)?/, "")} <Icon name="external" size={14} />
              </a>
            </dd>
          </div>
        ) : null}
      </dl>

      {c.tags?.length ? (
        <div className="dr-tags">
          {c.tags.map((t) => (
            <Chip key={t} tone="muted">
              #{t}
            </Chip>
          ))}
        </div>
      ) : null}

      <h4 className="dr-title">Role in buying process</h4>
      <div className="dr-tags">
        {buyingRoleOptions.map((role) => (
          <Chip key={role} tone={c.roleInBuyingProcess === role ? "accent" : "muted"}>
            {role}
          </Chip>
        ))}
      </div>

      <h4 className="dr-title">Deals ({theirDeals.length})</h4>
      {theirDeals.length ? (
        <ul className="dr-deals">
          {theirDeals.map((d) => (
            <li key={d.id}>
              <button type="button" disabled={!canViewDeals} onClick={() => go(`/deals?dealId=${d.dealId}`)}>
                <span>
                  <strong>{d.dealName || d.info?.name || "Deal"}</strong>
                  <small>{[d.info?.stage, d.role, d.isPrimary ? "Primary" : ""].filter(Boolean).join(" · ") || "Linked deal"}</small>
                </span>
                <b>{d.info?.value ? usd(d.info.value) : "—"}</b>
                <Icon name="chevRight" size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="notes-empty">No deals with {(c.contactPerson || "this contact").split(" ")[0]} yet.</p>
      )}

      <h4 className="dr-title">Linked records</h4>
      <ul className="dr-deals">
        {links.map((l) => (
          <li key={l.label}>
            <button type="button" disabled={!l.run} onClick={l.run}>
              <span>
                <strong>{l.label}</strong>
                <small>{l.value}</small>
              </span>
              {l.run ? <Icon name="chevRight" size={16} /> : null}
            </button>
          </li>
        ))}
      </ul>

      <h4 className="dr-title">Notes</h4>
      {c.notes ? (
        <ul className="notes">
          <li>
            <p style={{ whiteSpace: "pre-wrap" }}>{c.notes}</p>
          </li>
        </ul>
      ) : (
        <p className="notes-empty">No notes yet.</p>
      )}

      <h4 className="dr-title">Activity</h4>
      <ActivityTimeline entityType="Contact" entityId={c.id} />
    </Drawer>
  );
}
