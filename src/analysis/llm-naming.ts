/**
 * Cluster names from a language model (optional, off by default). One request for all the
 * clusters, with only the titles of the 25 most central notes of each, the interest axes and the
 * names already taken; the answer must be JSON, each name 2 to 5 words with one sentence. Any
 * entry that does not follow the format is rejected, and the keyword names stay. The host sends
 * the request (with the user's consent) and shows the proposals before applying any.
 */

export interface NamingCluster {
	id: number;
	/** Titles of the most central notes first. */
	titles: readonly string[];
}

export interface NamingPrompt {
	system: string;
	user: string;
	/** Number of titles sent (to tell the user). */
	sentTitles: number;
}

export const MAX_TITLES = 25;

const LANGUAGES: Record<string, string> = { en: 'English', fr: 'French (français)' };

export function namingPrompt(clusters: readonly NamingCluster[], context: { axes?: readonly string[]; taken?: readonly string[]; language?: string } = {}): NamingPrompt {
	const language = LANGUAGES[context.language ?? 'en'] ?? 'English';
	const payload = clusters.map((c) => ({ id: c.id, titles: c.titles.slice(0, MAX_TITLES) }));
	const system = [
		'You name groups of notes from a personal knowledge base.',
		`For each group, give a short name of 2 to 5 words and one sentence describing it, in ${language}.`,
		'Names must be distinct from each other and from the names already taken.',
		'Answer with JSON only, exactly: {"clusters": [{"id": <id>, "name": "<2 to 5 words>", "summary": "<one sentence>"}]}.',
	].join(' ');
	const lines = [
		'Groups (id and the titles of their most central notes):',
		JSON.stringify(payload, null, 1),
	];
	if (context.axes && context.axes.length > 0) lines.push(`Interests of the author: ${context.axes.join('; ')}`);
	if (context.taken && context.taken.length > 0) lines.push(`Names already taken: ${context.taken.join('; ')}`);
	return { system, user: lines.join('\n\n'), sentTitles: payload.reduce((s, c) => s + c.titles.length, 0) };
}

export interface ParsedNaming {
	names: Map<number, { name: string; summary: string }>;
	/** Entries refused, with the reason (for the debug log). */
	rejected: { entry: unknown; reason: string }[];
	/** The answer could not be read at all. */
	error?: string;
}

const clean = (s: string, max: number): string => s.replace(/\s+/g, ' ').trim().slice(0, max).trim();

/** The first JSON object of the text (the model may wrap it in a code fence or a sentence). */
function firstJson(text: string): unknown {
	const start = text.indexOf('{');
	const end = text.lastIndexOf('}');
	if (start < 0 || end <= start) throw new Error('no JSON object in the answer');
	return JSON.parse(text.slice(start, end + 1));
}

export function parseNaming(text: string, ids: readonly number[]): ParsedNaming {
	const out: ParsedNaming = { names: new Map(), rejected: [] };
	let data: unknown;
	try {
		data = firstJson(text);
	} catch (error) {
		out.error = error instanceof Error ? error.message : String(error);
		return out;
	}
	const list = typeof data === 'object' && data !== null ? (data as { clusters?: unknown }).clusters : undefined;
	if (!Array.isArray(list)) {
		out.error = 'no "clusters" list in the answer';
		return out;
	}
	const known = new Set(ids);
	for (const entry of list) {
		const e = (typeof entry === 'object' && entry !== null ? entry : {}) as { id?: unknown; name?: unknown; summary?: unknown };
		const reject = (reason: string): void => {
			out.rejected.push({ entry, reason });
		};
		if (typeof e.id !== 'number') reject('no id');
		else if (!known.has(e.id)) reject('unknown id');
		else if (out.names.has(e.id)) reject('id given twice');
		else if (typeof e.name !== 'string' || typeof e.summary !== 'string') reject('name or summary missing');
		else {
			const name = clean(e.name, 60);
			const words = name.split(' ').filter(Boolean).length;
			if (words < 2 || words > 5) reject('name not of 2 to 5 words');
			else out.names.set(e.id, { name, summary: clean(e.summary, 300) });
		}
	}
	return out;
}
