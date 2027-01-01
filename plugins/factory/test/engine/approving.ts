// acme/shop where a repository demands an approval and the factory has accounts for it.
import type { TestContext } from "node:test";
import type { Account } from "../../accounts.ts";
import type { Program, Ran } from "../../engine/run.ts";
import type { TickInput } from "../../engine/shapes.ts";
import { dismissed } from "./played-approval.ts";
import { by, OWNER, type PlayedPull } from "./played-github.ts";
import { PASS, Shop } from "./shop.ts";
import { ALL, app, type Calls, knows } from "./signed-in.ts";

export const PERSON: Account = { kind: "user", name: OWNER, id: 5 };
export const SPARE = app("shop-spare", "44");
export const DEMANDED = { mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" };
export const BY_BUILDER = { ...by("shop-dev[bot]"), ...DEMANDED };

export type Approving = { shop: Shop; calls: Calls; pull: PlayedPull };
type Chosen = { values?: Partial<PlayedPull>; merge?: TickInput["settings"]["merge"] };

export function shopOf(t: TestContext, approve: readonly Account[], chosen: Chosen = {}): Approving {
	const { values = BY_BUILDER, merge = "by-itself" } = chosen;
	const shop = new Shop(t);
	shop.settings = { ...shop.settings, merge, accounts: { ...ALL, approve: [...approve] } };
	const calls = knows(shop, ...ALL.dev, ...ALL.review, ...ALL.general, PERSON, SPARE);
	return { shop, calls, pull: shop.addPull(values) };
}

export async function passes(shop: Shop) {
	await shop.tick("review");
	return shop.finish("review", 12, PASS);
}

/** Every approval that was given, whatever became of it: by whom, for which commit, and its state now. */
export function approvalsOf({ pulls }: Shop) {
	return pulls
		.get(12)!
		.own.nodes.filter(({ body }) => body.includes("VERDICT: ship"))
		.map(({ author, commit, state }) => [author?.login, commit?.oid, state]);
}

type Act = (program: Program) => Ran | undefined;

/** Something happens right before the next call that holds `part`, or a later one; what it returns is the answer to that call. */
export function meanwhile(shop: Shop, part: string, act: Act, after = 0): void {
	const { start } = shop;
	let left = after;
	let isOver = false;
	Object.assign(shop, {
		start: (program: Program) => {
			const isIt = `${program.args.join(" ")} ${program.stdin ?? ""}`.includes(part);
			if (isOver || !isIt || left-- > 0) return start(program);
			const said = act(program);
			isOver = said === undefined;
			return said === undefined ? start(program) : Promise.resolve(said);
		},
	});
}

/** A person dismisses the approval that stands. */
export function dismiss(shop: Shop): void {
	const pull = shop.pulls.get(12)!;
	const at = pull.own.nodes.findLastIndex(({ state }) => state === "APPROVED");
	dismissed([pull], { review: `review-12-${at}`, message: "Not like this." });
}

/** Somebody gives it another branch to go to. */
export function retarget(shop: Shop, base: string, how: "BaseRef" | "AutomaticBase" = "BaseRef"): void {
	const pull = shop.pulls.get(12)!;
	pull.baseRefName = base;
	const createdAt = new Date(Date.parse(shop.clockSays) + 60_000).toISOString();
	const __typename = how === "BaseRef" ? "BaseRefChangedEvent" : "AutomaticBaseChangeSucceededEvent";
	pull.events.push({ __typename, createdAt });
}
