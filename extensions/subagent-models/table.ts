/** `fallback`: modelos de reserva, en orden. Se prueba el primero que no sea el usado si el subagente falla por límite de uso. */
export type Entry = { model?: string; thinking?: string; fallback?: string[] };
export type Choice = Required<Pick<Entry, "model" | "thinking">>;
export type Table = Record<string, Record<string, Entry>>;

export const INHERIT = "inherit";

const qualified = (provider: string, model?: string) =>
	!model || model === INHERIT ? INHERIT : model.includes("/") ? model : `${provider}/${model}`;

/** Lo que rige para un agente con la sesión en `provider`: la base, pisada campo a campo por el usuario. */
export const effective = (base: Table, user: Table, provider: string, agent: string): Choice => {
	const entry = { ...base[provider]?.[agent], ...user[provider]?.[agent] };
	return { model: qualified(provider, entry.model), thinking: entry.thinking ?? INHERIT };
};

/** Los modelos de reserva de un agente, con el proveedor delante. */
export const fallbackFor = (base: Table, user: Table, provider: string, agent: string): string[] =>
	({ ...base[provider]?.[agent], ...user[provider]?.[agent] }).fallback?.map((model) => qualified(provider, model)) ?? [];

/** El primer modelo de reserva del agente que no sea el que ya se usa: el suyo, o el de la sesión si hereda. */
export const fallbackModel = (base: Table, user: Table, provider: string, sessionModelId: string, agent: string): string | undefined => {
	const { model } = effective(base, user, provider, agent);
	const used = model === INHERIT ? `${provider}/${sessionModelId}` : model;
	return fallbackFor(base, user, provider, agent).find((m) => m !== used);
};

/**
 * La tabla del usuario con `choice` para ese proveedor y agente, guardando solo los campos que difieren
 * de la base; el agente y el proveedor que se quedan sin nada desaparecen.
 */
export function withChoice(user: Table, base: Table, provider: string, agent: string, choice: Choice): Table {
	const common = effective(base, {}, provider, agent);
	// El fallback no lo elige /subagent-models: el que el usuario escribió a mano se conserva.
	const kept = user[provider]?.[agent]?.fallback;
	const entry: Entry = kept ? { fallback: kept } : {};
	if (qualified(provider, choice.model) !== common.model) entry.model = choice.model;
	if (choice.thinking !== common.thinking) entry.thinking = choice.thinking;
	const agents = { ...user[provider], [agent]: entry };
	if (!Object.keys(entry).length) delete agents[agent];
	const next = { ...user, [provider]: agents };
	if (!Object.keys(agents).length) delete next[provider];
	return next;
}
