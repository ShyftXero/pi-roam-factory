// The models the agents go on with when theirs can't be used: a list in order, as long as a person likes, or empty.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, RowHeading, RowList, RowNote, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { ModelRows } from "../shared/model-rows.tsx";
import type { MayConfigure } from "./access.ts";
import { Fold } from "./fold.tsx";
import { messages } from "./messages.ts";
import { styles } from "./pages.ts";

export function FallbackModels({
	models,
	workspace,
	may,
}: {
	readonly models: readonly ModelChoice[];
	readonly workspace: WorkspaceId;
	readonly may: MayConfigure | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(may);
	const save =
		may && ((next: readonly ModelChoice[]) => action.overlap((ctx) => may.setFallbacks({ models: [...next] }, ctx)));
	const without = (place: number) => models.filter((_each, at) => at !== place);
	return (
		<section aria-label={t("fallbacks")} data-factory-fallbacks="">
			<RowHeading>{t("fallbacks")}</RowHeading>
			<RowNote>{t("fallbacksLine")}</RowNote>
			{models.map((model, place) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: one model may stand there twice, and its place is what a row is
				<section className={styles.setting} key={place}>
					<Fold note={t("modelWith", model.model, model.thinking)} title={t("fallbackAt", place + 1)}>
						<RowList>
							<ModelRows
								none=""
								onChange={save && ((next) => save(next === null ? without(place) : models.with(place, next)))}
								value={model}
								workspace={workspace}
							/>
						</RowList>
						{save === undefined ? null : (
							<Stack className={styles.opened} direction="row" gap="small" wrap="wrap">
								{place === 0 ? null : (
									<Button
										hierarchy="secondary"
										onClick={() => void save(without(place).toSpliced(place - 1, 0, model))}
									>
										{t("fallbackUp")}
									</Button>
								)}
								<Button hierarchy="tertiary" onClick={() => void save(without(place))}>
									{t("fallbackRemove")}
								</Button>
							</Stack>
						)}
					</Fold>
				</section>
			))}
			{save === undefined ? null : (
				<section aria-label={t("fallbackAdd")}>
					<RowList>
						<ModelRows
							none={t("fallbackAddLine")}
							onChange={(next) => (next === null ? undefined : save([...models, next]))}
							value={null}
							workspace={workspace}
						/>
					</RowList>
				</section>
			)}
			<ErrorLine text={action.error} />
		</section>
	);
}
