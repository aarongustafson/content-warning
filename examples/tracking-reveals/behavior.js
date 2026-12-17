export function mount(root) {
	const warning = root.querySelector('#tracked');
	const status = root.querySelector('#status');
	const update = (revealed, type) => {
		status.textContent = revealed
			? status.dataset.revealedMessage.replaceAll('{type}', () => type)
			: status.dataset.hiddenMessage;
	};
	update(warning.revealed, warning.getAttribute('type') || '');
	const onReveal = (event) => update(true, event.detail.type);
	warning.addEventListener('content-warning:revealed', onReveal);
	return () =>
		warning.removeEventListener('content-warning:revealed', onReveal);
}
