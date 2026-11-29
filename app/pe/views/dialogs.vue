<link rel="component" href="dialog-preview.vue">
<link rel="component" href="resource-format.vue.js">
<link rel="component" href="resource-language.vue.js">
<link rel="component" href="../../workspace/pointer.vue.js">

<script>
/** @typedef {{ id: string, bytes: string | null }} DialogEntry */
/** @typedef {{ id: PeLite.ResourceName | null, label: string, tag: string | undefined, entries: DialogEntry[] }} DialogLanguage */
/** @typedef {{ languages: DialogLanguage[], peFile: PeLite.PeFile, bitmaps: PeLite.PeResourceTreeEntry[] }} DialogsViewData */

/** @param {ReturnType<ReadResourceTree>} tree */
function dialogResourceEntries(tree) {
	if (!tree || tree instanceof Error) return [];
	return tree.filter(({ name }) => name === '#DIALOG' || name === '#5' || name === 5)
		.flatMap(entry => entry.directory ?? []);
}

/** @type {ViewAvailability} */
function isDialogsAvailable(context, headers, readResourceTree) {
	return createIsDirectoryAvailable(peDirectoryIndex.resources)(context, headers) && dialogResourceEntries(readResourceTree()).length > 0;
}

/** @param {PeDocument} context @returns {ViewContent} */
function prepareDialogsView(context) {
	const { peFile } = context;
	const tree = peFile.resourcesTree();
	if (tree instanceof Error) throw tree;
	/** @type {Map<PeLite.ResourceName | null, DialogLanguage>} */
	const languages = new Map();
	const languageNames = new Intl.DisplayNames(['en'], { type: 'language', languageDisplay: 'standard' });
	for (const { name, directory, data } of dialogResourceEntries(tree)) {
		const id = typeof name === 'number' ? `#${name}` : name ?? 'Unnamed';
		for (const variant of directory ?? [{ name: null, data }]) {
			const language = variant.name;
			let group = languages.get(language);
			if (!group) {
				const tag = typeof language === 'number' ? resourceLanguageTags[language] : undefined;
				let label = typeof language === 'string' && language ? language : 'Unspecified language';
				if (typeof language === 'number') {
					const fallback = language === 0 ? 'Neutral' : language === 1024 ? 'Default' : 'Language ID';
					label = `${(tag && languageNames.of(tag)) || fallback} · ${language}`;
				}
				group = { id: language, label, tag, entries: [] };
				languages.set(language, group);
			}
			group.entries.push({ id, bytes: variant.data?.bytes ?? null });
		}
	}
	const bitmaps = (tree ?? []).filter(entry => isBitmapResourceType(entry.name)).flatMap(entry => entry.directory ?? []);
	return { component: 'view-dialogs', data: { languages: [...languages.values()].sort((a, b) => a.label.localeCompare(b.label)), peFile, bitmaps } };
}

const dialogZoomLevels = [50, 75, 100, 125, 150, 200];

/** @param {number} offset @param {number} origin @param {number} size @param {number} viewport */
function clampDialogPan(offset, origin, size, viewport) {
	const visible = Math.min(48, size, viewport);
	return Math.min(viewport - origin - visible, Math.max(visible - origin - size, offset));
}

