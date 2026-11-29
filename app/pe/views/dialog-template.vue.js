/** @typedef {{ x: number, y: number, width: number, height: number }} DialogRect */
/** @typedef {{ face: string, points: number, italic: boolean }} DialogFont */
/** @typedef {DialogRect & { id: number, style: number, exStyle: number, className: string, title: PeLite.ResourceName }} DialogControl */
/** @typedef {DialogRect & { extended: boolean, style: number, exStyle: number, title: string }} DialogHeader */
/** @typedef {DialogHeader & { font: DialogFont | null, controls: DialogControl[] }} DialogTemplate */

const dialogSystemClasses = ['Button', 'Edit', 'Static', 'ListBox', 'ScrollBar', 'ComboBox'];
const dialogTextDecoder = new TextDecoder('utf-16le', { ignoreBOM: true });

/** @param {string} base64 */
function decodeDialogResource(base64) {
	return typeof Uint8Array.fromBase64 === 'function' ? Uint8Array.fromBase64(base64) : Uint8Array.from(atob(base64), char => char.charCodeAt(0));
}

/** @param {string} base64 @returns {DialogHeader} */
function readDialogResourceHeader(base64) {
	// PeLite produces padded base64. Decode only the start unless the UTF-16 header exceeds it.
	const prefixLength = 512;
	if (base64.length > prefixLength) {
		try {
			return readDialogTemplate(decodeDialogResource(base64.slice(0, prefixLength)), true);
		} catch (error) {
			if (!(error instanceof RangeError)) throw error;
		}
	}
	return readDialogTemplate(decodeDialogResource(base64), true);
}

/** @param {string | null} base64 */
function openDialogResource(base64) {
	try {
		if (base64 === null) throw new Error('Resource bytes are unavailable.');
		return { template: parseDialogTemplate(decodeDialogResource(base64)), error: '' };
	} catch (error) {
		return { template: null, error: error instanceof RangeError ? 'The dialog template is truncated.' : String(error instanceof Error ? error.message : error) };
	}
}

/** @param {Uint8Array} bytes @returns {DialogTemplate} */
function parseDialogTemplate(bytes) {
	return readDialogTemplate(bytes, false);
}

/** @overload @param {Uint8Array} bytes @param {true} headerOnly @returns {DialogHeader} */
/** @overload @param {Uint8Array} bytes @param {false} headerOnly @returns {DialogTemplate} */
/** Read a standard DLGTEMPLATE or a version 1 DLGTEMPLATEEX.
 * @param {Uint8Array} bytes @param {boolean} headerOnly @returns {DialogHeader | DialogTemplate}
 */
function readDialogTemplate(bytes, headerOnly) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let offset = 0;
	function u16() { const value = view.getUint16(offset, true); offset += 2; return value; }
	function i16() { const value = view.getInt16(offset, true); offset += 2; return value; }
	function u32() { const value = view.getUint32(offset, true); offset += 4; return value; }
	function rect() { return { x: i16(), y: i16(), width: i16(), height: i16() }; }
	function string() {
		const start = offset;
		while (u16() !== 0) { /* Find the UTF-16 terminator. */ }
		return dialogTextDecoder.decode(bytes.subarray(start, offset - 2));
	}
	function name() {
		if (view.getUint16(offset, true) !== 0xffff) return string();
		offset += 2;
		return u16();
	}

	const extended = view.getUint16(2, true) === 0xffff;
	if (extended) {
		if (u16() !== 1) throw new Error('Unsupported extended dialog template version.');
		offset = 8; // Signature and help ID.
	}
	const firstStyle = u32();
	const secondStyle = u32();
	const style = extended ? secondStyle : firstStyle;
	const exStyle = extended ? firstStyle : secondStyle;
	const count = u16();
	const bounds = rect();
	if (bounds.width < 0 || bounds.height < 0) throw new Error('Invalid dialog dimensions.');
	name(); // Menu resource.
	name(); // Window class.
	const title = string();
	const header = { ...bounds, extended, style, exStyle, title };
	if (headerOnly) return header;
	let font = null;
	if (style & 0x40) { // DS_SETFONT
		const points = i16();
		// The system message font sentinel ends the font block in both formats.
		if (points !== 0x7fff) {
			let italic = false;
			if (extended) {
				u16(); // Win32 treats the template font weight as normal.
				italic = view.getUint8(offset) !== 0;
				offset += 2; // Italic and character set.
			}
			font = { points, italic, face: string() };
		}
	}

	/** @type {DialogControl[]} */
	const controls = [];
	for (let index = 0; index < count; index++) {
		offset = (offset + 3) & ~3;
		if (extended) offset += 4; // Help ID.
		const firstStyle = u32();
		const secondStyle = u32();
		const bounds = rect();
		const id = extended ? u32() : u16();
		const classRef = name();
		const className = typeof classRef === 'number' ? dialogSystemClasses[classRef & ~0x80] ?? `#${classRef}` : classRef;
		const title = name();
		const extraSize = u16();
		if (!extended && extraSize === 1) throw new Error('Invalid control creation data size.');
		// Standard templates count the size word itself. Extended templates count only the payload.
		offset += extended ? extraSize : Math.max(0, extraSize - 2);
		if (offset > bytes.length) throw new Error('Truncated control creation data.');
		controls.push({ ...bounds, id, className, title, style: extended ? secondStyle : firstStyle, exStyle: extended ? firstStyle : secondStyle });
	}
	return { ...header, font, controls };
}
