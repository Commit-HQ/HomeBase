// Every word of the interface in Croatian; en.ts says the same in English, and has this one's shape.
// Sentences with values in them are functions. Plain data, so the Worker and the service worker can take
// what they need without the rest of the app.

export const hr = {
	app: {
		name: 'HomeBase',
		description: 'Obiteljski kalendar koji sam podsjeća dok netko ne potvrdi.'
	},
	months: [
		'Siječanj',
		'Veljača',
		'Ožujak',
		'Travanj',
		'Svibanj',
		'Lipanj',
		'Srpanj',
		'Kolovoz',
		'Rujan',
		'Listopad',
		'Studeni',
		'Prosinac'
	],
	/** "17. prosinca". */
	monthsGenitive: [
		'siječnja',
		'veljače',
		'ožujka',
		'travnja',
		'svibnja',
		'lipnja',
		'srpnja',
		'kolovoza',
		'rujna',
		'listopada',
		'studenoga',
		'prosinca'
	],
	/** Monday first, as the week starts. */
	weekdaysShort: ['Pon', 'Uto', 'Sri', 'Čet', 'Pet', 'Sub', 'Ned'],
	weekdays: ['Ponedjeljak', 'Utorak', 'Srijeda', 'Četvrtak', 'Petak', 'Subota', 'Nedjelja'],
	/** "nakon četvrtka". */
	weekdaysGenitive: ['ponedjeljka', 'utorka', 'srijede', 'četvrtka', 'petka', 'subote', 'nedjelje'],
	/** The mini month's column heads (wide layout). */
	weekdaysLetter: ['P', 'U', 'S', 'Č', 'P', 'S', 'N'],
	nav: {
		label: 'Glavna',
		skip: 'Preskoči na sadržaj',
		calendar: 'Kalendar',
		lists: 'Popisi',
		add: 'Novo',
		family: 'Obitelj'
	},
	actions: {
		close: 'Zatvori',
		back: 'Natrag',
		next: 'Dalje',
		save: 'Spremi',
		cancel: 'Odustani',
		notNow: 'Ne sad',
		tryAgain: 'Pokušaj ponovno'
	},
	errors: {
		network: 'Nema veze sa serverom. Pokušaj ponovno.',
		other: 'Nešto nije u redu. Pokušaj ponovno.'
	},
	/** What the device list calls a device (src/lib/api.ts `DeviceKind`). */
	devices: {
		iphone: 'iPhone',
		ipad: 'iPad',
		android: 'Android',
		computer: 'Računalo'
	},
	/** The member colours of src/lib/ui/tokens.css, for screen readers. */
	colors: {
		blue: 'Plava',
		orange: 'Narančasta',
		green: 'Zelena',
		purple: 'Ljubičasta',
		rose: 'Ružičasta',
		gold: 'Zlatna'
	},
	setup: {
		title: 'Postavljanje',
		lead: 'Unesi kod za postavljanje.',
		hint: 'Vlasnik ga je dobio kad je objavio HomeBase.',
		label: 'Kod za postavljanje',
		recoveryTitle: 'Vrati pristup',
		recoveryLead: 'Unesi kod za postavljanje. Podaci obitelji su na serveru, ništa se ne gubi.',
		wrong: 'Kod nije točan.',
		tooMany: 'Previše pokušaja. Pokušaj ponovno za sat vremena.',
		unavailable: 'Server još nema kod za postavljanje.'
	},
	membersStep: {
		title: 'Tko je u obitelji?',
		lead: 'Dodaj sebe i ostale. Djeca su obični članovi.',
		add: 'Dodaj člana'
	},
	memberForm: {
		addTitle: 'Novi član',
		editTitle: 'Uredi člana',
		name: 'Ime',
		namePlaceholder: 'npr. Ema',
		color: 'Boja',
		glyph: 'Inicijal ili emoji',
		glyphHint: 'Ako ostane prazno, prvo slovo imena.'
	},
	who: {
		title: 'Tko si ti?',
		lead: 'Dodirni sebe.',
		notListed: 'Nisam na popisu'
	},
	addYourself: {
		title: 'Dodaj sebe',
		cta: 'To sam ja'
	},
	join: {
		title: 'Pridruži se obitelji',
		lead: 'Na mobitelu koji je već u obitelji otvori Obitelj → Dodaj mobitel i upiši kod koji se pokaže.',
		label: 'Kod od 8 znakova',
		checking: 'Provjeravam kod…',
		fromBrowser: 'Ako ti je preglednik pokazao kod, upiši ga ovdje.',
		wrong: 'Kod ne vrijedi. Zatraži novi na drugom mobitelu.',
		expired: 'Prošlo je previše vremena. Kreni ispočetka.',
		noOtherPhone: 'Nemam drugi mobitel'
	},
	install: {
		title: 'Instaliraj HomeBase',
		iosLead: 'Na iPhoneu podsjetnici stižu samo u aplikaciju na početnom zaslonu.',
		iosSteps: [
			'Dodirni Dijeli',
			'Odaberi „Dodaj na početni zaslon”',
			'Ostavi uključeno „Otvori kao web-aplikaciju” i dodirni Dodaj'
		],
		iosAfter: 'Zatim otvori HomeBase s početnog zaslona.',
		webApp: 'Otvori kao web-aplikaciju',
		addToHome: 'Dodaj na početni zaslon',
		androidLead: 'Tako se otvara kao aplikacija, a podsjetnici stižu na vrijeme.',
		button: 'Instaliraj HomeBase',
		menuSteps: ['Dodirni ⋮ gore desno', 'Odaberi „Instaliraj aplikaciju”', 'Potvrdi s Instaliraj'],
		installApp: 'Instaliraj aplikaciju',
		otherSteps: [
			'Otvori izbornik preglednika',
			'Odaberi „Dodaj na početni zaslon” ili „Instaliraj”',
			'Potvrdi'
		],
		computerLead: 'U izborniku preglednika odaberi Instaliraj ili nastavi ovdje.',
		installed: 'HomeBase je instaliran. Otvori ga s početnog zaslona.',
		continueHere: 'Nastavi u pregledniku',
		inAppLead:
			'Ovaj preglednik ne može instalirati HomeBase. Otvori poveznicu u pravom pregledniku.',
		openInChrome: 'Otvori u Chromeu',
		openInSafari: 'Otvori u Safariju',
		chromeWayOut: 'Ne ide? Otvori u Chromeu.',
		inAppMenu: 'Ako se ništa ne dogodi, u izborniku ··· odaberi „Otvori u pregledniku”.',
		/** Before the handoff code on the install step, for an app that doesn't share the browser's cookies. */
		ifAsked: 'Ako aplikacija traži kod, upiši:'
	},
	/** A computer's step after joining: the person's phone, by QR (0.2.1). */
	addYourPhone: {
		title: 'Dodaj svoj mobitel',
		lead: 'Skeniraj QR kamerom mobitela i HomeBase te na njemu odmah prepozna.',
		renews: 'Kod se sam obnavlja.',
		done: 'Gotovo'
	},
	notifications: {
		title: 'Obavijesti',
		lead: 'HomeBase te podsjeća dok ne potvrdiš. Za to treba dopustiti obavijesti.',
		turnOn: 'Uključi obavijesti',
		working: 'Uključujem…',
		on: 'Obavijesti rade.',
		blockedTitle: 'Obavijesti su isključene',
		blocked: {
			ios: 'Otvori Postavke → Obavijesti → HomeBase i uključi Dopusti obavijesti.',
			android: 'Otvori Postavke → Aplikacije → HomeBase → Obavijesti i uključi ih.',
			other: 'Dopusti obavijesti za ovu stranicu u postavkama preglednika.'
		},
		failed: 'Obavijesti se nisu uključile. Pokušaj ponovno.',
		unavailable: 'Ovaj preglednik ne može primati obavijesti.',
		brave: 'U Braveu uključi „Use Google services for push messaging” u postavkama privatnosti.',
		reminder: 'Uključi obavijesti na ovom mobitelu',
		reminderComputer: 'Uključi obavijesti na ovom računalu',
		test: 'Pošalji probnu obavijest',
		testSent: 'Poslano. Obavijest stiže za koju sekundu.',
		stateOn: 'Obavijesti su uključene.',
		stateOff: 'Obavijesti su isključene.'
	},
	/** Words the server puts in pushes, which it composes. */
	push: {
		test: { title: 'Obavijesti rade.', body: 'Ovako će stizati podsjetnici.' },
		fallback: 'Nešto te čeka u HomeBaseu.',
		/** Android's two buttons on a reminder. */
		done: 'Gotovo',
		snooze: 'Odgodi 10 min',
		/** "Kreni za 20 min: Zubar · Ema". */
		reminder: (stage: string, name: string) => `${stage}: ${name}`,
		/** "Registracija auta — rok danas". */
		deadline: (name: string, stage: string) => `${name} — ${stage}`,
		at: (time: string) => `U ${time}`,
		dateAt: (date: string, time: string) => `${date} u ${time}`,
		allDay: 'Cijeli dan',
		firstStep: (step: string) => `Prvi korak: ${step}`,
		/** The daily reviews: "Danas: Zubar · Ema u 17:00", "Sutra 3 stvari, prva u 9:00". */
		review: {
			morning: 'Danas',
			evening: 'Sutra',
			one: (day: string, name: string, time: string) =>
				time ? `${day}: ${name} u ${time}` : `${day}: ${name}`,
			many: (day: string, count: number, first: string) =>
				`${day} ${count} ${count % 10 === 1 && count % 100 !== 11 ? 'stvar' : 'stvari'}${first ? `, prva u ${first}` : ''}`,
			timed: (time: string, name: string) => `${time} ${name}`,
			deadline: (name: string) => `${name} — rok`,
			more: (count: number) => `i još ${count}`
		}
	},
	/** How far something is, as "Sad", its card and its reminder say it (src/lib/reminder-words.ts). */
	stage: {
		name: (title: string, people: string) => `${title} · ${people}`,
		leave: (when: string) => `kreni ${when}`,
		leaveNow: 'kreni sad',
		started: (time: string) => `počelo u ${time}`,
		days: (days: number) =>
			days === 0 ? 'danas' : days === 1 ? 'sutra' : days === 2 ? 'prekosutra' : `za ${days} dana`,
		wasDays: (days: number, date: string) => (days === 1 ? 'bilo jučer' : `bilo ${date}`),
		deadline: (days: string) => `rok ${days}`,
		deadlineWas: (days: number, date: string) => (days === 1 ? 'rok bio jučer' : `rok bio ${date}`)
	},
	addPhone: {
		title: 'Dodaj mobitel',
		lead: 'Na novom mobitelu skeniraj QR kamerom ili upiši kod.',
		validFor: (minutes: number) => `Vrijedi još ${minutes} min, jednom.`,
		expired: 'Kod je istekao.',
		newCode: 'Novi kod',
		share: 'Pošalji poveznicu',
		copied: 'Poveznica je kopirana.',
		shareText: 'Pridruži se obitelji u HomeBaseu',
		qr: (code: string) => `QR kod poveznice s kodom ${code}`
	},
	home: {
		today: 'Danas',
		empty: 'Dodirni + i napiši npr. ‚sutra 17h zubar Ema’.',
		offline: 'Bez interneta — novi unosi čekaju.'
	},
	/** "Now" on top of the home screen. */
	now: {
		label: 'Sad',
		done: 'Gotovo',
		snooze: 'Odgodi',
		/** The three ways to put a reminder off, here and on its card. */
		snoozeFor: { ten: '10 min', hour: '1 h', tomorrow: 'Sutra' },
		more: (count: number) => `i još ${count}`,
		next: (name: string, time: string, when: string) => `Sljedeće: ${name} u ${time} · ${when}`
	},
	/** A reminder's card. */
	reminder: {
		title: (time: string) => `Podsjetnik · ${time}`,
		what: (title: string, time: string) => `${title} u ${time}`,
		travel: (minutes: number) => `put traje ${minutes} min`,
		done: 'Gotovo',
		doneLeaving: 'Gotovo, krećem',
		snooze: 'Odgodi',
		who: 'Tko zna za ovo',
		you: 'ti',
		waiting: 'čeka',
		sees: 'vidi status',
		at: (time: string) => `u ${time}`,
		tomorrowAt: (time: string) => `sutra u ${time}`,
		dateAt: (date: string, time: string) => `${date} u ${time}`,
		again: (when: string) => `Bez potvrde javim se opet ${when}.`,
		snoozed: (when: string) => `Odgođeno, javim se ${when}.`,
		watchers: (names: string) => `${names} će vidjeti tvoju potvrdu.`,
		details: 'Detalji',
		saidDone: 'Gotovo.',
		undo: 'Poništi',
		gone: 'Toga više nema u kalendaru.'
	},
	/** The calendar's screens: month, week, day, and the wide layout. */
	views: {
		label: 'Prikaz',
		day: 'Dan',
		week: 'Tjedan',
		month: 'Mjesec',
		previous: { day: 'Prethodni dan', week: 'Prethodni tjedan', month: 'Prethodni mjesec' },
		next: { day: 'Sljedeći dan', week: 'Sljedeći tjedan', month: 'Sljedeći mjesec' },
		/** The row above the hours. */
		deadlineRow: 'rok',
		/** Occurrences outside 07–21, at the grid's edge. */
		before: (time: string) => `↑ ${time}`,
		after: (time: string) => `↓ ${time}`,
		more: (count: number) => `+${count}`,
		/** The day's dashed line. */
		leave: (time: string) => `kreni ${time}`,
		/** A day button's label for screen readers: the date, then what's on it. */
		dayLabel: (date: string, items: string[]) =>
			items.length ? `${date}: ${items.join(', ')}` : date,
		nothing: 'ništa',
		/** The deadlines card. */
		deadlines: 'Rokovi',
		dueToday: 'danas',
		/** An overdue task stays, grey, until someone taps Done. */
		dueWas: (date: string) => `rok bio ${date}`,
		moreDeadlines: (count: number) => `i još ${count}`,
		/** The wide layout's side column. */
		members: 'Članovi',
		nextUp: 'Sljedeće',
		nextAt: (title: string, time: string) => `${title} u ${time}`,
		leaveAt: (time: string, when: string) => `Kreni u ${time}, ${when}`,
		startsIn: (when: string) => `Počinje ${when}`,
		nothingNext: 'Ništa u idućih 24 sata.'
	},
	/** Dates and times as the screens write them. */
	dates: {
		short: (day: number, month: number) => `${day}. ${month}.`,
		long: (weekday: string, day: number, month: string) => `${weekday}, ${day}. ${month}`,
		withYear: (text: string, year: number) => `${text} ${year}.`,
		today: 'Danas',
		tomorrow: 'Sutra',
		/** "Sutra · subota, 19. prosinca". */
		relative: (word: string, date: string) =>
			`${word} · ${date.slice(0, 1).toLowerCase()}${date.slice(1)}`,
		range: (from: string, to: string) => `${from} – ${to}`,
		timeRange: (from: string, to: string) => `${from}–${to}`
	},
	/** The quick entry and the form that edits an event (the same rows). */
	entry: {
		title: 'Novo',
		editTitle: 'Uredi',
		label: 'Napiši ili izdiktiraj',
		understood: 'Razumio sam',
		tapToFix: 'Dodirni red koji ne štima.',
		examples: 'Može i: „svaki utorak 18h bazen” ili „registracija do 15. 1.”',
		rows: {
			when: 'Kad',
			time: 'U koliko',
			deadline: 'Rok',
			what: 'Što',
			who: 'Tko',
			reminder: 'Podsjetnik',
			repeat: 'Ponavljanje',
			lead: 'Vodi',
			travel: 'Put',
			firstStep: 'Prvi korak'
		},
		/** One row of chips for what the parser didn't find. */
		add: {
			repeat: '+ ponavljanje',
			lead: '+ vodi',
			travel: '+ put',
			firstStep: '+ prvi korak'
		},
		allDay: 'cijeli dan',
		allDayButton: 'Cijeli dan',
		whatMissing: 'napiši što',
		nobody: 'nije odabrano',
		nobodyLeads: 'Nitko',
		travelMinutes: (minutes: number) => `${minutes} min`,
		travelLabel: 'Minuta puta',
		firstStepPlaceholder: 'npr. nazvati STP, 5 min',
		whatLabel: 'Što',
		dateLabel: 'Datum',
		timeLabel: 'Sat',
		endTimeLabel: 'Do',
		/** An exact time to be reminded at. */
		remindExact: 'U točno vrijeme',
		remindExactHint: 'odaberi dan i sat obavijesti',
		remindDate: 'Dan obavijesti',
		remindTime: 'Sat obavijesti',
		remindAt: (day: string, time: string) => `${day} u ${time}`,
		daysBefore: (days: number) =>
			days === 0 ? 'Isti dan' : days === 1 ? 'Dan prije' : `${days} dana prije`,
		remindAgain:
			'Ako nitko ne dodirne Gotovo, zazvoni još 3 puta, svakih 10 minuta. Tiho zvoni samo jednom.',
		remindPast: 'To vrijeme je već prošlo.',
		/** Under an entry started on a day: what's on it already. */
		thatDay: 'Taj dan već imate',
		openDay: 'Otvori dan',
		openWeek: 'Otvori tjedan',
		newOnDay: 'Novi događaj',
		ok: 'U redu',
		saved: 'Spremljeno.',
		queued: 'Spremljeno. Šalje se kad bude interneta.'
	},
	profiles: {
		obicno: 'Obično',
		uporno: 'Uporno',
		tiho: 'Tiho'
	},
	/** What a profile does, under it, for an event with a time, all day, or a task. */
	reminderSummary: {
		obicno: {
			timed: (at: string) => `večer prije u 20:00 i sat prije, u ${at}`,
			travel: (at: string) => `večer prije u 20:00 i sat prije polaska, u ${at}`,
			allDay: 'večer prije u 20:00 i u 7:00',
			task: 'večer prije u 20:00 i u 8:00'
		},
		uporno: {
			timed: (at: string) => `3, 2 i 1 dan prije, večer prije, ujutro i pola sata prije, u ${at}`,
			travel: (at: string) =>
				`3, 2 i 1 dan prije, večer prije, ujutro i pola sata prije polaska, u ${at}`,
			allDay: '3, 2 i 1 dan prije, večer prije i u 7:30',
			task: '3, 2 i 1 dan prije, večer prije, u 8:00 i u 8:30'
		},
		tiho: {
			timed: (at: string) => `samo jednom, kad počne, u ${at}`,
			travel: (at: string) => `samo jednom, kad treba krenuti, u ${at}`,
			allDay: 'samo u 8:00, jednom',
			task: 'samo u 9:00, jednom'
		}
	},
	/** A repeat rule in words (src/lib/calendar/recurrence.ts `Repeat`). */
	repeat: {
		none: 'Ne ponavlja se',
		/** Weekly on one day: "svaki utorak", "svaku srijedu". */
		every: [
			'svaki ponedjeljak',
			'svaki utorak',
			'svaku srijedu',
			'svaki četvrtak',
			'svaki petak',
			'svaku subotu',
			'svaku nedjelju'
		],
		weekdaysLower: ['ponedjeljak', 'utorak', 'srijeda', 'četvrtak', 'petak', 'subota', 'nedjelja'],
		/** Which weekdays are feminine, for "zadnja srijeda". */
		feminine: [false, false, true, false, false, true, true],
		daily: 'svaki dan',
		everyDays: (count: number) => `svaka ${count} dana`,
		workdays: 'radnim danom',
		weekend: 'vikendom',
		everyWeeks: (count: number) => `svaka ${count} ${count < 5 ? 'tjedna' : 'tjedana'}`,
		/** `days` is what a rule of every week says: "svaki utorak", "vikendom" or "uto, čet". */
		everyWeeksOn: (count: number, days: string): string =>
			`svaka ${count} ${count < 5 ? 'tjedna' : 'tjedana'}: ${days}`,
		monthlyDay: (day: number) => `svaki mjesec ${day}.`,
		lastDay: 'zadnji dan u mjesecu',
		monthlyNth: (nth: number, weekday: string) => `svaki mjesec ${nth}. ${weekday}`,
		monthlyLast: (feminine: boolean, weekday: string) =>
			`svaki mjesec ${feminine ? 'zadnja' : 'zadnji'} ${weekday}`,
		everyMonths: (count: number) => `svaka ${count} ${count < 5 ? 'mjeseca' : 'mjeseci'}`,
		yearly: (day: number, month: number) => `svake godine ${day}. ${month}.`,
		everyYears: (count: number) => `svake ${count} ${count < 5 ? 'godine' : 'godina'}`,
		until: (date: string) => `do ${date}`,
		count: (count: number) => `${count} puta`,
		join: (parts: string[]) => parts.join(' · ')
	},
	/** The event's card: what it is, who knows, and what to do with it. */
	detail: {
		done: 'Gotovo',
		doneBy: (name: string, time: string) => `${name}: gotovo u ${time}`,
		doneByOn: (name: string, date: string) => `${name}: gotovo ${date}`,
		notDone: 'Ipak nije gotovo',
		tomorrow: 'Prebaci na sutra',
		edit: 'Uredi',
		delete: 'Obriši',
		deleteTitle: 'Obrisati?',
		deleteBody: (title: string) => `„${title}” nestaje za sve.`,
		editWhich: 'Promijeniti koje?',
		deleteWhich: 'Obrisati koje?',
		scopes: { only: 'Samo ova', following: 'Ova i sljedeće', all: 'Sve' },
		needsNetwork: 'Za izmjenu treba internet.',
		refused: 'Nije spremljeno. Pokušaj ponovno.',
		oneThing: 'Kod ponavljanja promijeni dan zasebno od ostalog.',
		leads: (name: string) => `vodi ${name}`,
		moved: 'premješteno',
		deadline: (date: string) => `rok ${date}`,
		travel: (minutes: number, leave: string) => `${minutes} min · kreni u ${leave}`,
		repeats: 'Ponavlja se',
		task: 'Obaveza',
		event: 'Događaj',
		unknownMember: '?',
		/** Several people: "Ema i Tata", "Ema, Mama i Tata". */
		people: (names: string[]) =>
			names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} i ${names.at(-1)}`
	},
	error: {
		notFound: 'Ova stranica ne postoji',
		other: 'Nešto nije u redu',
		home: 'Na početni ekran'
	},
	ring: {
		action: 'Zazvoni',
		label: (member: string) => `Zazvoni mobitel: ${member}`,
		title: 'Zazvoni mobitel',
		apple: {
			intro: 'HomeBase ti otvara Appleovu stranicu. Zvuk pokrećeš tamo:',
			steps: [
				'Prijavi se svojim Apple računom, ako te pita.',
				'Odaberi taj iPhone na popisu uređaja.',
				'Dodirni „Reproduciraj zvuk”.'
			],
			note: 'Zvoni i kad je mobitel utišan. Mora biti upaljen i na internetu, a vi u istom Dijeljenju s obitelji.',
			open: 'Otvori Appleovu stranicu'
		},
		google: {
			intro: 'HomeBase ti otvara Googleovu stranicu. Zvuk pokrećeš tamo:',
			steps: [
				'Prijavi se Google računom s tog mobitela. Za dijete na Family Linku dovoljan je tvoj.',
				'Odaberi taj mobitel na popisu uređaja.',
				'Dodirni „Reproduciraj zvuk”.'
			],
			note: 'Zvoni i kad je mobitel utišan. Mora biti upaljen i na internetu.',
			open: 'Otvori Googleovu stranicu'
		}
	},
	family: {
		title: 'Obitelj',
		members: 'Članovi',
		you: 'ti',
		addMember: 'Dodaj člana',
		addPhone: 'Dodaj mobitel',
		addPhoneHint: 'Dodaj mobitel partnera — traje minutu.',
		phones: 'Mobiteli',
		thisPhone: 'ovaj mobitel',
		thisComputer: 'ovo računalo',
		device: (member: string, device: string) => `${member} · ${device}`,
		lastSeen: (when: string) => `zadnje viđen ${when}`,
		remove: 'Ukloni',
		removeTitle: 'Ukloniti mobitel?',
		removeBody: (device: string) =>
			`${device} više neće imati pristup. Može se ponovno dodati kodom.`,
		thisDevice: { phone: 'Ovaj mobitel', computer: 'Ovo računalo' },
		language: 'Jezik',
		install: 'Instaliraj HomeBase',
		signOut: { phone: 'Odjavi ovaj mobitel', computer: 'Odjavi ovo računalo' },
		signOutTitle: { phone: 'Odjaviti ovaj mobitel?', computer: 'Odjaviti ovo računalo?' },
		signOutBody: 'Ponovno ga možeš dodati kodom s drugog mobitela.'
	},
	/** The daily reviews in Family, each person's own. */
	reviews: {
		title: 'Tvoji pregledi',
		morning: 'Jutarnji pregled',
		morningHint: 'u 7:30, što je danas',
		evening: 'Večernji pregled',
		eveningHint: 'u 20:00, što je sutra'
	},
	/** Shared lists. */
	lists: {
		title: 'Popisi',
		/** The list every family starts with (src/lib/lists.ts `firstListId`). */
		first: 'Kupovina',
		add: 'Dodaj',
		addTo: (name: string) => `Dodaj na popis ${name}`,
		placeholder: 'Dodaj… npr. mlijeko, kruh',
		empty: 'Popis je prazan.',
		allDone: 'Sve je gotovo.',
		done: (count: number) => `Gotovo · ${count}`,
		showAll: (count: number) => `Prikaži još ${count}`,
		clear: 'Obriši gotovo',
		clearTitle: 'Obrisati gotovo?',
		clearBody: (count: number, name: string) =>
			`S popisa ${name} za sve će se obrisati ${count} ${count % 10 === 1 && count % 100 !== 11 ? 'stvar' : 'stvari'}. I dalje će se nuditi dok pišeš.`,
		ticked: (text: string) => `Gotovo: ${text}`,
		back: (text: string) => `Opet na popisu: ${text}`,
		already: (texts: string) => `Već je na popisu: ${texts}`,
		added: (texts: string) => `Dodano: ${texts}`,
		/** What was on the list before, offered while typing; `needed` marks what's on it now. */
		offered: 'Prije na popisu',
		needed: 'na popisu',
		undo: 'Poništi',
		/** A ⋮: what can be done with a list or a thing on it. */
		options: (name: string) => `Mogućnosti: ${name}`,
		itemTitle: 'Uredi',
		itemText: 'Što',
		addedBy: (name: string) => `Dodano: ${name}`,
		doneBy: (name: string) => `Gotovo: ${name}`,
		delete: 'Obriši',
		deleted: 'Obrisano.',
		newList: 'Novi popis',
		editList: 'Uredi popis',
		name: 'Naziv',
		namePlaceholder: 'npr. Ljekarna',
		/** The papers (src/lib/lists.ts `papers`). */
		color: 'Boja',
		colors: {
			yellow: 'Žuta',
			pink: 'Ružičasta',
			blue: 'Plava',
			green: 'Zelena',
			orange: 'Narančasta',
			purple: 'Ljubičasta',
			teal: 'Tirkizna',
			white: 'Bijela'
		},
		/** How a list is ordered (src/lib/lists.ts `sortings`). */
		sorting: 'Redoslijed',
		sortings: {
			added: 'Kako je uneseno',
			abc: 'Abecedno',
			route: 'Kako križate u trgovini',
			custom: 'Vlastiti redoslijed'
		},
		sortingHints: {
			added: 'Zadnje dodano je na vrhu.',
			abc: '',
			route: 'Popis pamti taj red i s vremenom se složi po vašem putu kroz trgovinu.',
			custom: 'Drži stvar i povuci je na njezino mjesto. Nove su na vrhu.'
		},
		/** "Naučeno iz 3 kupovine", "iz 5 kupovina". */
		learned: (trips: number) =>
			trips === 0
				? 'Uči već od prve kupovine.'
				: `Naučeno iz ${trips} ${[1, 2, 3, 4].includes(trips % 10) && ![11, 12, 13, 14].includes(trips % 100) ? 'kupovine' : 'kupovina'}.`,
		orderItems: 'Promijeni redoslijed',
		orderLists: 'Redoslijed popisa',
		orderOf: (name: string) => `Redoslijed: ${name}`,
		nowCustom: 'Popis je sada u vašem redoslijedu.',
		deleteList: 'Obriši popis',
		deleteTitle: 'Obrisati popis?',
		deleteBody: (name: string) => `„${name}” i sve na njemu nestaje za sve.`,
		none: 'Nema nijednog popisa.',
		offline: 'Bez interneta — promjene čekaju.'
	},
	/** Putting things in order (OrderSheet.svelte). */
	order: {
		up: (name: string) => `Pomakni gore: ${name}`,
		down: (name: string) => `Pomakni dolje: ${name}`,
		moved: (name: string, place: number, count: number) => `${name}: ${place}. od ${count}`
	},
	diagnostics: {
		title: 'Dijagnostika',
		server: 'Server',
		state: 'GET /api/state',
		socket: 'WebSocket',
		hello: 'Pozdrav sa servera',
		pong: 'ping → pong',
		temporal: 'Temporal',
		native: 'nativni',
		polyfill: 'polyfill',
		zone: 'Zona i sat',
		build: 'Verzija',
		device: 'Ovaj uređaj',
		browser: 'Preglednik',
		unknown: 'nepoznat',
		platform: 'Platforma',
		displayMode: 'Način prikaza',
		installPrompt: 'beforeinstallprompt',
		fired: 'stigao',
		notFired: 'nije stigao',
		installed: 'appinstalled',
		permission: 'Dozvola za obavijesti',
		subscription: 'Pretplata na push',
		session: 'Sesija (server)',
		signedIn: 'prijavljen',
		signedInAs: (name: string) => `prijavljen · ${name}`,
		signedOut: 'nije prijavljen',
		channel: 'Kanal',
		yes: 'da',
		no: 'ne',
		waiting: 'čeka…',
		ok: 'radi',
		failed: 'ne radi',
		rerun: 'Provjeri ponovno',
		ms: (ms: number) => `${ms} ms`,
		/** The quick entry's time from + to Spremi, and writes waiting to be sent. */
		entryMedian: 'Brzi unos, medijan zadnjih 10',
		entryValue: (seconds: string, count: number) =>
			`${seconds} s · ${count} ${count === 1 ? 'unos' : 'unosa'}`,
		entryNone: 'još nema unosa',
		outbox: 'Čeka slanje',
		synced: 'Sinkronizirano do',
		/** How late reminders came to this device. */
		arrivals: 'Podsjetnici, kašnjenje',
		arrivalsNone: 'još nijedan nije stigao',
		arrivalsValue: (inTime: number, count: number, worst: string) =>
			`${inTime} od ${count} ispod 60 s · najviše ${worst} s`,
		/** How many reminders somebody answered with Gotovo. */
		confirmed: 'Potvrđeni podsjetnici, zadnjih 28 dana',
		confirmedNone: 'još nijedan nije bio na redu',
		confirmedValue: (done: number, all: number) =>
			`${done} od ${all} · ${Math.round((100 * done) / all)} %`,
		/** "Check the time" (docs/calendar.md): the calendar's date logic on this device's Temporal. */
		time: {
			title: 'Provjeri vrijeme',
			running: 'provjerava…',
			passed: 'prolazi',
			failed: 'ne prolazi',
			sweep: 'Lokalno ↔ UTC, 2026.–2036.',
			instants: (count: number) => `${count.toLocaleString('hr')} trenutaka`,
			step: (minutes: number) =>
				minutes === 15
					? 'svakih 15 min'
					: `svakih ${minutes} min, 15 min na dane prijelaza (sporiji uređaj)`,
			groups: {
				zone: 'Prijelazi i pretvorba',
				recurrence: 'Ponavljanje',
				holidays: 'Blagdani i Uskrs',
				grid: 'Mjesec i datumi',
				parser: 'Brzi unos'
			},
			count: (passed: number, total: number) => `${passed} / ${total}`,
			holidays: (year: number) => `Blagdani ${year}.`,
			holidayDates: (count: number, easter: string, corpusChristi: string) =>
				`${count} · Uskrs ${easter} · Tijelovo ${corpusChristi}`,
			date: (day: number, month: number) => `${day}. ${month}.`,
			total: 'Ukupno',
			got: 'dobiveno',
			expected: 'očekivano'
		}
	},
	calendar: {
		/**
		 * Public holidays (src/lib/calendar/holidays.ts): the law's name, and the month cell's short one (it
		 * writes 8.5 px in a column of ~55 px).
		 */
		holidays: {
			newYear: { name: 'Nova godina', short: 'Nova godina' },
			epiphany: { name: 'Bogojavljenje ili Sveta tri kralja', short: 'Tri kralja' },
			easter: { name: 'Uskrs', short: 'Uskrs' },
			easterMonday: { name: 'Uskrsni ponedjeljak', short: 'Uskrsni pon.' },
			corpusChristi: { name: 'Tijelovo', short: 'Tijelovo' },
			labour: { name: 'Praznik rada', short: 'Praznik rada' },
			statehood: { name: 'Dan državnosti', short: 'Dan državnosti' },
			antifascist: { name: 'Dan antifašističke borbe', short: 'Antifaš. borba' },
			victory: {
				name: 'Dan pobjede i domovinske zahvalnosti i Dan hrvatskih branitelja',
				short: 'Dan pobjede'
			},
			assumption: { name: 'Velika Gospa', short: 'Velika Gospa' },
			allSaints: { name: 'Svi sveti', short: 'Svi sveti' },
			remembrance: {
				name: 'Dan sjećanja na žrtve Domovinskog rata i Dan sjećanja na žrtvu Vukovara i Škabrnje',
				short: 'Dan sjećanja'
			},
			christmas: { name: 'Božić', short: 'Božić' },
			stStephen: { name: 'Sveti Stjepan', short: 'Sv. Stjepan' }
		},
		/** What the quick entry assumed (src/lib/calendar/parse.ts `Guess`), under its row. */
		guesses: {
			today: 'danas, cijeli dan',
			tomorrow: (time: string) => `${time} je danas već prošlo`,
			past: (time: string) => `${time} je danas već prošlo — ostaje danas`,
			pm: 'popodne — dodirni ako je ujutro',
			partOfDay: 'dodirni za točan sat',
			nextWeek: (weekday: string) => `${weekday} idućeg tjedna, ne danas`,
			weekStart: 'ponedjeljak idućeg tjedna',
			weekend: 'subota',
			nextMonth: 'idući mjesec',
			nextYear: 'sljedeće godine',
			earliest: 'danas — raniji rok je sigurniji',
			midnight: (weekdayGenitive: string) => `ponoć nakon ${weekdayGenitive}`,
			deadlineTime: 'obaveza nema sat — piše u naslovu',
			invalidDate: 'taj datum ne postoji — piše u naslovu',
			conflict: 'drugi dan ili sat nisam uzeo — piše u naslovu'
		},
		/** A time the night's clock change moves or repeats (`dstNote` in src/lib/time). */
		dst: {
			gap: (time: string) => `Te noći sat ide naprijed: bit će ${time}.`,
			fold: (time: string) => `Te noći je ${time} dvaput; vrijedi prvi put.`
		}
	},
	time: {
		relative: {
			now: 'sad',
			future: (span: string) => `za ${span}`,
			past: (span: string) => `prije ${span}`,
			hours: (count: number) => `${count} h`,
			minutes: (count: number) => `${count} min`
		},
		/** When a device was last seen: a day, not a time. */
		day: {
			today: 'danas',
			yesterday: 'jučer',
			daysAgo: (count: number) => `prije ${count} dana`,
			date: (day: number, month: number) => `${day}. ${month}.`
		}
	}
};

/** The shape every language's messages have. */
export type Messages = typeof hr;