const ViewDialogs = Vue.defineComponent({
	template: '#view-dialogs',
	components: { DialogPreview },
	props: { data: { type: Object, required: true } },
	data() {
		const data = /** @type {DialogsViewData} */ (/** @type {unknown} */ (this.data));
		const usEnglish = data.languages.findIndex(language => language.tag === 'en-US');
		const english = data.languages.findIndex(language => language.tag === 'en' || language.tag?.startsWith('en-'));
		const languageIndex = usEnglish >= 0 ? usEnglish : Math.max(0, english);
		return {
			query: '', languageIndex, selectedIndex: -1, focusIndex: 0,
			zoom: 100, zoomLevels: dialogZoomLevels, panX: 0, panY: 0, wheelDelta: 0, lastWheelTime: 0,
			previewObserver: /** @type {ResizeObserver | null} */ (null),
		};
	},
	computed: {
		dialogsData() { return /** @type {DialogsViewData} */ (/** @type {unknown} */ (this.data)); },
		language() { return this.dialogsData.languages[this.languageIndex]; },
		languageRows() {
			return (this.language?.entries ?? []).map((entry, index) => {
				let header = null;
				try {
					if (entry.bytes !== null) header = readDialogResourceHeader(entry.bytes);
				} catch {
					// Keep damaged resources in the catalog. The selected preview reports the error.
				}
				const title = header?.title.trim() || (header ? 'Untitled dialog' : 'Preview unavailable');
				return { ...entry, header, title, index, searchText: `${entry.id} ${title}`.toLowerCase() };
			});
		},
		rows() {
			const terms = this.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
			return terms.length ? this.languageRows.filter(row => terms.every(term => row.searchText.includes(term))) : this.languageRows;
		},
		selected() { return this.languageRows[this.selectedIndex]; },
		previewTransform() { return `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom / 100})`; },
		tabStop() {
			return this.rows.find(row => row.index === this.focusIndex)?.index ?? this.rows[0]?.index;
		},
	},
	watch: {
		query() { this.resetList(); },
		selectedIndex() { this.resetPreviewPan(); },
		languageIndex() {
			this.selectedIndex = -1;
			this.resetList();
		},
	},
	methods: {
		resetPreviewPan() {
			this.panX = 0;
			this.panY = 0;
			this.wheelDelta = 0;
		},
		observePreview() {
			const { stage, scene } = this.$refs;
			if (!(stage instanceof HTMLElement) || !(scene instanceof HTMLElement) || !scene.querySelector('.win-dialog')) return;
			this.previewObserver = new ResizeObserver(() => this.setPreviewPan(this.panX, this.panY));
			this.previewObserver.observe(stage);
			this.previewObserver.observe(scene);
			this.setPreviewPan(this.panX, this.panY);
		},
		stopObservingPreview() {
			this.previewObserver?.disconnect();
			this.previewObserver = null;
		},
		/** @param {number} x @param {number} y */
		setPreviewPan(x, y) {
			const { stage, scene } = this.$refs;
			if (!(stage instanceof HTMLElement) || !(scene instanceof HTMLElement) || !stage.clientWidth || !stage.clientHeight) return;
			const scale = this.zoom / 100;
			this.panX = clampDialogPan(x, scene.offsetLeft, scene.offsetWidth * scale, stage.clientWidth);
			this.panY = clampDialogPan(y, scene.offsetTop, scene.offsetHeight * scale, stage.clientHeight);
		},
		/** @param {PointerEvent} event */
		panPreview(event) {
			const stage = event.currentTarget;
			if (!(stage instanceof HTMLElement) || !stage.querySelector('.win-dialog')) return;
			if (event.shiftKey || event.button !== 0 || !event.isPrimary) return;
			stage.focus({ preventScroll: true });
			const bounds = stage.getBoundingClientRect();
			const xScale = stage.offsetWidth / bounds.width;
			const yScale = stage.offsetHeight / bounds.height;
			let lastX = 0;
			let lastY = 0;
			trackWorkspacePointer(event, (dx, dy) => {
				this.setPreviewPan(this.panX + (dx - lastX) * xScale, this.panY + (dy - lastY) * yScale);
				lastX = dx;
				lastY = dy;
			});
		},
		/** @param {KeyboardEvent} event */
		panPreviewWithKeys(event) {
			const stage = event.currentTarget;
			if (!(stage instanceof HTMLElement) || !stage.querySelector('.win-dialog')) return;
			if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
			switch (event.key) {
				case 'ArrowLeft': this.panX += 40; break;
				case 'ArrowRight': this.panX -= 40; break;
				case 'ArrowUp': this.panY += 40; break;
				case 'ArrowDown': this.panY -= 40; break;
				case 'PageUp': this.panY += stage.clientHeight; break;
				case 'PageDown': this.panY -= stage.clientHeight; break;
				case 'Home': this.resetPreviewPan(); break;
				default: return;
			}
			event.preventDefault();
			this.setPreviewPan(this.panX, this.panY);
		},
		/** @param {HTMLElement} stage @param {number} zoom @param {number} clientX @param {number} clientY */
		setPreviewZoom(stage, zoom, clientX, clientY) {
			const ratio = zoom / this.zoom;
			this.zoom = zoom;
			const scene = this.$refs.scene;
			if (scene instanceof HTMLElement && scene.querySelector('.win-dialog')) {
				const bounds = stage.getBoundingClientRect();
				const x = (clientX - bounds.left) * stage.offsetWidth / bounds.width - scene.offsetLeft;
				const y = (clientY - bounds.top) * stage.offsetHeight / bounds.height - scene.offsetTop;
				// The point at (cursor - pan) scales by ratio. Move it back to the cursor.
				const panX = this.panX + (x - this.panX) * (1 - ratio);
				const panY = this.panY + (y - this.panY) * (1 - ratio);
				this.setPreviewPan(panX, panY);
			}
		},
		/** @param {Event} event */
		changePreviewZoom(event) {
			const stage = this.$refs.stage;
			const select = event.currentTarget;
			if (!(stage instanceof HTMLElement) || !(select instanceof HTMLSelectElement)) return;
			const { left, top, width, height } = stage.getBoundingClientRect();
			this.setPreviewZoom(stage, Number(select.value), left + width / 2, top + height / 2);
		},
		/** @param {WheelEvent} event */
		zoomPreview(event) {
			const { deltaMode, deltaX, deltaY, ctrlKey, metaKey, shiftKey, clientX, clientY, timeStamp } = event;
			if (ctrlKey || metaKey || shiftKey || Math.abs(deltaY) <= Math.abs(deltaX)) return;
			const stage = event.currentTarget;
			if (!(stage instanceof HTMLElement) || !stage.querySelector('.win-dialog')) return;
			event.preventDefault();
			const unit = deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : deltaMode === WheelEvent.DOM_DELTA_PAGE ? stage.clientHeight : 1;
			if (timeStamp - this.lastWheelTime > 250 || Math.sign(deltaY) !== Math.sign(this.wheelDelta)) this.wheelDelta = 0;
			this.lastWheelTime = timeStamp;
			this.wheelDelta += deltaY * unit;
			if (Math.abs(this.wheelDelta) < 40) return;
			const level = dialogZoomLevels.indexOf(this.zoom) - Math.sign(this.wheelDelta);
			this.wheelDelta = 0;
			const zoom = dialogZoomLevels[level];
			if (zoom !== undefined) this.setPreviewZoom(stage, zoom, clientX, clientY);
		},
		resetList() {
			this.focusIndex = this.rows.find(row => row.index === this.selectedIndex)?.index ?? this.rows[0]?.index ?? -1;
			const list = this.$refs.list;
			if (list instanceof HTMLElement) list.scrollTop = 0;
		},
		/** @param {number | undefined} index */
		focusRow(index) {
			if (index === undefined) return;
			this.focusIndex = index;
			this.$nextTick(() => {
				const list = this.$refs.list;
				if (!(list instanceof HTMLElement)) return;
				const row = list.querySelector(`[data-dialog-index="${index}"]`);
				if (row instanceof HTMLButtonElement) row.focus();
			});
		},
		/** @param {KeyboardEvent} event @param {number} position */
		navigateRows(event, position) {
			if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
			let next = position;
			switch (event.key) {
				case 'ArrowDown': next++; break;
				case 'ArrowUp': next--; break;
				case 'Home': next = 0; break;
				case 'End': next = this.rows.length - 1; break;
				default: return;
			}
			event.preventDefault();
			next = Math.max(0, Math.min(next, this.rows.length - 1));
			this.focusRow(this.rows[next]?.index);
		},
	},
});
</script>

