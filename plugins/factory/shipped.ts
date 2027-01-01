// What a factory starts with, and what "Back to shipped" goes back to: the one place these values stand.

import type { Settings } from "./contract.ts";

/** The labels a factory holds an issue back for until the default is changed. */
export const DEFAULT_HELD_LABELS: string[] = ["status:blocked"];

/**
 * The shipped settings. What only a person can know has none: the machine and folder, the repositories, the private
 * words.
 */
export const SHIPPED = {
	model: null,
	tries: 2,
	merge: "ask",
	label: "factory",
	heldLabels: DEFAULT_HELD_LABELS,
	keepDays: 3,
	chatsHandOver: true,
} as const satisfies Omit<Settings, "location" | "privateWords">;
