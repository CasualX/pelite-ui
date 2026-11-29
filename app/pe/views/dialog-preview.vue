<link rel="component" href="dialog-template.vue.js">
<link rel="component" href="resource-format.vue.js">

<script>
/** @param {DialogControl} control */
function dialogControlKind(control) {
	const type = control.style & 0x1f;
	switch (control.className.toLowerCase()) {
		case 'button':
			const pushLike = !!(control.style & 0x1000); // BS_PUSHLIKE
			switch (type & 0xf) {
				case 2: case 3: case 5: case 6: return pushLike ? 'button' : 'checkbox';
				case 4: case 9: return pushLike ? 'button' : 'radio';
				case 7: return 'group';
				case 11: return 'owner-button';
				case 12: case 13: return 'split-button';
				case 14: case 15: return 'command-link';
				default: return 'button';
			}
		case 'static':
			switch (type) {
				case 3: return 'icon';
				case 13: return 'custom';
				case 14: return 'bitmap';
				case 4: case 5: case 6: return 'fill';
				case 7: case 8: case 9: return 'frame';
				case 16: return 'line-x';
				case 17: return 'line-y';
				case 18: return 'outline';
				default: return 'text';
			}
		case 'edit': case 'richedit': case 'richedit20a': case 'richedit20w': case 'richedit50w': return 'edit';
		case 'listbox': case 'syslistview32': case 'systreeview32': return 'list';
		case 'combobox': return (type & 3) === 1 ? 'combo-simple' : 'combo';
		case 'comboboxex32': return 'combo';
		case 'sysdatetimepick32': return type & 1 ? 'date-spinner' : 'combo';
		case 'syslink': return 'link';
		case 'msctls_hotkey32': return 'hotkey';
		case 'scrollbar': return 'scrollbar';
		case 'msctls_updown32': return 'spinner';
		case 'msctls_trackbar32': return 'slider';
		case 'msctls_progress32': return 'progress';
		case 'systabcontrol32': return 'tabs';
		default: return 'custom';
	}
}

/** @param {PeLite.ResourceName} name */
function dialogName(name) {
	return typeof name === 'number' ? `#${name}` : name;
}

/** @param {string} value */
function dialogCaption(value) {
	return value.replace(/&&|&(?=.)/g, match => match === '&&' ? '&' : '');
}

/** @param {string} value @param {boolean} literalAmpersands */
function dialogLinkText(value, literalAmpersands) {
	// SysLink captions support anchors. Keep their text inert and discard the attributes.
	return value.split(/<a(?:\s+(?:"[^"]*"|'[^']*'|[^'">])*)?>([\s\S]*?)<\/a\s*>/gi)
		.map((text, index) => ({ text: literalAmpersands ? text : dialogCaption(text), linked: index % 2 === 1 }));
}

const dialogStockIcons = new Map([
	[32513, { kind: 'error', label: 'Error', glyph: '×' }],
	[32514, { kind: 'info', label: 'Question', glyph: '?' }],
	[32515, { kind: 'warning', label: 'Warning', glyph: '!' }],
	[32516, { kind: 'info', label: 'Information', glyph: 'i' }],
	[32518, { kind: 'shield', label: 'Security shield', glyph: '' }],
]);

/** @param {boolean} mirrored @param {number} exStyle */
function dialogReadingDirection(mirrored, exStyle) {
	return mirrored !== !!(exStyle & 0x2000) ? 'rtl' : 'ltr'; // WS_EX_RTLREADING
}

/** @param {DialogFont | null} font */
function dialogFontMetrics(font) {
	const faces = { 'ms shell dlg': 'Microsoft Sans Serif', 'ms shell dlg 2': 'Tahoma' };
	const face = faces[/** @type {keyof typeof faces} */ (font?.face.toLowerCase())] ?? font?.face;
	const family = `${face ? `"${CSS.escape(face)}", ` : ''}Tahoma, "Microsoft Sans Serif", Arial, sans-serif`;
	const points = Math.abs(font?.points ?? 8);
	const pixels = (points > 0 && points <= 48 ? points : 8) * 96 / 72;
	// At small sizes, the browser's scalable substitutes for MS Sans Serif run wider than the bitmap face.
	const size = face?.toLowerCase() === 'ms sans serif' ? pixels * 0.98 : pixels;
	const style = font?.italic ? 'italic' : 'normal';
	const context = document.createElement('canvas').getContext('2d');
	let baseX = size * 0.55;
	let baseY = Math.round(pixels * 1.2);
	if (context) {
		context.font = `${style} ${size}px ${family}`;
		const metrics = context.measureText('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz');
		baseX = Math.round(metrics.width / 52) || baseX;
		baseY = Math.max(baseY, (metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent) || 0);
	}
	return { family, size, style, lineHeight: baseY, x: baseX / 4, y: baseY / 8 };
}