<template id="view-dialogs">
	<section class="view-dialogs" aria-label="Dialog resources">
		<div class="view-dialogs__layout">
			<div class="view-dialogs__catalog">
				<div class="view-dialogs__search">
					<select v-if="dialogsData.languages.length > 1" v-model.number="languageIndex" aria-label="Dialog language">
						<option v-for="(group, index) in dialogsData.languages" :key="index" :value="index">{{ group.label }}</option>
					</select>
					<input v-model="query" type="search" aria-label="Filter dialogs" placeholder="Filter by title or ID" spellcheck="false" autocomplete="off"
						@keydown.down.prevent="focusRow(tabStop)">
				</div>
				<ul v-if="rows.length" ref="list" class="view-dialogs__list" aria-label="Dialogs">
					<li v-for="(row, position) in rows" :key="row.index">
						<button type="button" class="view-dialogs__row" :aria-pressed="selectedIndex === row.index"
							:tabindex="tabStop === row.index ? 0 : -1" :data-dialog-index="row.index"
							@focus="focusIndex = row.index" @click="selectedIndex = focusIndex = row.index" @keydown="navigateRows($event, position)">
							<span dir="auto" class="view-dialogs__row-title" :lang="row.header?.title ? language?.tag : undefined" :title="row.header?.title">{{ row.title }}</span>
							<span class="view-dialogs__row-id">{{ row.id }}</span>
						</button>
					</li>
				</ul>
				<p v-else class="view-dialogs__empty" role="status">{{ query ? 'No matching dialogs.' : 'No dialog resources.' }}</p>
			</div>
			<div v-if="selected" class="view-dialogs__detail">
				<header class="view-dialogs__toolbar">
					<div class="view-dialogs__metadata">
						<strong>{{ selected.id }}<template v-if="language?.id != null"> · {{ language.id }}</template></strong>
						<template v-if="selected.header">
							<span>{{ selected.header.extended ? 'DIALOGEX' : 'DIALOG' }}</span>
							<span>{{ selected.header.width }} × {{ selected.header.height }} DLU</span>
						</template>
					</div>
					<select v-if="selected.header" :value="zoom" aria-label="Preview zoom" @change="changePreviewZoom">
						<option v-for="level in zoomLevels" :key="level" :value="level">{{ level }}%</option>
					</select>
				</header>
				<div :key="selectedIndex" ref="stage" class="view-dialogs__stage" tabindex="0" aria-label="Static dialog preview"
					@vue:mounted="observePreview" @vue:before-unmount="stopObservingPreview"
					@pointerdown="panPreview" @wheel="zoomPreview" @dragstart.prevent @keydown.self="panPreviewWithKeys">
					<div ref="scene" class="view-dialogs__scene" :style="{ transform: previewTransform }">
						<dialog-preview :resource-bytes="selected.bytes"
							:pe-file="dialogsData.peFile" :bitmaps="dialogsData.bitmaps" :language="language?.id" :language-tag="language?.tag"></dialog-preview>
					</div>
				</div>
			</div>
			<p v-else-if="rows.length" class="view-dialogs__empty">Select a dialog to preview it.</p>
		</div>
	</section>
