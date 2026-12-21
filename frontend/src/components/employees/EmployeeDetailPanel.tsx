import AddressAutocompleteInput from "@/components/address/AddressAutocompleteInput";
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { format } from 'date-fns';
import {
  X,
  Mail,
  Phone,
  MapPin,
  Calendar,
  Briefcase,
  Building2,
  Star,
  Edit,
  Trash2,
  Download,
  FileText,
  Clock,
  DollarSign,
  User,
  Shield,
  Upload,
  Loader2,
  Video,
  Check,
  RefreshCw,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import api from '@/lib/axios';
import { toast } from 'sonner';
import { ComposeEmailSheet } from '@/features/emails/components/ComposeEmailSheet';
import { createCalendarEvent } from '@/features/calendar/services/calendar-service';
import { Employee } from './types';
import {
  getEmployeeStatusConfig,
  getEmploymentTypeConfig,
  getInitials,
  formatCurrency,
} from './utils';

interface EmployeeDetailPanelProps {
  employee: Employee | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit?: (employee: Employee) => void;
  onDelete?: (employee: Employee) => void;
  onRefresh?: () => Promise<void> | void;
  canUploadDocuments?: boolean;
  canSendEmail?: boolean;
  canScheduleMeeting?: boolean;
}

export const EmployeeDetailPanel: React.FC<EmployeeDetailPanelProps> = ({
  employee,
  isOpen,
  onClose,
  onEdit,
  onDelete,
  onRefresh,
  canUploadDocuments = false,
  canSendEmail = false,
  canScheduleMeeting = false,
}) => {
  const documentInputRef = useRef<HTMLInputElement | null>(null);
  const [isDocumentUploading, setIsDocumentUploading] = useState(false);
  const [showComposeEmail, setShowComposeEmail] = useState(false);
  const [showMeetingDialog, setShowMeetingDialog] = useState(false);
  const [meetingSubmitting, setMeetingSubmitting] = useState(false);
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingType, setMeetingType] = useState<'online' | 'offline'>('online');
  const [meetingDate, setMeetingDate] = useState('');
  const [meetingTime, setMeetingTime] = useState('10:00');
  const [meetingDuration, setMeetingDuration] = useState('30');
  const [meetingLocation, setMeetingLocation] = useState('');
  const [meetingLink, setMeetingLink] = useState('');
  const [meetingNotes, setMeetingNotes] = useState('');
  // Escape closes the panel (unless a dialog opened from it is handling the key).
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!employee) return null;

  const statusConfig = getEmployeeStatusConfig(employee.status);
  const employmentConfig = getEmploymentTypeConfig(employee.employmentType);
  const employeeName = `${employee.firstName} ${employee.lastName}`.trim();

  const handleSendEmail = () => {
    if (!canSendEmail) {
      toast.error('You do not have permission to send email.');
      return;
    }

    if (!employee.email) {
      toast.error('This employee does not have an email address.');
      return;
    }

    setShowComposeEmail(true);
  };

  const openMeetingDialog = () => {
    if (!canScheduleMeeting) {
      toast.error('You do not have permission to schedule meetings.');
      return;
    }

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    setMeetingDate(tomorrow.toISOString().split('T')[0]);
    setMeetingTime('10:00');
    setMeetingDuration('30');
    setMeetingType('online');
    setMeetingLocation('');
    setMeetingLink('');
    setMeetingNotes('');
    setMeetingTitle(`Meeting with ${employeeName}`);
    setShowMeetingDialog(true);
  };

  const handleScheduleMeeting = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canScheduleMeeting) {
      toast.error('You do not have permission to schedule meetings.');
      return;
    }

    if (!meetingDate || !meetingTime) {
      return;
    }

    setMeetingSubmitting(true);
    try {
      const startTime = new Date(`${meetingDate}T${meetingTime}:00`);
      const endTime = new Date(startTime.getTime() + Number(meetingDuration || 30) * 60000);

      await createCalendarEvent({
        title: meetingTitle || `Meeting with ${employeeName}`,
        description: `Meeting with employee ${employeeName}.${meetingNotes ? `\n\nNotes: ${meetingNotes}` : ''}`,
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        eventType: 'MEETING',
        category: 'internal',
        location: meetingType === 'offline' ? meetingLocation : undefined,
        meetingLink: meetingType === 'online' ? (meetingLink || 'https://meet.google.com/new') : undefined,
        priority: 'MEDIUM',
        notes: meetingNotes || undefined,
        attendeeIds: [employee.id],
      });

      toast.success(`Meeting scheduled with ${employeeName}.`);
      setShowMeetingDialog(false);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Failed to schedule meeting.');
    } finally {
      setMeetingSubmitting(false);
    }
  };

  const handleUploadDocument = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    if (!canUploadDocuments) {
      toast.error('You do not have permission to update employee documents.');
      event.target.value = '';
      return;
    }

    setIsDocumentUploading(true);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('name', file.name);

      await api.post(`/employees/${employee.id}/documents`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      await onRefresh?.();
      toast.success('Employee document uploaded successfully');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Failed to upload employee document');
    } finally {
      setIsDocumentUploading(false);
      event.target.value = '';
    }
  };

  const handleDownloadDocument = (fileUrl?: string) => {
    if (!fileUrl) {
      toast.error('This document is missing a file link.');
      return;
    }

    window.open(fileUrl, '_blank', 'noopener,noreferrer');
  };

  // Portalled to <body>: the page stage animates with transforms, which would
  // otherwise trap this fixed panel underneath the page's own cards.
  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-[rgba(16,18,44,0.34)] backdrop-blur-[6px]"
            onClick={onClose}
          />

          {/* Panel */}
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="employee-detail-title"
            className="fixed bottom-3 right-3 top-3 z-50 w-[calc(100%-24px)] max-w-lg overflow-hidden rounded-[28px] bg-pl-card shadow-[var(--pl-shadow-pop)]"
          >
            <div className="flex flex-col h-full">
              {/* Header */}
              <div className="relative">
                <div 
                  className="h-32"
                  style={{ 
                    background: 'linear-gradient(135deg, var(--pl-accent) 0%, var(--pl-accent-deep) 100%)' 
                  }}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-4 top-4 rounded-full text-white hover:bg-white/20 hover:text-white"
                  onClick={onClose}
                  aria-label="Close employee details"
                >
                  <X className="w-5 h-5" />
                </Button>

                <div className="absolute -bottom-16 left-6">
                  <Avatar className="w-32 h-32 border-4 border-card shadow-card">
                    <AvatarImage src={employee.avatar} />
                    <AvatarFallback className="text-3xl bg-primary text-primary-foreground">
                      {getInitials(employee.firstName, employee.lastName)}
                    </AvatarFallback>
                  </Avatar>
                </div>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-y-auto pt-20 px-6 pb-6">
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <h2 id="employee-detail-title" className="text-xl font-bold text-foreground">
                      {employee.firstName} {employee.lastName}
                    </h2>
                    <p className="text-muted-foreground">{employee.position}</p>
                    <p className="text-sm text-muted-foreground">{employee.employeeId}</p>
                  </div>
                  {onEdit || onDelete ? (
                    <div className="flex gap-2">
                      {onEdit ? (
                        <Button
                          variant="outline"
                          size="icon"
                          onClick={() => onEdit(employee)}
                          aria-label={`Edit ${employee.firstName} ${employee.lastName}`}
                          title="Edit employee"
                        >
                          <Edit className="w-4 h-4" />
                        </Button>
                      ) : null}
                      {onDelete ? (
                        <Button
                          variant="outline"
                          size="icon"
                          className="text-destructive hover:text-destructive"
                          onClick={() => onDelete(employee)}
                          aria-label={`Delete ${employee.firstName} ${employee.lastName}`}
                          title="Delete employee"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="flex gap-2 mb-6">
                  <Badge className={`${statusConfig.color} border-0`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${statusConfig.dot} mr-1.5`} />
                    {statusConfig.label}
                  </Badge>
                  <Badge className={`${employmentConfig.color} border-0`}>
                    {employmentConfig.label}
                  </Badge>
                </div>

                <Tabs defaultValue="overview" className="w-full">
                  <TabsList className="grid w-full grid-cols-3 mb-4">
                    <TabsTrigger value="overview">Overview</TabsTrigger>
                    <TabsTrigger value="details">Details</TabsTrigger>
                    <TabsTrigger value="documents">Documents</TabsTrigger>
                  </TabsList>

                  <TabsContent value="overview" className="space-y-6">
                    {/* Contact Info */}
                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">
                        Contact Information
                      </h3>
                      <div className="space-y-2">
                        <div className="flex items-center gap-3 text-muted-foreground">
                          <Mail className="w-4 h-4 text-muted-foreground" />
                          <span>{employee.email}</span>
                        </div>
                        <div className="flex items-center gap-3 text-muted-foreground">
                          <Phone className="w-4 h-4 text-muted-foreground" />
                          <span>{employee.phone || 'No phone on file'}</span>
                        </div>
                        <div className="flex items-center gap-3 text-muted-foreground">
                          <MapPin className="w-4 h-4 text-muted-foreground" />
                          <span>
                            {[employee.address.city, employee.address.state].filter(Boolean).join(', ') || 'No location on file'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <Separator />

                    {/* Work Info */}
                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">
                        Work Information
                      </h3>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="bg-subtle rounded-md p-3">
                          <div className="flex items-center gap-2 mb-1">
                            <Building2 className="w-4 h-4 text-primary" />
                            <span className="text-xs text-muted-foreground">Department</span>
                          </div>
                          <p className="font-medium text-foreground">{employee.departmentName}</p>
                        </div>
                        <div className="bg-subtle rounded-md p-3">
                          <div className="flex items-center gap-2 mb-1">
                            <Calendar className="w-4 h-4 text-primary" />
                            <span className="text-xs text-muted-foreground">Join Date</span>
                          </div>
                          <p className="font-medium text-foreground">
                            {format(employee.joinDate, 'MMM d, yyyy')}
                          </p>
                        </div>
                        <div className="bg-subtle rounded-md p-3">
                          <div className="flex items-center gap-2 mb-1">
                            <DollarSign className="w-4 h-4 text-primary" />
                            <span className="text-xs text-muted-foreground">Salary</span>
                          </div>
                          <p className="font-medium text-foreground">
                            {formatCurrency(employee.salary)}/yr
                          </p>
                        </div>
                        <div className="bg-subtle rounded-md p-3">
                          <div className="flex items-center gap-2 mb-1">
                            <User className="w-4 h-4 text-primary" />
                            <span className="text-xs text-muted-foreground">Manager</span>
                          </div>
                          <p className="font-medium text-foreground">
                            {employee.managerName || 'None'}
                          </p>
                        </div>
                      </div>
                    </div>

                    <Separator />

                    {/* Performance */}
                    {employee.performance.rating > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">
                          Performance
                        </h3>
                        <div className="from-warning to-warning/50 rounded-md p-4">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-border">Overall Rating</span>
                            <div className="flex items-center gap-1">
                              <Star className="w-5 h-5 text-warning fill-warning" />
                              <span className="text-xl font-bold text-foreground">
                                {employee.performance.rating.toFixed(1)}
                              </span>
                              <span className="text-muted-foreground">/5.0</span>
                            </div>
                          </div>
                          <Progress 
                            value={(employee.performance.rating / 5) * 100} 
                            className="h-2"
                          />
                          <div className="flex justify-between mt-3 text-sm text-muted-foreground">
                            <span>
                              Last review: {format(employee.performance.lastReviewDate, 'MMM d, yyyy')}
                            </span>
                            <span>
                              Next: {format(employee.performance.nextReviewDate, 'MMM d, yyyy')}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Skills */}
                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">
                        Skills
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {employee.skills.map((skill) => (
                          <Badge 
                            key={skill} 
                            variant="secondary"
                            className="bg-primary/10 text-primary hover:bg-primary/20"
                          >
                            {skill}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </TabsContent>

                  <TabsContent value="details" className="space-y-6">
                    {/* Full Address */}
                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">
                        Address
                      </h3>
                      <div className="bg-subtle rounded-md p-4">
                        <p className="text-foreground">{employee.address.street}</p>
                        <p className="text-foreground">
                          {employee.address.city}, {employee.address.state} {employee.address.zipCode}
                        </p>
                        <p className="text-foreground">{employee.address.country}</p>
                      </div>
                    </div>

                    <Separator />

                    {/* Emergency Contact */}
                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">
                        Emergency Contact
                      </h3>
                      <div className="bg-destructive/10 rounded-md p-4 border border-destructive">
                        <div className="flex items-center gap-2 mb-2">
                          <Shield className="w-4 h-4 text-destructive" />
                          <span className="font-medium text-foreground">
                            {employee.emergencyContact.name}
                          </span>
                        </div>
                        <p className="text-sm text-muted-foreground mb-1">
                          {employee.emergencyContact.relationship}
                        </p>
                        <div className="flex items-center gap-2 text-border">
                          <Phone className="w-4 h-4 text-muted-foreground" />
                          <span>{employee.emergencyContact.phone}</span>
                        </div>
                      </div>
                    </div>
                  </TabsContent>

                  <TabsContent value="documents" className="space-y-4">
                    {canUploadDocuments ? (
                      <>
                        <input
                          ref={documentInputRef}
                          type="file"
                          className="hidden"
                          onChange={handleUploadDocument}
                        />
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            variant="outline"
                            className="gap-2"
                            disabled={isDocumentUploading}
                            onClick={() => documentInputRef.current?.click()}
                          >
                            {isDocumentUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                            Upload Document
                          </Button>
                        </div>
                      </>
                    ) : null}
                    {employee.documents.length > 0 ? (
                      employee.documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex items-center justify-between p-4 bg-subtle rounded-md"
                        >
                          <div className="flex items-center gap-3">
                            <div className="p-2 bg-card rounded-md shadow-sm">
                              <FileText className="w-5 h-5 text-primary" />
                            </div>
                            <div>
                              <p className="font-medium text-foreground">{doc.name}</p>
                              <p className="text-sm text-muted-foreground">
                                Uploaded {format(doc.uploadedAt, 'MMM d, yyyy')}
                              </p>
                            </div>
                          </div>
                          <Button variant="ghost" size="icon" onClick={() => handleDownloadDocument(doc.fileUrl)} aria-label={`Download ${doc.name}`} title={`Download ${doc.name}`}>
                            <Download className="w-4 h-4" />
                          </Button>
                        </div>
                      ))
                    ) : (
                      <div className="text-center py-8">
                        <FileText className="w-12 h-12 text-border mx-auto mb-3" />
                        <p className="text-muted-foreground">No documents uploaded</p>
                        {canUploadDocuments ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="mt-4 gap-2"
                            disabled={isDocumentUploading}
                            onClick={() => documentInputRef.current?.click()}
                          >
                            {isDocumentUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                            Upload Document
                          </Button>
                        ) : null}
                      </div>
                    )}
                  </TabsContent>
                </Tabs>
              </div>

              {/* Footer Actions */}
              {canSendEmail || canScheduleMeeting ? (
                <div className="border-t p-4 bg-subtle">
                  <div className="flex gap-3">
                    {canSendEmail ? (
                      <Button variant="outline" className="flex-1 gap-2" onClick={handleSendEmail}>
                        <Mail className="w-4 h-4" />
                        Send Email
                      </Button>
                    ) : null}
                    {canScheduleMeeting ? (
                      <Button
                        type="button"
                        className="flex-1 gap-2 bg-primary hover:bg-brand-active"
                        onClick={openMeetingDialog}
                      >
                        <Calendar className="w-4 h-4" />
                        Schedule Meeting
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </motion.div>
          {canSendEmail ? (
            <ComposeEmailSheet
              isOpen={showComposeEmail}
              onClose={() => setShowComposeEmail(false)}
              defaultRecipientEmail={employee.email}
              defaultRecipientName={employeeName}
              defaultSubject={`Regarding ${employeeName}`}
            />
          ) : null}
          {canScheduleMeeting ? (
          <Dialog open={showMeetingDialog} onOpenChange={setShowMeetingDialog}>
            <DialogContent className="sm:max-w-[520px] rounded-xl p-0 overflow-hidden">
              <div className="bg-gradient-to-r from-primary to-brand-active p-6 text-primary-foreground">
                <DialogHeader>
                  <DialogTitle className="text-xl font-bold text-primary-foreground flex items-center gap-2">
                    <Calendar size={22} />
                    Schedule Meeting
                  </DialogTitle>
                  <DialogDescription className="text-white/80 mt-1">
                    Schedule a meeting with <span className="font-semibold text-primary-foreground">{employeeName}</span>.
                  </DialogDescription>
                </DialogHeader>
              </div>

              <form onSubmit={handleScheduleMeeting} className="p-6 space-y-5">
                <div>
                  <Label className="text-sm font-semibold text-foreground mb-3 block">Meeting Type</Label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setMeetingType('online')}
                      className={`relative flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all duration-200 ${meetingType === 'online'
                        ? 'border-primary bg-primary/5 shadow-sm'
                        : 'border-border hover:border-border hover:bg-subtle'
                        }`}
                    >
                      <div className={`w-12 h-12 rounded-full flex items-center justify-center ${meetingType === 'online' ? 'bg-primary/10' : 'bg-sunken'}`}>
                        <Video size={24} className={meetingType === 'online' ? 'text-primary' : 'text-muted-foreground'} />
                      </div>
                      <span className={`font-semibold text-sm ${meetingType === 'online' ? 'text-primary' : 'text-body-text'}`}>Online Meeting</span>
                      <span className="text-xs text-muted-foreground">Video call / Google Meet</span>
                      {meetingType === 'online' && (
                        <div className="absolute top-2 right-2">
                          <Check size={16} className="text-primary" />
                        </div>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setMeetingType('offline')}
                      className={`relative flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all duration-200 ${meetingType === 'offline'
                        ? 'border-warning bg-warning/5 shadow-sm'
                        : 'border-border hover:border-border hover:bg-subtle'
                        }`}
                    >
                      <div className={`w-12 h-12 rounded-full flex items-center justify-center ${meetingType === 'offline' ? 'bg-warning/10' : 'bg-sunken'}`}>
                        <MapPin size={24} className={meetingType === 'offline' ? 'text-warning' : 'text-muted-foreground'} />
                      </div>
                      <span className={`font-semibold text-sm ${meetingType === 'offline' ? 'text-warning' : 'text-body-text'}`}>Offline Meeting</span>
                      <span className="text-xs text-muted-foreground">In-person meeting</span>
                      {meetingType === 'offline' && (
                        <div className="absolute top-2 right-2">
                          <Check size={16} className="text-warning" />
                        </div>
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <Label htmlFor="employeeMeetingTitle" className="text-sm font-medium text-muted-foreground">Meeting Title</Label>
                  <Input
                    id="employeeMeetingTitle"
                    value={meetingTitle}
                    onChange={(e) => setMeetingTitle(e.target.value)}
                    placeholder="e.g. Weekly Check-in"
                    className="mt-1.5 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor="employeeMeetingDate" className="text-sm font-medium text-muted-foreground">Date</Label>
                    <Input
                      id="employeeMeetingDate"
                      type="date"
                      value={meetingDate}
                      onChange={(e) => setMeetingDate(e.target.value)}
                      className="mt-1.5 rounded-lg"
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="employeeMeetingTime" className="text-sm font-medium text-muted-foreground">Time</Label>
                    <Input
                      id="employeeMeetingTime"
                      type="time"
                      value={meetingTime}
                      onChange={(e) => setMeetingTime(e.target.value)}
                      className="mt-1.5 rounded-lg"
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="employeeMeetingDuration" className="text-sm font-medium text-muted-foreground">Duration</Label>
                    <Select value={meetingDuration} onValueChange={setMeetingDuration}>
                      <SelectTrigger id="employeeMeetingDuration" className="mt-1.5 rounded-lg">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-lg">
                        <SelectItem value="15">15 min</SelectItem>
                        <SelectItem value="30">30 min</SelectItem>
                        <SelectItem value="45">45 min</SelectItem>
                        <SelectItem value="60">1 hour</SelectItem>
                        <SelectItem value="90">1.5 hours</SelectItem>
                        <SelectItem value="120">2 hours</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {meetingType === 'online' ? (
                  <div>
                    <Label htmlFor="employeeMeetingLink" className="text-sm font-medium text-muted-foreground">Meeting Link</Label>
                    <div className="relative mt-1.5">
                      <Video size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary" />
                      <Input
                        id="employeeMeetingLink"
                        value={meetingLink}
                        onChange={(e) => setMeetingLink(e.target.value)}
                        placeholder="https://meet.google.com/... (auto-generated if empty)"
                        className="pl-9 rounded-lg"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <Label htmlFor="employeeMeetingLocation" className="text-sm font-medium text-muted-foreground">Location</Label>
                    <AddressAutocompleteInput
                      id="employeeMeetingLocation"
                      value={meetingLocation}
                      onValueChange={setMeetingLocation}
                      placeholder="Meeting room / site address"
                      containerClassName="mt-1.5"
                      className="rounded-lg"
                      required
                    />
                  </div>
                )}

                <div>
                  <Label htmlFor="employeeMeetingNotes" className="text-sm font-medium text-muted-foreground">Notes (optional)</Label>
                  <Textarea
                    id="employeeMeetingNotes"
                    value={meetingNotes}
                    onChange={(e) => setMeetingNotes(e.target.value)}
                    placeholder="Agenda, topics to discuss..."
                    rows={2}
                    className="mt-1.5 rounded-lg resize-none"
                  />
                </div>

                <DialogFooter className="gap-2 pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setShowMeetingDialog(false)}
                    className="text-muted-foreground hover:text-body-text"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={meetingSubmitting}
                    className={`rounded-lg gap-2 ${meetingType === 'online'
                      ? 'bg-primary text-primary-foreground hover:bg-brand-active'
                      : 'bg-warning text-warning-foreground hover:bg-warning/90'
                      }`}
                  >
                    {meetingSubmitting ? (
                      <RefreshCw size={16} className="animate-spin" />
                    ) : meetingType === 'online' ? (
                      <Video size={16} />
                    ) : (
                      <MapPin size={16} />
                    )}
                    {meetingSubmitting ? 'Scheduling...' : 'Schedule Meeting'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
          ) : null}
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
};
