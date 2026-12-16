export type Place = {
	coords: string;
	accuracy: number;
	address: string;
	map?: HTMLCanvasElement;
};

export async function addressFor(
	{ latitude, longitude }: GeolocationCoordinates,
	signal: AbortSignal
) {
	const params = new URLSearchParams({
		format: 'jsonv2',
		lat: latitude.toFixed(5),
		lon: longitude.toFixed(5),
		zoom: '18'
	});
	const response = await fetch('https://nominatim.openstreetmap.org/reverse?' + params, { signal });
	if (!response.ok) return '';
	const data = await response.json();
	return typeof data.display_name === 'string' ? data.display_name : '';
}

// Center the same Web Mercator crop on the GPS fix in the panel and in the export.
export async function mapFor({ latitude, longitude }: GeolocationCoordinates, signal: AbortSignal) {
	if (Math.abs(latitude) > 85.05) return;
	const zoom = 16;
	const count = 2 ** zoom;
	const x = ((longitude + 180) / 360) * count;
	const y = ((1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) * count) / 2;
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 384;
	const ctx = canvas.getContext('2d')!;
	const jobs: Promise<void>[] = [];
	async function tile(i: number, j: number) {
		const url = `https://tile.openstreetmap.org/${zoom}/${(i + count) % count}/${j}.png`;
		const response = await fetch(url, { signal });
		if (!response.ok) throw new Error('Map unavailable');
		const image = await createImageBitmap(await response.blob());
		ctx.drawImage(image, Math.round(192 + (i - x) * 256), Math.round(192 + (j - y) * 256));
		image.close();
	}
	for (let i = Math.floor(x - 0.75); i < x + 0.75; i++) {
		for (let j = Math.floor(y - 0.75); j < y + 0.75; j++) jobs.push(tile(i, j));
	}
	await Promise.all(jobs);
	ctx.beginPath();
	ctx.arc(192, 192, 14, 0, 2 * Math.PI);
	ctx.fillStyle = '#047857';
	ctx.fill();
	ctx.lineWidth = 5;
	ctx.strokeStyle = 'white';
	ctx.stroke();
	return canvas;
}

export const designs = ['Classic', 'Minimal', 'Modern'] as const;
export type Design = (typeof designs)[number];
export type Photo = { image: HTMLCanvasElement; time: Date };

export function render(canvas: HTMLCanvasElement, photo: Photo, design: Design, place?: Place) {
	const { image, time } = photo;
	canvas.width = image.width;
	canvas.height = image.height;
	const ctx = canvas.getContext('2d')!;
	ctx.drawImage(image, 0, 0);
	if (!place) return;

	// Use the same typographic scale across landscape and portrait captures.
	const unit = Math.min(image.width / 34, image.height / 12);
	ctx.translate(0, image.height);
	ctx.scale(unit, unit);
	const width = image.width / unit;
	const timestamp = time.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'long' });
	const location = place.address || place.coords;

	function label(text: string, x: number, y: number, maxWidth: number) {
		const chars = Array.from(text);
		while (chars.length && ctx.measureText(chars.join('') + '…').width > maxWidth) chars.pop();
		const shortened = chars.join('');
		ctx.fillText(shortened === text ? text : shortened + '…', x, y);
	}

	ctx.fillStyle = 'rgba(9,9,11,.84)';
	if (design === 'Minimal') {
		const card = Math.min(27, width - 2);
		ctx.fillRect(1, -5.2, card, 4.2);
		ctx.fillStyle = 'white';
		ctx.font = 'bold 1px sans-serif';
		label(location, 1.8, -3.85, card - 1.6);
		ctx.font = '0.9px sans-serif';
		ctx.fillText(timestamp, 1.8, -2.55, card - 1.6);
	} else if (design === 'Modern') {
		ctx.fillRect(0, -6, width, 6);
		ctx.fillStyle = '#6ee7b7';
		ctx.fillRect(9, -5, 0.1, 4);
		ctx.font = 'bold 2.65px sans-serif';
		ctx.fillText(
			time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
			0.7,
			-2.25,
			7.7
		);
		ctx.fillStyle = 'white';
		ctx.font = '0.9px sans-serif';
		ctx.fillText(time.toLocaleDateString('en-GB', { dateStyle: 'full' }), 10, -4.45, width - 11);
		ctx.font = 'bold 1px sans-serif';
		label(place.address || 'GPS location', 10, -3.15, width - 11);
		ctx.font = '0.88px monospace';
		ctx.fillText(place.coords, 10, -1.85, width - 11);
	} else {
		const left = place.map ? 7 : 1;
		ctx.fillRect(0, -7, width, 7);
		if (place.map) ctx.drawImage(place.map, 1, -6, 5, 5);
		ctx.fillStyle = 'white';
		ctx.font = 'bold 1px sans-serif';
		label(place.address || 'GPS location', left, -5, width - left - 1);
		ctx.font = '0.94px monospace';
		ctx.fillText(place.coords, left, -3.6, width - left - 1);
		ctx.font = '0.92px sans-serif';
		ctx.fillText(timestamp, left, -2.2, width - left - 1);
	}
	if (place.address || (design === 'Classic' && place.map)) {
		ctx.font = '0.66px sans-serif';
		ctx.fillStyle = '#d4d4d8';
		const x = design === 'Minimal' ? 1.8 : design === 'Classic' && place.map ? 7 : 1;
		ctx.fillText(
			'© OpenStreetMap contributors · openstreetmap.org/copyright',
			x,
			design === 'Minimal' ? -1.55 : -0.65,
			width - x - 1
		);
	}
}
