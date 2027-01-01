// A chat asks that a factory writes on GitHub as other accounts, or takes the issues of an app as the person's own. What
// either would do stands on a card: whom the factory believes is a person's to say, whoever asks for it.

import type { Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type Account, lineOf, type Role } from "./accounts.ts";
import { loginOf } from "./engine/own-logins.ts";
import { checkNameOf } from "./engine/review.ts";
import type { Item } from "./engine/shapes.ts";
import type { At, Shown } from "./more.ts";
import { STAYS } from "./question-keys.ts";
import { notAsked } from "./refused.ts";
import type { FactoryLine } from "./tables.ts";

const DOES: Readonly<Record<Exclude<Role, "approve">, string>> = {
	dev: "commit, open pull requests and answer comments",
	review: "post its reviews",
	general: "merge, close, label and tidy up",
};

/** Whether only the check of the reviewer may be missing for it to go in. */
function waitsForTheCheck({ kind, state, note }: Item): boolean {
	return kind === "pull" && state === "ready" && note.includes("a rule of the repository holds it back");
}

/** The card for the accounts of a role. */
export async function itsAccounts(
	{ parts, line, where, items }: At,
	{ role, accounts }: { readonly role: Role; readonly accounts: readonly Account[] },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Shown> {
	const now = (await parts.tx((tx) => parts.rows.accountsOf(tx, line.factory), ctx))?.[role] ?? [];
	const gone = now.map(loginOf).filter((name) => !accounts.some((each) => loginOf(each) === name));
	if (now.map(lineOf).join("\n") === accounts.map(lineOf).join("\n")) throw notAsked("It does so already.");
	const names = accounts.map(loginOf);
	const { title, text } = role === "approve" ? asApprovers(where, names, gone) : asWriters(where, role, names);
	const reviewer = role === "review" ? accounts.find(({ kind }) => kind === "app") : undefined;
	const check = reviewer === undefined ? { text: "", news: "" } : itsCheck(reviewer, line, items);
	return {
		title,
		repository: names[0] ?? "GitHub",
		all: `${role} ${accounts.map(lineOf).join(", ")}`,
		text: [...text, check.text].filter(Boolean).join("\n\n"),
		news: check.news,
	};
}

type Words = { readonly title: string; readonly text: readonly string[] };
const NEXT = "The next one steps in where GitHub refuses the one before.";

function asWriters(where: string, role: Exclude<Role, "approve">, names: readonly string[]): Words {
	const as = names.length === 0 ? "the sign-in of its machine again" : names.join(", then ");
	const text = [
		`Shall ${where} ${DOES[role]} as ${as} from now on?${STAYS}`,
		names.length > 1 ? NEXT : "",
		names.length > 0 ? "What these accounts write on pull requests then counts as the factory's own word." : "",
	];
	return { title: `Work on GitHub as ${names[0] ?? "the machine's sign-in"}?`, text };
}

function asApprovers(where: string, names: readonly string[], gone: readonly string[]): Words {
	const left =
		gone.length === 0
			? ""
			: `What ${gone.join(" and ")} approved stays, and the factory no longer takes it back. Dismiss it on GitHub where it isn't to count.`;
	if (names.length === 0)
		return { title: "Approve nothing?", text: [`Shall ${where} approve nothing any more?${STAYS}`, left] };
	const text = [
		`Shall ${where} approve what passed its review as ${names.join(", then ")} from now on?${STAYS}`,
		`Nobody approves a pull request they opened: then the next one does.${names.length > 1 ? ` ${NEXT}` : ""}`,
		"Where a repository waits for an approval alone, a passed review lets the change in.",
		left,
	];
	return { title: `Approve as ${names[0]}?`, text };
}

/** What the reviewer's own check lets in. */
function itsCheck(reviewer: Account, { merge }: FactoryLine, items: readonly Item[]) {
	const text = `Each of its reviews also sets the check ${checkNameOf(reviewer)} on the commit. Where the repository waits for that check alone, a passed review lets the change in.`;
	const waiting = items.filter(waitsForTheCheck).length;
	const how = merge === "by-itself" ? ", by themselves" : "";
	const held = `\n\nUp to ${waiting} that passed a review before are held back by a rule now. It reviews them once more, and those that pass may go in${how}.`;
	return { text, news: waiting === 0 ? "" : held };
}

/** The card for the apps whose issues count. */
export async function itsIssueApps(
	{ parts, line, where }: At,
	apps: readonly string[],
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Shown> {
	const now = await parts.tx((tx) => parts.rows.issueAppsOf(tx, line.factory), ctx);
	if (now.join() === apps.join()) throw notAsked("It is so already.");
	const text =
		apps.length === 0
			? `Shall ${where} ask you again about every issue that an app wrote?${STAYS}`
			: `Shall ${where} build issues that ${apps.join(", ")} wrote without asking you first?${STAYS}\n\nThat holds for the open ones with its label, too: they begin at once.`;
	return { title: "Whose issues count?", repository: apps[0] ?? "GitHub", all: apps.join(" "), text };
}
