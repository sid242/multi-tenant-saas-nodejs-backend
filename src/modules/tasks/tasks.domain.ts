import { AppError } from '@/lib/errors';

import type { TaskPriority, TaskStatus } from './task.constants';

/**
 * Allowed task status transitions.
 * Reopening a COMPLETED/CANCELLED task clears completedAt/completedByMemberId.
 */
export const ALLOWED_STATUS_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  TODO: ['IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED'],
  IN_PROGRESS: ['TODO', 'BLOCKED', 'COMPLETED', 'CANCELLED'],
  BLOCKED: ['TODO', 'IN_PROGRESS', 'CANCELLED'],
  COMPLETED: ['TODO', 'IN_PROGRESS'],
  CANCELLED: ['TODO'],
};

/**
 * Validates whether transitioning from `from` to `to` is permitted.
 */
export function isValidStatusTransition(from: TaskStatus, to: TaskStatus): boolean {
  if (from === to) return true;
  return ALLOWED_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Asserts that transitioning from `from` to `to` is permitted, throwing 400 otherwise.
 */
export function assertValidStatusTransition(from: TaskStatus, to: TaskStatus): void {
  if (!isValidStatusTransition(from, to)) {
    throw AppError.badRequest(`Invalid task status transition from ${from} to ${to}`);
  }
}

export interface ScheduleInput {
  isAllDay: boolean;
  startDate?: string | null;
  dueDate?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  timezone?: string | null;
}

/**
 * Enforces Section 5 mutually exclusive all-day vs timed schedule invariants:
 * - isAllDay = true: startsAt & endsAt must be empty; dueDate >= startDate
 * - isAllDay = false: startsAt & timezone required; startDate & dueDate must be empty; endsAt >= startsAt
 */
export function validateTaskSchedule(input: ScheduleInput): void {
  if (input.isAllDay) {
    if (input.startsAt || input.endsAt) {
      throw AppError.badRequest('All-day tasks cannot specify start/end timestamps');
    }
    if (input.startDate && input.dueDate && input.dueDate < input.startDate) {
      throw AppError.badRequest('Due date cannot precede start date');
    }
    return;
  }

  if (input.startDate || input.dueDate) {
    throw AppError.badRequest('Timed tasks cannot specify date-only startDate/dueDate');
  }
  if (!input.startsAt) {
    throw AppError.badRequest('Timed tasks require a start timestamp (startsAt)');
  }
  if (!input.timezone || !input.timezone.trim()) {
    throw AppError.badRequest('Timed tasks require a timezone');
  }
  if (input.endsAt && input.endsAt.getTime() < input.startsAt.getTime()) {
    throw AppError.badRequest('End time cannot precede start time');
  }
}

/**
 * Adds `days` to a YYYY-MM-DD string without UTC-midnight timezone shifting.
 */
export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  return dt.toISOString().slice(0, 10);
}

export interface TaskAssigneeSummary {
  memberId: string;
  role: string;
  name?: string;
  email?: string;
}

export interface TaskCalendarEvent {
  id: string;
  title: string;
  start: string;
  end?: string;
  allDay: boolean;
  extendedProps: {
    taskId: string;
    status: TaskStatus;
    priority: TaskPriority;
    assignees: TaskAssigneeSummary[];
    isOverdue: boolean;
    version: number;
  };
}

export interface CalendarSourceTask {
  id: string;
  title: string;
  status: string;
  priority: string;
  startDate: string | null;
  dueDate: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  isAllDay: boolean;
  version: number;
}

/**
 * Normalizes tasks into FullCalendar event objects with exclusive all-day end dates.
 */
export function buildTaskCalendarEvents(
  tasks: CalendarSourceTask[],
  assigneesByTaskId: Map<string, TaskAssigneeSummary[]>,
  now = new Date(),
  maxEvents = 500,
): { events: TaskCalendarEvent[]; truncated: boolean } {
  const todayStr = now.toISOString().slice(0, 10);
  const eligible = tasks.filter((t) => Boolean(t.startDate || t.dueDate || t.startsAt || t.endsAt));
  const truncated = eligible.length > maxEvents;
  const slice = eligible.slice(0, maxEvents);

  const events = slice.map((t) => {
    const assignees = assigneesByTaskId.get(t.id) ?? [];
    const status = t.status as TaskStatus;
    const priority = t.priority as TaskPriority;
    const isDone = status === 'COMPLETED' || status === 'CANCELLED';

    if (t.isAllDay || (!t.startsAt && !t.endsAt)) {
      const start = t.startDate ?? t.dueDate!;
      // FullCalendar all-day end is exclusive: add 1 day to dueDate when spanning multiple days
      const end = t.dueDate && t.dueDate > start ? addDaysToDateString(t.dueDate, 1) : undefined;
      const isOverdue = !isDone && Boolean(t.dueDate && t.dueDate < todayStr);
      return {
        id: t.id,
        title: t.title,
        start,
        ...(end ? { end } : {}),
        allDay: true,
        extendedProps: {
          taskId: t.id,
          status,
          priority,
          assignees,
          isOverdue,
          version: t.version,
        },
      };
    }

    const start = (t.startsAt ?? t.endsAt)!.toISOString();
    const end = t.endsAt ? t.endsAt.toISOString() : undefined;
    const isOverdue = !isDone && Boolean((t.endsAt ?? t.startsAt)!.getTime() < now.getTime());
    return {
      id: t.id,
      title: t.title,
      start,
      ...(end ? { end } : {}),
      allDay: false,
      extendedProps: {
        taskId: t.id,
        status,
        priority,
        assignees,
        isOverdue,
        version: t.version,
      },
    };
  });

  return { events, truncated };
}
