// The GitHub Apps whose issues a factory takes as if somebody with write access had written them, such as a bot of one's
// own that files them. GitHub ties no app to a repository, so nothing it says tells them from a stranger's.

import { arr, method, obj, str } from "@earendil-works/pi-roam/v1";

/** The name in an app's address on GitHub, as it stands before `[bot]`. */
const APP_NAME = "^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$";
const NAME_MAX = 100;
const APPS_MAX = 20;

export const IssueApps = arr(str({ min: 1, max: NAME_MAX, pattern: APP_NAME }), { max: APPS_MAX });

/** The state a factory has for them. */
export const issueAppState = {
	/** By name; empty: every app is a stranger. */
	issueApps: IssueApps,
};

/** The methods a factory has for them. */
export const issueAppMethods = {
	/** Replaces the list. */
	setIssueApps: method(obj({ apps: IssueApps })),
};

/** The names in `text`, one on each line, also as GitHub shows them: `@name`, `name[bot]`. */
export function appsIn(text: string): readonly string[] {
	const names = text.split("\n").map((line) =>
		line
			.trim()
			.replace(/^@/, "")
			.replace(/\[bot\]$/i, "")
			.toLowerCase(),
	);
	return [...new Set(names)].filter((name) => name !== "");
}

/** Whether `setIssueApps` takes them. */
export function areApps(names: readonly string[]): boolean {
	const isName = new RegExp(APP_NAME);
	return names.length <= APPS_MAX && names.every((name) => name.length <= NAME_MAX && isName.test(name));
}
