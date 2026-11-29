<link rel="component" href="layout.vue.js">
<link rel="component" href="tab-bar.vue">

<script>
const WorkspacePane = Vue.defineComponent({
	template: '#workspace-pane',
	components: { WorkspaceTabBar },
	props: {
		pane: { type: /** @type {new () => WorkspacePaneNode} */ (/** @type {unknown} */ (Object)), required: true },
		viewsById: { type: /** @type {new () => ReadonlyMap<number, WorkspaceViewInfo>} */ (/** @type {unknown} */ (Object)), required: true },
		prefix: { type: String, required: true },
		tabDragType: { type: String, required: true },
		draggedTab: Number,
		focused: Boolean,
		canClose: Boolean,
	},
	emits: ['focus-pane', 'select', 'close', 'split', 'float', 'close-pane', 'move-tab', 'duplicate', 'start-tab-drag', 'drop-on-pane'],
	data() {
		return { dropZone: /** @type {WorkspaceDropZone | null} */ (null) };
	},
	computed: {
		paneId() { return `${this.prefix}-pane-${this.pane.id}`; },
	},
	watch: {
		draggedTab() { this.dropZone = null; },
	},
	methods: {
		/** @param {DragEvent} event @param {number} id @returns {WorkspaceDropZone | null} */
		zoneAt(event, id) {
			const { tabs } = this.pane;
			if (!tabs.length) return 'center';
			const ownTab = tabs.includes(id);
			if (ownTab && tabs.length === 1) return null;
			const body = /** @type {HTMLElement} */ (event.currentTarget);
			const { left, top, width, height } = body.getBoundingClientRect();
			const x = (event.clientX - left) / width;
			const y = (event.clientY - top) / height;
			const sideDistance = Math.min(x, 1 - x);
			const edgeDistance = Math.min(y, 1 - y);
			if (sideDistance > 0.25 && edgeDistance > 0.25) return ownTab ? null : 'center';
			if (sideDistance < edgeDistance) {
				const rtl = getComputedStyle(body).direction === 'rtl';
				return (x < 0.5) !== rtl ? 'start' : 'end';
			}
			return y < 0.5 ? 'top' : 'bottom';
		},
		/** @param {DragEvent} event */
		previewDrop(event) {
			const { dataTransfer } = event;
			if (this.draggedTab === undefined || !dataTransfer?.types.includes(this.tabDragType)) return;
			event.preventDefault();
			event.stopPropagation();
			this.dropZone = this.zoneAt(event, this.draggedTab);
			dataTransfer.dropEffect = this.dropZone ? 'move' : 'none';
		},
		/** @param {DragEvent} event */
		leaveDrop(event) {
			const body = /** @type {HTMLElement} */ (event.currentTarget);
			if (!(event.relatedTarget instanceof Node) || !body.contains(event.relatedTarget)) this.dropZone = null;
		},
		/** @param {DragEvent} event */
		dropTab(event) {
			this.dropZone = null;
			const id = this.draggedTab;
			if (id === undefined || event.dataTransfer?.getData(this.tabDragType) !== String(id)) return;
			event.preventDefault();
			event.stopPropagation();
			const zone = this.zoneAt(event, id);
			if (zone) this.$emit('drop-on-pane', id, zone);
		},
	},
});
</script>

<template id="workspace-pane">
	<section :id="paneId" class="workspace-pane" :class="{ 'workspace-pane--focused': focused }" aria-label="Pane"
		:tabindex="pane.tabs.length ? -1 : 0" @pointerdown.capture="$emit('focus-pane')" @focusin="$emit('focus-pane')">
		<div v-if="pane.tabs.length" class="workspace-pane__bar">
			<workspace-tab-bar :tabs="pane.tabs" :selected="pane.selected" :views-by-id="viewsById" :prefix="prefix" :tab-drag-type="tabDragType"
				@select="$emit('select', $event)" @close="$emit('close', $event)"
				@move-tab="(id, index) => $emit('move-tab', id, index)" @duplicate="$emit('duplicate', $event)"
				@split="(id, direction) => $emit('split', id, direction)" @float="$emit('float', $event)"
				@start-tab-drag="$emit('start-tab-drag', $event)"></workspace-tab-bar>
		</div>
		<div class="workspace-pane__body" @dragover="previewDrop" @dragleave="leaveDrop" @drop="dropTab">
			<template v-if="!pane.tabs.length">
				<p class="workspace-pane__empty">No views open</p>
				<button v-if="canClose" class="workspace-control workspace-pane__close" type="button" aria-label="Close empty pane" title="Close empty pane"
					@click="$emit('close-pane')">×</button>
			</template>
			<slot></slot>
			<div v-if="dropZone" class="workspace-pane__drop-preview" :data-zone="dropZone" aria-hidden="true"></div>
		</div>
	</section>
</template>

<style>
.workspace-pane { display: flex; flex: 1; flex-direction: column; position: relative; min-width: 0; min-height: 0; overflow: hidden; }
.workspace-pane:focus-visible { outline: 2px solid var(--workspace-accent); outline-offset: -2px; }
.workspace-pane__bar { display: flex; flex: 0 0 33px; min-width: 0; box-shadow: inset 0 -1px var(--workspace-border); background: var(--workspace-surface); color: var(--workspace-muted); font-size: 12px; user-select: none; }
.workspace-pane__body { position: relative; isolation: isolate; display: flex; flex: 1; flex-direction: column; min-width: 0; min-height: 0; }
.workspace-pane__empty { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; color: var(--workspace-muted); text-align: center; font-size: 13px; pointer-events: none; }
.workspace-pane__close { position: absolute; top: 6px; right: 4px; }
.workspace-pane__drop-preview {
	position: absolute;
	z-index: 3;
	inset: 4px;
	border: 2px solid var(--workspace-accent);
	border-radius: 4px;
	background: color-mix(in srgb, var(--workspace-accent) 18%, transparent);
	pointer-events: none;
}
.workspace-pane__drop-preview[data-zone="start"] { inset-inline-end: 50%; }
.workspace-pane__drop-preview[data-zone="end"] { inset-inline-start: 50%; }
.workspace-pane__drop-preview[data-zone="top"] { bottom: 50%; }
.workspace-pane__drop-preview[data-zone="bottom"] { top: 50%; }
</style>