</template>

<style>
.view-dialogs { container-type: inline-size; height: 100%; font-size: 13px; }
.view-dialogs__layout { display: grid; height: 100%; grid-template-columns: clamp(12rem, 25%, 18rem) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
.view-dialogs__catalog, .view-dialogs__detail { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.view-dialogs__catalog { border-inline-end: 1px solid var(--color-border); }
.view-dialogs__search, .view-dialogs__toolbar { display: flex; align-items: center; min-height: 47px; flex: none; gap: 8px; padding: 8px 12px; border-block-end: 1px solid var(--color-border); background: var(--workspace-background); }
.view-dialogs__search { flex-direction: column; align-items: stretch; gap: 6px; }
.view-dialogs__search :is(input, select), .view-dialogs__toolbar select { min-height: 28px; border: 1px solid var(--color-border); border-radius: 4px; background: var(--workspace-surface); color: var(--color-text); font: inherit; }
.view-dialogs__search :is(input, select) { width: 100%; min-width: 0; padding: 3px 8px; }
.view-dialogs__search input::placeholder { color: var(--color-muted); opacity: 1; }
.view-dialogs__toolbar { justify-content: space-between; }
.view-dialogs__toolbar select { padding-inline: 6px; }
.view-dialogs__metadata { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 12px; color: var(--color-muted); font: 12px ui-monospace, SFMono-Regular, Consolas, monospace; }
.view-dialogs__metadata strong { color: var(--color-text); }
.view-dialogs__list { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; margin: 0; padding: 0; list-style: none; }
.view-dialogs__row { display: grid; gap: 3px; width: 100%; padding: 8px 12px; border: 0; border-inline-start: 3px solid transparent; background: transparent; color: var(--color-text); font: inherit; text-align: start; cursor: pointer; }
.view-dialogs__row:hover { background: var(--workspace-surface); }
.view-dialogs__row[aria-pressed="true"] { border-inline-start-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 15%, var(--workspace-background)); }
.view-dialogs__row-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.view-dialogs__row-id { color: var(--color-muted); font: 11px ui-monospace, SFMono-Regular, Consolas, monospace; }
.view-dialogs__stage { position: relative; flex: 1; min-height: 0; overflow: clip; padding: 28px; background-color: var(--workspace-background); background-image: radial-gradient(var(--color-border) 1px, transparent 1px); background-size: 12px 12px; }
.view-dialogs__stage:has(.win-dialog) { cursor: grab; touch-action: none; }
.view-dialogs__stage:has(.win-dialog):active { cursor: grabbing; }
.view-dialogs__scene { width: max-content; transform-origin: top left; }
.view-dialogs :is(input, select, button, .view-dialogs__stage):focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
.view-dialogs__empty { margin: 12px; color: var(--color-muted); }
@container (width < 37rem) {
	.view-dialogs__layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 33%) minmax(0, 1fr); }
	.view-dialogs__catalog { border-inline-end: 0; border-block-end: 1px solid var(--color-border); }
	.view-dialogs__stage { padding: 16px; }
}
</style>
