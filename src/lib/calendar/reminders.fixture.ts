// When reminders are due, worked out by hand (docs/calendar.md). Three runs check the
// same expectations: Node on native Temporal and on the polyfill (src/lib/calendar/reminders.test.ts) and the
// Durable Object in workerd (worker/reminders.test.ts), from records written through the API. If all three
// give exactly these, they give the same: server = client.
//
// Expected times are written with the offset in force, which is the check: +01:00 winter, +02:00 summer.
// Summer time 2027: 28 March 02:00 → 03:00, 31 October 03:00 → 02:00.

import type { EventFields, OverrideFields } from './records.ts';
import type { ReminderKind } from './reminders.ts';

export interface ReminderCase {
	name: string;
	event: Partial<EventFields> & { id: string; startDate: string };
	overrides?: Array<OverrideFields & { id: string }>;
	/** The occurrence (the rule's date) and a day it's shown on. */
	occurrence: string;
	day: string;
	expected: Array<[ReminderKind, string]>;
}

/** A case's event with every field, as both runs send it. */
export const caseFields = (item: ReminderCase): EventFields & { id: string } => ({
	kind: 'event',
	title: `Podsjetnik ${item.event.id.slice(-2)}`,
	notes: '',
	endDate: item.event.startDate,
	startTime: null,
	endTime: null,
	firstStep: null,
	travelMin: null,
	profile: 'obicno',
	repeat: null,
	lead: null,
	members: [],
	...item.event
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const reminderCases: ReminderCase[] = [
	{
		name: 'exact: at 13:45 that day and nothing else, whatever the profile and the way there',
		event: {
			id: id(90),
			startDate: '2027-01-15',
			startTime: '17:00',
			travelMin: 20,
			profile: 'uporno',
			remind: { days: 0, time: '13:45' }
		},
		occurrence: '2027-01-15',
		day: '2027-01-15',
		expected: [['final', '2027-01-15T13:45+01:00']]
	},
	{
		name: 'exact: days before is the calendar, across the spring change',
		event: {
			id: id(91),
			kind: 'task',
			startDate: '2027-03-30',
			remind: { days: 3, time: '13:45' }
		},
		occurrence: '2027-03-30',
		day: '2027-03-30',
		expected: [['final', '2027-03-27T13:45+01:00']]
	},
	{
		name: 'obično: the evening before and an hour before',
		event: { id: id(1), startDate: '2027-01-15', startTime: '17:00', endTime: '18:00' },
		occurrence: '2027-01-15',
		day: '2027-01-15',
		expected: [
			['pm', '2027-01-14T20:00+01:00'],
			['final', '2027-01-15T16:00+01:00']
		]
	},
	{
		name: 'obično with 20 minutes to go: an hour before leaving at 16:40 (summer)',
		event: {
			id: id(2),
			startDate: '2027-06-10',
			startTime: '17:00',
			endTime: '18:00',
			travelMin: 20
		},
		occurrence: '2027-06-10',
		day: '2027-06-10',
		expected: [
			['pm', '2027-06-09T20:00+02:00'],
			['final', '2027-06-10T15:40+02:00']
		]
	},
	{
		name: 'uporno: D−3, D−2, D−1 at 9:00, the evening before, 8:00 that day, half an hour before',
		event: {
			id: id(3),
			startDate: '2027-02-10',
			startTime: '10:00',
			endTime: null,
			profile: 'uporno'
		},
		occurrence: '2027-02-10',
		day: '2027-02-10',
		expected: [
			['pre', '2027-02-07T09:00+01:00'],
			['pre', '2027-02-08T09:00+01:00'],
			['pre', '2027-02-09T09:00+01:00'],
			['pm', '2027-02-09T20:00+01:00'],
			['pre', '2027-02-10T08:00+01:00'],
			['final', '2027-02-10T09:30+01:00']
		]
	},
	{
		name: 'uporno at 8:15: the 8:00 one would come after the final one, so there is none',
		event: {
			id: id(4),
			startDate: '2027-02-11',
			startTime: '08:15',
			endTime: '09:00',
			profile: 'uporno'
		},
		occurrence: '2027-02-11',
		day: '2027-02-11',
		expected: [
			['pre', '2027-02-08T09:00+01:00'],
			['pre', '2027-02-09T09:00+01:00'],
			['pre', '2027-02-10T09:00+01:00'],
			['pm', '2027-02-10T20:00+01:00'],
			['final', '2027-02-11T07:45+01:00']
		]
	},
	{
		name: 'uporno at 8:30: the 8:00 one is the final one, once',
		event: {
			id: id(5),
			startDate: '2027-02-12',
			startTime: '08:30',
			endTime: '09:00',
			profile: 'uporno'
		},
		occurrence: '2027-02-12',
		day: '2027-02-12',
		expected: [
			['pre', '2027-02-09T09:00+01:00'],
			['pre', '2027-02-10T09:00+01:00'],
			['pre', '2027-02-11T09:00+01:00'],
			['pm', '2027-02-11T20:00+01:00'],
			['final', '2027-02-12T08:00+01:00']
		]
	},
	{
		name: 'uporno at 9:00 with an hour to go: leaving at 8:00, final at 7:30, no 8:00 one',
		event: {
			id: id(6),
			startDate: '2027-02-20',
			startTime: '09:00',
			endTime: '10:00',
			profile: 'uporno',
			travelMin: 60
		},
		occurrence: '2027-02-20',
		day: '2027-02-20',
		expected: [
			['pre', '2027-02-17T09:00+01:00'],
			['pre', '2027-02-18T09:00+01:00'],
			['pre', '2027-02-19T09:00+01:00'],
			['pm', '2027-02-19T20:00+01:00'],
			['final', '2027-02-20T07:30+01:00']
		]
	},
	{
		name: 'tiho: only at the start',
		event: {
			id: id(7),
			startDate: '2027-01-20',
			startTime: '07:00',
			endTime: '07:15',
			profile: 'tiho'
		},
		occurrence: '2027-01-20',
		day: '2027-01-20',
		expected: [['final', '2027-01-20T07:00+01:00']]
	},
	{
		name: 'a task: anchored at 9:00 on its day',
		event: { id: id(8), kind: 'task', startDate: '2027-01-22', startTime: null, endTime: null },
		occurrence: '2027-01-22',
		day: '2027-01-22',
		expected: [
			['pm', '2027-01-21T20:00+01:00'],
			['final', '2027-01-22T08:00+01:00']
		]
	},
	{
		name: 'an uporno task',
		event: {
			id: id(9),
			kind: 'task',
			startDate: '2027-01-25',
			startTime: null,
			endTime: null,
			profile: 'uporno'
		},
		occurrence: '2027-01-25',
		day: '2027-01-25',
		expected: [
			['pre', '2027-01-22T09:00+01:00'],
			['pre', '2027-01-23T09:00+01:00'],
			['pre', '2027-01-24T09:00+01:00'],
			['pm', '2027-01-24T20:00+01:00'],
			['pre', '2027-01-25T08:00+01:00'],
			['final', '2027-01-25T08:30+01:00']
		]
	},
	{
		name: 'an all-day event: anchored at 8:00',
		event: { id: id(10), startDate: '2027-01-23', startTime: null, endTime: null },
		occurrence: '2027-01-23',
		day: '2027-01-23',
		expected: [
			['pm', '2027-01-22T20:00+01:00'],
			['final', '2027-01-23T07:00+01:00']
		]
	},
	{
		name: 'a three-day trip: from its first day, shown on its last',
		event: {
			id: id(11),
			startDate: '2027-07-01',
			endDate: '2027-07-03',
			startTime: null,
			endTime: null
		},
		occurrence: '2027-07-01',
		day: '2027-07-03',
		expected: [
			['pm', '2027-06-30T20:00+02:00'],
			['final', '2027-07-01T07:00+02:00']
		]
	},
	{
		name: 'the spring change day at 10:00: the evening before in winter time, the final in summer time',
		event: { id: id(12), startDate: '2027-03-28', startTime: '10:00', endTime: '11:00' },
		occurrence: '2027-03-28',
		day: '2027-03-28',
		expected: [
			['pm', '2027-03-27T20:00+01:00'],
			['final', '2027-03-28T09:00+02:00']
		]
	},
	{
		name: 'tiho at 02:30 on the spring night: the time moves to 03:30',
		event: {
			id: id(13),
			startDate: '2027-03-28',
			startTime: '02:30',
			endTime: '02:45',
			profile: 'tiho'
		},
		occurrence: '2027-03-28',
		day: '2027-03-28',
		expected: [['final', '2027-03-28T03:30+02:00']]
	},
	{
		name: 'obično at 02:30 on the spring night: an hour before 03:30 is 01:30',
		event: { id: id(14), startDate: '2027-03-28', startTime: '02:30', endTime: null },
		occurrence: '2027-03-28',
		day: '2027-03-28',
		expected: [
			['pm', '2027-03-27T20:00+01:00'],
			['final', '2027-03-28T01:30+01:00']
		]
	},
	{
		name: 'obično at 02:30 on the autumn night: the first 02:30, so 01:30 summer time',
		event: { id: id(15), startDate: '2027-10-31', startTime: '02:30', endTime: null },
		occurrence: '2027-10-31',
		day: '2027-10-31',
		expected: [
			['pm', '2027-10-30T20:00+02:00'],
			['final', '2027-10-31T01:30+02:00']
		]
	},
	{
		name: 'uporno at 03:00 on the autumn night: half an hour before is the second 02:30',
		event: {
			id: id(16),
			startDate: '2027-10-31',
			startTime: '03:00',
			endTime: null,
			profile: 'uporno'
		},
		occurrence: '2027-10-31',
		day: '2027-10-31',
		expected: [
			['pre', '2027-10-28T09:00+02:00'],
			['pre', '2027-10-29T09:00+02:00'],
			['pre', '2027-10-30T09:00+02:00'],
			['pm', '2027-10-30T20:00+02:00'],
			['final', '2027-10-31T02:30+01:00']
		]
	},
	{
		name: 'uporno the day after the spring change: D−1 is on the change day, in summer time',
		event: {
			id: id(17),
			startDate: '2027-03-29',
			startTime: '09:00',
			endTime: '10:00',
			profile: 'uporno'
		},
		occurrence: '2027-03-29',
		day: '2027-03-29',
		expected: [
			['pre', '2027-03-26T09:00+01:00'],
			['pre', '2027-03-27T09:00+01:00'],
			['pre', '2027-03-28T09:00+02:00'],
			['pm', '2027-03-28T20:00+02:00'],
			['pre', '2027-03-29T08:00+02:00'],
			['final', '2027-03-29T08:30+02:00']
		]
	},
	{
		name: 'the day before the spring change, at 22:00',
		event: { id: id(18), startDate: '2027-03-27', startTime: '22:00', endTime: '23:00' },
		occurrence: '2027-03-27',
		day: '2027-03-27',
		expected: [
			['pm', '2027-03-26T20:00+01:00'],
			['final', '2027-03-27T21:00+01:00']
		]
	},
	{
		name: 'uporno the day after the autumn change at 9:00: D−1 on the change day in winter time',
		event: {
			id: id(19),
			startDate: '2027-11-01',
			startTime: '09:00',
			endTime: '10:00',
			profile: 'uporno'
		},
		occurrence: '2027-11-01',
		day: '2027-11-01',
		expected: [
			['pre', '2027-10-29T09:00+02:00'],
			['pre', '2027-10-30T09:00+02:00'],
			['pre', '2027-10-31T09:00+01:00'],
			['pm', '2027-10-31T20:00+01:00'],
			['pre', '2027-11-01T08:00+01:00'],
			['final', '2027-11-01T08:30+01:00']
		]
	},
	{
		name: 'leaving before midnight for 00:30: the final one the evening before, after the evening review',
		event: {
			id: id(20),
			startDate: '2027-01-16',
			startTime: '00:30',
			endTime: '01:30',
			travelMin: 45
		},
		occurrence: '2027-01-16',
		day: '2027-01-16',
		expected: [
			['pm', '2027-01-15T20:00+01:00'],
			['final', '2027-01-15T22:45+01:00']
		]
	},
	{
		name: 'leaving at 21:00 for 00:30: the evening review is the final one, once, as the final one',
		event: {
			id: id(21),
			startDate: '2027-01-17',
			startTime: '00:30',
			endTime: '01:00',
			travelMin: 210
		},
		occurrence: '2027-01-17',
		day: '2027-01-17',
		expected: [['final', '2027-01-16T20:00+01:00']]
	},
	{
		name: 'leaving at 19:30 for 00:30: an evening review after the final one is dropped',
		event: {
			id: id(24),
			startDate: '2027-01-19',
			startTime: '00:30',
			endTime: '01:00',
			travelMin: 300
		},
		occurrence: '2027-01-19',
		day: '2027-01-19',
		expected: [['final', '2027-01-18T18:30+01:00']]
	},
	{
		name: 'a repeating occurrence moved a day on and to 18:00: from where it is now',
		event: {
			id: id(22),
			startDate: '2027-01-04',
			startTime: '17:00',
			endTime: '18:00',
			repeat: { freq: 'weekly', interval: 1, until: null, count: null, days: [1] }
		},
		overrides: [
			{
				id: `${id(22)}_2027-01-11`,
				eventId: id(22),
				occurrence: '2027-01-11',
				movedToDate: '2027-01-12',
				movedToTime: '18:00',
				skipped: false
			}
		],
		occurrence: '2027-01-11',
		day: '2027-01-12',
		expected: [
			['pm', '2027-01-11T20:00+01:00'],
			['final', '2027-01-12T17:00+01:00']
		]
	},
	{
		name: 'a repeating occurrence on the spring change day, every Sunday at 02:30',
		event: {
			id: id(23),
			startDate: '2027-03-21',
			startTime: '02:30',
			endTime: '03:00',
			profile: 'tiho',
			repeat: { freq: 'weekly', interval: 1, until: null, count: null, days: [7] }
		},
		occurrence: '2027-03-28',
		day: '2027-03-28',
		expected: [['final', '2027-03-28T03:30+02:00']]
	}
];
