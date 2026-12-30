const mounts = [];
const root0 = document
	.getElementById('tracking-reveals')
	?.querySelector(
		':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo',
	);
if (root0) {
	mounts.push(
		import('../examples/tracking-reveals/behavior.js')
			.then(({ mount: mount0 }) => {
				if (root0.isConnected) mount0(root0);
			})
			.catch((error) =>
				console.error(
					'Example behavior could not load:',
					'tracking-reveals',
					error,
				),
			),
	);
}
await Promise.all(mounts);
