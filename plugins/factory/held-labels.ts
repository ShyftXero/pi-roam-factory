// What holds an issue back before anybody begins it, where a person wants it so: a label it carries, and sub-issues of it
// that are open.

import { arr, bool, opt, str } from "@earendil-works/pi-roam/v1";

/** As long as a label on GitHub gets. */
const LABEL_MAX = 50;
const LABELS_MAX = 50;

const HeldLabels = arr(str({ min: 1, max: LABEL_MAX }), { max: LABELS_MAX });

/** The settings a factory has for it. */
export const HOLDS = {
	/** While an issue carries one of them, in capitals or not, no agent begins it; empty: no label holds any. */
	heldLabels: HeldLabels,
	/** Whether an issue with open sub-issues waits until they are closed. */
	epicsWait: bool(),
};

/** A change of them: what is left out stays. */
export const HOLDS_CHANGE = { heldLabels: opt(HeldLabels), epicsWait: opt(bool()) };

/** The labels in `text`, one on each line; GitHub knows no two that differ in capitals alone. */
export function labelsIn(text: string): readonly string[] {
	const labels = new Map<string, string>();
	for (const label of text.split("\n").map((line) => line.trim()))
		if (label !== "" && !labels.has(label.toLowerCase())) labels.set(label.toLowerCase(), label);
	return [...labels.values()];
}

/** Whether the settings take them. */
export function areLabels(labels: readonly string[]): boolean {
	return labels.length <= LABELS_MAX && labels.every((label) => label.length <= LABEL_MAX);
}
