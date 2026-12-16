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

export function render(
	canvas: HTMLCanvasElement,
	photo: Photo,
	design: Design,
	place?: Place,
	flipped = false
) {
	const { image, time } = photo;
	canvas.width = image.width;
	canvas.height = image.height;
	const ctx = canvas.getContext('2d')!;
	// Flip only the raw frame so the map and text stay readable.
	ctx.save();
	if (flipped) {
		ctx.translate(image.width, 0);
		ctx.scale(-1, 1);
	}
	ctx.drawImage(image, 0, 0);
	ctx.restore();
	if (!place) return;

	// Keep the stamp in the lower left, even for very wide or tall captures.
	const unit = Math.min(image.width / 47, image.height / 34);
	const inset = Math.min(image.width, image.height) * 0.02;
	ctx.translate(inset, image.height - inset);
	ctx.scale(unit, unit);

	const minimal = design === 'Minimal';
	const modern = design === 'Modern';
	const map = design === 'Classic' ? place.map : undefined;
	const left = modern ? 7 : map ? 5.5 : 0.65;
	const textWidth = minimal ? 17 : 18;
	const height = minimal ? 3.9 : 5.3;
	ctx.fillStyle = 'rgba(9,9,11,.58)';
	ctx.beginPath();
	ctx.roundRect(0, -height, left + textWidth + 0.65, height, 0.45);
	ctx.fill();

	if (map) ctx.drawImage(map, 0.55, -4.75, 4.2, 4.2);
	if (modern) {
		ctx.fillStyle = '#6ee7b7';
		ctx.fillRect(6.3, -4.55, 0.12, 3.8);
		ctx.font = 'bold 1.95px sans-serif';
		ctx.fillText(
			time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
			0.5,
			-2,
			5.35
		);
	}

	ctx.fillStyle = 'white';
	ctx.font = 'bold 1px sans-serif';
	const address = place.address || (minimal ? place.coords : 'GPS location');
	let label = address;
	while (label.length && ctx.measureText(label).width > textWidth) {
		label = address.slice(0, label.length - 2).trimEnd() + '…';
	}
	ctx.fillText(label, left, 1.3 - height, textWidth);
	if (!minimal) {
		ctx.font = '0.9px monospace';
		ctx.fillText(place.coords, left, -2.8, textWidth);
	}
	ctx.font = '0.94px sans-serif';
	const date = modern
		? time.toLocaleDateString('en-GB', { dateStyle: 'full' })
		: time.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'long' });
	ctx.fillText(date, left, -1.65, textWidth);
	if (place.address || map) {
		ctx.font = '0.72px sans-serif';
		ctx.fillStyle = '#fafafa';
		ctx.fillText('© OpenStreetMap contributors · osm.org/copyright', left, -0.52, textWidth);
	}
}
