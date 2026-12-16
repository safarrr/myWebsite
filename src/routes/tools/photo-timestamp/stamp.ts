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

export type Photo = { image: HTMLImageElement | HTMLCanvasElement; time: Date };

export function render(canvas: HTMLCanvasElement, photo: Photo, place?: Place) {
	const { image, time } = photo;
	const w = (canvas.width = image instanceof HTMLImageElement ? image.naturalWidth : image.width);
	const h = (canvas.height =
		image instanceof HTMLImageElement ? image.naturalHeight : image.height);
	const ctx = canvas.getContext('2d')!;
	ctx.drawImage(image, 0, 0);
	if (!place) return;
	const unit = Math.min(w / 34, h / 12);
	const size = unit * 5;
	const left = (place.map ? 7 : 1) * unit;
	const width = w - left - unit;
	ctx.fillStyle = 'rgba(9,9,11,.84)';
	ctx.fillRect(0, h - unit * 7, w, unit * 7);
	if (place.map) ctx.drawImage(place.map, unit, h - unit * 6, size, size);
	ctx.fillStyle = 'white';
	ctx.font = `bold ${unit}px sans-serif`;
	let address = place.address;
	while (ctx.measureText(address + '…').width > width && address.length)
		address = address.slice(0, -1);
	ctx.fillText(address + (address !== place.address ? '…' : ''), left, h - 5 * unit);
	ctx.font = `${unit * 0.94}px monospace`;
	ctx.fillText(place.coords, left, h - unit * 3.6, width);
	ctx.font = `${unit * 0.92}px sans-serif`;
	ctx.fillText(
		time.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'long' }),
		left,
		h - unit * 2.2,
		width
	);
	if (place.map || place.address) {
		ctx.font = `${unit * 0.68}px sans-serif`;
		ctx.fillText(
			'© OpenStreetMap contributors · openstreetmap.org/copyright',
			left,
			h - unit * 0.85,
			width
		);
	}
}
