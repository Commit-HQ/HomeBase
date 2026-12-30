// Every word of the interface in English, in the shape of hr.ts. Where Croatian needs a case or a gender that
// English doesn't have (`monthsGenitive`, `feminine`), this gives the same word again.

import type { Messages } from './hr.ts';

const months = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];
const monthsShort = months.map((month) => month.slice(0, 3));
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** "17 Dec". */
const shortDate = (day: number, month: number) => `${day} ${monthsShort[month - 1]}`;
const plural = (count: number, one: string, more = `${one}s`) =>
	`${count} ${count === 1 ? one : more}`;
/** "1st", "2nd", "11th", "23rd". */
const ordinal = (n: number) =>
	`${n}${[11, 12, 13].includes(n % 100) ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

export const en: Messages = {
	app: {
		name: 'HomeBase',
		description: 'A family calendar that keeps reminding until someone confirms.'
	},
	months,
	monthsGenitive: months,
	weekdaysShort: weekdays.map((day) => day.slice(0, 3)),
	weekdays,
	weekdaysGenitive: weekdays,
	weekdaysLetter: weekdays.map((day) => day.slice(0, 1)),
	nav: {
		label: 'Main',
		skip: 'Skip to content',
		calendar: 'Calendar',
		lists: 'Lists',
		add: 'New',
		family: 'Family'
	},
	actions: {
		close: 'Close',
		back: 'Back',
		next: 'Next',
		save: 'Save',
		cancel: 'Cancel',
		notNow: 'Not now',
		tryAgain: 'Try again'
	},
	errors: {
		network: 'Can’t reach the server. Try again.',
		other: 'Something went wrong. Try again.'
	},
	devices: {
		iphone: 'iPhone',
		ipad: 'iPad',
		android: 'Android',
		computer: 'Computer'
	},
	colors: {
		blue: 'Blue',
		orange: 'Orange',
		green: 'Green',
		purple: 'Purple',
		rose: 'Rose',
		gold: 'Gold'
	},
	setup: {
		title: 'Setup',
		lead: 'Enter the setup code.',
		hint: 'The owner got it when they deployed HomeBase.',
		label: 'Setup code',
		recoveryTitle: 'Get back in',
		recoveryLead: 'Enter the setup code. The family’s data is on the server, nothing is lost.',
		wrong: 'That code isn’t right.',
		tooMany: 'Too many tries. Try again in an hour.',
		unavailable: 'The server has no setup code yet.'
	},
	membersStep: {
		title: 'Who’s in the family?',
		lead: 'Add yourself and the others. Children are ordinary members.',
		add: 'Add a member'
	},
	memberForm: {
		addTitle: 'New member',
		editTitle: 'Edit member',
		name: 'Name',
		namePlaceholder: 'e.g. Emma',
		color: 'Colour',
		glyph: 'Initial or emoji',
		glyphHint: 'Left empty, it’s the first letter of the name.'
	},
	who: {
		title: 'Who are you?',
		lead: 'Tap yourself.',
		notListed: 'I’m not on the list'
	},
	addYourself: {
		title: 'Add yourself',
		cta: 'That’s me'
	},
	join: {
		title: 'Join the family',
		lead: 'On a phone that’s already in the family, open Family → Add a phone, and type the code it shows.',
		label: '8-character code',
		checking: 'Checking the code…',
		fromBrowser: 'If your browser showed you a code, type it here.',
		wrong: 'That code isn’t valid. Ask for a new one on the other phone.',
		expired: 'That took too long. Start again.',
		noOtherPhone: 'I have no other phone'
	},
	install: {
		title: 'Install HomeBase',
		iosLead: 'On iPhone, reminders only reach an app on the Home Screen.',
		iosSteps: [
			'Tap Share',
			'Choose “Add to Home Screen”',
			'Leave “Open as Web App” on and tap Add'
		],
		iosAfter: 'Then open HomeBase from the Home Screen.',
		webApp: 'Open as Web App',
		addToHome: 'Add to Home Screen',
		androidLead: 'It then opens as an app, and reminders arrive on time.',
		button: 'Install HomeBase',
		menuSteps: ['Tap ⋮ at the top right', 'Choose “Install app”', 'Confirm with Install'],
		installApp: 'Install app',
		otherSteps: ['Open the browser’s menu', 'Choose “Add to Home screen” or “Install”', 'Confirm'],
		computerLead: 'Choose Install in the browser’s menu, or carry on here.',
		installed: 'HomeBase is installed. Open it from the Home Screen.',
		continueHere: 'Carry on in the browser',
		inAppLead: 'This browser can’t install HomeBase. Open the link in a real browser.',
		openInChrome: 'Open in Chrome',
		openInSafari: 'Open in Safari',
		chromeWayOut: 'Not working? Open in Chrome.',
		inAppMenu: 'If nothing happens, choose “Open in browser” in the ··· menu.',
		ifAsked: 'If the app asks for a code, type:'
	},
	addYourPhone: {
		title: 'Add your phone',
		lead: 'Scan the QR code with your phone’s camera and HomeBase knows you there at once.',
		renews: 'The code renews itself.',
		done: 'Done'
	},
	notifications: {
		title: 'Notifications',
		lead: 'HomeBase reminds you until you confirm. For that it needs to send notifications.',
		turnOn: 'Turn on notifications',
		working: 'Turning on…',
		on: 'Notifications work.',
		blockedTitle: 'Notifications are off',
		blocked: {
			ios: 'Open Settings → Notifications → HomeBase and turn on Allow Notifications.',
			android: 'Open Settings → Apps → HomeBase → Notifications and turn them on.',
			other: 'Allow notifications for this page in the browser’s settings.'
		},
		failed: 'Notifications didn’t turn on. Try again.',
		unavailable: 'This browser can’t receive notifications.',
		brave: 'In Brave, turn on “Use Google services for push messaging” in the privacy settings.',
		reminder: 'Turn on notifications on this phone',
		reminderComputer: 'Turn on notifications on this computer',
		test: 'Send a test notification',
		testSent: 'Sent. It arrives in a few seconds.',
		stateOn: 'Notifications are on.',
		stateOff: 'Notifications are off.'
	},
	push: {
		test: { title: 'Notifications work.', body: 'This is how reminders will arrive.' },
		fallback: 'Something is waiting for you in HomeBase.',
		done: 'Done',
		snooze: 'Snooze 10 min',
		reminder: (stage, name) => `${stage}: ${name}`,
		deadline: (name, stage) => `${name} — ${stage}`,
		at: (time) => `At ${time}`,
		dateAt: (date, time) => `${date} at ${time}`,
		allDay: 'All day',
		firstStep: (step) => `First step: ${step}`,
		review: {
			morning: 'Today',
			evening: 'Tomorrow',
			one: (day, name, time) => (time ? `${day}: ${name} at ${time}` : `${day}: ${name}`),
			many: (day, count, first) =>
				`${day}: ${plural(count, 'thing')}${first ? `, the first at ${first}` : ''}`,
			timed: (time, name) => `${time} ${name}`,
			deadline: (name) => `${name} — due`,
			more: (count) => `and ${count} more`
		}
	},
	stage: {
		name: (title, people) => `${title} · ${people}`,
		leave: (when) => `leave ${when}`,
		leaveNow: 'leave now',
		started: (time) => `started at ${time}`,
		days: (days) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`),
		wasDays: (days, date) => (days === 1 ? 'was yesterday' : `was on ${date}`),
		deadline: (days) => `due ${days}`,
		deadlineWas: (days, date) => (days === 1 ? 'was due yesterday' : `was due ${date}`)
	},
	addPhone: {
		title: 'Add a phone',
		lead: 'On the new phone, scan the QR code with the camera or type the code.',
		validFor: (minutes) => `Valid for ${minutes} more min, once.`,
		expired: 'The code has expired.',
		newCode: 'New code',
		share: 'Send the link',
		copied: 'Link copied.',
		shareText: 'Join the family in HomeBase',
		qr: (code) => `QR code of the link with the code ${code}`
	},
	home: {
		today: 'Today',
		empty: 'Tap + and write, say, ‘tomorrow 5pm dentist Emma’.',
		offline: 'No internet — new entries are waiting.'
	},
	now: {
		label: 'Now',
		done: 'Done',
		snooze: 'Snooze',
		snoozeFor: { ten: '10 min', hour: '1 h', tomorrow: 'Tomorrow' },
		more: (count) => `and ${count} more`,
		next: (name, time, when) => `Next: ${name} at ${time} · ${when}`
	},
	reminder: {
		title: (time) => `Reminder · ${time}`,
		what: (title, time) => `${title} at ${time}`,
		travel: (minutes) => `${minutes} min away`,
		done: 'Done',
		doneLeaving: 'Done, leaving',
		snooze: 'Snooze',
		who: 'Who knows about this',
		you: 'you',
		waiting: 'waiting',
		sees: 'sees the status',
		at: (time) => `at ${time}`,
		tomorrowAt: (time) => `tomorrow at ${time}`,
		dateAt: (date, time) => `${date} at ${time}`,
		again: (when) => `If nobody confirms, you’ll hear again ${when}.`,
		snoozed: (when) => `Snoozed, you’ll hear again ${when}.`,
		watchers: (names) => `${names} will see that you confirmed.`,
		details: 'Details',
		saidDone: 'Done.',
		undo: 'Undo',
		gone: 'That’s no longer in the calendar.'
	},
	views: {
		label: 'View',
		day: 'Day',
		week: 'Week',
		month: 'Month',
		previous: { day: 'Previous day', week: 'Previous week', month: 'Previous month' },
		next: { day: 'Next day', week: 'Next week', month: 'Next month' },
		deadlineRow: 'due',
		before: (time) => `↑ ${time}`,
		after: (time) => `↓ ${time}`,
		more: (count) => `+${count}`,
		leave: (time) => `leave ${time}`,
		dayLabel: (date, items) => (items.length ? `${date}: ${items.join(', ')}` : date),
		nothing: 'nothing',
		deadlines: 'Deadlines',
		dueToday: 'today',
		dueWas: (date) => `was due ${date}`,
		moreDeadlines: (count) => `and ${count} more`,
		members: 'Members',
		nextUp: 'Next',
		nextAt: (title, time) => `${title} at ${time}`,
		leaveAt: (time, when) => `Leave at ${time}, ${when}`,
		startsIn: (when) => `Starts ${when}`,
		nothingNext: 'Nothing in the next 24 hours.'
	},
	dates: {
		short: shortDate,
		long: (weekday, day, month) => `${weekday}, ${day} ${month}`,
		withYear: (text, year) => `${text} ${year}`,
		today: 'Today',
		tomorrow: 'Tomorrow',
		relative: (word, date) => `${word} · ${date}`,
		range: (from, to) => `${from} – ${to}`,
		timeRange: (from, to) => `${from}–${to}`
	},
	entry: {
		title: 'New',
		editTitle: 'Edit',
		label: 'Type or dictate',
		understood: 'Understood',
		tapToFix: 'Tap a row that isn’t right.',
		examples: 'Also: “every Tuesday 6pm swimming” or “registration by 15 Jan”',
		rows: {
			when: 'When',
			time: 'Time',
			deadline: 'Due',
			what: 'What',
			who: 'Who',
			reminder: 'Reminder',
			repeat: 'Repeats',
			lead: 'Leads',
			travel: 'Travel',
			firstStep: 'First step'
		},
		add: {
			repeat: '+ repeat',
			lead: '+ leads',
			travel: '+ travel',
			firstStep: '+ first step'
		},
		allDay: 'all day',
		allDayButton: 'All day',
		whatMissing: 'say what',
		nobody: 'nobody chosen',
		nobodyLeads: 'Nobody',
		travelMinutes: (minutes) => `${minutes} min`,
		travelLabel: 'Minutes of travel',
		firstStepPlaceholder: 'e.g. call the garage, 5 min',
		whatLabel: 'What',
		dateLabel: 'Date',
		timeLabel: 'Time',
		endTimeLabel: 'Until',
		remindExact: 'At an exact time',
		remindExactHint: 'choose the day and time of the notification',
		remindDate: 'Notification day',
		remindTime: 'Notification time',
		remindAt: (day, time) => `${day} at ${time}`,
		daysBefore: (days) =>
			days === 0 ? 'The same day' : days === 1 ? 'The day before' : `${days} days before`,
		remindAgain:
			'If nobody taps Done, it comes 3 more times, every 10 minutes. Quiet comes only once.',
		remindPast: 'That time has already passed.',
		thatDay: 'Already on that day',
		openDay: 'Open the day',
		openWeek: 'Open the week',
		newOnDay: 'New event',
		ok: 'OK',
		saved: 'Saved.',
		queued: 'Saved. It’s sent when there’s internet.'
	},
	profiles: {
		obicno: 'Normal',
		uporno: 'Persistent',
		tiho: 'Quiet'
	},
	reminderSummary: {
		obicno: {
			timed: (at) => `the evening before at 20:00 and an hour before, at ${at}`,
			travel: (at) => `the evening before at 20:00 and an hour before leaving, at ${at}`,
			allDay: 'the evening before at 20:00 and at 7:00',
			task: 'the evening before at 20:00 and at 8:00'
		},
		uporno: {
			timed: (at) =>
				`3, 2 and 1 day before, the evening before, in the morning and half an hour before, at ${at}`,
			travel: (at) =>
				`3, 2 and 1 day before, the evening before, in the morning and half an hour before leaving, at ${at}`,
			allDay: '3, 2 and 1 day before, the evening before and at 7:30',
			task: '3, 2 and 1 day before, the evening before, at 8:00 and at 8:30'
		},
		tiho: {
			timed: (at) => `only once, when it starts, at ${at}`,
			travel: (at) => `only once, when it’s time to leave, at ${at}`,
			allDay: 'only at 8:00, once',
			task: 'only at 9:00, once'
		}
	},
	repeat: {
		none: 'Doesn’t repeat',
		every: weekdays.map((day) => `every ${day}`),
		weekdaysLower: weekdays,
		feminine: weekdays.map(() => false),
		daily: 'every day',
		everyDays: (count) => `every ${count} days`,
		workdays: 'every weekday',
		weekend: 'every weekend',
		everyWeeks: (count) => `every ${count} weeks`,
		everyWeeksOn: (count, days) =>
			`every ${count} weeks on ${days.replace(/^every (weekday|weekend)$/, '$1s').replace(/^every /, '')}`,
		monthlyDay: (day) => `every month on the ${ordinal(day)}`,
		lastDay: 'last day of the month',
		monthlyNth: (nth, weekday) => `every month on the ${ordinal(nth)} ${weekday}`,
		monthlyLast: (_, weekday) => `every month on the last ${weekday}`,
		everyMonths: (count) => `every ${count} months`,
		yearly: (day, month) => `every year on ${shortDate(day, month)}`,
		everyYears: (count) => `every ${count} years`,
		until: (date) => `until ${date}`,
		count: (count) => plural(count, 'time'),
		join: (parts) => parts.join(' · ')
	},
	detail: {
		done: 'Done',
		doneBy: (name, time) => `${name}: done at ${time}`,
		doneByOn: (name, date) => `${name}: done ${date}`,
		notDone: 'Not done yet',
		tomorrow: 'Move to tomorrow',
		edit: 'Edit',
		delete: 'Delete',
		deleteTitle: 'Delete?',
		deleteBody: (title) => `“${title}” goes for everyone.`,
		editWhich: 'Change which?',
		deleteWhich: 'Delete which?',
		scopes: { only: 'Only this one', following: 'This and following', all: 'All' },
		needsNetwork: 'Changes need the internet.',
		refused: 'Not saved. Try again.',
		oneThing: 'When something repeats, change the day separately from the rest.',
		leads: (name) => `${name} leads`,
		moved: 'moved',
		deadline: (date) => `due ${date}`,
		travel: (minutes, leave) => `${minutes} min · leave at ${leave}`,
		repeats: 'Repeats',
		task: 'Task',
		event: 'Event',
		unknownMember: '?',
		people: (names) =>
			names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
	},
	error: {
		notFound: 'This page doesn’t exist',
		other: 'Something went wrong',
		home: 'To the home screen'
	},
	ring: {
		action: 'Ring',
		label: (member) => `Ring the phone: ${member}`,
		title: 'Ring the phone',
		apple: {
			intro: 'HomeBase opens Apple’s page. You start the sound there:',
			steps: [
				'Sign in with your own Apple Account, if it asks.',
				'Choose that iPhone in the list of devices.',
				'Tap “Play Sound”.'
			],
			note: 'It rings even when the phone is silenced. The phone has to be on and online, and both of you in the same Family Sharing group.',
			open: 'Open Apple’s page'
		},
		google: {
			intro: 'HomeBase opens Google’s page. You start the sound there:',
			steps: [
				'Sign in with the Google Account on that phone. For a child on Family Link, yours is enough.',
				'Choose that phone in the list of devices.',
				'Tap “Play sound”.'
			],
			note: 'It rings even when the phone is silenced. The phone has to be on and online.',
			open: 'Open Google’s page'
		}
	},
	family: {
		title: 'Family',
		members: 'Members',
		you: 'you',
		addMember: 'Add a member',
		addPhone: 'Add a phone',
		addPhoneHint: 'Add your partner’s phone — it takes a minute.',
		phones: 'Phones',
		thisPhone: 'this phone',
		thisComputer: 'this computer',
		device: (member, device) => `${member} · ${device}`,
		lastSeen: (when) => `last seen ${when}`,
		remove: 'Remove',
		removeTitle: 'Remove this phone?',
		removeBody: (device) => `${device} will lose access. A code can add it again.`,
		thisDevice: { phone: 'This phone', computer: 'This computer' },
		language: 'Language',
		install: 'Install HomeBase',
		signOut: { phone: 'Sign out this phone', computer: 'Sign out this computer' },
		signOutTitle: { phone: 'Sign out this phone?', computer: 'Sign out this computer?' },
		signOutBody: 'You can add it again with a code from another phone.'
	},
	reviews: {
		title: 'Your reviews',
		morning: 'Morning review',
		morningHint: 'at 7:30, what’s on today',
		evening: 'Evening review',
		eveningHint: 'at 20:00, what’s on tomorrow'
	},
	lists: {
		title: 'Lists',
		first: 'Shopping',
		add: 'Add',
		addTo: (name) => `Add to ${name}`,
		placeholder: 'Add… e.g. milk, bread',
		empty: 'The list is empty.',
		allDone: 'All done.',
		done: (count) => `Done · ${count}`,
		showAll: (count) => `Show ${count} more`,
		clear: 'Clear done',
		clearTitle: 'Clear what’s done?',
		clearBody: (count, name) =>
			`${plural(count, 'thing')} will go from ${name} for everyone. They’ll still be offered as you type.`,
		ticked: (text) => `Done: ${text}`,
		back: (text) => `Back on the list: ${text}`,
		already: (texts) => `Already on the list: ${texts}`,
		added: (texts) => `Added: ${texts}`,
		offered: 'On the list before',
		needed: 'on the list',
		undo: 'Undo',
		options: (name) => `Options: ${name}`,
		itemTitle: 'Edit',
		itemText: 'What',
		addedBy: (name) => `Added by ${name}`,
		doneBy: (name) => `Done by ${name}`,
		delete: 'Delete',
		deleted: 'Deleted.',
		newList: 'New list',
		editList: 'Edit list',
		name: 'Name',
		namePlaceholder: 'e.g. Pharmacy',
		color: 'Colour',
		colors: {
			yellow: 'Yellow',
			pink: 'Pink',
			blue: 'Blue',
			green: 'Green',
			orange: 'Orange',
			purple: 'Purple',
			teal: 'Teal',
			white: 'White'
		},
		sorting: 'Order',
		sortings: {
			added: 'As it was added',
			abc: 'Alphabetically',
			route: 'As you tick it off in the shop',
			custom: 'Your own order'
		},
		sortingHints: {
			added: 'The newest is on top.',
			abc: '',
			route: 'The list remembers that order and in time follows your way through the shop.',
			custom: 'Hold a thing and drag it to its place. New ones are on top.'
		},
		learned: (trips) =>
			trips === 0
				? 'It learns from the very first trip.'
				: `Learned from ${plural(trips, 'trip')}.`,
		orderItems: 'Change the order',
		orderLists: 'Order of the lists',
		orderOf: (name) => `Order: ${name}`,
		nowCustom: 'The list is now in your own order.',
		deleteList: 'Delete list',
		deleteTitle: 'Delete the list?',
		deleteBody: (name) => `“${name}” and everything on it goes for everyone.`,
		none: 'There are no lists.',
		offline: 'No internet — changes are waiting.'
	},
	order: {
		up: (name) => `Move up: ${name}`,
		down: (name) => `Move down: ${name}`,
		moved: (name, place, count) => `${name}: ${place} of ${count}`
	},
	diagnostics: {
		title: 'Diagnostics',
		server: 'Server',
		state: 'GET /api/state',
		socket: 'WebSocket',
		hello: 'The server’s hello',
		pong: 'ping → pong',
		temporal: 'Temporal',
		native: 'native',
		polyfill: 'polyfill',
		zone: 'Zone and clock',
		build: 'Version',
		device: 'This device',
		browser: 'Browser',
		unknown: 'unknown',
		platform: 'Platform',
		displayMode: 'Display mode',
		installPrompt: 'beforeinstallprompt',
		fired: 'came',
		notFired: 'didn’t come',
		installed: 'appinstalled',
		permission: 'Notification permission',
		subscription: 'Push subscription',
		session: 'Session (server)',
		signedIn: 'signed in',
		signedInAs: (name) => `signed in · ${name}`,
		signedOut: 'not signed in',
		channel: 'Channel',
		yes: 'yes',
		no: 'no',
		waiting: 'waiting…',
		ok: 'works',
		failed: 'doesn’t work',
		rerun: 'Check again',
		ms: (ms) => `${ms} ms`,
		entryMedian: 'Quick entry, median of the last 10',
		entryValue: (seconds, count) => `${seconds} s · ${plural(count, 'entry', 'entries')}`,
		entryNone: 'no entries yet',
		outbox: 'Waiting to be sent',
		synced: 'Synced up to',
		arrivals: 'Reminders, delay',
		arrivalsNone: 'none has arrived yet',
		arrivalsValue: (inTime, count, worst) =>
			`${inTime} of ${count} under 60 s · at most ${worst} s`,
		confirmed: 'Confirmed reminders, last 28 days',
		confirmedNone: 'none has been due yet',
		confirmedValue: (done, all) => `${done} of ${all} · ${Math.round((100 * done) / all)}%`,
		time: {
			title: 'Check the time',
			running: 'checking…',
			passed: 'passes',
			failed: 'doesn’t pass',
			sweep: 'Local ↔ UTC, 2026–2036',
			instants: (count) => `${count.toLocaleString('en')} instants`,
			step: (minutes) =>
				minutes === 15
					? 'every 15 min'
					: `every ${minutes} min, 15 min on the days the clocks change (slower device)`,
			groups: {
				zone: 'Clock changes and conversion',
				recurrence: 'Repeats',
				holidays: 'Holidays and Easter',
				grid: 'Month and dates',
				parser: 'Quick entry'
			},
			count: (passed, total) => `${passed} / ${total}`,
			holidays: (year) => `Holidays ${year}`,
			holidayDates: (count, easter, corpusChristi) =>
				`${count} · Easter ${easter} · Corpus Christi ${corpusChristi}`,
			date: shortDate,
			total: 'Total',
			got: 'got',
			expected: 'expected'
		}
	},
	calendar: {
		holidays: {
			newYear: { name: 'New Year’s Day', short: 'New Year' },
			epiphany: { name: 'Epiphany', short: 'Epiphany' },
			easter: { name: 'Easter Sunday', short: 'Easter' },
			easterMonday: { name: 'Easter Monday', short: 'Easter Mon' },
			corpusChristi: { name: 'Corpus Christi', short: 'Corpus Chr.' },
			labour: { name: 'Labour Day', short: 'Labour Day' },
			statehood: { name: 'Statehood Day', short: 'Statehood' },
			antifascist: { name: 'Anti-Fascist Struggle Day', short: 'Anti-Fascist' },
			victory: {
				name: 'Victory and Homeland Thanksgiving Day and Croatian Veterans’ Day',
				short: 'Victory Day'
			},
			assumption: { name: 'Assumption of Mary', short: 'Assumption' },
			allSaints: { name: 'All Saints’ Day', short: 'All Saints' },
			remembrance: {
				name: 'Remembrance Day for the Victims of the Homeland War and for the Victims of Vukovar and Škabrnja',
				short: 'Remembrance'
			},
			christmas: { name: 'Christmas Day', short: 'Christmas' },
			stStephen: { name: 'Saint Stephen’s Day', short: 'St Stephen' }
		},
		guesses: {
			today: 'today, all day',
			tomorrow: (time) => `${time} has already gone today`,
			past: (time) => `${time} has already gone today — it stays today`,
			pm: 'afternoon — tap if it’s the morning',
			partOfDay: 'tap for the exact time',
			nextWeek: (weekday) => `${weekday} next week, not today`,
			weekStart: 'Monday next week',
			weekend: 'Saturday',
			nextMonth: 'next month',
			nextYear: 'next year',
			earliest: 'today — an earlier deadline is safer',
			midnight: (weekday) => `midnight after ${weekday}`,
			deadlineTime: 'a task has no time — it’s in the title',
			invalidDate: 'there’s no such date — it’s in the title',
			conflict: 'a second day or time wasn’t used — it’s in the title'
		},
		dst: {
			gap: (time) => `The clocks go forward that night: it will be ${time}.`,
			fold: (time) => `${time} comes twice that night; the first one counts.`
		}
	},
	time: {
		relative: {
			now: 'now',
			future: (span) => `in ${span}`,
			past: (span) => `${span} ago`,
			hours: (count) => `${count} h`,
			minutes: (count) => `${count} min`
		},
		day: {
			today: 'today',
			yesterday: 'yesterday',
			daysAgo: (count) => `${count} days ago`,
			date: shortDate
		}
	}
};
