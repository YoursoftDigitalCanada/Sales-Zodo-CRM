// What happens after the public page or an owner changes a meeting: the confirmation, the new time, the cancellation
// notice. Filled in by the notices module (A4); until then nothing is sent from here and the worker sweep picks the
// meeting up. These never throw and never block the response.
import type { MeetingRow } from './booking.service';

type Hook = (meeting: MeetingRow) => void | Promise<void>;
const hooks: { booked: Hook; moved: Hook; cancelled: Hook } = { booked: () => undefined, moved: () => undefined, cancelled: () => undefined };

export const setMeetingHooks = (h: Partial<typeof hooks>): void => void Object.assign(hooks, h);
export const onMeetingBooked: Hook = (m) => hooks.booked(m);
export const onMeetingMoved: Hook = (m) => hooks.moved(m);
export const onMeetingCancelled: Hook = (m) => hooks.cancelled(m);
