// The approval a repository demands by somebody other than the author. It is a part of the merge: given right before the
// factory merges exactly this commit, and taken back where it may not stand any longer (`standing.ts`).

import type { Account } from "../accounts.ts";
import { askGraphql, sendRest } from "./gh.ts";
import { merge, readPullNow } from "./github.ts";
import { type Marking, troubleOf } from "./own-check.ts";
import { approversOf, isOf } from "./own-logins.ts";
import { DISMISS, TO_APPROVE } from "./questions.ts";
import type { RunProgram } from "./run.ts";
import { isPass, type TickInput, type Warn } from "./shapes.ts";
import { as } from "./sign-in-as.ts";
import { FOUND_SOMETHING, sinceItsReview, stampOf, whyTakenBack } from "./standing.ts";
import type { Given, Pull, Repository, Standing } from "./things.ts";
import { Trouble } from "./trouble.ts";

/** `later`: another look may bring it on. `refused`: nothing here does. */
export type LetIn =
	| { readonly kind: "done" }
	| { readonly kind: "later"; readonly why: string }
	| { readonly kind: "refused"; readonly trouble: Trouble };

const WHY: Readonly<Record<Exclude<Standing, "may be given">, string>> = {
	given: "it is approved, but GitHub demands one more approval.",
	"nobody may": "nobody under Approving may approve it.",
	unread: "the newest review of this commit isn't a pass of its reviewer's.",
	retargeted: "the branch it goes to changed after its review.",
	refused: "somebody asked for changes.",
	dismissed: "its approval was dismissed.",
};

/** GitHub says with a 403 why it makes no token. Without a word of it, it may have been asked too much. */
const MAY_BE_A_PAUSE = /no sign-in as .*returned error: 403(?!: \S)/;

type Work = Pick<Marking, "run" | "repository">;
type Merge = { readonly pull: Pull; readonly head: string; readonly wait: () => Promise<void> };

/** Merges exactly `head`, and approves it right before, where that is demanded. */
export async function letIn(work: Work, { pull, head, wait }: Merge): Promise<LetIn> {
	const { run, repository } = work;
	if (pull.needsApproval) {
		const approved = await approve(work, { ...pull, head }, wait);
		if (approved.kind !== "done") return approved;
	} else if (await isTurnedNow(run, repository, pull))
		return { kind: "later", why: "It isn't merged yet: it was given another branch to go to a moment ago." };
	const trouble = await troubleOf(merge(as(run, repository, "general"), repository, pull, head));
	if (trouble === null) return { kind: "done" };
	// What else holds it, such as a check that is missing, GitHub shows only now that it is approved.
	if (pull.needsApproval && !trouble.retry)
		return { kind: "later", why: `It is approved, but GitHub doesn't merge it yet: ${trouble.message}` };
	return { kind: "refused", trouble };
}

/** GitHub refuses a merge of another commit by itself, but not one into another branch. */
async function isTurnedNow(run: RunProgram, { name }: Repository, { number, base }: Pull): Promise<boolean> {
	const now = await readPullNow(run, name, number);
	return now.ending === null && now.base !== base;
}

/** By the first account that may and that GitHub doesn't refuse. Where GitHub asks for a pause, nobody else steps in. */
async function approve(work: Work, pull: Pull, wait: Merge["wait"]): Promise<LetIn> {
	const { run, repository } = work;
	let refusal = new Trouble("nobody under Approving may approve it.");
	for (const account of approversOf(repository, pull.author)) {
		const its = alone(run, repository, account);
		const said = await approveAs(its, repository, pull);
		if (said.kind === "done") return said.isGiven ? stillStands(work, its, pull, wait) : { kind: "done" };
		if (said.kind === "later") return notYet(said.why);
		refusal = said.trouble;
	}
	return { kind: "refused", trouble: new Trouble(`It isn't approved: ${refusal.message}`) };
}

function notYet(why: string): LetIn {
	return { kind: "later", why: `It isn't approved yet: ${why}` };
}

/** `isGiven`: by this account, just now. */
type Said = Exclude<LetIn, { kind: "done" }> | { readonly kind: "done"; readonly isGiven: boolean };

