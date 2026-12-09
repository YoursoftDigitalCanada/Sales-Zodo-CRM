// A fence for worker runs. The worker claims an enrollment with a lease (leaseUntil). A run that is abandoned
// because it is too slow keeps going in the background; once its lease expires another run may claim the same
// enrollment. The slow run must then not send or save anything. The worker registers the lease value it wrote;
// the engine looks it up and checks, in a conditional update on that exact value, that the lease is still its own
// immediately before each send and before saving a result. Runs started without the worker (tests, services) have
// no lease registered and are not fenced.

import { prisma } from '../../config/database';

export class LeaseLostError extends Error {
  constructor() {
    super('The enrollment was taken over by another run');
    this.name = 'LeaseLostError';
  }
}

const pending = new Map<string, Date>(); // enrollment id -> the lease the worker wrote for the run about to start
const held = new WeakMap<object, Date>(); // enrollment object -> the lease of its run

/** Called by the worker right after it claimed the row. */
export function registerLease(enrollmentId: string, leaseUntil: Date): void {
  pending.set(enrollmentId, leaseUntil);
}

/** Called by the engine when it loads the enrollment: attaches the registered lease, if any, to that object. */
export function attachLease(enrollment: { id: string }): void {
  const lease = pending.get(enrollment.id);
  pending.delete(enrollment.id);
  if (lease) held.set(enrollment, lease);
}

export function leaseOf(enrollment: object): Date | undefined {
  return held.get(enrollment);
}

/** Forget the lease (the run released it by saving). */
export function releaseLease(enrollment: object): void {
  held.delete(enrollment);
}

/**
 * Confirms the run still holds its lease: a conditional write that matches only the lease value the run was
 * given. Throws LeaseLostError when another run has taken the row over. No-op for unfenced runs.
 */
export async function assertLease(enrollment: { id: string; tenantId: string }): Promise<void> {
  const lease = held.get(enrollment);
  if (!lease) return;
  const ok = await prisma.aiRepEnrollment.updateMany({
    where: { id: enrollment.id, tenantId: enrollment.tenantId, leaseUntil: lease },
    data: { leaseUntil: lease },
  });
  if (ok.count === 0) throw new LeaseLostError();
}