const DialogPreview = Vue.defineComponent({
	template: '#dialog-preview',
	props: {
		resourceBytes: { type: String, default: null },
		peFile: { type: Object, required: true },
		bitmaps: { type: Array, required: true },
		language: { type: [String, Number], default: null },
		languageTag: { type: String, default: undefined },
	},
	data() {
		return { images: /** @type {Map<string, string>} */ (new Map()) };
	},
	computed: {
		resource() { return openDialogResource(this.resourceBytes); },
		dialogModel() { return this.resource.template; },
		font() { return dialogFontMetrics(this.dialogModel?.font ?? null); },
		hasCaption() {
			const style = this.dialogModel?.style ?? 0;
			return (style & 0x00c00400) === 0x00c00000; // WS_CAPTION without DS_CONTROL
		},
		hasClose() { return !!((this.dialogModel?.style ?? 0) & 0x00080000); },
		mirrored() { return !!((this.dialogModel?.exStyle ?? 0) & 0x00400000); }, // WS_EX_LAYOUTRTL
		captionDirection() { return dialogReadingDirection(this.mirrored, this.dialogModel?.exStyle ?? 0); },
		width() { return Math.max(1, Math.round((this.dialogModel?.width ?? 0) * this.font.x)); },
		height() { return Math.max(1, Math.round((this.dialogModel?.height ?? 0) * this.font.y)); },
		controls() {
			const dialog = this.dialogModel;
			if (!dialog) return [];
			const inheritLayout = this.mirrored && !(dialog.exStyle & 0x00100000); // WS_EX_NOINHERITLAYOUT
			return dialog.controls.filter(control => (control.style & 0x10000000) && control.width >= 0 && control.height >= 0)
				.flatMap(control => {
					const kind = dialogControlKind(control);
					const type = control.style & 0x1f;
					const sized = control.width > 0 && control.height > 0;
					const intrinsic = !sized && (kind === 'icon' || kind === 'bitmap');
					if (!sized && !intrinsic) return [];
					const button = kind === 'button' || kind === 'checkbox' || kind === 'radio' || kind === 'split-button' || kind === 'command-link';
					const mirrored = inheritLayout || !!(control.exStyle & 0x00400000);
					const alignText = kind === 'text' || kind === 'edit';
					const center = alignText && (type & 3) === 1;
					const singleLine = (button && !(control.style & 0x2000)) // BS_MULTILINE
						|| (kind === 'edit' && (!(type & 4) || !!(control.style & 0x80))) // ES_MULTILINE / ES_AUTOHSCROLL
						|| (kind === 'text' && [11, 12].includes(type)); // SS_SIMPLE / SS_LEFTNOWORDWRAP
					const text = dialogName(control.title);
					const x = Math.round(control.x * this.font.x);
					const top = Math.round(control.y * this.font.y);
					const height = Math.round((control.y + control.height) * this.font.y) - top;
					const fieldHeight = Math.min(height, this.font.lineHeight + 7);
					const color = kind === 'fill' || kind === 'frame' ? ['#000', '#808080', '#fff'][(type - 4) % 3] : undefined;
					return [{
						...control, kind,
						text: kind === 'edit' || (kind === 'text' && (control.style & 0x80)) ? text : dialogCaption(text),
						linkText: kind === 'link' ? dialogLinkText(text, !!(type & 4)) : [],
						imageKey: JSON.stringify([kind, control.title]),
						stockIcon: kind === 'icon' && typeof control.title === 'number' ? dialogStockIcons.get(control.title) : undefined,
						layoutDirection: mirrored ? 'rtl' : 'ltr',
						readingDirection: dialogReadingDirection(mirrored, control.exStyle),
						bounds: {
							[this.mirrored ? 'right' : 'left']: `${x}px`,
							top: `${top}px`,
							width: intrinsic ? undefined : `${Math.round((control.x + control.width) * this.font.x) - x}px`,
							height: intrinsic ? undefined : `${kind === 'combo' || kind === 'date-spinner' ? fieldHeight : height}px`,
							'--win-field-height': kind === 'combo-simple' ? `${fieldHeight}px` : undefined,
							'--win-static-color': color,
						},
						classes: {
							'win-dialog__control--disabled': !!(control.style & 0x08000000),
							'win-dialog__control--sunken': !!(control.exStyle & 0x200) || !!(control.style & 0x00800000),
							'win-dialog__control--default': button && [1, 13, 15].includes(type & 0xf),
							'win-dialog__control--center': center,
							'win-dialog__control--end': (alignText && !center && ((type & 3) === 2 || !!(control.exStyle & 0x1000))) || (kind === 'link' && !!(control.style & 0x20)),
							'win-dialog__control--single': singleLine,
							'win-dialog__control--label-background': kind === 'text' && (type !== 11 || (!!(control.style & 0x80) && !!text)), // SS_SIMPLE / SS_NOPREFIX
							'win-dialog__control--lefttext': (kind === 'checkbox' || kind === 'radio') && !!(control.style & 0x20),
							'win-dialog__control--static-sunken': control.className.toLowerCase() === 'static' && !!(control.style & 0x1000),
							'win-dialog__control--intrinsic': intrinsic,
							'win-dialog__control--standard-icon': intrinsic && kind === 'icon' && !(control.style & 0x800), // SS_REALSIZEIMAGE
							'win-dialog__control--middle': kind === 'text' && !!(control.style & 0x200),
							'win-dialog__control--vertical': (kind === 'scrollbar' && !!(type & 1)) || (kind === 'slider' && !!(type & 2)),
						},
					}];
				});
		},
	},
	mounted() {
		const peFile = /** @type {PeLite.PeFile} */ (/** @type {unknown} */ (this.peFile));
		const bitmaps = /** @type {PeLite.PeResourceTreeEntry[]} */ (this.bitmaps);
		for (const { kind, title, imageKey } of this.controls) {
			if (!title || this.images.has(imageKey)) continue;
			if (kind === 'icon') {
				const bytes = peFile.resourcesGetIcon(title);
				if (bytes !== null && !(bytes instanceof Error)) {
					this.images.set(imageKey, URL.createObjectURL(new Blob([bytes.slice().buffer], { type: 'image/x-icon' })));
				}
			} else if (kind === 'bitmap') {
				const resource = bitmaps.find(entry => entry.name === title);
				const variants = resource?.directory ?? [];
				const variant = variants.find(entry => entry.name === this.language) ?? variants[0] ?? resource;
				if (variant?.data?.bytes != null) {
					const bytes = Uint8Array.from(atob(variant.data.bytes), char => char.charCodeAt(0));
					const header = resourceBitmapHeader(bytes);
					const parts = header ? [header, bytes] : [bytes];
					if (header || (bytes[0] === 0x42 && bytes[1] === 0x4d)) {
						this.images.set(imageKey, URL.createObjectURL(new Blob(parts, { type: 'image/bmp' })));
					}
				}
			}
		}
	},
	beforeUnmount() {
		for (const url of this.images.values()) URL.revokeObjectURL(url);
	},
	methods: {
		/** @param {string} key */
		discardImage(key) {
			const url = this.images.get(key);
			if (url) URL.revokeObjectURL(url);
			this.images.delete(key);
		},
	},
});
</script>

