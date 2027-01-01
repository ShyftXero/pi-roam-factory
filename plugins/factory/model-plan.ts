// Which model a session gets: the one chosen, or the first of its fallbacks that can be used. A model that gave no answer
// rests for a while, so that the next sessions don't wait for it too. That is kept in memory alone: after a restart each
// is simply asked again.

import { type Ctx, type EpochMs, epochNow, epochPlus, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type Found, modelOf } from "./no-session.ts";
import { StepStore } from "./step-store.server.ts";
import type { FactoryLine } from "./tables.ts";
import { modelReplaced } from "./texts.ts";

/** How long a model that gave no answer is passed over, where there is another. */
const REST_MS = 30 * 60_000;

const resting = new Map<string, EpochMs>();

/** The models to try, in this order. */
export type Plan = Pick<FactoryLine, "workspace"> & {
	/** `null`: Pi's default for new sessions. */
	readonly model: ModelChoice | null;
	readonly fallbacks: readonly ModelChoice[];
};

/** What a plan comes to. `resting`: every model that is offered gave no answer lately; this is the first of them. */
export type Picked = Found | { readonly kind: "resting"; readonly model: ModelChoice };

/** The first model of `plan` that can be used, or why the first of all can't. Without fallbacks none is passed over. */
export async function pick({ workspace, model, fallbacks }: Plan, ctx: Ctx<PiRoamPrincipal>): Promise<Picked> {
	const first = await modelOf({ workspace, model }, ctx);
	if (fallbacks.length === 0) return first;
	let tired: ModelChoice | undefined;
	for (const [place, each] of [model, ...fallbacks].entries()) {
		const found = place === 0 ? first : await modelOf({ workspace, model: each }, ctx);
		if (found.kind !== "ready") continue;
		if (!rests(found.model)) return found;
		tired ??= found.model;
	}
	return tired === undefined ? first : { kind: "resting", model: tired };
}

/** The model a plan came to, also one that rests; `undefined`: none is offered. */
export function modelOfPicked(found: Picked): ModelChoice | undefined {
	return found.kind === "ready" || found.kind === "resting" ? found.model : undefined;
}

/** The models a factory's agents go on with when theirs can't be used. */
export async function fallbacksOf(
	{ factory }: Pick<FactoryLine, "factory">,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<readonly ModelChoice[]> {
	const { fallbacks } = await ctx.get(StepStore, {});
	return (await fallbacks.of.page({ factory }, 1, ctx)).items[0]?.models ?? [];
}

/** The model to go on with after `failed` gave no answer; `undefined`: there is no other now. */
export async function next(
	plan: Plan,
	failed: ModelChoice | null,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<ModelChoice | undefined> {
	if (failed !== null) rest(failed);
	if (plan.fallbacks.length === 0) return undefined;
	const found = await pick(plan, ctx);
	return found.kind === "ready" ? found.model : undefined;
}

/** What is wrong with a factory's models, for a person; `undefined`: nothing. */
export async function modelWarning(factory: FactoryLine, ctx: Ctx<PiRoamPrincipal>): Promise<string | undefined> {
	const first = await modelOf(factory, ctx);
	if (first.kind === "ready") return undefined;
	const found = await pick({ ...factory, fallbacks: await fallbacksOf(factory, ctx) }, ctx);
	const model = modelOfPicked(found);
	return model === undefined ? first.why : modelReplaced(model.model);
}

/** `model` gave no answer: it is passed over for a while. */
function rest(model: ModelChoice): void {
	resting.set(nameOf(model), epochPlus(epochNow(), REST_MS));
}

/** A person chose `model` anew: it is asked at once. */
export function wake(model: ModelChoice): void {
	resting.delete(nameOf(model));
}

function rests(model: ModelChoice): boolean {
	return (resting.get(nameOf(model)) ?? 0) > epochNow();
}

function nameOf({ provider, model }: ModelChoice): string {
	return `${provider} ${model}`;
}
