import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  addDaysToDateString,
  assertValidStatusTransition,
  buildTaskCalendarEvents,
  validateTaskSchedule,
} from '../src/modules/tasks/tasks.domain';
import {
  attachTaskFileDto,
  bulkTaskDeleteDto,
  bulkTaskStatusDto,
  calendarTasksQueryDto,
  createChecklistItemDto,
  createTaskCommentDto,
  createTaskDto,
  createTaskLabelDto,
  createTaskReminderDto,
  listTasksQueryDto,
  updateTaskDto,
} from '../src/modules/tasks/tasks.dto';

describe('Task Management Domain & DTO Unit Tests (Revised Spec)', () => {
  it('enforces allowed status transitions and reopening', () => {
    assert.doesNotThrow(() => assertValidStatusTransition('TODO', 'IN_PROGRESS'));
    assert.doesNotThrow(() => assertValidStatusTransition('IN_PROGRESS', 'COMPLETED'));
    assert.doesNotThrow(() => assertValidStatusTransition('COMPLETED', 'TODO'));
    assert.doesNotThrow(() => assertValidStatusTransition('CANCELLED', 'TODO'));
    assert.throws(() => assertValidStatusTransition('COMPLETED', 'CANCELLED'));
    assert.throws(() => assertValidStatusTransition('CANCELLED', 'COMPLETED'));
  });

  it('enforces mutually exclusive all-day vs timed schedule invariants', () => {
    assert.doesNotThrow(() =>
      validateTaskSchedule({ isAllDay: true, startDate: '2026-12-10', dueDate: '2026-12-12' }),
    );
    assert.doesNotThrow(() =>
      validateTaskSchedule({
        isAllDay: false,
        startsAt: new Date('2026-12-10T09:00:00Z'),
        endsAt: new Date('2026-12-10T10:00:00Z'),
        timezone: 'Asia/Kolkata',
      }),
    );

    // All-day cannot have timestamps
    assert.throws(() =>
      validateTaskSchedule({ isAllDay: true, startsAt: new Date('2026-12-10T09:00:00Z') }),
    );
    // Timed cannot have date-only fields, and requires startsAt + timezone
    assert.throws(() =>
      validateTaskSchedule({
        isAllDay: false,
        startDate: '2026-12-10',
        startsAt: new Date('2026-12-10T09:00:00Z'),
        timezone: 'UTC',
      }),
    );
    assert.throws(() =>
      validateTaskSchedule({
        isAllDay: false,
        startsAt: new Date('2026-12-10T09:00:00Z'),
      }),
    );
  });

  it('adds days cleanly across month/year boundaries and maps exclusive FullCalendar end dates', () => {
    assert.equal(addDaysToDateString('2026-12-31', 1), '2027-01-01');
    assert.equal(addDaysToDateString('2024-02-28', 1), '2024-02-29');

    const now = new Date('2026-12-15T10:00:00Z');
    const { events, truncated } = buildTaskCalendarEvents(
      [
        {
          id: 't-undated',
          title: 'Backlog item',
          status: 'TODO',
          priority: 'LOW',
          startDate: null,
          dueDate: null,
          startsAt: null,
          endsAt: null,
          isAllDay: true,
          version: 1,
        },
        {
          id: 't-span',
          title: 'Multi-day all-day',
          status: 'IN_PROGRESS',
          priority: 'URGENT',
          startDate: '2026-12-10',
          dueDate: '2026-12-12',
          startsAt: null,
          endsAt: null,
          isAllDay: true,
          version: 2,
        },
        {
          id: 't-timed',
          title: 'Timed review',
          status: 'COMPLETED',
          priority: 'HIGH',
          startDate: null,
          dueDate: null,
          startsAt: new Date('2026-12-16T09:00:00Z'),
          endsAt: new Date('2026-12-16T10:00:00Z'),
          isAllDay: false,
          version: 3,
        },
      ],
      new Map([['t-span', [{ memberId: 'm-1', role: 'PRIMARY', name: 'Ada' }]]]),
      now,
    );

    assert.equal(truncated, false);
    assert.equal(events.length, 2);
    assert.equal(events[0]?.start, '2026-12-10');
    assert.equal(events[0]?.end, '2026-12-13'); // exclusive end = dueDate + 1 day
    assert.equal(events[0]?.extendedProps.isOverdue, true);
    assert.equal(events[0]?.extendedProps.version, 2);
    assert.equal(events[1]?.allDay, false);
    assert.equal(events[1]?.extendedProps.isOverdue, false);
  });

  it('enforces strict DTOs, required version, limit cap, 100-day calendar cap, and HTML sanitization', () => {
    const created = createTaskDto.parse({
      title: 'Prepare report',
      description: '<p>Hello <script>alert(1)</script><strong>world</strong></p>',
    });
    assert.equal(created.visibility, 'WORKSPACE');
    assert.equal(created.description, '<p>Hello <strong>world</strong></p>');

    // .strict() rejects unknown keys
    assert.throws(() => createTaskDto.parse({ title: 'Test', unknownField: true }));
    // updateTaskDto requires version
    assert.throws(() => updateTaskDto.parse({ title: 'Updated without version' }));

    // listTasksQueryDto caps limit at 50
    assert.throws(() => listTasksQueryDto.parse({ limit: 51 }));

    // calendarTasksQueryDto caps range at 100 days
    assert.throws(() =>
      calendarTasksQueryDto.parse({
        start: '2026-01-01T00:00:00Z',
        end: '2026-06-01T00:00:00Z',
      }),
    );

    const comment = createTaskCommentDto.parse({
      body: '<p>Approved <img src=x onerror=alert(1)></p>',
    });
    assert.equal(comment.body, '<p>Approved </p>');

    const bulk = bulkTaskStatusDto.parse({
      items: [{ taskId: '11111111-1111-4111-8111-111111111111', version: 1 }],
      status: 'COMPLETED',
    });
    assert.equal(bulk.items.length, 1);

    const bulkDelete = bulkTaskDeleteDto.parse({
      taskIds: ['11111111-1111-4111-8111-111111111111'],
    });
    assert.equal(bulkDelete.taskIds.length, 1);
    assert.throws(() => bulkTaskDeleteDto.parse({ taskIds: [] }));
    assert.throws(() => bulkTaskDeleteDto.parse({ taskIds: ['not-a-uuid'] }));
  });

  it('validates v1.1 DTOs (labels, attachments, checklist, reminders, parentTaskId)', () => {
    const withParent = createTaskDto.parse({
      title: 'Subtask',
      parentTaskId: '11111111-1111-4111-8111-111111111111',
    });
    assert.equal(withParent.parentTaskId, '11111111-1111-4111-8111-111111111111');

    const label = createTaskLabelDto.parse({ name: 'Urgent', color: '#FF0000' });
    assert.equal(label.name, 'Urgent');
    assert.throws(() => createTaskLabelDto.parse({ name: '', color: '#FF0000' }));

    const file = attachTaskFileDto.parse({
      fileId: '22222222-2222-4222-8222-222222222222',
      fileName: 'report.pdf',
      mimeType: 'application/pdf',
      fileSize: 1024,
    });
    assert.equal(file.fileId, '22222222-2222-4222-8222-222222222222');

    const checklist = createChecklistItemDto.parse({ title: 'Verify PR', position: 1 });
    assert.equal(checklist.title, 'Verify PR');
    assert.equal(checklist.position, 1);

    const deptId = '33333333-3333-4333-8333-333333333333';
    const deptTask = createTaskDto.parse({
      title: 'Team Sync',
      visibility: 'DEPARTMENT',
      departmentId: deptId,
    });
    assert.equal(deptTask.visibility, 'DEPARTMENT');
    assert.equal(deptTask.departmentId, deptId);

    const calQuery = calendarTasksQueryDto.parse({
      start: '2026-12-01T00:00:00Z',
      end: '2026-12-31T00:00:00Z',
      departmentId: deptId,
    });
    assert.equal(calQuery.departmentId, deptId);

    const reminder = createTaskReminderDto.parse({
      remindAt: '2026-12-20T09:00:00Z',
      channel: 'EMAIL',
    });
    assert.equal(reminder.channel, 'EMAIL');
    assert.ok(reminder.remindAt instanceof Date);
    assert.throws(() =>
      createTaskReminderDto.parse({ remindAt: '2026-12-20T09:00:00Z', channel: 'SMS' }),
    );
  });
});
