import { useCallback, useEffect, useState } from 'react';
import {
    listCopilotKnowledgeSources, reviewCopilotKnowledgeSource, createCopilotKnowledgeSource,
    approveCopilotKnowledgeSource, revokeCopilotKnowledgeSource, type CopilotKnowledgeSummary,
} from '@/features/copilot/services/copilot-service';
import { getEmployees, type UserEntity } from '@/features/users/services/users-service';

const inputClass = 'w-full rounded border border-border bg-background px-2.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary';

export function CopilotKnowledgeTools({ canManage, onAsk }: { canManage: boolean; onAsk: (question: string) => void }) {
    const [query, setQuery] = useState('');
    const [sources, setSources] = useState<CopilotKnowledgeSummary[]>([]);
    const [review, setReview] = useState<{ id: string; title: string; content: string } | null>(null);
    const [title, setTitle] = useState('');
    const [content, setContent] = useState('');
    const [sourceType, setSourceType] = useState<'HELP' | 'DOCUMENT'>('HELP');
    const [audienceAll, setAudienceAll] = useState(true);
    const [allowedEmployeeIds, setAllowedEmployeeIds] = useState<string[]>([]);
    const [employees, setEmployees] = useState<UserEntity[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const refresh = useCallback(async () => {
        if (canManage) setSources(await listCopilotKnowledgeSources());
    }, [canManage]);
    useEffect(() => { void refresh().catch(() => setError('Knowledge sources could not be loaded.')); }, [refresh]);
    useEffect(() => {
        if (!canManage) return;
        void getEmployees().then(setEmployees).catch(() => setError('Employee list could not be loaded.'));
    }, [canManage]);

    const create = async (event: React.FormEvent) => {
        event.preventDefault(); setBusy(true); setError('');
        try {
            await createCopilotKnowledgeSource({ title, content, sourceType, audienceAll, allowedEmployeeIds: audienceAll ? [] : allowedEmployeeIds });
            setTitle(''); setContent(''); setAllowedEmployeeIds([]); await refresh();
        } catch (cause: any) { setError(cause.response?.data?.message || 'Could not create source.'); }
        finally { setBusy(false); }
    };

    const decide = async (id: string, action: 'approve' | 'revoke') => {
        setBusy(true); setError('');
        try {
            if (action === 'approve') await approveCopilotKnowledgeSource(id);
            else await revokeCopilotKnowledgeSource(id);
            setReview(null); await refresh();
        } catch (cause: any) { setError(cause.response?.data?.message || 'Could not update source.'); }
        finally { setBusy(false); }
    };

    return <div className="space-y-3 text-xs">
        <form onSubmit={(event) => { event.preventDefault(); if (query.trim()) onAsk(`search knowledge ${query.trim()}`); }} className="flex gap-2">
            <input aria-label="Search approved knowledge" className={inputClass} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search approved guidance" />
            <button type="submit" className="rounded border border-border px-2">Search</button>
        </form>
        {canManage && <>
            <form onSubmit={create} className="space-y-2 border-t border-border pt-3">
                <h5 className="font-semibold">Add help source</h5>
                <input required minLength={3} maxLength={200} aria-label="Source title" className={inputClass} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Title" />
                <label className="block">Type<select className={inputClass} value={sourceType} onChange={(event) => setSourceType(event.target.value as 'HELP' | 'DOCUMENT')}><option value="HELP">Help</option><option value="DOCUMENT">Document text</option></select></label>
                <textarea required minLength={20} maxLength={200000} rows={3} aria-label="Source content" className={inputClass} value={content} onChange={(event) => setContent(event.target.value)} placeholder="Approved help content" />
                <label className="flex items-center gap-2"><input type="checkbox" checked={audienceAll} onChange={(event) => setAudienceAll(event.target.checked)} /> Available to all staff</label>
                {!audienceAll && <div className="max-h-24 overflow-y-auto border border-border px-2 py-1" role="group" aria-label="Allowed employees">
                    {employees.map((employee) => {
                        const user = employee.user as { firstName?: string; lastName?: string } | undefined;
                        return <label key={String(employee.id)} className="flex items-center gap-2 py-1"><input type="checkbox" checked={allowedEmployeeIds.includes(String(employee.id))} onChange={(event) => setAllowedEmployeeIds((current) => event.target.checked ? [...current, String(employee.id)] : current.filter((id) => id !== String(employee.id)))} />{String(user?.firstName || employee.firstName || '')} {String(user?.lastName || employee.lastName || '')}</label>;
                    })}
                </div>}
                <button disabled={busy} className="rounded bg-primary px-2.5 py-1.5 text-primary-foreground disabled:opacity-50">Save for review</button>
            </form>
            <div className="max-h-48 space-y-1 overflow-y-auto border-t border-border pt-2">
                {sources.map((source) => <button type="button" key={source.id} onClick={async () => {
                    try { setReview(await reviewCopilotKnowledgeSource(source.id)); } catch { setError('Source is unavailable.'); }
                }} className="block w-full rounded px-2 py-1.5 text-left hover:bg-subtle">
                    {source.title} <span className="text-muted-foreground">{source.revokedAt ? 'Revoked' : source.approvedAt ? 'Approved' : 'Pending'}</span>
                </button>)}
            </div>
            {review && <div role="region" aria-label="Knowledge source review" className="space-y-2 border-t border-border pt-2">
                <h5 className="font-semibold">{review.title}</h5><div className="max-h-32 overflow-y-auto whitespace-pre-wrap">{review.content}</div>
                <div className="flex gap-2">
                    {sources.find((source) => source.id === review.id && !source.approvedAt && !source.revokedAt) && <button disabled={busy} onClick={() => decide(review.id, 'approve')} className="rounded bg-primary px-2 py-1.5 text-primary-foreground">Approve</button>}
                    {sources.find((source) => source.id === review.id && !source.revokedAt) && <button disabled={busy} onClick={() => decide(review.id, 'revoke')} className="rounded border border-border px-2 py-1.5">Revoke</button>}
                </div>
            </div>}
        </>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>;
}
