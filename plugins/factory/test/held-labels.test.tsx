// What holds an issue back, in the settings: labels one on each line, and the switch for epics.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { waitFor } from "@testing-library/dom";
import { areLabels, labelsIn } from "../held-labels.ts";
import { part, type Shown, shown, state, VIEWER } from "./page-kit.tsx";
import { SETTINGS } from "./sample.ts";

let on: Shown | undefined;
afterEach(async () => {
	await on?.page.close(context);
	on = undefined;
});

const held = { ...SETTINGS, heldLabels: ["status:blocked"], epicsWait: true };
const EPICS = /^Epics wait for their sub-issues/;

it("are saved one on each line, each once, and none where the field is empty", async () => {
	on = await shown(state({ settings: held }), { part: "settings" });
	const { page, sent } = on;
	const open = async () => {
		await page.user.click(
			await page.screen.findByRole("button", { name: /^Labels that hold an issue back.*status:blocked/ }),
		);
		return page.screen.findByRole("textbox", { name: /^One label on each line/ });
	};
	const save = async () => page.user.click(await page.screen.findByRole("button", { name: "Save" }));
	await page.user.type(await open(), "\n needs design \n\nStatus:Blocked");
	await save();
	await waitFor(() => assert.equal(sent().length, 1));
	await waitFor(() => assert.ok(page.screen.queryByRole("textbox", { name: /^One label/ }) === null, "it closed"));
	await page.user.clear(await open());
	await save();
	await waitFor(() =>
		assert.deepEqual(sent(), [
			["changeSettings", { heldLabels: ["status:blocked", "needs design"] }],
			["changeSettings", { heldLabels: [] }],
		]),
	);
});

it("take no label that is too long", async () => {
	on = await shown(state(), { part: "settings" });
	const { page } = on;
	await page.user.click(await page.screen.findByRole("button", { name: /^Labels that hold an issue back.*None/ }));
	await page.user.type(await page.screen.findByRole("textbox", { name: /^One label/ }), "x".repeat(51));
	await page.screen.findByText("Write labels of at most 50 characters. At most 50 of them.");
	assert.ok(page.screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled);
	assert.equal(areLabels(labelsIn(Array.from({ length: 51 }, (_, at) => `l${at}`).join("\n"))), false);
});

it("have a switch for epics beside them", async () => {
	on = await shown(state({ settings: held }), { part: "settings" });
	const { page, sent } = on;
	await page.user.click(await page.screen.findByRole("switch", { name: EPICS }));
	await waitFor(() => assert.deepEqual(sent(), [["changeSettings", { epicsWait: false }]]));
});

it("are only read by who may not change them", async () => {
	on = await shown(state({ settings: held }), { part: "settings", ticks: VIEWER });
	const { page } = on;
	await page.screen.findByText(EPICS);
	assert.match(part("general", "").textContent, /hold an issue back.*status:blocked.*Epics wait.*On/);
	assert.equal(part("general", "").querySelectorAll("button, [role=switch]").length, 0);
});
