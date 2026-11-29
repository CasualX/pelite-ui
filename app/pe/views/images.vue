<link rel="component" href="resource-format.vue.js">

<script>
const resourceImageKinds = {
	icons: { title: 'Icons', label: 'Icon', extension: 'ico', mime: 'image/x-icon' },
	cursors: { title: 'Cursors', label: 'Cursor', extension: 'cur', mime: 'image/x-icon' },
	bitmaps: { title: 'Bitmaps', label: 'Bitmap', extension: 'bmp', mime: 'image/bmp' },
};

/** @typedef {{ kind: keyof typeof resourceImageKinds, name: PeLite.ResourceName, language?: PeLite.ResourceName | null, bytes: Uint8Array }} ResourceImage */
/** @typedef {{ entries: ResourceImage[] }} ImagesViewData */

/** @param {PeLite.PeFile} peFile */
function* bitmapResources(peFile) {
	const tree = peFile.resourcesTree();
	if (tree instanceof Error || tree === null) return;
	for (const type of tree) {
		if (!isBitmapResourceType(type.name)) continue;
		for (const { name, directory, data } of type.directory ?? []) {
			const variants = directory ?? [{ name: null, data }];
			for (const variant of variants) {
				const bytes = variant.data?.bytes;
				if (bytes == null) continue;
				yield { name: name ?? 'Unnamed', language: variants.length > 1 ? variant.name : null, bytes };
			}
		}
	}
}

/** @param {PeDocument} context @param {PeLite.PeHeaders | undefined} headers @returns {boolean} */
function isImagesAvailable(context, headers) {
	const { peFile } = context;
	if ([peFile.resourcesListIcons(), peFile.resourcesListCursors()]
		.some(names => names !== null && !(names instanceof Error) && names.length > 0)) return true;
	return createIsDirectoryAvailable(peDirectoryIndex.resources)(context, headers) && !bitmapResources(peFile).next().done;
}

/** @param {PeDocument} context @returns {ViewContent} */
function prepareImagesView(context) {
	/** @type {ResourceImage[]} */
	const entries = [];
	for (const kind of /** @type {const} */ (['icons', 'cursors'])) {
		const names = kind === 'icons' ? context.peFile.resourcesListIcons() : context.peFile.resourcesListCursors();
		if (names instanceof Error) {
			console.error(`Unable to list ${kind}:`, names);
			continue;
		}
		for (const name of names ?? []) {
			const bytes = kind === 'icons' ? context.peFile.resourcesGetIcon(name) : context.peFile.resourcesGetCursor(name);
			if (bytes instanceof Error || bytes === null) {
				console.error(`Unable to load ${resourceImageKinds[kind].label.toLowerCase()} ${name}:`, bytes ?? 'Resource not found.');
				continue;
			}
			entries.push({ kind, name, bytes });
		}
	}
	for (const { name, language, bytes } of bitmapResources(context.peFile)) {
		entries.push({ kind: 'bitmaps', name, language, bytes: Uint8Array.from(atob(bytes), char => char.charCodeAt(0)) });
	}
	return { component: 'view-images', data: { entries } };
}

const ViewImages = Vue.defineComponent({
	template: '#view-images',
	props: { data: { type: Object, required: true } },
	data() {
		const data = /** @type {ImagesViewData} */ (/** @type {unknown} */ (this.data));
		return {
			previews: data.entries.map(entry => {
				const kind = resourceImageKinds[entry.kind];
				const name = typeof entry.name === 'number' ? `#${entry.name}` : entry.name;
				const languageLabel = entry.language == null ? '' : ` (${entry.language})`;
				const label = `${kind.label} ${name}${languageLabel}`;
				const stem = [kind.label.toLowerCase(), entry.name, entry.language].filter(part => part != null)
					.join('-').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
				const needsHeader = entry.kind === 'bitmaps' && (entry.bytes[0] !== 0x42 || entry.bytes[1] !== 0x4d);
				const header = needsHeader ? resourceBitmapHeader(entry.bytes) : undefined;
				const failed = needsHeader && !header;
				const filename = `${stem}.${failed ? 'dib' : kind.extension}`;
				const bytes = entry.bytes.slice().buffer;
				const file = new Blob(header ? [header, bytes] : [bytes], { type: failed ? 'application/octet-stream' : kind.mime });
				return { kind: entry.kind, label, filename, url: URL.createObjectURL(file), failed };
			}),
		};
	},
	computed: {
		groups() {
			return Object.entries(resourceImageKinds).map(([kind, { title }]) => ({
				title, previews: this.previews.filter(preview => preview.kind === kind),
			})).filter(group => group.previews.length);
		},
	},
	beforeUnmount() {
		for (const preview of this.previews) URL.revokeObjectURL(preview.url);
	},
});
</script>

<template id="view-images">
	<section class="view-images">
		<p v-if="groups.length" class="view-images__intro">Select a preview to download the image.</p>
		<p v-else class="view-images__empty">No images available.</p>
		<section v-for="group in groups" :key="group.title" class="view-images__group">
			<h2>{{ group.title }}</h2>
			<ul class="view-images__list" :aria-label="group.title">
				<li v-for="(preview, index) in group.previews" :key="index" class="view-images__row">
					<a class="view-images__preview" :href="preview.url" :download="preview.filename" :aria-label="'Download ' + preview.label" :title="'Download ' + preview.filename">
						<img v-if="!preview.failed" :src="preview.url" :alt="preview.label" @error="preview.failed = true">
						<span v-else class="view-images__failed">Preview unavailable</span>
					</a>
					<span class="view-images__name">{{ preview.label }}</span>
				</li>
			</ul>
		</section>
	</section>
</template>

<style>
.view-images { padding: 24px var(--workspace-gutter); }
.view-images__intro { margin: 0 0 24px; color: var(--color-muted); font-size: 13px; line-height: 1.6; }
.view-images__group + .view-images__group { margin-top: 28px; }
.view-images__group h2 { margin: 0 0 16px; padding-bottom: 10px; border-bottom: 1px solid var(--color-border); font-size: 13px; font-weight: 600; }
.view-images__list { display: flex; flex-wrap: wrap; gap: 12px; margin: 0; padding: 0; list-style: none; }
.view-images__row { display: flex; flex: 0 0 112px; min-width: 0; flex-direction: column; align-items: center; gap: 8px; padding: 0 8px; }
.view-images__preview { display: grid; place-items: center; width: 80px; height: 80px; flex-shrink: 0; border: 1px solid var(--color-border); background-color: var(--color-background); background-image: conic-gradient(var(--color-surface) 25%, transparent 0 50%, var(--color-surface) 0 75%, transparent 0); background-size: 16px 16px; }
.view-images__preview img { display: block; max-width: 64px; max-height: 64px; object-fit: contain; }
.view-images__preview { text-decoration: none; }
.view-images__preview:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.view-images__name { max-width: 100%; overflow-wrap: anywhere; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; text-align: center; }
.view-images__failed { padding: 4px; color: var(--color-muted); font-size: 10px; text-align: center; }
.view-images__empty { margin: 0; color: var(--color-muted); font-size: 12px; }
</style>
