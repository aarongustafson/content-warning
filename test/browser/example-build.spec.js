import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { serveDemo } from './demo-fixture.js';

const origin = 'http://code-demo.test';
const catalog = JSON.parse(
	await readFile(
		new URL('../../examples/catalog.json', import.meta.url),
		'utf8',
	),
);

test('does not fetch behaviors when their example roots are absent', async ({
	page,
}) => {
	await serveDemo(page);
	const requests = [];
	page.on('request', (request) => {
		if (/\/examples\/.*\.js$/.test(request.url()))
			requests.push(request.url());
	});
	await page.route('**/demo/behavior-scope.html', (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: '<!doctype html><title>Behavior scope</title><main>Native fallback</main>',
		}),
	);
	await page.goto(`${origin}/demo/behavior-scope.html`);
	await page.evaluate(
		() => import(new URL('./example-behaviors.js', location.href).href),
	);
	await expect(page.getByRole('main')).toHaveText('Native fallback');
	expect(requests).toEqual([]);
});

test('generated tracking and translated examples retain keyboard operation and language scope', async ({
	page,
}) => {
	await serveDemo(page);
	await page.goto(`${origin}/demo/index.html`);
	const tracking = page.locator('#tracking-reveals');
	const reveal = tracking.locator('content-warning').getByRole('button');
	await reveal.focus();
	await expect(reveal).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(tracking.locator('#status')).toHaveText(
		'Status: Revealed (spoilers)',
	);
	await expect(tracking.locator('content-warning')).toHaveJSProperty(
		'revealed',
		true,
	);
	for (const [id, lang, label] of [
		[
			'spanish-translation',
			'es',
			'Advertencia: violencia gore. Mostrar contenido',
		],
		['french-translation', 'fr', 'Afficher le contenu : contenu sensible'],
	]) {
		const example = page.locator(`#${id}`);
		await expect(example.locator('pre')).toHaveAttribute('lang', lang);
		await expect(example.locator('.demo')).toHaveAttribute('lang', lang);
		await expect(example.locator('h3')).not.toHaveAttribute('lang');
		await expect(
			example.getByRole('button', { name: label, exact: true }),
		).toBeVisible();
		expect(await example.locator('pre code').textContent()).not.toContain(
			'lang=',
		);
	}
});

test('copied native tracking source works without the demo shell and disposes before remount', async ({
	page,
}) => {
	await serveDemo(page);
	await page.route(`${origin}/fixture`, (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: '<!doctype html><html lang="en"><title>Tracking fixture</title><body></body></html>',
		}),
	);
	await page.goto(`${origin}/fixture`);
	const tracking = catalog.examples.find(
		({ id }) => id === 'tracking-reveals',
	);
	await page.evaluate(async ({ html, behaviorPath }) => {
		await import(`${location.origin}/define.js`);
		const { mount } = await import(
			new URL(behaviorPath, `${location.origin}/demo/`)
		);
		window.trackingExamples = [0, 1].map((index) => {
			const root = document.createElement('section');
			root.id = `example-${index}`;
			root.innerHTML = html;
			document.body.append(root);
			return { root, dispose: mount(root), mount };
		});
	}, tracking);
	const first = page.locator('#example-0');
	const second = page.locator('#example-1');
	await first.getByRole('button').focus();
	await page.keyboard.press('Space');
	await expect(first.locator('#status')).toHaveText(
		'Status: Revealed (spoilers)',
	);
	await expect(second.locator('#status')).toHaveText('Status: Hidden');
	await page.evaluate(() => {
		const example = window.trackingExamples[0];
		example.dispose();
		example.root.querySelector('content-warning').dispatchEvent(
			new CustomEvent('content-warning:revealed', {
				detail: { type: 'ignored' },
			}),
		);
	});
	await expect(first.locator('#status')).toHaveText(
		'Status: Revealed (spoilers)',
	);
	await page.evaluate(() => {
		const example = window.trackingExamples[0];
		example.root.querySelector('content-warning').type = 'current content';
		example.dispose = example.mount(example.root);
	});
	await expect(first.locator('#status')).toHaveText(
		'Status: Revealed (current content)',
	);
	await page.evaluate(() =>
		window.trackingExamples.forEach(({ dispose }) => dispose()),
	);
});
