const labelConfigurations = new WeakMap();

function validateLabels(labels) {
	if (!labels || typeof labels !== 'object' || Array.isArray(labels)) {
		throw new TypeError('content-warning labels must be an object.');
	}
	for (const [name, value] of Object.entries(labels)) {
		if (!['reveal-label', 'type-label'].includes(name)) {
			throw new TypeError(`Unknown content-warning label: ${name}.`);
		}
		if (typeof value !== 'string' || !value.trim()) {
			throw new TypeError(`${name} must be a nonempty string.`);
		}
		if (
			name === 'reveal-label' &&
			value.replaceAll('{type}', '').match(/[{}]/)
		) {
			throw new TypeError('reveal-label supports only the {type} token.');
		}
	}
}

function sharedLabels(document) {
	const scripts = document.querySelectorAll('[data-content-warning-config]');
	if (scripts.length > 1) {
		throw new TypeError(
			'Only one data-content-warning-config script is allowed per document.',
		);
	}
	if (!scripts.length) return {};
	const script = scripts[0];
	if (
		script.localName !== 'script' ||
		script.type.trim().toLowerCase() !== 'application/json' ||
		script.hasAttribute('src') ||
		script.getAttribute('data-content-warning-config') !== ''
	) {
		throw new TypeError(
			'Use an inline <script type="application/json" data-content-warning-config> without a named scope.',
		);
	}
	const text = script.textContent;
	const cached = labelConfigurations.get(script);
	if (cached?.text === text) return cached.labels;
	const labels = JSON.parse(text);
	validateLabels(labels);
	labelConfigurations.set(script, { text, labels });
	return labels;
}

/**
 * ContentWarningElement - A web component for block and inline content warnings.
 *
 * Based on the original concept: https://codepen.io/aarongustafson/pen/QWZpqPe
 *
 * @element content-warning
 *
 * @attr {string} hidden - Native host attribute, removed on every connection regardless of its value. Enhanced hiding is managed inside the shadow root after render, initially on the next animation frame; uninterrupted hiding and Reader Mode exclusion are not guaranteed. Not observed for ongoing updates; refresh() does not consume it. Does not provide hidden="until-found" support.
 * @attr {string} type - Space-separated list of warning types (e.g., "violence spoilers")
 * @attr {string} reveal-label - Complete button label; supports literal {type} substitution.
 * @attr {string} type-label - Fallback for {type} when type is absent or empty (default: "content").
 * @attr {string} label-prefix - Deprecated: use reveal-label. Legacy prefix (default: "Content Warning").
 * @attr {string} label-suffix - Deprecated: use reveal-label. Legacy suffix (default: "Click to reveal"). Set to "false" to hide.
 * @attr {boolean} inline - Display the warning inline instead of as a block overlay
 * @attr {boolean} blur - Use blur visual effect instead of complete hiding (NOT Reader Mode safe)
 *
 * @cssproperty [--content-warning-color=currentColor] - Outline color for focus state
 * @cssproperty [--content-warning-blur-amount] - Amount of blur in blur mode (default: 10px)
 *
 * @description
 * Complete label templates own their punctuation. Without a template, legacy
 * label parts and their CSS punctuation remain supported.
 *
 * @fires content-warning:revealed - Fired when the content is revealed by the user
 *
 * @slot - Default slot for the content that needs a warning
 *
 * @csspart button - The warning button element
 * @csspart overlay - The warning overlay (same element as button)
 * @csspart label-prefix - The prefix text span (e.g., "Content Warning")
 * @csspart label-type - The warning type text span (e.g., "violence spoilers")
 * @csspart label-suffix - The suffix text span (e.g., "Click to reveal")
 * @csspart label - The complete text span when a label template is used.
 */
export class ContentWarningElement extends HTMLElement {
	// Cache the style element to avoid recreating it
	static #styleElement = null;

