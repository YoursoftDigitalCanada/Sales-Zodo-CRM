import { proposalMirrorRepairService } from '../src/modules/quotes/proposal-mirror-repair.service';
import { prisma } from '../src/config/database';

async function main() {
    const args = process.argv.slice(2);
    const tenantId = args.find((arg) => arg.startsWith('--tenant-id='))?.slice('--tenant-id='.length);
    const apply = args.includes('--apply');
    const confirmation = args.find((arg) => arg.startsWith('--confirm-tenant='))?.slice('--confirm-tenant='.length);
    const operatorUserId = args.find((arg) => arg.startsWith('--operator-user-id='))?.slice('--operator-user-id='.length);
    const reviewedReportHash = args.find((arg) => arg.startsWith('--reviewed-report-sha256='))?.slice('--reviewed-report-sha256='.length);
    if (!tenantId || (apply && (confirmation !== tenantId || !operatorUserId || !reviewedReportHash))) {
        throw new Error('Use --tenant-id=<id> for dry-run; apply requires --apply --confirm-tenant=<same id> --operator-user-id=<id> --reviewed-report-sha256=<dry-run hash>');
    }
    const findings = await proposalMirrorRepairService.scan(tenantId);
    const report = {
        tenantId, mode: apply ? 'preflight' : 'dry-run',
        reportSha256: proposalMirrorRepairService.reportHash(tenantId, findings),
        counts: {
            create: findings.filter((item) => item.disposition === 'CREATE').length,
            aligned: findings.filter((item) => item.disposition === 'ALIGNED').length,
            review: findings.filter((item) => item.disposition === 'REVIEW').length,
        },
        findings,
    };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (apply) {
        if (report.counts.review) throw new Error('Backfill refused: resolve every REVIEW finding before applying');
        const result = await proposalMirrorRepairService.apply(tenantId, reviewedReportHash!, operatorUserId!);
        process.stdout.write(`${JSON.stringify({ tenantId, mode: 'applied', created: result.created })}\n`);
    }
}

main()
    .catch((error) => {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
    })
    .finally(async () => { await prisma.$disconnect(); });