async function approveAs(its: RunProgram, repository: Repository, pull: Pull): Promise<Said> {
	const { number, head } = pull;
	try {
		// Its token is made for this question, so nothing slow stands between the answer and the approval.
		const now = await readNow(its, repository, pull);
		const why = whyNot(now);
		if (why !== null) return { kind: "later", why };
		// Somebody else gave it meanwhile, or nobody has to any more.
		if (!now.needsApproval) return { kind: "done", isGiven: false };
		await sendRest(its, "POST", `repos/${repository.name}/pulls/${number}/reviews`, {
			commit_id: head,
			event: "APPROVE",
			body: `The factory's review of ${head.slice(0, 7)} passed.\n\n${stampOf(head)}`,
		});
		return { kind: "done", isGiven: true };
	} catch (error) {
		if (!(error instanceof Trouble)) throw error;
		const isPause = error.retry || MAY_BE_A_PAUSE.test(error.message);
		return isPause ? { kind: "later", why: error.message } : { kind: "refused", trouble: error };
	}
}

function alone(run: RunProgram, { name, accounts }: Repository, account: Account): RunProgram {
	return accounts === undefined ? run : as(run, { name, accounts: { ...accounts, approve: [account] } }, "approve");
}

type Now = Pick<Pull, "needsApproval" | "approval"> & { readonly isAsItWas: boolean };

async function readNow(run: RunProgram, repository: Repository, pull: Pull): Promise<Now> {
	const node = (await askGraphql(run, TO_APPROVE, { pull: pull.approval?.id ?? "" })).at("node");
	const isOpen = node.at("state").text === "OPEN" && !node.at("isDraft").flag;
	const isSame = node.at("headRefOid").text === pull.head && node.at("baseRefName").text === pull.base;
	return {
		isAsItWas: isOpen && isSame,
		needsApproval: node.at("reviewDecision").maybe?.text === "REVIEW_REQUIRED",
		...sinceItsReview(node, repository, pull.author),
	};
}

/** `null`: nothing stands against it. */
function whyNot({ isAsItWas, approval }: Now): string | null {
	if (!isAsItWas) return "it changed a moment ago.";
	return approval === undefined || approval.standing === "may be given" ? null : WHY[approval.standing];
}

/** What was pushed in between would have an approval that nobody gave it. */
async function stillStands(
	{ run, repository }: Work,
	its: RunProgram,
	pull: Pull,
	wait: Merge["wait"],
): Promise<LetIn> {
	await wait();
	try {
		const { isAsItWas, approval } = await readNow(its, repository, pull);
		const wrong = (approval?.given ?? []).filter((each) => each.wrong !== null);
		for (const { id, by, wrong: why } of wrong) await takeBack({ run, repository }, { id, by }, why ?? "");
		if (isAsItWas && wrong.length === 0) return { kind: "done" };
		return notYet("it changed while it was approved.");
	} catch (error) {
		if (!(error instanceof Trouble)) throw error;
		return notYet(error.message);
	}
}

/** By who gave it, or else by who merges: a protected branch may let only some dismiss. `null`: it is done. */
async function takeBack(
	{ run, repository }: Work,
	{ id, by }: Pick<Given, "id" | "by">,
	why: string,
): Promise<Trouble | null> {
	const { approve: some = [], general = [] } = repository.accounts ?? {};
	let trouble: Trouble | null = null;
	for (const account of [...some.filter((each) => isOf(each, by)), ...general]) {
		trouble = await troubleOf(
			askGraphql(alone(run, repository, account), DISMISS, { review: id, message: whyTakenBack(why) }),
		);
		if (trouble === null) return null;
	}
	return trouble;
}

/**
 * Of what the look showed, and where a review just found something to change. The factory merges nothing of that anyway, but
 * a person could, or GitHub by itself. Returns the numbers of those that lost one: what the look showed holds no more.
 */
export async function takeBackWhatIsWrong(marking: Marking, { loop }: TickInput): Promise<ReadonlySet<number>> {
	const lost = new Set<number>();
	if (loop === "code") return lost;
	const { pulls, decision } = marking;
	const failed = new Set(decision.reviews.filter(({ verdict }) => !isPass(verdict)).map(({ pull }) => pull.number));
	const all = pulls.flatMap((pull) =>
		(pull.approval?.given ?? []).map((given) => ({
			pull,
			given,
			why: given.wrong ?? (failed.has(pull.number) ? FOUND_SOMETHING : null),
		})),
	);
	for (const { pull, given, why } of all) {
		if (why === null) continue;
		const trouble = await takeBack(marking, given, why);
		if (trouble === null) lost.add(pull.number);
		else decision.warnings.push(notTakenBack(pull, given.by, why, trouble));
	}
	return lost;
}

function notTakenBack({ number, url }: Pull, by: string, why: string, { message }: Trouble): Warn {
	const text = `#${number}: its approval by ${by} isn't taken back, though ${why}: ${message} Dismiss it on GitHub.`;
	return { text, url };
}
