import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = await readFile('content-warning.js', 'utf8');
const types = await readFile('content-warning.d.ts', 'utf8');
const manifest = JSON.parse(await readFile('custom-elements.json', 'utf8'));
const declaration = manifest.modules.find(
	(module) => module.path === 'content-warning.js',
).declarations[0];
const properties = [
	...new Set(
		[...source.matchAll(/var\((--content-warning-[\w-]+)/g)].map(
			(match) => match[1],
		),
	),
].sort();

describe('published styling contracts', () => {
	it('documents exactly the implemented custom properties in the manifest and declarations', () => {
		expect(
			declaration.cssProperties.map((property) => property.name).sort(),
		).toEqual(properties);
		expect(
			[...types.matchAll(/@cssprop (--content-warning-[\w-]+)/g)]
				.map((match) => match[1])
				.sort(),
		).toEqual(properties);
		expect(
			declaration.cssProperties.find(
				(property) => property.name === '--content-warning-color',
			).default,
		).toBe('currentColor');
	});

	it('documents the blur attribute used by the backplate examples', () => {
		expect(
			declaration.attributes.find(
				(attribute) => attribute.name === 'blur',
			).type.text,
		).toBe('boolean');
	});

	it('documents consumed native hidden with its provenance and connection-only behavior', () => {
		const hidden = declaration.attributes.find(
			(attribute) => attribute.name === 'hidden',
		);
		expect(hidden).toMatchObject({
			type: { text: 'string' },
			inheritedFrom: { name: 'HTMLElement', package: 'global:' },
		});
		expect(hidden).not.toHaveProperty('fieldName');
		expect(
			declaration.members.some((member) => member.name === 'hidden'),
		).toBe(false);
		expect(hidden.description).toMatch(
			/removed on every connection regardless of its value/,
		);
		expect(hidden.description).toContain(
			'Not observed for ongoing updates; refresh() does not consume it.',
		);
		expect(source).toContain(
			`@attr {string} hidden - ${hidden.description}`,
		);
		expect(types).toContain(
			`@attr {string} hidden - ${hidden.description}`,
		);
	});

	it('keeps class-only exports distinct from automatic registration', () => {
		const classes = manifest.modules.find(
			(module) => module.path === 'content-warning.js',
		);
		expect(
			classes.exports.some(
				(entry) => entry.kind === 'custom-element-definition',
			),
		).toBe(false);
		const registration = manifest.modules.find(
			(module) => module.path === 'define.js',
		);
		expect(
			registration.exports.find(
				(entry) => entry.kind === 'custom-element-definition',
			).name,
		).toBe('content-warning');
	});

	it('describes template accessors, refresh, deprecation, and nullable reveal detail', () => {
		for (const [name, attribute] of [
			['revealLabel', 'reveal-label'],
			['typeLabel', 'type-label'],
		]) {
			expect(
				declaration.members.find((member) => member.name === name),
			).toMatchObject({
				attribute,
				reflects: true,
				type: { text: 'string | null' },
			});
			expect(types).toContain(
				`set ${name}(value: string | null | undefined)`,
			);
		}
		for (const name of ['labelPrefix', 'labelSuffix']) {
			expect(
				declaration.members.find((member) => member.name === name)
					.deprecated,
			).toContain('revealLabel');
			expect(types).toMatch(new RegExp(`@deprecated[^]*?get ${name}\\(`));
		}
		expect(
			declaration.members.find((member) => member.name === 'refresh')
				.return.type.text,
		).toBe('boolean');
		expect(declaration.events[0].eventDetail.type.text).toBe(
			'{ type: string | null }',
		);
	});
});

it('identifies the component in the generated site-root page title', async () => {
	const pkg = JSON.parse(await readFile('package.json', 'utf8'));
	const { buildPages } = await import(
		pathToFileURL(resolve('scripts/build-pages.js')).href
	);
	const root = await mkdtemp(resolve(tmpdir(), 'content-warning-pages-'));
	try {
		for (const file of [
			'examples',
			'demo',
			'package.json',
			'README.md',
			'LICENSE',
			'index.js',
			'define.js',
			'content-warning.js',
			'custom-elements.json',
		]) {
			await cp(file, resolve(root, file), { recursive: true });
		}
		const output = await buildPages({ cwd: root });
		const html = await readFile(resolve(output, 'index.html'), 'utf8');
		expect(html.match(/<title>(.*?)<\/title>/s)?.[1]).toBe(
			pkg.name.split('/').pop(),
		);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

it('trims block-edge margins inside demo sections', async () => {
	const styles = await readFile('demo/demo-shell.css', 'utf8');
	expect(styles).toMatch(
		/\.demo-section(?:,\s*\.api-reference)?\s*\{[^}]*\bmargin-trim:\s*block;/,
	);
});

it('names the multiple-warning and styled-button snippets after their own examples', async () => {
	const template = document.createElement('template');
	template.innerHTML = await readFile('demo/index.html', 'utf8');
	for (const name of ['Multiple Inline Warnings', 'Styled Button Text']) {
		const heading = [...template.content.querySelectorAll('h3')].find(
			(heading) => heading.textContent === name,
		);
		const pre = [...template.content.querySelectorAll('pre')].find(
			(pre) =>
				heading.compareDocumentPosition(pre) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		);
		expect(pre.getAttribute('aria-label')).toMatch(
			new RegExp(`^${name} code \\d+$`),
		);
	}
});

describe('authored demo examples', () => {
	it('keeps page-wide tabs controls below the header links with their feedback', async () => {
		const template = document.createElement('template');
		template.innerHTML = await readFile('demo/index.html', 'utf8');
		expect(
			template.content.querySelector('header nav + #demo-tabs-controls'),
		).not.toBeNull();
		expect(
			template.content.querySelector(
				'header #demo-tabs-controls + #demo-tabs-status',
			),
		).not.toBeNull();
	});

	it('puts translation languages on wrappers without repeating them in snippets', async () => {
		const template = document.createElement('template');
		template.innerHTML = await readFile('demo/index.html', 'utf8');
		for (const [id, language] of [
			['spanish-translation', 'es'],
			['french-translation', 'fr'],
		]) {
			const example = template.content.querySelector(`#${id}`);
			const pre = example.querySelector('pre');
			const live = example.querySelector('.demo');
			expect(pre.lang).toBe(language);
			expect(pre.dataset.language).toBe('html');
			expect(live.lang).toBe(language);
			expect(pre.textContent).not.toMatch(/\blang\s*=/);
			expect(
				live.querySelector('content-warning').closest('[lang]'),
			).toBe(live);
		}
	});

	for (const page of ['index.html', 'esm.html', 'unpkg.html']) {
		it(`${page} gives every code/live example its own unique destination`, async () => {
			const template = document.createElement('template');
			template.innerHTML = await readFile(`demo/${page}`, 'utf8');
			const root = template.content;
			const ids = [...root.querySelectorAll('[id]')].map(
				(node) => node.id,
			);
			expect(new Set(ids).size).toBe(ids.length);
			const destinations = [];
			for (const pair of root.querySelectorAll('.code-demo-pair')) {
				const block = pair.parentElement;
				expect(block.id).toMatch(/^[a-z][a-z0-9-]+$/);
				expect(
					block.querySelector(':scope > h2, :scope > h3'),
				).not.toBeNull();
				expect(block.querySelector(':scope > p')).not.toBeNull();
				destinations.push(block.id);
			}
			expect(new Set(destinations).size).toBe(destinations.length);
		});

		it(`${page} displays the authored warning, language, and image configuration`, async () => {
			const template = document.createElement('template');
			template.innerHTML = await readFile(`demo/${page}`, 'utf8');
			for (const pair of template.content.querySelectorAll(
				'.code-demo-pair',
			)) {
				const code = pair.querySelector('pre code').textContent;
				const live = pair.querySelector('.demo');
				for (const tag of ['content-warning', 'img']) {
					// Compare plain attribute tokens; never interpret displayed code as HTML.
					const displayed = [
						...code.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'g')),
					].map((match) =>
						[...match[1].matchAll(/([\w-]+)(?:="([^"]*)")?/g)]
							.map((attribute) => [
								attribute[1],
								attribute[2] ?? '',
							])
							.sort(([a], [b]) => a.localeCompare(b)),
					);
					const authored = [...live.querySelectorAll(tag)].map(
						(node) =>
							[...node.attributes]
								.map((attribute) => [
									attribute.name,
									attribute.value,
								])
								.sort(([a], [b]) => a.localeCompare(b)),
					);
					expect(displayed, `${page}: ${tag} configuration`).toEqual(
						authored,
					);
				}
			}
		});
	}

	for (const page of ['esm.html', 'unpkg.html']) {
		it(`${page} displays the module code it executes`, async () => {
			const template = document.createElement('template');
			template.innerHTML = await readFile(`demo/${page}`, 'utf8');
			const module = [
				...template.content.querySelectorAll(
					'script[type="module"]:not([src])',
				),
			].find((script) => script.textContent.includes('https://'));
			const displayed = [...template.content.querySelectorAll('pre code')]
				.flatMap((code) =>
					[
						...code.textContent.matchAll(
							/<script\b[^>]*>([\s\S]*?)<\/script>/gi,
						),
					].map((match) => match[1]),
				)
				.find((code) => code.includes('https://'));
			expect(displayed).toBeDefined();
			const normalize = (text) => text.replace(/\s+/g, ' ').trim();
			expect(normalize(displayed)).toBe(normalize(module.textContent));
		});
	}
});
