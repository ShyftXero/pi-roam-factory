// A chat reads the settings of a factory and changes them, in the name of the person who wrote there last: it does what
// their own page would do, so what they may not change is refused here, too. What lets the factory do more, or believe
// somebody else, isn't among it: that is asked for with a card (`more.ts`).

import {
	type Ctx,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { asPerson } from "../shared/as-person.ts";
import { lineOf, ROLES } from "./accounts.ts";
import type { ChangedByChat } from "./chat-changes.ts";
import { type FactoryId, FactoryKind } from "./contract.ts";
import { notAsked } from "./refused.ts";

export type Whose = { readonly factory: FactoryId; readonly workspace: WorkspaceId; readonly person: PersonId };
type Host = ServerRuntime["host"];
type Own = Ctx<PiRoamPrincipal>;
type Held = Reference<typeof FactoryKind.contract>;

/** Runs `act` with the factory as the person holds it, once they hold it with all its settings. */
function held<T>(
	host: Host,
	{ factory, workspace, person }: Whose,
	act: (held: Held, own: Own) => Promise<T>,
	ctx: Own,
) {
	return asPerson(
		host,
		person,
		async (own) => {
			const its = await own.get(FactoryKind.contract, { workspace, thing: factory });
			await until(its.state, () => true, own);
			if (its.changeSettings === undefined) throw notAsked("This person may not change its settings.");
			return act(its, own);
		},
		ctx,
	);
}

/** All that is set, as JSON. */
export function settingsText(host: Host, whose: Whose, ctx: Own): Promise<string> {
	return held(host, whose, (its, own) => textOf(whose.factory, its, own), ctx);
}

async function textOf(factory: FactoryId, its: Held, own: Own): Promise<string> {
	const now = <T>(value: Parameters<typeof until<T>>[0] | undefined): Promise<T> => {
		if (value === undefined) throw notAsked("This person may not see its settings.");
		return until(value, () => true, own);
	};
	const accounts = await now(its.accounts);
	const said = {
		factory,
		settings: await now(its.settings),
		steps: await now(its.steps),
		fallbacks: await now(its.fallbacks),
		accounts: Object.fromEntries(ROLES.map((role) => [role, accounts[role].map(lineOf)])),
		issue_apps: await now(its.issueApps),
		limits: await now(its.limits),
		pause: await now(its.pause),
		loops: (await now(its.loops)).map(({ loop, on, shipped, instruction }) => ({ loop, on, shipped, instruction })),
		skill_sets: await now(its.skillSets),
		repositories: (await now(its.repositories)).map(({ repository, warnings }) => ({
			repository,
			warnings: warnings.map(({ text }) => text),
		})),
	};
	return JSON.stringify(said);
}

/** Does all that `change` names, one after the other, and answers what was done. Where one is refused, those before it stay. */
export async function changeSettings(host: Host, whose: Whose, change: ChangedByChat, ctx: Own): Promise<string> {
	const done: string[] = [];
	try {
		await held(
			host,
			whose,
			async (its, own) => {
				for (const [what, act] of actsOf(change)) {
					await act(its, own);
					done.push(what);
				}
			},
			ctx,
		);
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		if (done.length === 0) throw error;
		const why = error instanceof Error ? error.message : String(error);
		throw notAsked(`Changed: ${done.join(", ")}. Then it stopped: ${why}`);
	}
	if (done.length === 0) throw notAsked("Nothing to change was named.");
	return `Changed: ${done.join(", ")}. Tell the person what you changed.`;
}

/** What only who may change the settings holds. */
function may<T>(member: T | undefined): T {
	if (member === undefined) throw notAsked("This person may not change its settings.");
	return member;
}

type Act = readonly [string, (its: Held, own: Own) => Promise<unknown>];

function actsOf(change: ChangedByChat): readonly Act[] {
	return [...plainActs(change), ...listActs(change)];
}

function plainActs(change: ChangedByChat): readonly Act[] {
	const {
		model,
		fallbacks,
		steps,
		instructions,
		tries,
		label,
		held_labels: heldLabels,
		epics_wait: epicsWait,
		keep_days: keepDays,
		add_private_words: words,
	} = change;
	const acts: Act[] = [];
	// The list first: a model that isn't offered finds its fallbacks there.
	if (fallbacks) acts.push(["fallbacks", (its, own) => may(its.setFallbacks)({ models: fallbacks }, own)]);
	const plain = { model, tries, label, heldLabels, epicsWait, keepDays, chatsHandOver: change.chats_hand_over };
	const set = Object.fromEntries(Object.entries(plain).filter(([, value]) => value !== undefined));
	if (Object.keys(set).length > 0)
		acts.push([Object.keys(set).join(", "), (its, own) => may(its.changeSettings)(set, own)]);
	const { limits } = change;
	if (limits) acts.push(["limits", (its, own) => may(its.setLimits)(limits, own)]);
	if (words) acts.push(["private words", (its, own) => addWords(its, words, own)]);
	for (const step of steps ?? []) acts.push([`step ${step.step}`, (its, own) => may(its.changeStep)(step, own)]);
	for (const { loop, text } of instructions ?? [])
		acts.push([`instruction of ${loop}`, (its, own) => may(its.changeLoop)({ loop, instruction: text }, own)]);
	return acts;
}

async function addWords(its: Held, words: readonly string[], own: Own): Promise<unknown> {
	const { privateWords } = await until(may(its.settings), () => true, own);
	return may(its.changeSettings)({ privateWords: [...new Set([...privateWords, ...words])] }, own);
}

function listActs(change: ChangedByChat): readonly Act[] {
	const each = (names: readonly string[] | undefined, what: string, act: (its: Held) => Held["addSkillSet"]): Act[] =>
		(names ?? []).map((repository) => [`${what} ${repository}`, (its, own) => may(act(its))({ repository }, own)]);
	return [
		...each(change.remove_skill_sets, "without the skills of", (its) => its.removeSkillSet),
		...each(change.add_skill_sets, "skills of", (its) => its.addSkillSet),
		...each(change.newest_skills, "newest skills of", (its) => its.takeNewestSkills),
		...each(change.remove_repositories, "off the list:", (its) => its.removeRepository),
		...(change.check_repositories ? [["checks", checkEach] as const] : []),
	];
}

async function checkEach(its: Held, own: Own): Promise<void> {
	for (const { repository } of await until(may(its.repositories), () => true, own))
		await may(its.checkRepository)({ repository }, own);
}
