import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
	document.body.replaceChildren();
});

it('preserves literal warning types on reveal and remount', async () => {
	const { mount } = await import(
		pathToFileURL(resolve('examples/tracking-reveals/behavior.js')).href
	);
	const type = "$& $$ $` $' <em>literal</em>";
	const root = document.createElement('section');
	root.innerHTML =
		'<div id="tracked"></div><p id="status" data-hidden-message="Hidden" data-revealed-message="Revealed: {type}; again: {type}">Hidden</p>';
	const warning = root.querySelector('#tracked');
	const status = root.querySelector('#status');
	warning.setAttribute('type', type);
	warning.revealed = false;
	document.body.append(root);
	const dispose = mount(root);
	warning.revealed = true;
	warning.dispatchEvent(
		new CustomEvent('content-warning:revealed', { detail: { type } }),
	);
	expect(status.textContent).toBe(`Revealed: ${type}; again: ${type}`);
	dispose();
	status.textContent = 'Stale';
	const disposeAgain = mount(root);
	expect(status.textContent).toBe(`Revealed: ${type}; again: ${type}`);
	disposeAgain();
});

it('mounts tracking independently, removes old listeners, and synchronizes current reveal state on remount', async () => {
	const { mount } = await import(
		pathToFileURL(resolve('examples/tracking-reveals/behavior.js')).href
	);
	const createRoot = () => {
		const root = document.createElement('section');
		root.innerHTML =
			'<div id="tracked"></div><p id="status" data-hidden-message="Hidden" data-revealed-message="Revealed: {type}">Hidden</p>';
		root.querySelector('#tracked').revealed = false;
		document.body.append(root);
		return root;
	};
	const first = createRoot();
	const second = createRoot();
	const dispose = mount(first);
	const disposeSecond = mount(second);
	const send = (root, type) =>
		root.querySelector('#tracked').dispatchEvent(
			new CustomEvent('content-warning:revealed', {
				detail: { type },
			}),
		);
	send(first, 'spoilers');
	expect(first.querySelector('#status').textContent).toBe(
		'Revealed: spoilers',
	);
	expect(second.querySelector('#status').textContent).toBe('Hidden');
	dispose();
	send(first, 'ignored');
	expect(first.querySelector('#status').textContent).toBe(
		'Revealed: spoilers',
	);
	first.querySelector('#tracked').revealed = true;
	first.querySelector('#tracked').setAttribute('type', 'current selection');
	const disposeAgain = mount(first);
	expect(first.querySelector('#status').textContent).toBe(
		'Revealed: current selection',
	);
	const callback = vi.spyOn(
		first.querySelector('#status'),
		'textContent',
		'set',
	);
	send(first, 'one listener');
	expect(callback).toHaveBeenCalledTimes(1);
	disposeAgain();
	disposeSecond();
});
