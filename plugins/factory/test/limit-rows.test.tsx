// The limits in the settings: each is picked by itself, and a number that isn't offered stands among those that are.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { waitFor } from "@testing-library/dom";
import { part, type Shown, shown, state, VIEWER } from "./page-kit.tsx";

let on: Shown | undefined;
afterEach(async () => {
	await on?.page.close(context);
	on = undefined;
});

it("are picked one by one", async () => {
	on = await shown(state({ limits: { agents: 7, work: 0 } }), { part: "settings" });
	const { page, sent } = on;
	await waitFor(() => assert.match(part("limits", "").textContent, /Agents at once.*7.*Work in flight.*No limit/));
	await page.user.click(part("limit", "agents"));
	await page.user.click(await page.screen.findByRole("menuitemradio", { name: "As many as the machine carries" }));
	await page.user.click(part("limit", "work"));
	await page.user.click(await page.screen.findByRole("menuitemradio", { name: "10" }));
	const calls = [
		["setLimits", { agents: 0 }],
		["setLimits", { work: 10 }],
	];
	await waitFor(() => assert.deepEqual(sent(), calls));
});

it("are only read by who may not change them", async () => {
	on = await shown(state({ limits: { agents: 3, work: 5 } }), { part: "settings", ticks: VIEWER });
	await waitFor(() => assert.match(part("limits", "").textContent, /3.*5/));
	assert.equal(part("limits", "").querySelectorAll("button").length, 0);
});
