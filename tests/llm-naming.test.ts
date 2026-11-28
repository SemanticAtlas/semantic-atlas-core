import { describe, expect, it } from 'vitest';
import { namingPrompt, parseNaming } from '../src/analysis/llm-naming';

describe('namingPrompt', () => {
	it('sends only titles (25 at most per cluster), the axes and the names already taken', () => {
		const titles = Array.from({ length: 40 }, (_, i) => `Title ${i}`);
		const p = namingPrompt([{ id: 3, titles }, { id: 7, titles: ['Bread', 'Oven'] }], { axes: ['Climate'], taken: ['Jazz'], language: 'fr' });
		expect(p.user).toContain('Title 24');
		expect(p.user).not.toContain('Title 25');
		expect(p.user).toContain('"id": 7');
		expect(p.user).toContain('Climate');
		expect(p.user).toContain('Jazz');
		expect(p.system).toMatch(/JSON/);
		expect(p.system).toMatch(/French|français/i);
		expect(p.sentTitles).toBe(27);
	});
});

describe('parseNaming', () => {
	const ids = [3, 7];
	it('reads a valid answer, also inside a code fence', () => {
		const text = '```json\n{"clusters":[{"id":3,"name":"Musique et jazz","summary":"Notes sur le jazz."},{"id":7,"name":"Boulangerie maison","summary":"Pain et fours."}]}\n```';
		const r = parseNaming(text, ids);
		expect(r.names.get(3)).toEqual({ name: 'Musique et jazz', summary: 'Notes sur le jazz.' });
		expect(r.names.size).toBe(2);
		expect(r.rejected).toEqual([]);
	});

	it('rejects unknown ids, names of the wrong length and missing fields, keeping the rest', () => {
		const text = JSON.stringify({
			clusters: [
				{ id: 3, name: 'Jazz', summary: 'One word only.' },
				{ id: 7, name: 'Bread and ovens at home', summary: 'Fine.' },
				{ id: 9, name: 'Unknown cluster here', summary: 'x' },
				{ id: 7, name: 'Duplicate entry for seven', summary: 'Second.' },
				{ name: 'No id at all' },
			],
		});
		const r = parseNaming(text, ids);
		expect([...r.names.keys()]).toEqual([7]);
		expect(r.names.get(7)!.name).toBe('Bread and ovens at home');
		expect(r.rejected.length).toBe(4);
	});

	it('fails cleanly on something that is not JSON', () => {
		const r = parseNaming('Sorry, I cannot help.', ids);
		expect(r.names.size).toBe(0);
		expect(r.error).toBeDefined();
	});

	it('trims and bounds the texts', () => {
		const r = parseNaming(JSON.stringify({ clusters: [{ id: 3, name: '  Jazz  and   swing ', summary: 'x'.repeat(500) }] }), ids);
		expect(r.names.get(3)!.name).toBe('Jazz and swing');
		expect(r.names.get(3)!.summary.length).toBeLessThanOrEqual(300);
	});
});
