// What a chat may change of a factory's settings at once (`chat-settings.ts` does it). Data only: the worker has it, too.

import { arr, bool, lit, nul, obj, opt, type Static, union } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { Instruction, KeepDays, Label, LoopId, PrivateWords, RepositoryName, Tries } from "./contract.ts";
import { HOLDS_CHANGE } from "./held-labels.ts";
import { LIMITS_CHANGE } from "./limits.ts";
import { StepChange } from "./steps.ts";

/** What a chat may change at once. Each left out stays. */
export const CHANGED_BY_CHAT = {
	model: opt(union([ModelChoice, nul()])),
	fallbacks: opt(arr(ModelChoice, { max: 50 })),
	steps: opt(arr(StepChange, { max: 10 })),
	instructions: opt(arr(obj({ loop: LoopId, text: union([Instruction, nul()]) }), { max: 10 })),
	tries: opt(Tries),
	limits: opt(obj(LIMITS_CHANGE)),
	label: opt(Label),
	held_labels: HOLDS_CHANGE.heldLabels,
	epics_wait: HOLDS_CHANGE.epicsWait,
	keep_days: opt(KeepDays),
	add_private_words: opt(PrivateWords),
	chats_hand_over: opt(lit(true)),
	add_skill_sets: opt(arr(RepositoryName, { max: 20 })),
	remove_skill_sets: opt(arr(RepositoryName, { max: 20 })),
	newest_skills: opt(arr(RepositoryName, { max: 20 })),
	remove_repositories: opt(arr(RepositoryName, { max: 200 })),
	check_repositories: opt(bool()),
};
export const ChangedByChat = obj(CHANGED_BY_CHAT);
export type ChangedByChat = Static<typeof ChangedByChat>;
