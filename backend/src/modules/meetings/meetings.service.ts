import { CalendarEventType } from '@prisma/client';
import {
  CalendarEventQueryDto,
  CalendarVisibilityContext,
  CreateCalendarEventDto,
  UpdateCalendarEventDto,
} from '../calendar/calendar.dto';
import { calendarService } from '../calendar/calendar.service';
import { NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';

const MEETING_EVENT_TYPE: CalendarEventType = 'MEETING';

export class MeetingsService {
  async create(tenantId: string, data: CreateCalendarEventDto, actorEmployeeId?: string) {
    return calendarService.create(
      tenantId,
      { ...data, eventType: MEETING_EVENT_TYPE },
      actorEmployeeId,
    );
  }

  async getMany(
    tenantId: string,
    query: CalendarEventQueryDto,
    visibility?: CalendarVisibilityContext,
  ) {
    return calendarService.getMany(
      tenantId,
      { ...query, eventType: MEETING_EVENT_TYPE },
      this.meetingVisibility(visibility),
    );
  }

  async getById(id: string, tenantId: string, visibility?: CalendarVisibilityContext) {
    const event = await calendarService.getById(id, tenantId, this.meetingVisibility(visibility));
    this.assertMeeting(event.eventType);
    return event;
  }

  async update(
    id: string,
    tenantId: string,
    data: UpdateCalendarEventDto,
    visibility?: CalendarVisibilityContext,
  ) {
    const meetingVisibility = this.meetingVisibility(visibility);
    await this.getById(id, tenantId, meetingVisibility);
    return calendarService.update(
      id,
      tenantId,
      { ...data, eventType: MEETING_EVENT_TYPE },
      meetingVisibility,
    );
  }

  async delete(id: string, tenantId: string, visibility?: CalendarVisibilityContext) {
    const meetingVisibility = this.meetingVisibility(visibility);
    await this.getById(id, tenantId, meetingVisibility);
    return calendarService.delete(id, tenantId, meetingVisibility);
  }

  private meetingVisibility(visibility?: CalendarVisibilityContext): CalendarVisibilityContext {
    return {
      employeeId: visibility?.employeeId,
      canViewAllPrivateEvents: visibility?.canViewAllPrivateEvents ?? false,
      requiredEventType: MEETING_EVENT_TYPE,
    };
  }

  private assertMeeting(eventType: CalendarEventType): void {
    if (eventType !== MEETING_EVENT_TYPE) {
      throw new NotFoundError('Meeting not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
  }
}

export const meetingsService = new MeetingsService();
