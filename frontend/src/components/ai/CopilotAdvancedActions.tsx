import { useEffect, useState } from 'react';
import { Mail, ListTodo, Search, X } from 'lucide-react';
import { CopilotKnowledgeTools } from './CopilotKnowledgeTools';
import { getMailAccounts, type MailAccountSummary } from '@/features/emails/services/emails-service';
import { getLeads, type LeadEntity } from '@/features/leads/services/leads-service';
import {
    getCopilotCapabilities, previewCopilotMail, confirmCopilotMail,
    previewCopilotFollowUp, confirmCopilotFollowUp,
    type CopilotCapabilities,
} from '@/features/copilot/services/copilot-service';

type Mode = 'mail' | 'follow-up' | 'knowledge';
type Preview = { nonce: string; from?: string; to?: string[]; subject?: string; bodyText?: string;
    steps?: Array<{ type: string; title?: string; dueDate?: string; from?: string; to?: string; subject?: string; bodyText?: string }> };

const field = 'w-full min-w-0 rounded border border-border bg-background px-2.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary';

export function CopilotAdvancedActions({ onResult, onAsk }: { onResult: (message: string) => void; onAsk: (question: string) => void }) {
    const [capabilities, setCapabilities] = useState<CopilotCapabilities | null>(null);
    const [accounts, setAccounts] = useState<MailAccountSummary[]>([]);
    const [leads, setLeads] = useState<LeadEntity[]>([]);
    const [mode, setMode] = useState<Mode | null>(null);
    const [accountId, setAccountId] = useState('');
    const [leadId, setLeadId] = useState('');
    const [recipient, setRecipient] = useState('');
    const [taskTitle, setTaskTitle] = useState('Follow up with lead');
    const [dueDate, setDueDate] = useState('');
    const [subject, setSubject] = useState('');
    const [bodyText, setBodyText] = useState('');
    const [preview, setPreview] = useState<Preview | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        getCopilotCapabilities().then((value) => { if (active) setCapabilities(value); }).catch(() => {});
        return () => { active = false; };
    }, []);

    useEffect(() => {
        if (!mode || mode === 'knowledge') return;
        getMailAccounts().then((value) => {
            setAccounts(value.filter((item) => item.smtpConfigured));
            setAccountId((current) => current || value.find((item) => item.isDefault && item.smtpConfigured)?.id || value.find((item) => item.smtpConfigured)?.id || '');
        }).catch(() => setError('Mail accounts could not be loaded.'));
        if (mode === 'follow-up') getLeads().then(setLeads).catch(() => setError('Leads could not be loaded.'));
    }, [mode]);

    if (!capabilities?.advanced) return null;

    const reset = () => { setMode(null); setPreview(null); setError(''); };
    const handlePreview = async (event: React.FormEvent) => {
        event.preventDefault(); setBusy(true); setError('');
        try {
            if (mode === 'mail') {
                setPreview(await previewCopilotMail({ mailAccountId: accountId, to: [recipient.trim()], subject, bodyText }));
            } else if (mode === 'follow-up') {
                if (!dueDate || Number.isNaN(new Date(dueDate).getTime())) throw new Error('Choose a valid follow-up time.');
                setPreview(await previewCopilotFollowUp({ leadId, mailAccountId: accountId, taskTitle, dueDate: new Date(dueDate).toISOString(), subject, bodyText }));
            }
        } catch (cause: any) { setError(cause.response?.data?.message || cause.message || 'Preview failed.'); }
        finally { setBusy(false); }
    };

    const handleConfirm = async () => {
        if (!preview) return;
        setBusy(true); setError('');
        try {
            const result = mode === 'mail' ? await confirmCopilotMail(preview.nonce) : await confirmCopilotFollowUp(preview.nonce);
            onResult(result.message || 'Action completed.');
            reset();
        } catch (cause: any) { setError(cause.response?.data?.message || 'Confirmation failed. Check activity before retrying.'); }
        finally { setBusy(false); }
    };

    return (
        <div className="max-h-[60vh] shrink-0 overflow-y-auto border-b border-border px-4 py-3">
            {!mode ? (
                <div className="flex flex-wrap gap-2">
                    {capabilities.mail && <button type="button" onClick={() => setMode('mail')} className="inline-flex items-center gap-1.5 rounded border border-border px-2 py-1.5 text-xs hover:bg-subtle"><Mail size={13} /> Compose</button>}
                    {capabilities.followUpPlan && <button type="button" onClick={() => setMode('follow-up')} className="inline-flex items-center gap-1.5 rounded border border-border px-2 py-1.5 text-xs hover:bg-subtle"><ListTodo size={13} /> Follow-up</button>}
                    {capabilities.knowledge && <button type="button" onClick={() => setMode('knowledge')} className="inline-flex items-center gap-1.5 rounded border border-border px-2 py-1.5 text-xs hover:bg-subtle"><Search size={13} /> Knowledge</button>}
                </div>
            ) : (
                <div className="space-y-3" aria-label={mode === 'mail' ? 'Compose assistant email' : 'Plan lead follow-up'}>
                    <div className="flex items-center justify-between"><h4 className="text-xs font-semibold">{mode === 'mail' ? 'Compose email' : mode === 'follow-up' ? 'Lead follow-up' : 'Knowledge'}</h4><button type="button" onClick={reset} aria-label="Close action" className="p-1 hover:bg-subtle"><X size={14} /></button></div>
                    {mode === 'knowledge' ? <CopilotKnowledgeTools canManage={capabilities.knowledgeManage} onAsk={onAsk} /> : !preview ? <form onSubmit={handlePreview} className="space-y-2">
                        <label className="block text-xs">From<select required className={field} value={accountId} onChange={(event) => setAccountId(event.target.value)}><option value="">Select mailbox</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.address}</option>)}</select></label>
                        {mode === 'mail' ? <label className="block text-xs">To<input required type="email" className={field} value={recipient} onChange={(event) => setRecipient(event.target.value)} /></label>
                            : <><label className="block text-xs">Lead<select required className={field} value={leadId} onChange={(event) => setLeadId(event.target.value)}><option value="">Select lead</option>{leads.map((lead) => <option key={String(lead.id)} value={String(lead.id)}>{String(lead.firstName || '')} {String(lead.lastName || '')} {lead.email ? `(${String(lead.email)})` : ''}</option>)}</select></label>
                                <label className="block text-xs">Task<input required className={field} value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} /></label>
                                <label className="block text-xs">Due<input required type="datetime-local" className={field} value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label></>}
                        <label className="block text-xs">Subject<input required className={field} value={subject} onChange={(event) => setSubject(event.target.value)} /></label>
                        <label className="block text-xs">Message<textarea required rows={4} className={field} value={bodyText} onChange={(event) => setBodyText(event.target.value)} /></label>
                        <button disabled={busy || !accountId} className="rounded bg-primary px-3 py-2 text-xs text-primary-foreground disabled:opacity-50">Preview</button>
                    </form> : <div className="space-y-2 text-xs" role="region" aria-label="Action preview">
                        {preview.steps ? preview.steps.map((step, index) => <div key={index} className="border-l-2 border-primary pl-2"><strong>{step.type === 'task' ? 'Task' : 'Mail draft'}</strong><p>{step.title || step.subject}</p><p>{step.dueDate || `${step.from} to ${step.to}`}</p>{step.bodyText && <p className="whitespace-pre-wrap">{step.bodyText}</p>}</div>) : <><p><strong>From:</strong> {preview.from}</p><p><strong>To:</strong> {preview.to?.join(', ')}</p><p><strong>Subject:</strong> {preview.subject}</p><p className="whitespace-pre-wrap">{preview.bodyText}</p><p>Attachments: none</p></>}
                        <div className="flex gap-2"><button type="button" disabled={busy} onClick={handleConfirm} className="rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50">{mode === 'mail' ? 'Send email' : 'Create task and draft'}</button><button type="button" onClick={() => setPreview(null)} className="rounded border border-border px-3 py-2">Edit</button></div>
                    </div>}
                    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
                </div>
            )}
        </div>
    );
}
