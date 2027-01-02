// What a factory starts with, and what "Back to shipped" goes back to: the one place these values stand.

import type { Settings } from "./contract.ts";

/** A factory that saved no list of its own has these, too (`tables.ts`). */
const HELD_LABELS: string[] = ["status:blocked"];

/**
 * The shipped settings. What only a person can know has none: the machine and folder, the repositories, the private
 * words.
 */
export const SHIPPED = {
	model: null,
	tries: 2,
	merge: "ask",
	label: "factory",
	heldLabels: HELD_LABELS,
	epicsWait: true,
	keepDays: 3,
	chatsHandOver: true,
} as const satisfies Omit<Settings, "location" | "privateWords">;