<template id="dialog-preview">
	<div v-if="dialogModel" class="win-dialog" :lang="languageTag" :dir="mirrored ? 'rtl' : 'ltr'" :style="{ fontFamily: font.family, fontSize: font.size + 'px', fontStyle: font.style, lineHeight: font.lineHeight + 'px' }">
		<div v-if="hasCaption" class="win-dialog__caption">
			<span :dir="captionDirection">{{ dialogModel.title }}</span>
			<span v-if="hasClose" class="win-dialog__close" aria-hidden="true">×</span>
		</div>
		<div class="win-dialog__body" :style="{ width: width + 'px', height: height + 'px' }">
			<div v-for="(control, index) in controls" :key="index" class="win-dialog__control"
				:class="['win-dialog__control--' + control.kind, control.classes]" :style="control.bounds"
				:dir="control.layoutDirection"
				:title="control.kind === 'custom' ? control.className + ' · Control ' + control.id : undefined">
				<template v-if="control.kind === 'group'"><span v-if="control.text" :dir="control.readingDirection">{{ control.text }}</span></template>
				<template v-else-if="control.kind === 'checkbox' || control.kind === 'radio'">
					<i aria-hidden="true"></i><span :dir="control.readingDirection">{{ control.text }}</span>
				</template>
				<template v-else-if="control.kind === 'icon' || control.kind === 'bitmap'">
					<img v-if="images.has(control.imageKey)" :src="images.get(control.imageKey)" :alt="control.kind + ' ' + control.text"
						@error="discardImage(control.imageKey)">
					<span v-else-if="control.stockIcon" class="win-dialog__stock-icon" :class="'win-dialog__stock-icon--' + control.stockIcon.kind"
						role="img" :aria-label="control.stockIcon.label">{{ control.stockIcon.glyph }}</span>
					<span v-else-if="control.text" class="win-dialog__asset-label">{{ control.kind === 'icon' ? 'Icon' : 'Bitmap' }} {{ control.text }}</span>
				</template>
				<template v-else-if="control.kind === 'combo'"><span :dir="control.readingDirection">{{ control.text }}</span><i aria-hidden="true"></i></template>
				<template v-else-if="control.kind === 'date-spinner'">
					<span :dir="control.readingDirection">{{ control.text }}</span><div class="win-dialog__control--spinner" aria-hidden="true"><i></i><i></i></div>
				</template>
				<template v-else-if="control.kind === 'combo-simple'">
					<span :dir="control.readingDirection">{{ control.text }}</span><i aria-hidden="true"></i>
				</template>
				<span v-else-if="control.kind === 'link'" :dir="control.readingDirection"><span v-for="(part, partIndex) in control.linkText" :key="partIndex"
					:class="{ 'win-dialog__link-text': part.linked }">{{ part.text }}</span></span>
				<template v-else-if="control.kind === 'scrollbar' || control.kind === 'spinner'"><i></i><i></i></template>
				<template v-else-if="control.kind === 'slider'"><i></i></template>
				<template v-else-if="control.kind === 'split-button' || control.kind === 'command-link'">
					<span :dir="control.readingDirection">{{ control.text }}</span><i aria-hidden="true"></i>
				</template>
				<span v-else-if="control.kind === 'owner-button'" :dir="control.readingDirection">{{ control.text || 'Owner-drawn button' }}</span>
				<span v-else-if="control.kind === 'custom'" :dir="control.readingDirection">{{ control.text || control.className }}</span>
				<span v-else-if="control.kind === 'text' || control.kind === 'edit' || control.kind === 'button'" :dir="control.readingDirection">{{ control.text }}</span>
			</div>
		</div>
	</div>
	<p v-else class="win-dialog__error" role="status">{{ resource.error }}</p>
