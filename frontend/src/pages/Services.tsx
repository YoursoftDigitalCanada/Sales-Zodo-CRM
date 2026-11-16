import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Archive,
  BriefcaseBusiness,
  Clock,
  DollarSign,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { useHasPermission } from "@/hooks/usePermissionAccess";
import { createService, deactivateService, updateService } from "@/features/services";
import type { ServiceEntity } from "@/features/services";
import api from "@/lib/axios";

type ServiceForm = {
  name: string;
  description: string;
  category: string;
  basePrice: string;
  durationMinutes: string;
};

const emptyForm: ServiceForm = {
  name: "",
  description: "",
  category: "",
  basePrice: "",
  durationMinutes: "30",
};

const formatMoney = (value: unknown) => new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: "CAD",
  maximumFractionDigits: 2,
}).format(Number(value || 0));

export function parseServicesResponse(payload: any): { services: ServiceEntity[]; hasNextPage: boolean } {
  if (payload?.success !== true || !Array.isArray(payload.data)) {
    throw new Error("The services response was not in the expected format.");
  }
  return {
    services: payload.data,
    hasNextPage: Boolean(payload.meta?.hasNextPage),
  };
}

export default function Services() {
  const { toast } = useToast();
  const canCreate = useHasPermission("services.create");
  const canUpdate = useHasPermission("services.update");
  const canDelete = useHasPermission("services.delete");
  const [services, setServices] = useState<ServiceEntity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editingService, setEditingService] = useState<ServiceEntity | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ServiceEntity | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [formData, setFormData] = useState<ServiceForm>(emptyForm);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);

  const loadServices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.get("/services", { params: { page, limit: 20, sortBy: "name", sortOrder: "asc", ...(search ? { search } : {}), ...(statusFilter !== "all" ? { isActive: statusFilter } : {}) } });
      const result = parseServicesResponse(response.data);
      setServices(result.services);
      setHasNextPage(result.hasNextPage);
    } catch (loadError: any) {
      const message = loadError?.response?.data?.message || loadError?.message || "Unable to load services.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    void loadServices();
  }, [loadServices]);

  const closeDialog = () => {
    setIsDialogOpen(false);
    setEditingService(null);
    setFormData(emptyForm);
  };

  const openCreateDialog = () => {
    if (!canCreate) {
      toast({ title: "Permission required", description: "You cannot create services.", variant: "destructive" });
      return;
    }
    setEditingService(null);
    setFormData(emptyForm);
    setIsDialogOpen(true);
  };

  const openEditDialog = (service: ServiceEntity) => {
    if (!canUpdate) {
      toast({ title: "Permission required", description: "You cannot update services.", variant: "destructive" });
      return;
    }
    setEditingService(service);
    setFormData({
      name: service.name || "",
      description: String(service.description || ""),
      category: String(service.category || ""),
      basePrice: service.basePrice == null ? "" : String(service.basePrice),
      durationMinutes: service.durationMinutes == null ? "" : String(service.durationMinutes),
    });
    setIsDialogOpen(true);
  };

  const handleSave = async () => {
    const isEditing = Boolean(editingService);
    if ((isEditing && !canUpdate) || (!isEditing && !canCreate)) {
      toast({ title: "Permission required", description: `You cannot ${isEditing ? "update" : "create"} services.`, variant: "destructive" });
      return;
    }

    const name = formData.name.trim();
    const basePrice = formData.basePrice === "" ? undefined : Number(formData.basePrice);
    const durationMinutes = formData.durationMinutes === "" ? undefined : Number(formData.durationMinutes);
    if (!name) {
      toast({ title: "Service name is required", variant: "destructive" });
      return;
    }
    if (basePrice != null && (!Number.isFinite(basePrice) || basePrice < 0)) {
      toast({ title: "Enter a valid base price", variant: "destructive" });
      return;
    }
    if (durationMinutes != null && (!Number.isInteger(durationMinutes) || durationMinutes < 0)) {
      toast({ title: "Enter a valid duration", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name,
        description: formData.description.trim() || null,
        category: formData.category.trim() || null,
        basePrice: basePrice ?? null,
        durationMinutes: durationMinutes ?? null,
      };
      if (editingService) {
        await updateService(editingService.id, payload);
      } else {
        await createService(payload);
      }
      toast({ title: editingService ? "Service updated" : "Service created" });
      closeDialog();
      await loadServices();
    } catch (saveError: any) {
      toast({
        title: editingService ? "Unable to update service" : "Unable to create service",
        description: saveError?.response?.data?.message || saveError?.message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const requestDelete = (service: ServiceEntity) => {
    if (!canDelete) {
      toast({ title: "Permission required", description: "You cannot delete services.", variant: "destructive" });
      return;
    }
    setDeleteTarget(service);
  };

  const confirmDelete = async () => {
    if (!deleteTarget || !canDelete) {
      setDeleteTarget(null);
      if (!canDelete) toast({ title: "Permission required", description: "You cannot delete services.", variant: "destructive" });
      return;
    }
    setDeleting(true);
    try {
      await deactivateService(deleteTarget.id);
      toast({ title: "Service deactivated" });
      setDeleteTarget(null);
      await loadServices();
    } catch (deleteError: any) {
      toast({
        title: "Unable to delete service",
        description: deleteError?.response?.data?.message || deleteError?.message,
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const reactivate = async (service: ServiceEntity) => {
    if (!canUpdate) return;
    try {
      await updateService(service.id, { isActive: true });
      toast({ title: "Service reactivated" });
      await loadServices();
    } catch (updateError: any) {
      toast({ title: "Unable to reactivate service", description: updateError?.response?.data?.message || updateError?.message, variant: "destructive" });
    }
  };

  return (
    <div className="min-h-full">
      <main className="page-shell max-w-[1400px]">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="crm-toolbar-title">Services</h1>
            <p className="text-muted-foreground">Manage software, consulting, implementation, and support offerings.</p>
          </div>
          {canCreate ? (
            <Button onClick={openCreateDialog} className="gap-2 bg-brand-active text-primary-foreground hover:bg-success">
              <Plus size={18} /> Add Service
            </Button>
          ) : null}
        </div>

        <form className="mb-4 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}><Input className="max-w-xs" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search services" aria-label="Search services" /><Button type="submit" variant="outline">Search</Button><Select value={statusFilter} onValueChange={(value) => { setPage(1); setStatusFilter(value); }}><SelectTrigger className="w-40"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All services</SelectItem><SelectItem value="true">Active</SelectItem><SelectItem value="false">Inactive</SelectItem></SelectContent></Select></form>
        {loading ? (
          <div className="rounded-card border border-border bg-card p-12 text-center text-sm text-muted-foreground">
            <Loader2 className="mx-auto mb-3 animate-spin text-brand-active" size={28} />
            Loading services...
          </div>
        ) : error ? (
          <div className="rounded-lg border border-destructive bg-card p-8 text-center">
            <AlertCircle className="mx-auto mb-3 text-destructive" size={28} />
            <p className="font-medium text-foreground">Services could not be loaded</p>
            <p className="mt-1 text-sm text-muted-foreground">{error}</p>
            <Button variant="outline" className="mt-4" onClick={() => void loadServices()}>Try Again</Button>
          </div>
        ) : services.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card p-12 text-center">
            <BriefcaseBusiness className="mx-auto mb-3 text-muted-foreground" size={30} />
            <p className="font-medium text-foreground">No services found</p>
            <p className="mt-1 text-sm text-muted-foreground">Adjust the filters or create a software, implementation, consulting, or support service.</p>
            {canCreate ? <Button className="mt-4" onClick={openCreateDialog}><Plus className="mr-2" size={16} />Add Service</Button> : null}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <div key={service.id} className="rounded-card border border-border bg-card p-6 shadow-sm transition hover:shadow-md">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="rounded-md bg-brand-active/10 p-3"><BriefcaseBusiness className="text-brand-active" size={24} /></div>
                  {(canUpdate || canDelete) ? (
                    <div className="flex gap-1">
                      {canUpdate ? <Button variant="ghost" size="icon" aria-label={`Edit ${service.name}`} onClick={() => openEditDialog(service)}><Pencil size={16} /></Button> : null}
                      {service.isActive && canDelete ? <Button variant="ghost" size="icon" aria-label={`Deactivate ${service.name}`} title="Deactivate" onClick={() => requestDelete(service)}><Archive size={16} /></Button> : null}
                      {!service.isActive && canUpdate ? <Button variant="ghost" size="icon" aria-label={`Reactivate ${service.name}`} title="Reactivate" onClick={() => void reactivate(service)}><RotateCcw size={16} /></Button> : null}
                    </div>
                  ) : null}
                </div>
                <div className="flex items-center gap-2"><h2 className="text-lg font-bold text-foreground">{service.name}</h2><Badge variant="outline">{service.isActive ? "Active" : "Inactive"}</Badge></div>
                {service.category ? <p className="mt-1 text-xs font-medium uppercase tracking-wide text-brand-active">{service.category}</p> : null}
                {service.description ? <p className="mt-3 line-clamp-3 text-sm text-muted-foreground">{service.description}</p> : null}
                <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                  <span className="flex items-center"><DollarSign size={14} className="mr-1" />{formatMoney(service.basePrice)}</span>
                  {service.durationMinutes != null ? <span className="flex items-center"><Clock size={14} className="mr-1" />{service.durationMinutes} min</span> : null}
                </div>
              </div>
            ))}
          </div>
        )}
        {!loading && !error && <div className="mt-5 flex items-center justify-end gap-3"><Button variant="outline" disabled={page === 1} onClick={() => setPage((current) => current - 1)}>Previous</Button><span className="text-sm text-muted-foreground">Page {page}</span><Button variant="outline" disabled={!hasNextPage} onClick={() => setPage((current) => current + 1)}>Next</Button></div>}
      </main>

      <Dialog open={isDialogOpen} onOpenChange={(open) => { if (!saving && !open) closeDialog(); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingService ? "Edit Service" : "Add Service"}</DialogTitle>
            <DialogDescription>Maintain your catalog of software, consulting, implementation, and support offerings.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="space-y-2"><Label htmlFor="service-name">Service Name</Label><Input id="service-name" placeholder="e.g. CRM implementation" value={formData.name} onChange={(event) => setFormData((current) => ({ ...current, name: event.target.value }))} /></div>
            <div className="space-y-2"><Label htmlFor="service-description">Description</Label><Textarea id="service-description" rows={4} placeholder="Scope, deliverables, or support included" value={formData.description} onChange={(event) => setFormData((current) => ({ ...current, description: event.target.value }))} /></div>
            <div className="space-y-2"><Label htmlFor="service-category">Category</Label><Input id="service-category" placeholder="e.g. Implementation, SaaS, Consulting" value={formData.category} onChange={(event) => setFormData((current) => ({ ...current, category: event.target.value }))} /></div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="service-price">Base Price (CAD)</Label><Input id="service-price" type="number" min="0" step="0.01" value={formData.basePrice} onChange={(event) => setFormData((current) => ({ ...current, basePrice: event.target.value }))} /></div>
              <div className="space-y-2"><Label htmlFor="service-duration">Duration (minutes)</Label><Input id="service-duration" type="number" min="0" step="1" value={formData.durationMinutes} onChange={(event) => setFormData((current) => ({ ...current, durationMinutes: event.target.value }))} /></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog} disabled={saving}>Cancel</Button>
            <Button onClick={() => void handleSave()} disabled={saving || !formData.name.trim()} className="bg-brand-active hover:bg-success">
              {saving ? <Loader2 className="mr-2 animate-spin" size={16} /> : null}{editingService ? "Save Changes" : "Create Service"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!deleting && !open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate service?</AlertDialogTitle>
            <AlertDialogDescription>{deleteTarget?.name || "This service"} will remain in existing records and can be reactivated later.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={deleting} onClick={(event) => { event.preventDefault(); void confirmDelete(); }}>
              {deleting ? <Loader2 className="mr-2 animate-spin" size={16} /> : null}Deactivate Service
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
