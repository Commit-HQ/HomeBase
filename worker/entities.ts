// Every synced entity in one registry: the calendar's (worker/calendar.ts) and the lists'
// (worker/lists.ts). Sync, the channel and `PUT`/`DELETE /api/{entity}/{id}` go through it. A new one is an entry
// here, a migration step, and a name in the app's `entityNames` (src/lib/store/model.ts).

import type { EntityName } from '#lib/api.ts';
import { calendarEntities, type Entity } from './calendar.ts';
import { items, lists } from './lists.ts';

export const entities = { ...calendarEntities, lists, items };

export const isEntityName = (value: string): value is EntityName => Object.hasOwn(entities, value);

/** Untyped access by name, for the routes that take the entity from the path. */
export const entity = (name: EntityName) => entities[name] as unknown as Entity<unknown>;

/** What reminders are computed from: only a change of these moves the alarm. */
export const reminding: ReadonlySet<EntityName> = new Set<EntityName>([
	'events',
	'overrides',
	'confirmations'
]);

/**
 * What an app that doesn't say (`GET /api/sync?know=`) knows about: the entities of 0.4.0. One it has never heard
 * of would stop it from syncing at all.
 */
export const firstKnown: readonly EntityName[] = [
	'members',
	'events',
	'overrides',
	'confirmations'
];
