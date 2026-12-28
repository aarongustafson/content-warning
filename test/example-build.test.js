import {
	cp,
	mkdtemp,
	readFile,
	rm,
	symlink,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, it } from 'vitest';

const temporary = [];
afterEach(async () => {
	for (const root of temporary.splice(0))
		await rm(root, { recursive: true, force: true });
});

it('preserves native examples and translations while excluding document-wide configuration from inline adapters', async () => {
	const catalog = JSON.parse(await readFile('examples/catalog.json', 'utf8'));
	const find = (id) => catalog.examples.find((example) => example.id === id);
	const basic = document.createElement('template');
	basic.innerHTML = find('single-warning-type').html;
	expect(
		basic.content.querySelector('content-warning').hasAttribute('hidden'),
	).toBe(true);
	expect(find('spanish-translation').lang).toBe('es');
	expect(find('french-translation').lang).toBe('fr');
	expect(find('shared-labels').storybook).toBe(false);
	for (const example of catalog.examples) {
		const template = document.createElement('template');
		template.innerHTML = example.html;
		expect(
			template.content.querySelector(
				'script:not([type="application/json"])',
			),
			example.id,
		).toBeNull();
		expect(
			example.sources.some(({ code }) =>
				code.includes('<content-warning'),
			),
		).toBe(true);
	}
});

it('rebuilds the committed demos and preserves translated container language and CDN anchors', async () => {
	const { buildExamples } = await import(
		pathToFileURL(resolve('scripts/build-examples.js')).href
	);
	const outputs = await buildExamples({ write: false });
	for (const [file, contents] of outputs) {
		expect(await readFile(file, 'utf8'), file).toBe(contents);
	}
	const template = document.createElement('template');
	template.innerHTML = outputs.get('demo/index.html');
	for (const [id, lang] of [
		['spanish-translation', 'es'],
		['french-translation', 'fr'],
	]) {
		const section = template.content.querySelector(`#${id}`);
		expect(section.querySelector('pre').lang).toBe(lang);
		expect(section.querySelector('.demo').lang).toBe(lang);
		expect(section.querySelector('pre code').textContent).not.toContain(
			'lang=',
		);
	}
	const alternatives = template.content.querySelectorAll(
		'#hiding-comparison .demo-comparison > div',
	);
	expect(alternatives).toHaveLength(2);
	for (const block of alternatives) {
		expect(block.id).toMatch(/^hiding-comparison-[a-z][a-z-]+$/);
		expect(block.querySelector('h4')).not.toBeNull();
		expect(block.querySelector('content-warning')).not.toBeNull();
	}
	for (const file of ['demo/esm.html', 'demo/unpkg.html']) {
		template.innerHTML = outputs.get(file);
		expect(template.content.querySelector('#block-warning')).not.toBeNull();
		expect(
			template.content.querySelector('#inline-warning'),
		).not.toBeNull();
	}
});

it('packs the exported catalog with every imported behavior but not authoring inputs or build tools', async () => {
	const catalog = JSON.parse(await readFile('examples/catalog.json', 'utf8'));
	const pkg = JSON.parse(await readFile('package.json', 'utf8'));
	const packResult = JSON.parse(
		execFileSync(
			'npm',
			['pack', '--dry-run', '--json', '--ignore-scripts'],
			{
				encoding: 'utf8',
			},
		),
	);
	const packages = Array.isArray(packResult)
		? packResult
		: Object.values(packResult);
	expect(packages).toHaveLength(1);
	const [packed] = packages;
	const files = packed.files.map(({ path }) => path);
	expect(pkg.exports['./examples/catalog.json']).toBe(
		'./examples/catalog.json',
	);
	expect(files).toContain('examples/catalog.json');
	for (const { behaviorPath } of catalog.examples.filter(
		(example) => example.behaviorPath,
	)) {
		expect(files).toContain(
			resolve('demo', behaviorPath).slice(process.cwd().length + 1),
		);
	}
	expect(
		files.some(
			(file) =>
				file.startsWith('scripts/') ||
				file.endsWith('/example.html') ||
				file.endsWith('/example.json'),
		),
	).toBe(false);
});

it('retains the version hook’s CDN updates and stages the generated versioned catalog', async () => {
	const root = await mkdtemp(resolve(tmpdir(), 'content-warning-version-'));
	temporary.push(root);
	for (const file of [
		'examples',
		'demo',
		'scripts',
		'package.json',
		'README.md',
		'LICENSE',
		'index.js',
		'define.js',
		'content-warning.js',
		'custom-elements.json',
		'.gitignore',
	]) {
		await cp(file, resolve(root, file), { recursive: true });
	}
	await symlink(
		resolve('node_modules'),
		resolve(root, 'node_modules'),
		'dir',
	);
	const git = (...args) =>
		execFileSync('git', args, { cwd: root, encoding: 'utf8' });
	git('init', '--quiet');
	git('add', '.');
	const pkg = JSON.parse(
		await readFile(resolve(root, 'package.json'), 'utf8'),
	);
	pkg.version = '2.4.6-beta.1+build.2';
	await writeFile(resolve(root, 'package.json'), JSON.stringify(pkg));
	// Exercise the version hook without its real postversion push.
	execFileSync('npm', ['run', '--ignore-scripts', 'version'], {
		cwd: root,
		encoding: 'utf8',
	});
	expect(
		JSON.parse(git('show', ':examples/catalog.json')).component.version,
	).toBe(pkg.version);
	for (const file of ['demo/esm.html', 'examples/esm/registration.html']) {
		expect(git('show', `:${file}`)).toContain(`@${pkg.version}/`);
	}
	expect(git('diff', '--name-only').trim()).toBe('package.json');
}, 15000);
import { execFileSync } from 'node:child_process';
