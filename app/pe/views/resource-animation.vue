<script>
/** @typedef {{ frame: number, delay: number }} ResourceAnimationStep */
/** @typedef {{ frames: Blob[], steps: ResourceAnimationStep[] }} ResourceAnimationData */

/** Read the embedded ICO/CUR frames and playback timeline from a RIFF ACON file.
 * https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/WAVE/Docs/RIFFNEW.pdf#page=9
 * @param {Uint8Array} bytes @returns {ResourceAnimationData | null}
 */
function parseResourceAnimation(bytes) {
	const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	/** @param {number} offset */
	const tagAt = offset => String.fromCharCode(...bytes.subarray(offset, offset + 4));
	if (bytes.length < 12 || tagAt(0) !== 'RIFF' || tagAt(8) !== 'ACON') return null;
	const end = 8 + data.getUint32(4, true);
	if (end < 12 || end > bytes.length) return null;

	/** @typedef {{ tag: string, start: number, end: number }} AniChunk */
	/** @param {number} start @param {number} limit @returns {AniChunk[] | null} */
	function readChunks(start, limit) {
		const chunks = [];
		while (start < limit) {
			if (start + 8 > limit) return null;
			const size = data.getUint32(start + 4, true);
			const stop = start + 8 + size;
			if (stop + (size % 2) > limit) return null;
			chunks.push({ tag: tagAt(start), start: start + 8, end: stop });
			start = stop + (size % 2);
		}
		return chunks;
	}

	const chunks = readChunks(12, end);
	if (!chunks) return null;
	const header = chunks.find(chunk => chunk.tag === 'anih');
	const list = chunks.find(chunk => chunk.tag === 'LIST' && chunk.end - chunk.start >= 4 && tagAt(chunk.start) === 'fram');
	if (!header || header.end - header.start < 36 || !list) return null;
	const frameCount = data.getUint32(header.start + 4, true);
	const stepCount = data.getUint32(header.start + 8, true);
	const defaultRate = data.getUint32(header.start + 28, true) || 1;
	const flags = data.getUint32(header.start + 32, true);
	if (!(flags & 1) || !frameCount || !stepCount) return null;

	const frames = readChunks(list.start + 4, list.end)?.filter(chunk => chunk.tag === 'icon');
	if (!frames || frames.length !== frameCount) return null;
	for (const { start, end } of frames) {
		if (end - start < 22 || data.getUint16(start, true) !== 0) return null;
		const type = data.getUint16(start + 2, true);
		if (type !== 1 && type !== 2) return null;
	}
	const sequence = chunks.find(chunk => chunk.tag === 'seq ');
	const rates = chunks.find(chunk => chunk.tag === 'rate');
	if (sequence ? sequence.end - sequence.start < stepCount * 4 : stepCount !== frameCount || (flags & 2)) return null;
	if (rates && rates.end - rates.start < stepCount * 4) return null;
	/** @type {ResourceAnimationStep[]} */
	const steps = [];
	for (let index = 0; index < stepCount; index++) {
		const frame = sequence ? data.getUint32(sequence.start + index * 4, true) : index;
		if (frame >= frameCount) return null;
		const rate = rates ? data.getUint32(rates.start + index * 4, true) || defaultRate : defaultRate;
		steps.push({ frame, delay: rate * 1000 / 60 });
	}
	return {
		frames: frames.map(({ start, end }) => new Blob([bytes.slice(start, end)], { type: 'image/x-icon' })),
		steps,
	};
}

/** @param {ResourceAnimationStep[]} steps @param {(frame: number) => void} showFrame */
function playResourceAnimation(steps, showFrame) {
	let index = 0;
	let timer = 0;
	function showStep() {
		const { frame, delay } = steps[index];
		showFrame(frame);
		if (steps.length > 1) {
			index = (index + 1) % steps.length;
			timer = window.setTimeout(showStep, Math.min(delay, 2_147_483_647));
		}
	}
	showStep();
	return () => window.clearTimeout(timer);
}

const ResourceAnimation = Vue.defineComponent({
	template: '#resource-animation',
	props: {
		animation: { type: /** @type {new () => ResourceAnimationData} */ (/** @type {unknown} */ (Object)), required: true },
		label: { type: String, required: true },
	},
	emits: ['load', 'error'],
	data() {
		return {
			urls: this.animation.frames.map(frame => URL.createObjectURL(frame)),
			frame: this.animation.steps[0].frame,
			stop: /** @type {(() => void) | null} */ (null),
			observer: /** @type {IntersectionObserver | null} */ (null),
		};
	},
	mounted() {
		this.observer = new IntersectionObserver(entries => {
			if (entries.at(-1)?.isIntersecting) {
				this.stop ??= playResourceAnimation(this.animation.steps, frame => { this.frame = frame; });
			} else {
				this.stop?.();
				this.stop = null;
			}
		});
		this.observer.observe(this.$el);
	},
	beforeUnmount() {
		this.observer?.disconnect();
		this.stop?.();
		for (const url of this.urls) URL.revokeObjectURL(url);
	},
});
</script>

<template id="resource-animation">
	<img :src="urls[frame]" :alt="label" @load="$emit('load', $event)" @error="$emit('error', $event)">
</template>