	static #getStyleElement() {
		if (!this.#styleElement) {
			this.#styleElement = document.createElement('style');
			this.#styleElement.textContent = this.#cssTemplate;
		}
		return this.#styleElement.cloneNode(true);
	}

	static #cssTemplate = `
		:host {
			display: block;
			position: relative;
		}
		:host([inline]) {
			display: inline-block;
			vertical-align: baseline;
		}
		:host([hidden]) {
			display: none;
		}
		:host([inline]:not([revealed])) .content-wrapper {
			display: none;
		}
		.content-wrapper {
			display: contents;
		}
		/* Blur mode: visually obscured but present in DOM */
		:host(:not([revealed])[blur]) .content-wrapper ::slotted(*) {
			filter: blur(var(--content-warning-blur-amount, 10px));
			user-select: none;
			pointer-events: none;
		}
		/* Screen reader announcement - visually hidden */
		.sr-announcement {
			position: absolute;
			width: 1px;
			height: 1px;
			padding: 0;
			margin: -1px;
			overflow: hidden;
			clip: rect(0, 0, 0, 0);
			white-space: nowrap;
			border-width: 0;
		}
		.overlay {
			position: absolute;
			inset: 0;
			display: flex;
			flex-direction: column;
			align-items: center;
			justify-content: center;
			background: rgba(0, 0, 0, 0.9);
			cursor: pointer;
			z-index: 1;
		}
		:host(:not([revealed])[blur]) .overlay {
				background: transparent;
		}
		:host([inline]) .overlay {
			position: static;
			display: inline-flex;
		}
		button {
			cursor: pointer;
			margin: 0;
			background: Canvas;
			color: CanvasText;
			border: 2px solid currentColor;
			padding: 1rem;
			font-size: 1rem;
			font-family: inherit;
			box-sizing: border-box;
			text-align: center;
		}
		:host([inline]) button {
			padding: 0.25rem 0.5rem;
			font-size: 0.875rem;
		}
		button:hover {
			text-decoration: underline;
		}
		button:focus-visible {
			outline: 2px solid var(--content-warning-color, currentColor);
			outline-offset: -4px;
		}
		:is(.label-prefix)::after {
			content: ": ";
		}
		[part="label-type"]::before {
			content: " ";
		}
		[part="label-suffix"]::before {
			content: " ";
		}
	`;

	static get observedAttributes() {
		return [
			'type',
			'reveal-label',
			'type-label',
			'label-prefix',
			'label-suffix',
			'blur',
		];
	}

	constructor() {
		super();
		this.attachShadow({ mode: 'open' });
		this._internals = {
			isRendered: false,
			revealed: false,
			isInline: false,
		};
		this._renderFrame = null;

		// Cached DOM references (set after render)
		this._refs = {
			overlay: null,
			button: null,
			wrapper: null,
			announcement: null,
			slot: null,
		};

		// Bind event handlers
		this._handleClick = this._handleClick.bind(this);
	}

	connectedCallback() {
		// Consume host hidden on every connection, regardless of its value.
		// Initial shadow hiding follows on the next frame, not uninterrupted.
		// Reader Mode exclusion depends on the reading tool.
		if (this.hasAttribute('hidden')) {
			this.removeAttribute('hidden');
		}

		// Upgrade properties that may have been set before the element was defined
		this._upgradeProperty('type');
		this._upgradeProperty('revealLabel');
		this._upgradeProperty('typeLabel');
		this._upgradeProperty('labelPrefix');
		this._upgradeProperty('labelSuffix');

		// Cache inline state
		this._internals.isInline = this.hasAttribute('inline');

		// Defer render to avoid blocking main thread
		if (this._internals.isRendered) {
			this._refs.overlay?.addEventListener('click', this._handleClick);
			this.refresh();
		} else {
			this._renderFrame = requestAnimationFrame(() => {
				this._renderFrame = null;
				if (this.isConnected) this.render();
			});
		}
	}

	disconnectedCallback() {
		cancelAnimationFrame(this._renderFrame);
		this._renderFrame = null;
		// Clean up event listener
		if (this._refs.overlay) {
			this._refs.overlay.removeEventListener('click', this._handleClick);
		}
	}

	attributeChangedCallback(name, oldValue, newValue) {
		if (oldValue === newValue) {
			return;
		}

		switch (name) {
			case 'type':
			case 'reveal-label':
			case 'type-label':
			case 'label-prefix':
			case 'label-suffix':
				// Update the warning message
				if (this._internals.isRendered && !this._internals.revealed) {
					this.refresh();
				}
				break;
			case 'blur':
				// Update hiding mechanism when blur mode changes
				if (this._internals.isRendered && !this._internals.revealed) {
					this._updateContentHiding();
				}
				break;
		}
	}

	/**
	 * Upgrade a property to handle cases where it was set before the element upgraded.
	 * This is especially important for framework compatibility.
	 * @param {string} prop - Property name to upgrade
	 * @private
	 */
	_upgradeProperty(prop) {
		if (Object.prototype.hasOwnProperty.call(this, prop)) {
			const value = this[prop];
			delete this[prop];
			this[prop] = value;
		}
	}

	/**
	 * Type attribute as a property.
	 * Reflects between property and attribute to keep them in sync.
	 */
	get type() {
		return this.getAttribute('type');
	}

	set type(value) {
		if (value === null || value === undefined) {
			this.removeAttribute('type');
		} else {
			this.setAttribute('type', value);
		}
	}

	/**
	 * Authored complete label override, or null when absent.
	 */
	get revealLabel() {
		return this.getAttribute('reveal-label');
	}

	set revealLabel(value) {
		if (value === null || value === undefined) {
			this.removeAttribute('reveal-label');
		} else {
			this.setAttribute('reveal-label', value);
		}
	}

	/**
	 * Authored fallback type label, or null when absent.
	 */
	get typeLabel() {
		return this.getAttribute('type-label');
	}

	set typeLabel(value) {
		if (value === null || value === undefined) {
			this.removeAttribute('type-label');
		} else {
			this.setAttribute('type-label', value);
		}
	}

	/**
	 * Label prefix property.
	 * Reflects between property and attribute to keep them in sync.
	 * @deprecated Use revealLabel for a complete phrase.
	 */
	get labelPrefix() {
		return this.getAttribute('label-prefix');
	}

	set labelPrefix(value) {
		if (value === null || value === undefined) {
			this.removeAttribute('label-prefix');
		} else {
			this.setAttribute('label-prefix', value);
		}
	}

	/**
	 * Label suffix property.
	 * Reflects between property and attribute to keep them in sync.
	 * @deprecated Use revealLabel; omit suffix text from the template.
	 */
	get labelSuffix() {
		return this.getAttribute('label-suffix');
	}

	set labelSuffix(value) {
		if (value === null || value === undefined) {
			this.removeAttribute('label-suffix');
		} else {
			this.setAttribute('label-suffix', value);
		}
	}

	/**
	 * Check if the content has been revealed
	 */
	get revealed() {
		return this._internals.revealed;
	}

	/**
	 * Handle click events to reveal content
	 * @private
	 */
	_handleClick(e) {
		if (!this._internals.revealed) {
			this._reveal();
		}
	}

	/**
	 * Reveal the content
	 * @private
	 */
	_reveal() {
		this._internals.revealed = true;

		// Remove hiding attributes from wrapper
		if (this._refs.wrapper) {
			this._refs.wrapper.removeAttribute('hidden');
			this._refs.wrapper.removeAttribute('inert');
			this._refs.wrapper.removeAttribute('aria-hidden');
		}

		// Announce content to screen readers
		this._announceReveal();

		// Remove the overlay (which contains the button)
		if (this._refs.overlay) {
			this._refs.overlay.remove();
			this._refs.overlay = null;
			this._refs.button = null;
		}

		// Mark as revealed for CSS
		this.setAttribute('revealed', '');

		// Set role for accessibility
		this.setAttribute('role', 'alert');

		// Dispatch revealed event
		this.dispatchEvent(
			new CustomEvent('content-warning:revealed', {
				detail: { type: this.type },
				bubbles: true,
				composed: true,
			}),
		);

		// Focus the content
		this.focus();
	}

	/**
	 * Update the warning message in the button
	 * @private
	 */
	_updateWarningMessage(initial = false) {
		const shared = sharedLabels(this.ownerDocument);
		const overrides = {};
		for (const name of ['reveal-label', 'type-label']) {
			if (this.hasAttribute(name))
				overrides[name] = this.getAttribute(name);
		}
		validateLabels(overrides);
		const labels = { 'type-label': 'content', ...shared, ...overrides };
		const legacy =
			this.hasAttribute('label-prefix') ||
			this.hasAttribute('label-suffix');
		const template =
			overrides['reveal-label'] ??
			(legacy ? null : shared['reveal-label']);
		const type = this.type || labels['type-label'];
		if (template !== null && template !== undefined) {
			const text = template.replaceAll('{type}', () => type);
			if (!text.trim()) {
				throw new TypeError(
					'The resolved reveal-label must not be empty.',
				);
			}
			const span = document.createElement('span');
			span.setAttribute('part', 'label');
			span.textContent = text;
			this._refs.button.replaceChildren(span);
			return;
		}
		this._updateLegacyLabel(initial, type);
	}

	_updateLegacyLabel(initial, types = this.type || 'content') {
		// Calculate values once
		const prefix = this.labelPrefix || 'Content Warning';
		const suffix =
			(initial || this.labelSuffix !== null) &&
			this.labelSuffix !== 'false'
				? this.labelSuffix || 'Click to reveal'
				: null;

		// Use DocumentFragment to batch DOM operations
		const fragment = document.createDocumentFragment();

		// Add prefix
		const prefixSpan = document.createElement('span');
		prefixSpan.setAttribute('part', 'label-prefix');
		prefixSpan.className = 'label-prefix';
		prefixSpan.textContent = prefix;
		fragment.appendChild(prefixSpan);

		// Add type
		const typeSpan = document.createElement('span');
		typeSpan.setAttribute('part', 'label-type');
		typeSpan.textContent = types;
		fragment.appendChild(typeSpan);

		// Add suffix if present
		if (suffix) {
			const suffixSpan = document.createElement('span');
			suffixSpan.setAttribute('part', 'label-suffix');
			suffixSpan.textContent = suffix;
			fragment.appendChild(suffixSpan);
		}

		// Single DOM update
		this._refs.button.textContent = '';
		this._refs.button.appendChild(fragment);
	}

	/**
	 * Reread shared and instance labels without rebuilding or concealing content.
	 * @returns {boolean} Whether labels were applied, or a revealed instance needed no update.
	 */
	refresh() {
		try {
			if (!this.isConnected || !this._internals.isRendered) {
				throw new DOMException(
					'Connect and initialize content-warning before refreshing labels.',
					'InvalidStateError',
				);
			}
			if (!this._internals.revealed) this._updateWarningMessage();
			return true;
		} catch (error) {
			console.error(
				'content-warning: label configuration failed.',
				error,
			);
			return false;
		}
	}

	/**
	 * Update content hiding based on blur mode
	 * @private
	 */
	_updateContentHiding() {
		if (!this._refs.wrapper) return;

		const wrapper = this._refs.wrapper;
		const isBlurMode = this.hasAttribute('blur');

		// Batch attribute operations
		if (isBlurMode) {
			wrapper.removeAttribute('hidden');
			wrapper.removeAttribute('inert');
			wrapper.setAttribute('aria-hidden', 'true');
		} else {
			wrapper.removeAttribute('aria-hidden');
			wrapper.setAttribute('hidden', '');
			wrapper.setAttribute('inert', '');
		}
	}

	/**
	 * Announce revealed content to screen readers
	 * @private
	 */
	_announceReveal() {
		if (!this._refs.announcement || !this._refs.slot) return;

		// Clone slotted content into announcement region
		const slottedElements = this._refs.slot.assignedElements({
			flatten: true,
		});

		if (slottedElements.length === 0) return;

		// Use DocumentFragment for efficient batch cloning
		const fragment = document.createDocumentFragment();
		for (let i = 0; i < slottedElements.length; i++) {
			fragment.appendChild(slottedElements[i].cloneNode(true));
		}

		// Single DOM update
		this._refs.announcement.textContent = '';
		this._refs.announcement.appendChild(fragment);

		// Note: No cleanup timer - content remains for screen reader users
		// who may navigate to it later
	}

	render() {
		if (this._internals.revealed) return;
		if (this._internals.isRendered) {
			this.refresh();
			return;
		}

		// Use cached style element
		const styleEl = ContentWarningElement.#getStyleElement();

		// Build shadow DOM structure
		const shadowRoot = this.shadowRoot;
		shadowRoot.innerHTML = `
		<div part="overlay" class="overlay">
			<button part="button"></button>
		</div>
		<div class="content-wrapper">
			<slot></slot>
		</div>
		<div role="alert" aria-live="assertive" class="sr-announcement"></div>
	`;

		// Prepend style element
		shadowRoot.prepend(styleEl);

		// Cache DOM references in one pass
		this._refs.overlay = shadowRoot.querySelector('.overlay');
		this._refs.button = shadowRoot.querySelector('button');
		this._refs.wrapper = shadowRoot.querySelector('.content-wrapper');
		this._refs.announcement = shadowRoot.querySelector('.sr-announcement');
		this._refs.slot = shadowRoot.querySelector('slot');

		try {
			this._updateWarningMessage(true);
		} catch (error) {
			console.error(
				'content-warning: label configuration failed.',
				error,
			);
			this._updateLegacyLabel(true);
		}

		// Add event listener
		if (this._refs.overlay) {
			this._refs.overlay.addEventListener('click', this._handleClick);
		}

		// Apply initial content hiding
		this._updateContentHiding();

		this._internals.isRendered = true;
	}
}
