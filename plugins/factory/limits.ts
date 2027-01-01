// How much a factory does at once, where a person wants it to be less than its machine carries (`room.ts`): how many
// agents work, and how many issues and tickets are begun before new ones are. 0: no limit of theirs.

import { int, method, obj, opt, type Static } from "@earendil-works/pi-roam/v1";

const AgentsMost = int({ min: 0, max: 100 });
const WorkMost = int({ min: 0, max: 1000 });

export const Limits = obj({
	/** The most agents at work. One that waits for a person's answer doesn't count. */
	agents: AgentsMost,
	/** The most issues and tickets that are begun and neither merged nor closed. */
	work: WorkMost,
});
export type Limits = Static<typeof Limits>;

export const NO_LIMITS: Limits = { agents: 0, work: 0 };

/** A change of them: what is left out stays. */
export const LIMITS_CHANGE = { agents: opt(AgentsMost), work: opt(WorkMost) };

export const limitState = { limits: Limits };
export const limitMethods = { setLimits: method(obj(LIMITS_CHANGE)) };
