// Add / edit contact form (CRM form, Planora-styled UI kit). Moved out of ClientContactList.tsx unchanged.
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Label } from "@/components/ui/label";
import FieldErrorMessage from "@/components/forms/FieldErrorMessage";
import { getCanadianPhoneError, getEmailAddressError, getPersonNameError, normalizeWhitespace } from "@contracts/contact";
import { Briefcase, ChevronDown, Linkedin, Loader2, Mail, Phone, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/useIsMobile";
import {
  type Contact,
  authorityScoreOptions,
  buyingRoleOptions,
  preferredContactOptions,
  relationshipStatusOptions,
  seniorityOptions,
  toContactTypeLabel,
  toPreferredContactMethod,
  typeOptions,
} from "./constants";

/** Form label (template `.field-label`). */
const FIELD_LABEL = "text-[length:var(--pl-fs-sm)] font-semibold text-pl-ink-2";

const ContactDialog = ({
  isOpen,
  onClose,
  onSubmit,
  contact,
  clients,
  deals,
  employees,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: Partial<Contact>) => Promise<boolean>;
  contact?: Contact | null;
  clients: { id: string; clientName: string }[];
  deals: { id: string; name: string }[];
  employees: { id: string; name: string }[];
}) => {
  const { isMobile } = useIsMobile();
  const [formData, setFormData] = useState({
    contactPerson: "",
    firstName: "",
    lastName: "",
    clientId: "",
    dealId: "",
    designation: "",
    department: "",
    contactEmail: "",
    contactNo: "",
    mobile: "",
    type: "Client",
    relationshipStatus: "Active",
    roleInBuyingProcess: "Decision Maker",
    seniorityLevel: "",
    buyingAuthorityScore: "",
    secondaryEmail: "",
    alternatePhone: "",
    preferredContactMethod: "Email",
    timeZone: "",
    tagsText: "",
    assignedToId: "",
    isPrimary: false,
    linkedin: "",
    notes: "",
  });
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  /* The form as filled when the dialog opened; closing with changes asks first (UX-227). */
  const formBaselineRef = useRef<string | null>(null);

  useEffect(() => {
    let next: typeof formData;
    if (contact) {
      const nameParts = (contact.contactPerson || "").trim().split(/\s+/);
      const firstName = contact.firstName || nameParts[0] || "";
      const lastName = contact.lastName || nameParts.slice(1).join(" ") || "";
      next = {
        contactPerson: contact.contactPerson || "",
        firstName,
        lastName,
        clientId: contact.clientId?.toString() || "",
        dealId: contact.dealId?.toString() || "",
        designation: contact.designation || "",
        department: contact.department || "",
        contactEmail: contact.contactEmail || "",
        contactNo: contact.contactNo || "",
        mobile: contact.mobile || "",
        type: toContactTypeLabel(contact.type),
        relationshipStatus: contact.relationshipStatus || "Active",
        roleInBuyingProcess: contact.roleInBuyingProcess || "Decision Maker",
        seniorityLevel: contact.seniorityLevel || "",
        buyingAuthorityScore: contact.buyingAuthorityScore || "",
        secondaryEmail: contact.secondaryEmail || "",
        alternatePhone: contact.alternatePhone || "",
        preferredContactMethod: toPreferredContactMethod(contact.preferredContactMethod) || "Email",
        timeZone: contact.timeZone || "",
        tagsText: (contact.tags || []).join(", "),
        assignedToId: contact.assignedToId || "",
        isPrimary: contact.isPrimary || false,
        linkedin: contact.linkedin || "",
        notes: contact.notes || "",
      };
    } else {
      next = {
        contactPerson: "",
        firstName: "",
        lastName: "",
        clientId: "",
        dealId: "",
        designation: "",
        department: "",
        contactEmail: "",
        contactNo: "",
        mobile: "",
        type: "Client",
        relationshipStatus: "Active",
        roleInBuyingProcess: "Decision Maker",
        seniorityLevel: "",
        buyingAuthorityScore: "",
        secondaryEmail: "",
        alternatePhone: "",
        preferredContactMethod: "Email",
        timeZone: "",
        tagsText: "",
        assignedToId: "",
        isPrimary: false,
        linkedin: "",
        notes: "",
      };
    }
    setFormData(next);
    formBaselineRef.current = JSON.stringify(next);
    setErrors({});
    setShowMoreDetails(false);
  }, [contact, isOpen]);

  /* Escape, an outside click, the X and Cancel all come through here. */
  const requestClose = async () => {
    if (isLoading) return;
    const dirty = formBaselineRef.current !== null && formBaselineRef.current !== JSON.stringify(formData);
    if (dirty) {
      const discard = await confirmDialog(
        contact ? "Close without saving? Your changes to this contact will be lost." : "Close without saving? The details you entered for this contact will be lost.",
        { title: "Discard unsaved changes?", confirmLabel: "Discard changes", cancelLabel: "Keep editing" },
      );
      if (!discard) return;
    }
    onClose();
  };

  const handleOpenChange = (open: boolean) => {
    if (!open) void requestClose();
  };

  const setFieldValue = (field: keyof typeof formData, value: string | boolean) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }

      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const clearFieldError = (field: keyof typeof formData) => {
    setErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }

      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const validateForm = () => {
    const nextErrors: Record<string, string> = {};

    const firstNameError = getPersonNameError(formData.firstName, "First name", { required: true });
    if (firstNameError) {
      nextErrors.firstName = firstNameError;
    }

    const lastNameError = getPersonNameError(formData.lastName, "Last name", { required: true });
    if (lastNameError) {
      nextErrors.lastName = lastNameError;
    }

    const emailError = getEmailAddressError(formData.contactEmail, "Email", { required: true });
    if (emailError) {
      nextErrors.contactEmail = emailError;
    }

    const officePhoneError = getCanadianPhoneError(formData.contactNo, "Phone number", { required: !formData.mobile?.trim() });
    if (officePhoneError) {
      nextErrors.contactNo = officePhoneError;
    }

    const mobilePhoneError = getCanadianPhoneError(formData.mobile, "Mobile");
    if (mobilePhoneError) {
      nextErrors.mobile = mobilePhoneError;
    }

    const alternatePhoneError = getCanadianPhoneError(formData.alternatePhone, "Alternate phone");
    if (alternatePhoneError) {
      nextErrors.alternatePhone = alternatePhoneError;
    }

    const secondaryEmailError = getEmailAddressError(formData.secondaryEmail, "Secondary email");
    if (secondaryEmailError) {
      nextErrors.secondaryEmail = secondaryEmailError;
    }

    if (formData.linkedin.trim()) {
      try {
        new URL(formData.linkedin.trim());
      } catch {
        nextErrors.linkedin = "Enter a valid LinkedIn URL, including http:// or https://";
      }
    }

    return nextErrors;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validateForm();
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsLoading(true);

    const firstName = normalizeWhitespace(formData.firstName) || "";
    const lastName = normalizeWhitespace(formData.lastName) || "";
    const contactPerson = normalizeWhitespace(`${firstName} ${lastName}`) || normalizeWhitespace(formData.contactPerson) || "";
    const didSave = await onSubmit({
      ...formData,
      contactPerson,
      firstName,
      lastName,
      clientId: formData.clientId || undefined,
      dealId: formData.dealId || undefined,
      tags: formData.tagsText
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
    });

    setIsLoading(false);
    if (didSave) {
      onClose();
    }
  };

  const isEditMode = Boolean(contact);

  const formBody = (
    <form onSubmit={handleSubmit} className={cn("space-y-5", isMobile ? "px-4 pb-4" : "p-6 max-h-[70vh] overflow-y-auto")}>
          {/* Basic Identity */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className={FIELD_LABEL}>
                First Name <span className="text-pl-red">*</span>
              </Label>
              <div className="relative">
                <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-pl-muted" />
                <Input
                  value={formData.firstName}
                  onChange={(e) => setFieldValue("firstName", e.target.value)}
                  placeholder="John"
                  required
                  className={cn(
                    "pl-10",
                    errors.firstName && "border-pl-red focus-visible:border-pl-red"
                  )}
                />
              </div>
              {errors.firstName ? (
                <FieldErrorMessage
                  message={errors.firstName}
                  onDismiss={() => clearFieldError("firstName")}
                />
              ) : null}
            </div>
            <div className="space-y-2">
              <Label className={FIELD_LABEL}>
                Last Name <span className="text-pl-red">*</span>
              </Label>
              <Input
                value={formData.lastName}
                onChange={(e) => setFieldValue("lastName", e.target.value)}
                placeholder="Doe"
                required
                className={cn(
                  "",
                  errors.lastName && "border-pl-red focus-visible:border-pl-red"
                )}
              />
              {errors.lastName ? (
                <FieldErrorMessage
                  message={errors.lastName}
                  onDismiss={() => clearFieldError("lastName")}
                />
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className={FIELD_LABEL}>
                Email <span className="text-pl-red">*</span>
              </Label>
              <div className="relative">
                <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-pl-muted" />
                <Input
                  type="email"
                  value={formData.contactEmail}
                  onChange={(e) => setFieldValue("contactEmail", e.target.value)}
                  placeholder="john@company.com"
                  required
                  className={cn(
                    "pl-10",
                    errors.contactEmail && "border-pl-red focus-visible:border-pl-red"
                  )}
                />
              </div>
              {errors.contactEmail ? (
                <FieldErrorMessage
                  message={errors.contactEmail}
                  onDismiss={() => clearFieldError("contactEmail")}
                />
              ) : null}
            </div>

            <div className="space-y-2">
              <Label className={FIELD_LABEL}>
                Phone Number {formData.mobile?.trim() ? null : <span className="text-pl-red">*</span>}
              </Label>
              <div className="relative">
                <Phone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-pl-muted" />
                <Input
                  value={formData.contactNo}
                  onChange={(e) => setFieldValue("contactNo", e.target.value)}
                  placeholder="+1 (555) 000-0000"
                  className={cn(
                    "pl-10",
                    errors.contactNo && "border-pl-red focus-visible:border-pl-red"
                  )}
                />
              </div>
              {errors.contactNo ? (
                <FieldErrorMessage
                  message={errors.contactNo}
                  onDismiss={() => clearFieldError("contactNo")}
                />
              ) : null}
            </div>
          </div>

          {/* Account, Deal, Role */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className={FIELD_LABEL}>
                Account / Company
              </Label>
              <Select
                value={formData.clientId}
                onValueChange={(val) => setFieldValue("clientId", val)}
              >
                <SelectTrigger className={cn(errors.clientId && "border-pl-red")}>
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {clients.map((client) => (
                    <SelectItem key={client.id} value={String(client.id)}>
                      {client.clientName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.clientId ? (
                <FieldErrorMessage
                  message={errors.clientId}
                  onDismiss={() => setErrors((prev) => {
                    const next = { ...prev };
                    delete next.clientId;
                    return next;
                  })}
                />
              ) : null}
            </div>

            <div className="space-y-2">
              <Label className={FIELD_LABEL}>Deal</Label>
              <Select
                value={formData.dealId}
                onValueChange={(val) => setFieldValue("dealId", val)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Link deal" />
                </SelectTrigger>
                <SelectContent>
                  {deals.map((deal) => (
                    <SelectItem key={deal.id} value={deal.id}>
                      {deal.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className={FIELD_LABEL}>Role in Buying Process</Label>
              <Select
                value={formData.roleInBuyingProcess}
                onValueChange={(val) => setFieldValue("roleInBuyingProcess", val)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {buyingRoleOptions.map((role) => (
                    <SelectItem key={role} value={role}>{role}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className={FIELD_LABEL}>Assigned Sales Rep</Label>
              <Select
                value={formData.assignedToId}
                onValueChange={(val) => setFieldValue("assignedToId", val)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select rep" />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((employee) => (
                    <SelectItem key={employee.id} value={employee.id}>
                      {employee.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() => setShowMoreDetails((value) => !value)}
            className="w-full justify-between"
          >
            More Details
            <ChevronDown size={16} className={cn("transition-transform", showMoreDetails && "rotate-180")} />
          </Button>

          {showMoreDetails ? (
            <div className="space-y-5 rounded-[var(--pl-rz-tile)] bg-pl-soft p-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className={FIELD_LABEL}>Job Title</Label>
                  <div className="relative">
                    <Briefcase size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-pl-muted" />
                    <Input
                      value={formData.designation}
                      onChange={(e) => setFieldValue("designation", e.target.value)}
                      placeholder="CEO, Manager..."
                      className="pl-10"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className={FIELD_LABEL}>Department</Label>
                  <Input
                    value={formData.department}
                    onChange={(e) => setFieldValue("department", e.target.value)}
                    placeholder="Sales, Operations..."
                   
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className={FIELD_LABEL}>Contact Type</Label>
                  <Select value={formData.type} onValueChange={(val) => setFieldValue("type", val)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {typeOptions.filter((t) => t.value !== "all").map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className={FIELD_LABEL}>Relationship Status</Label>
                  <Select value={formData.relationshipStatus} onValueChange={(val) => setFieldValue("relationshipStatus", val)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {relationshipStatusOptions.map((status) => (
                        <SelectItem key={status} value={status}>{status}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className={FIELD_LABEL}>Seniority Level</Label>
                  <Select value={formData.seniorityLevel} onValueChange={(val) => setFieldValue("seniorityLevel", val)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select seniority" />
                    </SelectTrigger>
                    <SelectContent>
                      {seniorityOptions.map((level) => (
                        <SelectItem key={level} value={level}>{level}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className={FIELD_LABEL}>Buying Authority Score</Label>
                  <Select value={formData.buyingAuthorityScore} onValueChange={(val) => setFieldValue("buyingAuthorityScore", val)}>
                    <SelectTrigger>
                      <SelectValue placeholder="1-5" />
                    </SelectTrigger>
                    <SelectContent>
                      {authorityScoreOptions.map((score) => (
                        <SelectItem key={score} value={score}>{score}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className={FIELD_LABEL}>Secondary Email</Label>
                  <Input
                    type="email"
                    value={formData.secondaryEmail}
                    onChange={(e) => setFieldValue("secondaryEmail", e.target.value)}
                    placeholder="secondary@company.com"
                    className={cn(errors.secondaryEmail && "border-pl-red")}
                  />
                  {errors.secondaryEmail ? (
                    <FieldErrorMessage message={errors.secondaryEmail} onDismiss={() => clearFieldError("secondaryEmail")} />
                  ) : null}
                </div>

                <div className="space-y-2">
                  <Label className={FIELD_LABEL}>Alternate Phone</Label>
                  <Input
                    value={formData.alternatePhone}
                    onChange={(e) => setFieldValue("alternatePhone", e.target.value)}
                    placeholder="+1 (555) 000-0000"
                    className={cn(errors.alternatePhone && "border-pl-red")}
                  />
                  {errors.alternatePhone ? (
                    <FieldErrorMessage message={errors.alternatePhone} onDismiss={() => clearFieldError("alternatePhone")} />
                  ) : null}
                </div>
              </div>

              <div className="space-y-2">
                <Label className={FIELD_LABEL}>LinkedIn URL</Label>
                <div className="relative">
                  <Linkedin size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-pl-muted" />
                  <Input
                    value={formData.linkedin}
                    onChange={(e) => setFieldValue("linkedin", e.target.value)}
                    placeholder="https://linkedin.com/in/username"
                    className={cn(
                      "pl-10",
                      errors.linkedin && "border-pl-red focus-visible:border-pl-red"
                    )}
                  />
                </div>
                {errors.linkedin ? (
                  <FieldErrorMessage message={errors.linkedin} onDismiss={() => clearFieldError("linkedin")} />
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className={FIELD_LABEL}>Preferred Contact Method</Label>
                  <Select value={formData.preferredContactMethod} onValueChange={(val) => setFieldValue("preferredContactMethod", val)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {preferredContactOptions.map((method) => (
                        <SelectItem key={method} value={method}>{method}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className={FIELD_LABEL}>Time Zone</Label>
                  <Input
                    value={formData.timeZone}
                    onChange={(e) => setFieldValue("timeZone", e.target.value)}
                    placeholder="America/Toronto"
                   
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label className={FIELD_LABEL}>Tags</Label>
                <Input
                  value={formData.tagsText}
                  onChange={(e) => setFieldValue("tagsText", e.target.value)}
                  placeholder="Hot, VIP, Champion"
                 
                />
              </div>

              <div className="space-y-2">
                <Label className={FIELD_LABEL}>Notes</Label>
                <Textarea
                  value={formData.notes}
                  onChange={(e) => setFieldValue("notes", e.target.value)}
                  placeholder="Context, preferences, objections, and next steps..."
                 
                />
              </div>
            </div>
          ) : null}

          {/* Primary Contact Toggle */}
          <div className="flex items-center justify-between rounded-[var(--pl-rz-tile)] bg-pl-soft p-4">
            <div>
              <p className="font-semibold text-pl-ink">Primary Contact</p>
              <p className="text-[length:var(--pl-fs-xs)] text-pl-muted">Use for the main decision contact on this account or deal</p>
            </div>
            <Checkbox
              checked={formData.isPrimary}
              onCheckedChange={(checked) =>
                setFieldValue("isPrimary", checked as boolean)
              }
             
            />
          </div>

          {/* Actions */}
          <DialogFooter className="gap-3 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => void requestClose()}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isLoading || !formData.firstName.trim() || !formData.lastName.trim() || !formData.contactEmail.trim() || !(formData.contactNo.trim() || formData.mobile?.trim())}
            >
              {isLoading ? (
                <Loader2 size={16} className="animate-spin mr-2" />
              ) : null}
              {isEditMode ? "Update Contact" : "Add Contact"}
            </Button>
          </DialogFooter>
        </form>
  );

  if (isMobile) {
    return (
      <Drawer open={isOpen} onOpenChange={handleOpenChange}>
        <DrawerContent className="max-h-[90vh] rounded-t-[24px] border-none bg-pl-card">
          <DrawerHeader className="border-b border-pl-line px-4 pb-4 text-left">
            <DrawerTitle className="text-[length:var(--pl-fs-title)] font-[750] text-pl-ink">
              {isEditMode ? "Edit Contact" : "Add New Contact"}
            </DrawerTitle>
            <DrawerDescription>
              Update contact details without leaving the client module.
            </DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto py-4">{formBody}</div>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-[560px]">
        <div className="px-[var(--pl-pad-modal)] pt-[var(--pl-pad-modal)]">
          <DialogHeader>
            <DialogTitle>
              {isEditMode ? "Edit Contact" : "Add New Contact"}
            </DialogTitle>
            <DialogDescription>
              {isEditMode ? "Update this person’s details in the CRM." : "Add a person to the CRM."}
            </DialogDescription>
          </DialogHeader>
        </div>
        {formBody}
      </DialogContent>
    </Dialog>
  );
};

export default ContactDialog;