</template>

<style>
.win-dialog { --win-face: #d4d0c8; --win-raised: inset 1px 1px #f8f8f8, inset -1px -1px #404040, inset -2px -2px #808080; --win-sunken: inset 1px 1px #808080, inset -1px -1px #fff, inset 2px 2px #404040; box-sizing: border-box; width: max-content; margin-inline: auto; padding: 3px; background: var(--win-face); color: #111; box-shadow: var(--win-raised), 2px 3px 8px #0005; text-align: start; }
.win-dialog__caption { display: flex; height: 19px; align-items: center; justify-content: space-between; gap: 4px; padding-block: 1px; padding-inline: 4px 2px; background: linear-gradient(var(--win-caption-direction, to right), #0a246a, #a6caf0); color: white; font: bold 11px Tahoma, Arial, sans-serif; }
.win-dialog[dir="rtl"] { --win-caption-direction: to left; }
.win-dialog__caption > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.win-dialog__close { display: grid; flex: 0 0 15px; height: 14px; place-items: center; background: var(--win-face); box-shadow: var(--win-raised); color: #111; font: bold 14px/1 Arial, sans-serif; }
.win-dialog__body { position: relative; overflow: hidden; }
.win-dialog__control { position: absolute; display: block; box-sizing: border-box; overflow: hidden; color: #111; white-space: pre-wrap; overflow-wrap: normal; }
.win-dialog__control--disabled { color: #686868; }
.win-dialog__control--label-background { background: var(--win-face); }
.win-dialog__control--center { text-align: center; }
.win-dialog__control--end { text-align: end; }
.win-dialog__control--single { white-space: pre; }
.win-dialog__control--middle { display: flex; align-items: center; }
.win-dialog__control--middle.win-dialog__control--center { justify-content: center; }
.win-dialog__control--middle.win-dialog__control--end { justify-content: flex-end; }
.win-dialog__control--button, .win-dialog__control--split-button, .win-dialog__control--command-link { background: var(--win-face); box-shadow: var(--win-raised); }
.win-dialog__control--button { display: flex; align-items: center; justify-content: center; text-align: center; }
.win-dialog__control--split-button { display: grid; grid-template-columns: minmax(0, 1fr) min(15px, 100%); }
.win-dialog__control--split-button > span, .win-dialog__control--split-button > i { display: grid; place-items: center; }
.win-dialog__control--split-button > i { border-inline-start: 1px solid #808080; }
.win-dialog__control--command-link { display: flex; align-items: center; gap: 6px; padding-inline: 8px; }
.win-dialog__control--command-link > i { order: -1; flex: none; color: #285e2d; font: bold 1.5em/1 Arial, sans-serif; }
.win-dialog__control--command-link > i::before { content: '➜'; }
.win-dialog__control--command-link[dir="rtl"] > i { scale: -1 1; }
.win-dialog__control--default { border: 1px solid #151515; }
.win-dialog__control--group::before { position: absolute; inset: 0.55em 1px 1px 0; border: 1px solid #808080; box-shadow: 1px 1px #f8f8f8, inset 1px 1px #f8f8f8; content: ''; }
.win-dialog__control--group > span { position: absolute; top: 0; left: 6px; max-width: calc(100% - 10px); padding-inline: 2px; overflow: hidden; background: var(--win-face); text-overflow: ellipsis; white-space: nowrap; }
.win-dialog__control--group[dir="rtl"] > span { left: auto; right: 6px; }
.win-dialog__control--checkbox, .win-dialog__control--radio { display: flex; align-items: center; gap: 4px; background: var(--win-face); }
.win-dialog__control--lefttext { flex-direction: row-reverse; justify-content: space-between; }
.win-dialog__control--checkbox i, .win-dialog__control--radio i { display: inline-block; flex: 0 0 12px; width: 12px; height: 12px; background: white; box-shadow: var(--win-sunken); }
.win-dialog__control--radio i { border-radius: 50%; }
.win-dialog__control--edit, .win-dialog__control--list, .win-dialog__control--combo, .win-dialog__control--date-spinner, .win-dialog__control--progress, .win-dialog__control--hotkey, .win-dialog__control--sunken { background: #fff; box-shadow: var(--win-sunken); }
.win-dialog__control--static-sunken { padding: 2px 3px; box-shadow: inset 1px 1px #808080, inset -1px -1px #fff; }
.win-dialog__control--edit { padding: 2px 3px; }
.win-dialog__control--combo, .win-dialog__control--date-spinner { display: flex; align-items: center; justify-content: space-between; padding: 2px; }
.win-dialog__control--combo span, .win-dialog__control--date-spinner > span { min-width: 0; overflow: hidden; padding-inline: 2px; text-overflow: ellipsis; white-space: nowrap; }
.win-dialog__control--date-spinner > div { flex: 0 0 15px; height: 100%; }
.win-dialog__control--combo-simple { display: flex; flex-direction: column; gap: 1px; }
.win-dialog__control--combo-simple > span, .win-dialog__control--combo-simple > i { display: block; background: #fff; box-shadow: var(--win-sunken); }
.win-dialog__control--combo-simple > span { flex: 0 0 var(--win-field-height); padding: 2px 3px; overflow: hidden; white-space: nowrap; }
.win-dialog__control--combo-simple > i { flex: 1; }
.win-dialog__link-text { color: #000080; text-decoration: underline; }
.win-dialog__control--disabled .win-dialog__link-text { color: inherit; }
.win-dialog__control--combo i, .win-dialog__control--scrollbar i, .win-dialog__control--spinner i { display: grid; width: 15px; height: 100%; flex: none; place-items: center; background: var(--win-face); box-shadow: var(--win-raised); }
.win-dialog__control--combo i::after, .win-dialog__control--scrollbar i::after, .win-dialog__control--spinner i::after, .win-dialog__control--split-button i::after { content: ''; width: 0; height: 0; border: 3px solid transparent; border-bottom: 0; border-top-color: #111; }
.win-dialog__control--scrollbar, .win-dialog__control--spinner { display: flex; justify-content: space-between; background: #e6e4e0; }
.win-dialog__control--scrollbar:not(.win-dialog__control--vertical) i:first-child::after { rotate: 90deg; }
.win-dialog__control--scrollbar:not(.win-dialog__control--vertical) i:last-child::after { rotate: -90deg; }
.win-dialog__control--scrollbar[dir="rtl"]:not(.win-dialog__control--vertical) i:first-child::after { rotate: -90deg; }
.win-dialog__control--scrollbar[dir="rtl"]:not(.win-dialog__control--vertical) i:last-child::after { rotate: 90deg; }
.win-dialog__control--scrollbar.win-dialog__control--vertical, .win-dialog__control--spinner { flex-direction: column; }
.win-dialog__control--scrollbar.win-dialog__control--vertical i, .win-dialog__control--spinner i { width: 100%; height: min(15px, 50%); }
.win-dialog__control--spinner i { height: 50%; }
.win-dialog__control--scrollbar.win-dialog__control--vertical i:first-child::after, .win-dialog__control--spinner i:first-child::after { rotate: 180deg; }
.win-dialog__control--slider { display: flex; align-items: center; padding: 3px; }
.win-dialog__control--slider::before { position: absolute; inset: calc(50% - 2px) 3px auto; height: 4px; box-shadow: var(--win-sunken); content: ''; }
.win-dialog__control--slider i { position: relative; width: 8px; height: 13px; background: var(--win-face); box-shadow: var(--win-raised); }
.win-dialog__control--slider.win-dialog__control--vertical { flex-direction: column; }
.win-dialog__control--slider.win-dialog__control--vertical::before { inset: 3px auto 3px calc(50% - 2px); width: 4px; height: auto; }
.win-dialog__control--slider.win-dialog__control--vertical i { width: 13px; height: 8px; }
.win-dialog__control--icon, .win-dialog__control--bitmap, .win-dialog__control--custom, .win-dialog__control--owner-button { display: grid; place-items: center; }
.win-dialog__control--icon img, .win-dialog__control--bitmap img { max-width: 100%; max-height: 100%; object-fit: contain; }
.win-dialog__control--intrinsic img { max-width: none; max-height: none; }
.win-dialog__control--standard-icon img { max-width: 32px; max-height: 32px; }
.win-dialog__stock-icon { display: grid; width: min(24px, 100%); height: min(24px, 100%); place-items: center; border-radius: 50%; background: #164b94; color: #fff; font: bold 16px/1 Arial, sans-serif; }
.win-dialog__control--intrinsic .win-dialog__stock-icon { width: 24px; height: 24px; }
.win-dialog__stock-icon--error { background: #a52425; }
.win-dialog__stock-icon--warning { padding-top: 4px; border-radius: 0; background: #e6ac00; color: #211600; clip-path: polygon(50% 0, 100% 96%, 0 96%); }
.win-dialog__stock-icon--shield { border-radius: 0; background: conic-gradient(#f3ca37 0 25%, #174c94 25% 50%, #f3ca37 50% 75%, #174c94 75%); clip-path: polygon(10% 7%, 90% 7%, 85% 69%, 50% 100%, 15% 69%); }
.win-dialog__control--custom, .win-dialog__control--owner-button, .win-dialog__asset-label { background: #e3e0da; color: #494744; text-align: center; font-size: 0.9em; }
.win-dialog__control--custom, .win-dialog__control--owner-button { border: 1px dashed #96938d; }
.win-dialog__control--custom span, .win-dialog__control--owner-button span { max-width: 100%; padding-inline: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.win-dialog__control--line-x, .win-dialog__control--line-y, .win-dialog__control--outline, .win-dialog__control--tabs { border: 1px solid #808080; box-shadow: 1px 1px #fff; }
.win-dialog__control--line-x { height: 1px !important; border-width: 1px 0 0; }
.win-dialog__control--line-y { width: 1px !important; border-width: 0 0 0 1px; }
.win-dialog__control--frame { border: 1px solid var(--win-static-color); }
.win-dialog__control--fill { background: var(--win-static-color); }
.win-dialog__error { margin: 0; color: var(--color-muted); }
</style>
