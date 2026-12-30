// Records for the view models' tests (src/lib/views/*.test.ts).

import type { CalendarEvent, Confirmation, EventFields } from '#lib/calendar';

const synced = { rev: 1, updatedAt: 0, updatedBy: null, deleted: false };

export function event(id: string, fields: Partial<EventFields> = {}): CalendarEvent {
	const startDate = fields.startDate ?? '2026-12-17';
	return {
		...synced,
		id,
		kind: 'event',
		title: id,
		notes: '',
		startDate,
		endDate: startDate,
		startTime: null,
		endTime: null,
		firstStep: null,
		travelMin: null,
		profile: 'obicno',
		repeat: null,
		lead: null,
		members: [],
		...fields
	};
}

export function done(eventId: string, occurrence: string, at = 1): Confirmation {
	return {
		...synced,
		id: `${eventId}-${occurrence}-${at}`,
		eventId,
		occurrence,
		state: 'done',
		until: null,
		byMember: 'ana',
		at
	};
}

export const family = [
	{ id: 'ana', name: 'Ana', color: 'blue' as const },
	{ id: 'ema', name: 'Ema', color: 'green' as const },
	{ id: 'tata', name: 'Tata', color: 'orange' as const }
];
